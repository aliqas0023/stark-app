"use strict";

/* Control the owner's laptop from the phone: the phone sends Stark on the laptop a message, the laptop does the work
   with its own tools (programs, files, code, the screen) and the answer comes back as it is written.
   The two share one secret, given once by the QR code in the laptop's Settings. Every message is sealed with it,
   exactly as the laptop does (app/remote_seal.py): "v1." + base64url(nonce | ciphertext | tag), where the keystream is
   HMAC-SHA256(enc, nonce | block number) and the tag is HMAC-SHA256(mac, "v1" | nonce | ciphertext). The relay in
   between only passes the sealed text on. Old (over ten minutes) or repeated messages are ignored. */
const Remote = (() => {
  const RELAY = "wss://stark.idarb333.workers.dev/v1/remote/";
  const FRESH = 10 * 60e3;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const subtle = () => globalThis.crypto.subtle;

  function b64url(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64url(text) {
    const s = String(text).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(s + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  }
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  const hmacKey = (raw) => subtle().importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hmac = async (key, data) => new Uint8Array(await subtle().sign("HMAC", key, data));
  const join = (...parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };

  async function derive(secret) {
    const raw = unb64url(secret);
    if (raw.length < 32) throw new Error("bad secret");
    const k = await hmacKey(raw);
    const [e, m, room, token] = await Promise.all(["enc", "mac", "room", "token"].map((l) => hmac(k, enc.encode("stark-remote/" + l))));
    return { enc: await hmacKey(e), mac: await hmacKey(m), room: hex(room).slice(0, 32), token: hex(token) };
  }

  async function keystream(key, nonce, n) {
    const blocks = Math.ceil(n / 32);
    const jobs = [];
    for (let i = 0; i < blocks; i++) {
      const d = new Uint8Array(20);
      d.set(nonce);
      new DataView(d.buffer).setUint32(16, i);
      jobs.push(hmac(key, d));
    }
    const out = new Uint8Array(blocks * 32);
    (await Promise.all(jobs)).forEach((b, i) => out.set(b, i * 32));
    return out.subarray(0, n);
  }

  async function seal(keys, obj, nonce) {
    const text = enc.encode(JSON.stringify(obj));
    nonce = nonce || globalThis.crypto.getRandomValues(new Uint8Array(16));
    const ks = await keystream(keys.enc, nonce, text.length);
    const ct = text.map((b, i) => b ^ ks[i]);
    const tag = await hmac(keys.mac, join(enc.encode("v1"), nonce, ct));
    return "v1." + b64url(join(nonce, ct, tag));
  }

  async function open(keys, sealed) {
    if (typeof sealed !== "string" || !sealed.startsWith("v1.")) return null;
    let raw;
    try { raw = unb64url(sealed.slice(3)); } catch (_) { return null; }
    if (raw.length < 48) return null;
    const nonce = raw.subarray(0, 16), ct = raw.subarray(16, raw.length - 32), tag = raw.subarray(raw.length - 32);
    const want = await hmac(keys.mac, join(enc.encode("v1"), nonce, ct));
    let diff = 0;
    for (let i = 0; i < 32; i++) diff |= want[i] ^ tag[i];
    if (diff) return null;
    const ks = await keystream(keys.enc, nonce, ct.length);
    try {
      const obj = JSON.parse(dec.decode(ct.map((b, i) => b ^ ks[i])));
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
    } catch (_) { return null; }
  }

  /* ---------- the line to the relay ---------- */
  let ws = null, keys = null, secretNow = "", wanted = false, laptop = false, heard = false, retry = 0;
  let pinger = 0, again = 0, Socket = null, relay = RELAY;
  const listeners = new Set();
  const seen = new Map();
  const emit = (ev) => listeners.forEach((fn) => { try { fn(ev); } catch (_) {} });
  const fresh = (m) => {
    if (!m.id || typeof m.t !== "number" || Math.abs(Date.now() - m.t) > FRESH || seen.has(m.id)) return false;
    seen.set(m.id, m.t);
    if (seen.size > 1000) seen.delete(seen.keys().next().value);
    return true;
  };

  function connect() {
    if (!wanted || !keys || (ws && ws.readyState <= 1)) return;
    const W = Socket || globalThis.WebSocket;
    const sock = new W(`${relay}${keys.room}?side=phone&token=${keys.token}`);
    ws = sock;
    heard = false;
    sock.onopen = () => {
      retry = 0;
      clearInterval(pinger);
      pinger = setInterval(() => { try { sock.send("ping"); } catch (_) {} }, 25e3);
    };
    sock.onmessage = async (e) => {
      const text = typeof e.data === "string" ? e.data : "";
      if (text === "pong") return;
      if (text.startsWith("{")) {
        try {
          const r = JSON.parse(text);
          if (r.relay === "status") { laptop = !!r.laptop; heard = true; emit({ type: "status", laptop }); }
        } catch (_) {}
        return;
      }
      const msg = await open(keys, text);
      if (msg && fresh(msg)) emit(msg);
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      clearInterval(pinger);
      laptop = false;
      heard = false;
      emit({ type: "status", laptop: false, line: false });
      if (wanted) { clearTimeout(again); again = setTimeout(connect, Math.min(30e3, 1000 * 2 ** retry++)); }
    };
    sock.onerror = () => { try { sock.close(); } catch (_) {} };
  }

  /** Opens the line (or keeps the one that is open) for this secret. */
  async function start(secret, opts = {}) {
    if (opts.WebSocket) Socket = opts.WebSocket;
    if (opts.relay) relay = opts.relay;   // tests only: a relay on this machine
    if (!secret) return stop();
    if (secret !== secretNow) {
      stop();
      keys = await derive(secret);
      secretNow = secret;
    }
    wanted = true;
    connect();
  }

  function stop() {
    wanted = false;
    clearTimeout(again);
    clearInterval(pinger);
    if (ws) { const s = ws; ws = null; try { s.close(); } catch (_) {} }
    laptop = false;
  }

  /** Resolves with whether the laptop is there, once the relay has said (or false after `ms`). */
  function ready(secret, ms = 6000) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; off(); clearTimeout(timer); resolve(v); } };
      const off = on((ev) => { if (ev.type === "status" && ev.line !== false) finish(ev.laptop); });
      const timer = setTimeout(() => finish(laptop), ms);
      start(secret).then(() => {
        if (heard) finish(laptop);
        else if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify({ relay: "status?" })); } catch (_) {} }
      }).catch(() => finish(false));
    });
  }

  async function send(obj) {
    if (!ws || ws.readyState !== 1 || !keys) throw new Error("not connected");
    const msg = { id: hex(globalThis.crypto.getRandomValues(new Uint8Array(8))), t: Date.now(), ...obj };
    ws.send(await seal(keys, msg));
    return msg.id;
  }

  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  /** What the laptop is doing, in words, for its tools. */
  const LABELS = {
    ar: {
      open_app: "يفتح برنامج باللابتوب", open_url: "يفتح موقع باللابتوب", open_path: "يفتح ملف باللابتوب",
      find_files: "يدور بملفاتك", list_folder: "يشوف المجلد", move_files: "ينقل ملفات", rename_file: "يغيّر اسم ملف",
      make_folder: "يسوي مجلد", delete_files: "يحذف ملفات", running_apps: "يشوف البرامج المفتوحة", close_app: "يسد برنامج",
      volume: "يعدّل الصوت", media: "يتحكم بالموسيقى", power: "يتحكم بتشغيل اللابتوب", look_at_screen: "يشوف شاشة اللابتوب",
      use_computer: "يشتغل على شاشة اللابتوب", run_code: "يشغّل الكود ويتأكد منه", make_pdf: "يكتب ملف PDF",
      today_brief: "يشوف يومك", calendar_events: "يشوف التقويم", gmail_search: "يدور بالإيميلات", remember: "يحفظ معلومة عنك",
    },
    en: {
      open_app: "Opening an app on the laptop", open_url: "Opening a site on the laptop", open_path: "Opening a file on the laptop",
      find_files: "Looking through your files", list_folder: "Looking in the folder", move_files: "Moving files",
      rename_file: "Renaming a file", make_folder: "Making a folder", delete_files: "Deleting files",
      running_apps: "Checking open apps", close_app: "Closing an app", volume: "Setting the volume", media: "Controlling media",
      power: "Power", look_at_screen: "Looking at the laptop's screen", use_computer: "Working on the laptop's screen",
      run_code: "Running and checking the code", make_pdf: "Writing a PDF", today_brief: "Checking your day",
      calendar_events: "Checking the calendar", gmail_search: "Searching your email", remember: "Remembering that",
    },
  };
  const label = (name, lang) => (LABELS[lang === "en" ? "en" : "ar"][name]) || (lang === "en" ? "Working on the laptop…" : "يشتغل باللابتوب…");

  /* Is this message something to do on the laptop? A laptop word with an action ("open This PC", "شغّل الكود عاللابتوب"),
     or saying where ("على اللابتوب", "بلابتوبي"). Plain questions about laptops (which one to buy) stay on the phone. */
  const PLACE = /(?:this\s*pc|my\s*(?:pc|laptop|computer)|on\s+(?:the|my)\s+(?:pc|laptop|computer)|(?:على|عال|بال|ب|لل|من)\s*(?:ال)?(?:لابتوب|لابتوبي|حاسب[ةه]|حاسبتي|كمبيوتر|كمبيوتري|حاسوب)|لابتوبي|حاسبتي|كمبيوتري)/i;
  const THING = /(?:\bpc\b|laptop|computer|desktop|windows|لابتوب|حاسب[ةه]|كمبيوتر|حاسوب|سطح\s*المكتب|ويندوز|الشاشة|شاشتي|مجلد|ملفاتي|this\s*pc)/i;
  const ACTION = /(?:^|\s)(?:افتح|فتح|افتحلي|شغّ?ل|شغلي|سدّ?|سكّ?ر|اغلق|طفّ?ي|ط[ف]يه|انسخ|انقل|احذف|امسح|رتّ?ب|نزّ?ل|حمّ?ل|اكتب|دوّ?ر|ابحث|اعرض|شوف|صوّ?ر|ارفع|خلّ?ي|سوّ?ي|حط|ابدأ|open|close|run|start|launch|shut\s*down|restart|delete|copy|move|show|find|type|install)/i;
  function wantsLaptop(text) {
    const t = String(text || "").slice(0, 600);
    if (!t.trim()) return false;
    return PLACE.test(t) || (THING.test(t) && ACTION.test(t));
  }

  return { derive, seal, open, start, stop, ready, send, on, label, isLaptopHere: () => laptop, wantsLaptop, b64url, unb64url };
})();
if (typeof window !== "undefined") window.Remote = Remote;
if (typeof module !== "undefined" && module.exports) module.exports = Remote;
