/* Stark on the phone: the brain. Talks straight to Groq and Gemini (both allow calls from a web page),
   falling through models when one is busy or out of free allowance. Works in the page and in Node tests. */
(function (root) {
  "use strict";

  const GROQ_URL = "https://api.groq.com/openai/v1";
  // Stark's own server: holds the Groq key so anyone can use the app without one. It stores nothing.
  const SERVER_URL = "https://stark.stark-ali.workers.dev/v1";
  const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
  const GROQ_MODELS = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"];
  const GEMINI_MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
  const MAX_CHARS = 12000;

  const DEFAULTS = {
    name: "Stark",
    personality: "أنت Stark، مساعد ذكي وجاد. أسلوبك عقلاني ودقيق ومنظم: تفكر بالسؤال قبل ما تجاوب، تشرح بوضوح وبخطوات، وتعطي حلول عملية وكود نظيف ومشروح. ما تستخدم نكت ولا مزاح ولا إيموجي. إذا ما متأكد من شي، تكول بصراحة.",
    groqKey: "",
    geminiKey: "",
    voiceAr: "abdullah",
    voiceEn: "daniel",
  };

  const LANGUAGE_RULES =
    "Language rules (always follow them):\n" +
    "- If the user writes in Iraqi or any other Arabic dialect, reply in Iraqi Arabic dialect.\n" +
    "- If the user writes in Modern Standard Arabic (fusha), reply in Modern Standard Arabic.\n" +
    "- If the user writes in English, reply in English.\n" +
    "- Follow the language of the user's latest message.";

  const PHONE_RULES =
    "The user is talking to you from the Stark app on their phone. Keep answers well organised and easy to read " +
    "on a phone screen. When you write code, write complete working code in fenced code blocks with the language " +
    "name; the app has a Copy button under each block.";

  const pad = (n) => String(n).padStart(2, "0");
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function systemPrompt(settings, now) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    const d = now || new Date();
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? "+" : "-";
    const zone = `UTC${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return (
      `Your name is ${s.name}.\n${s.personality}\n${LANGUAGE_RULES}\n${PHONE_RULES}\n` +
      `Today's date is ${date} (${DAYS[d.getDay()]}); the time is ${pad(d.getHours())}:${pad(d.getMinutes())}, ${zone}.`
    );
  }

  function size(m) {
    if (typeof m.content === "string") return m.content.length;
    return (m.content || []).reduce((n, p) => n + (p.type === "text" ? p.text.length : 1500), 0);
  }

  /** Keeps the system message and as many recent messages as fit. */
  function trim(messages, maxChars = MAX_CHARS) {
    if (!messages.length) return [];
    const head = messages[0].role === "system" ? [messages[0]] : [];
    const rest = messages.slice(head.length);
    if (!rest.length) return head;
    const kept = [rest[rest.length - 1]];
    let total = head.reduce((n, m) => n + size(m), 0) + size(rest[rest.length - 1]);
    for (let i = rest.length - 2; i >= 0; i--) {
      total += size(rest[i]);
      if (total > maxChars) break;
      kept.unshift(rest[i]);
    }
    return head.concat(kept);
  }

  /** Chat history (stored form) -> API messages. Images ride only on the latest user message. */
  function toApi(settings, history, now) {
    const out = [{ role: "system", content: systemPrompt(settings, now) }];
    history.forEach((m, i) => {
      const last = i === history.length - 1;
      if (m.role === "user" && last && m.images && m.images.length) {
        out.push({ role: "user", content: [{ type: "text", text: m.content || "شوف الصورة" }].concat(
          m.images.map((b64) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } }))) });
      } else if (m.content) {
        out.push({ role: m.role, content: m.content });
      }
    });
    return trim(out);
  }

  /** How to reach Groq: with the person's own key, or through Stark's server with the phone's random id. */
  function groqAccess(settings) {
    const key = (settings.groqKey || "").trim();
    if (key) return { url: GROQ_URL, headers: { Authorization: "Bearer " + key } };
    if (SERVER_URL && settings.deviceId) return { url: SERVER_URL, headers: { "X-Stark-Device": settings.deviceId } };
    return null;
  }

  const hasBrain = (settings) => !!(groqAccess(settings) || (settings.geminiKey || "").trim());

  /** Which brains to try, in order. */
  function plan(settings, hasImages) {
    const groq = groqAccess(settings) ? GROQ_MODELS.map((m) => ({ provider: "groq", model: m })) : [];
    const gemini = (settings.geminiKey || "").trim() ? GEMINI_MODELS.map((m) => ({ provider: "gemini", model: m })) : [];
    if (hasImages) return gemini.concat(groq.filter((g) => g.model.startsWith("qwen/")));
    return groq.concat(gemini);
  }

  function kindFor(status, text) {
    const t = (text || "").toLowerCase();
    if (status === 401 || status === 403 || t.includes("api key")) return "key";
    if (status === 429) return "rate";
    if (status === 413) return "large";
    if (status === 400 && (t.includes("reasoning") || t.includes("thinking"))) return "thinking";
    if (status === 404 || status === 400) return "model";
    if (status >= 500) return "busy";
    return "other";
  }

  /** Reads an OpenAI-style server-sent stream. Yields {text} pieces and finally {finish}. */
  async function* readStream(resp) {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finish = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let json;
        try { json = JSON.parse(data); } catch (_) { continue; }
        const choice = (json.choices || [])[0] || {};
        const piece = (choice.delta || {}).content;
        if (piece) yield { text: piece };
        if (choice.finish_reason) finish = choice.finish_reason;
      }
    }
    yield { finish };
  }

  // The app's own messages, in the language the person chose for the app (i18n.js).
  const words = root.I18n || (typeof require === "function" ? require("./i18n.js") : null);
  const t = (key, vars) => (words ? words.t(key, vars) : key);
  const NOTICES = {
    get key() { return t("nKey"); },
    get net() { return t("nNet"); },
    get nokey() { return t("nNoKey"); },
    get all() { return t("nAll"); },
  };

  /**
   * One answer. Yields {type:"source"}, {type:"text"}, {type:"reset"} (drop what was shown), {type:"truncated"},
   * and ends with {type:"done"} or {type:"error", message}.
   */
  async function* answer({ settings, messages, hasImages = false, fetchFn, signal }) {
    const go = fetchFn || ((u, o) => fetch(u, o));
    const tries = plan(settings, hasImages);
    if (!tries.length) { yield { type: "error", message: NOTICES.nokey }; return; }
    const badProvider = new Set();
    const noThinking = new Set();
    let limited = null;
    for (const t of tries) {
      if (badProvider.has(t.provider)) continue;
      const gemini = t.provider === "gemini";
      for (let attempt = 0; attempt < 2; attempt++) {
        const body = { model: t.model, messages, stream: true };
        if (!gemini && t.model.startsWith("qwen/")) body.reasoning_effort = "none";
        if (!gemini && t.model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";
        if (gemini && !noThinking.has(t.model)) body.reasoning_effort = "low";
        let resp;
        try {
          const access = gemini
            ? { url: GEMINI_URL, headers: { Authorization: "Bearer " + settings.geminiKey.trim() } }
            : groqAccess(settings);
          resp = await go(access.url + "/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...access.headers },
            body: JSON.stringify(body),
            signal,
          });
        } catch (e) {
          if (signal && signal.aborted) throw e;
          yield { type: "error", message: NOTICES.net };
          return;
        }
        if (!resp.ok) {
          const text = await resp.text().catch(() => "");
          const limit = dailyLimit(resp.status, text);
          if (limit) { limited = limit; badProvider.add(t.provider); break; }   // the server is done for today
          const kind = kindFor(resp.status, text);
          if (kind === "thinking" && !noThinking.has(t.model)) { noThinking.add(t.model); continue; }
          if (kind === "key") badProvider.add(t.provider);
          break; // next model
        }
        yield { type: "source", provider: t.provider, model: t.model };
        const left = resp.headers && resp.headers.get("X-Stark-Left");
        if (left !== null && left !== undefined && left !== "") {
          yield { type: "left", left: Number(left), plan: resp.headers.get("X-Stark-Plan") || "free" };
        }
        let got = false;
        try {
          for await (const ev of readStream(resp)) {
            if (ev.text) { got = true; yield { type: "text", text: ev.text }; }
            if (ev.finish === "length") yield { type: "truncated" };
          }
        } catch (e) {
          if (signal && signal.aborted) throw e;
          if (got) yield { type: "reset" };
          break;
        }
        yield { type: "done", provider: t.provider, model: t.model };
        return;
      }
    }
    if (limited) {
      const message = limited.plan === "pro" ? t("nLimitPro", { n: limited.limit })
        : t("nLimitFree", { n: limited.limit, pro: limited.pro || 200 });
      yield { type: "error", message, limit: true, plan: limited.plan };
      return;
    }
    yield { type: "error", message: badProvider.size && badProvider.size === new Set(tries.map((t) => t.provider)).size
      ? NOTICES.key : NOTICES.all };
  }

  /** Stark's server says this phone has used its messages for today (not the same as Groq being busy). */
  function dailyLimit(status, text) {
    if (status !== 429) return null;
    try {
      const e = (JSON.parse(text) || {}).error || {};
      return e.code === "daily_limit" ? { plan: e.plan === "pro" ? "pro" : "free", limit: Number(e.limit) || 40 } : null;
    } catch (_) { return null; }
  }

  /* --- the phone's plan on Stark's server: free or subscribed --------------------------------- */

  const device = (settings) => ({ "X-Stark-Device": settings.deviceId });
  const CODE_REASONS = { unknown: "codeUnknown", expired: "codeExpired", used: "codeUsed", bad_code: "codeBad" };

  async function getPlan(settings, fetchFn) {
    if (!SERVER_URL || !settings.deviceId) return null;
    const go = fetchFn || ((u, o) => fetch(u, o));
    try {
      const r = await go(SERVER_URL + "/plan", { headers: device(settings) });
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }

  async function redeem(settings, code, fetchFn) {
    const go = fetchFn || ((u, o) => fetch(u, o));
    let r;
    try {
      r = await go(SERVER_URL + "/redeem", { method: "POST", headers: { "Content-Type": "application/json", ...device(settings) },
        body: JSON.stringify({ code: String(code || "").trim() }) });
    } catch (_) { return { ok: false, message: NOTICES.net }; }
    const data = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, plan: data };
    const reason = ((data && data.error) || {}).code;
    return { ok: false, message: t(CODE_REASONS[reason] || "tryAgain") };
  }

  /** Only for the owner's phone: the owner key goes to this one address and nowhere else. */
  async function makeCodes(ownerKey, count, fetchFn, days = 30) {
    const go = fetchFn || ((u, o) => fetch(u, o));
    let r;
    try {
      r = await go(SERVER_URL + "/owner/codes", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + ownerKey },
        body: JSON.stringify({ count, days }) });
    } catch (_) { return { ok: false, message: NOTICES.net }; }
    if (r.status === 401) return { ok: false, message: t("ownerNotOwner") };
    if (!r.ok) return { ok: false, message: t(r.status === 503 ? "ownerNotReady" : "tryAgain") };
    const data = await r.json().catch(() => ({}));
    return { ok: true, codes: data.codes || [] };
  }

  /* --- speech: what to read aloud ---------------------------------------------------------- */
  const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f\u{2B00}-\u{2BFF}]+/gu;

  function speechChunks(text, limit = 200) {
    const lang0 = ARABIC.test(text) ? "ar" : "en";
    const note = lang0 === "ar" ? " الكود موجود بالشاشة. " : " The code is on the screen. ";
    let t = text
      .replace(/```[\s\S]*?(```|$)/g, note)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/`/g, "")
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
      .replace(/[*_~|#]+/g, "")
      .replace(EMOJI, "");
    const chunks = [];
    for (let sentence of t.split(/(?<=[.!?؟؛\n])\s+|\n+/)) {
      sentence = sentence.replace(/\s+/g, " ").trim().replace(/^[\s\-:،,]+|[\s\-:،,]+$/g, "");
      if (!/[\p{L}\p{N}]/u.test(sentence)) continue;
      const lang = ARABIC.test(sentence) ? "ar" : "en";
      const pieces = [];
      let current = "";
      for (let word of sentence.split(" ")) {
        while (word.length > limit) {
          if (current) { pieces.push(current); current = ""; }
          pieces.push(word.slice(0, limit));
          word = word.slice(limit);
        }
        const candidate = (current + " " + word).trim();
        if (candidate.length > limit) { pieces.push(current); current = word; } else current = candidate;
      }
      if (current) pieces.push(current);
      for (const piece of pieces) {
        const last = chunks[chunks.length - 1];
        if (last && last.lang === lang && last.text.length + 1 + piece.length <= limit) last.text += " " + piece;
        else chunks.push({ text: piece, lang });
      }
    }
    return chunks;
  }

  /* --- linking with the laptop: settings travel in a QR code ------------------------------- */
  function encodeLink(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /** "…#stark=<data>" (or just the data) -> settings to keep, or null when it is not a Stark code. */
  function decodeLink(text) {
    const m = String(text || "").match(/(?:#|^)stark=([A-Za-z0-9_-]+)/);
    if (!m) return null;
    try {
      const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
      const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      if (!data || data.v !== 1) return null;
      const out = {};
      if (typeof data.groq === "string") out.groqKey = data.groq;
      if (typeof data.gemini === "string") out.geminiKey = data.gemini;
      if (typeof data.name === "string" && data.name.trim()) out.name = data.name.trim().slice(0, 40);
      if (typeof data.voice_ar === "string") out.voiceAr = data.voice_ar;
      if (typeof data.voice_en === "string") out.voiceEn = data.voice_en;
      return Object.keys(out).length ? out : null;
    } catch (_) {
      return null;
    }
  }

  const Brain = { DEFAULTS, GROQ_URL, SERVER_URL, GEMINI_URL, GROQ_MODELS, GEMINI_MODELS, systemPrompt, trim, toApi, plan,
    groqAccess, hasBrain,
    kindFor, readStream, answer, speechChunks, encodeLink, decodeLink, NOTICES, getPlan, redeem, makeCodes };
  root.Brain = Brain;
  if (typeof module !== "undefined" && module.exports) module.exports = Brain;
})(typeof window !== "undefined" ? window : globalThis);
