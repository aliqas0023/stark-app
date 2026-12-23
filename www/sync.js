/* The same chats on this phone and on Stark on the laptop, through the sealed line (the relay can't read them).
   When the laptop is reachable the phone says what it has and what it deleted; the laptop sends what the phone lacks
   and asks for what it lacks. After that each change goes over as it happens. The newer copy of a chat wins, but a
   copy that only lacks the last messages of the other never replaces it. Pictures stay where they were taken. */
(function (root) {
  const MAX_TEXT = 40000;        // characters of one message that travel
  const MAX_WIRE = 600000;       // characters of one chat (the relay takes up to 1 MB a message, sealed)
  const KEEP_GONE = 90 * 86400e3;
  const SID = /^[A-Za-z0-9_-]{4,64}$/;
  const DOC_KEYS = ["title", "markdown", "accent", "paper", "text"];

  let host = null;              // the app: chats(), replace(list), save(), busy(id), changed(id)
  let remote = null;
  const sent = new Map();       // sid -> the change time already sent
  let pushTimer = 0;

  const store = {
    get(k, d) { try { const v = JSON.parse(root.localStorage.getItem("stark." + k)); return v == null ? d : v; } catch (_) { return d; } },
    set(k, v) { try { root.localStorage.setItem("stark." + k, JSON.stringify(v)); } catch (_) {} },
  };

  function gone() {
    const all = store.get("gone", {});
    const oldest = Date.now() - KEEP_GONE;
    const out = {};
    for (const [sid, at] of Object.entries(all || {})) if (typeof at === "number" && at >= oldest) out[sid] = at;
    return out;
  }
  const markGone = (sid, at) => { const g = gone(); g[sid] = Math.max(at, g[sid] || 0); store.set("gone", g); };

  const docsOf = (m) => (Array.isArray(m.docs) ? m.docs : []).filter((d) => d && typeof d === "object").slice(0, 4)
    .map((d) => { const o = {}; DOC_KEYS.forEach((k) => { if (d[k]) o[k] = String(d[k]).slice(0, 60000); }); return o; });

  function wire(c) {
    const out = {
      sid: c.id, title: String(c.title || "").slice(0, 80), created: c.created || c.updated || 0, updated: c.updated || 0,
      messages: (c.messages || []).filter((m) => m.role === "user" || m.role === "assistant").map((m) => {
        const o = { role: m.role, content: String(m.content || "").slice(0, MAX_TEXT) };
        if (m.images || m.hadImage) o.hadImage = true;
        if (m.via) o.via = String(m.via).slice(0, 40);
        const d = docsOf(m);
        if (d.length) o.docs = d;
        return o;
      }),
    };
    while (JSON.stringify(out).length > MAX_WIRE && out.messages.length > 2) { out.messages = out.messages.slice(2); out.cut = true; }
    return out;
  }

  const same = (a, b) => a.role === b.role && (a.content || "") === (b.content || "");
  const startsWith = (long, short) => short.length <= long.length && short.every((m, i) => same(m, long[i]));
  function joined(local, newest) {
    for (let k = Math.min(local.length, newest.length); k > 0; k--) {
      if (local.slice(-k).every((m, i) => same(m, newest[i]))) return local.concat(newest.slice(k));
    }
    return local.concat(newest);
  }

  function messagesIn(list) {
    return (Array.isArray(list) ? list : []).filter((m) => m && (m.role === "user" || m.role === "assistant")).map((m) => {
      const o = { role: m.role, content: String(m.content || "").slice(0, MAX_TEXT) };
      if (m.hadImage) o.hadImage = true;
      if (m.role === "assistant") o.via = String(m.via || "laptop").slice(0, 40);
      const d = docsOf(m);
      if (d.length) o.docs = d;
      return o;
    });
  }

  /** A chat from the laptop: kept if it is new here or newer. True when something changed. */
  function take(w) {
    if (!w || typeof w !== "object" || !SID.test(String(w.sid || ""))) return false;
    const sid = String(w.sid), updated = Number(w.updated) || 0;
    if (host.busy(sid)) return false;   // being answered here now: the next round brings it
    const chats = host.chats();
    const here = chats.find((c) => c.id === sid);
    let messages = messagesIn(w.messages);
    if (!here) {
      if ((gone()[sid] || -1) >= updated) return false;   // deleted here after it last changed there
      const chat = { id: sid, title: String(w.title || "").slice(0, 80) || "…", created: Number(w.created) || updated,
        updated, messages };
      host.replace([chat].concat(chats).sort((a, b) => (b.updated || 0) - (a.updated || 0)));
    } else {
      if (updated <= (here.updated || 0)) return false;
      const local = here.messages || [];
      if (w.cut) messages = joined(local, messages);
      else if (startsWith(local, messages) && messages.length < local.length) messages = local;
      // what only this phone has for a message (a picture shown, a file's card) stays with it
      messages = messages.map((m, i) => (local[i] && same(local[i], m) ? Object.assign({}, local[i], m.docs ? { docs: m.docs } : {}) : m));
      here.title = String(w.title || here.title || "").slice(0, 80);
      here.messages = messages;
      here.updated = updated;
      host.replace(chats.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)));
    }
    sent.set(sid, updated);   // came from the laptop: nothing to send back
    host.save();
    host.changed(sid);
    return true;
  }

  function forget(sid, at) {
    markGone(sid, at);
    const chats = host.chats();
    const here = chats.find((c) => c.id === sid);
    if (!here || (here.updated || 0) > at || host.busy(sid)) return false;
    host.replace(chats.filter((c) => c.id !== sid));
    host.save();
    host.changed(sid, true);
    return true;
  }

  const send = (m) => remote.send(m).catch(() => {});

  /** Everything this phone has, so the laptop can answer with what is missing on each side. */
  function full() {
    if (!remote || !remote.isLaptopHere()) return;
    const chats = host.chats();
    send({ type: "sync", have: chats.map((c) => ({ sid: c.id, updated: c.updated || 0 })), gone: gone(),
      links: chats.filter((c) => c.laptopChat).map((c) => ({ sid: c.id, laptop: c.laptopChat })) });
  }

  /** After chats changed here: the ones not sent yet go to the laptop (a burst of changes goes once). */
  function changed() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      if (!remote || !remote.isLaptopHere()) return;
      for (const c of host.chats()) {
        if ((sent.get(c.id) || 0) >= (c.updated || 0) || host.busy(c.id)) continue;
        sent.set(c.id, c.updated || 0);
        send({ type: "sync-put", chat: wire(c) });
      }
    }, 1500);
  }

  function deleted(chat) {
    const at = Date.now();
    markGone(chat.id, at);
    if (remote && remote.isLaptopHere()) send({ type: "sync-gone", gone: { [chat.id]: at } });
  }

  function onEvent(ev) {
    if (!ev || !host) return;
    if (ev.type === "status") { if (ev.laptop) setTimeout(full, 400); return; }
    if (ev.type === "sync-want") {
      for (const [sid, at] of Object.entries(ev.gone || {})) if (SID.test(sid) && typeof at === "number") forget(sid, at);
      const want = new Set(Array.isArray(ev.sids) ? ev.sids : []);
      for (const c of host.chats()) {
        if (!want.has(c.id) || host.busy(c.id)) continue;
        sent.set(c.id, c.updated || 0);
        send({ type: "sync-put", chat: wire(c) });
      }
    } else if (ev.type === "sync-chat") take(ev.chat);
    else if (ev.type === "sync-gone") {
      for (const [sid, at] of Object.entries(ev.gone || {})) if (SID.test(sid) && typeof at === "number") forget(sid, at);
    }
  }

  /** host: chats(), replace(list), save(), busy(id), changed(id, removed). */
  function init(appHost, remoteApi) {
    host = appHost;
    remote = remoteApi;
    remote.on(onEvent);
    if (remote.isLaptopHere()) full();
  }

  const api = { init, full, changed, deleted, take, forget, wire, gone, _sent: sent };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Sync = api;
})(typeof window !== "undefined" ? window : globalThis);
