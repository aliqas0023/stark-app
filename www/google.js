"use strict";

/* Each person's own Google account, linked from the phone.
   Linking: the phone opens Stark's server (/google/start) in the system browser with a one-time challenge (PKCE);
   Google sends the person back to the app (app.stark.assistant://google?code=…), and the server swaps the code for
   tokens with the client secret it keeps. The refresh token stays on this phone only; the server keeps nothing.
   Then the phone talks to Google's own APIs directly.
   iPhone: Stark's iOS client at Google needs no secret, so the phone does the whole exchange with Google itself:
   Google's page opens in a sheet inside the app and sends the person back through the client's own app link. */
const Google = (() => {
  const CAL = "https://www.googleapis.com/calendar/v3";
  const TASKS = "https://tasks.googleapis.com/tasks/v1";
  const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
  const DRIVE = "https://www.googleapis.com/drive/v3";
  const KEY = "stark.google";
  const PENDING = "stark.google.pending";
  const MAX_TEXT = 6000;
  const USERINFO = "https://www.googleapis.com/oauth2/v3/userinfo";
  const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
  const TOKEN = "https://oauth2.googleapis.com/token";
  const REVOKE = "https://oauth2.googleapis.com/revoke";
  // Stark's iOS client (an iOS client ID is public by design; it has no secret)
  const IOS_CLIENT = "427610245078-6a9nr9qq815ao36kjojk6d60057ggb5n.apps.googleusercontent.com";
  const IOS_SCHEME = "com.googleusercontent.apps.427610245078-6a9nr9qq815ao36kjojk6d60057ggb5n";
  // What a new link asks for: the calendar and tasks. Google lets a verified app ask anyone for these for free; mail
  // and Drive reading would need a paid yearly security review, so new links don't ask for them.
  const SCOPES = [
    "email",
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/tasks",
  ];
  const MAIL = "https://www.googleapis.com/auth/gmail.readonly";
  const FILES = "https://www.googleapis.com/auth/drive.readonly";
  const OLD_SCOPES = SCOPES.concat([MAIL, FILES]);   // what links made before this version were given
  const NATIVE_LIFE = 50 * 60e3;   // Google's access tokens last an hour; ask again a little before
  const EXPORTS = {
    "application/vnd.google-apps.document": "text/plain",
    "application/vnd.google-apps.presentation": "text/plain",
    "application/vnd.google-apps.spreadsheet": "text/csv",
  };

  let deps = {
    server: () => "",                       // e.g. https://stark.example.workers.dev/v1
    device: () => "",
    fetch: (u, o) => fetch(u, o),
    store: {
      get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } },
      set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* full */ } },
      del: (k) => { try { localStorage.removeItem(k); } catch (_) { /* ignore */ } },
    },
    open: (url) => window.open(url, "_blank"),
    now: () => Date.now(),
    // Android: Google's own sign-in window from Google Play services (StarkGoogle plugin), when the phone has it
    native: () => {
      const cap = typeof window !== "undefined" && window.Capacitor;
      if (!cap || !cap.getPlatform || cap.getPlatform() !== "android" || !cap.isPluginAvailable("StarkGoogle")) return null;
      return cap.Plugins.StarkGoogle;
    },
    // iPhone: talk to Google directly with Stark's iOS client
    direct: () => {
      const cap = typeof window !== "undefined" && window.Capacitor;
      if (!cap || !cap.getPlatform || cap.getPlatform() !== "ios") return null;
      return { clientId: IOS_CLIENT, redirect: IOS_SCHEME + ":/oauth2redirect" };
    },
    // a form POST to Google's sign-in servers; in the app it goes through native HTTP (no browser CORS rules)
    post: async (url, form) => {
      const cap = typeof window !== "undefined" && window.Capacitor;
      const http = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.CapacitorHttp;
      const body = new URLSearchParams(form).toString();
      if (http) {
        const r = await http.request({ url, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, data: body });
        let data = r.data;
        if (typeof data === "string") { try { data = JSON.parse(data); } catch (_) { data = {}; } }
        return { status: r.status, data: data || {} };
      }
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
      let data = {};
      try { data = await r.json(); } catch (_) { /* empty */ }
      return { status: r.status, data };
    },
  };
  function setup(over) { deps = Object.assign({}, deps, over); }

  class GoogleError extends Error {
    constructor(kind, message) { super(message || kind); this.kind = kind; }   // not_linked | relink | network | api
  }

  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const random = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  async function challengeFor(verifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return b64url(new Uint8Array(digest));
  }

  const saved = () => deps.store.get(KEY);
  const linked = () => { const s = saved(); return !!(s && (s.refresh || s.mode === "native")); };
  /** The permissions this account gave Stark (an older link kept no list: it was given everything). */
  const held = (s) => (s && s.scope ? s.scope.split(/\s+/).filter(Boolean) : OLD_SCOPES);
  /** May Stark use this part of the person's Google account? (calendar, tasks, gmail, drive) */
  function can(kind) {
    if (!linked()) return false;
    const has = held(saved());
    if (kind === "gmail") return has.includes(MAIL);
    if (kind === "drive") return has.includes(FILES);
    if (kind === "calendar") return has.some((x) => /\/auth\/calendar/.test(x));
    if (kind === "tasks") return has.some((x) => /\/auth\/tasks/.test(x));
    return false;
  }

  async function nativeReady() {
    const p = deps.native();
    if (!p) return null;
    try { return (await p.available()).available ? p : null; } catch (_) { return null; }
  }
  const codeOf = (e) => String((e && (e.code || e.message)) || e);

  async function whoAmI(token) {
    const r = await deps.fetch(USERINFO, { headers: { Authorization: "Bearer " + token } });
    return r.ok ? ((await r.json()).email || "") : "";
  }
  const email = () => (saved() && saved().email) || "";

  function serverRoot() { return deps.server().replace(/\/v1\/?$/, ""); }
  function headers() { return { "Content-Type": "application/json", "X-Stark-Device": deps.device() }; }

  /** Android with Google Play services: Google's window inside the app ({done: true, email}).
      Otherwise Google's page opens in a sheet and the answer comes back later through finish() ({done: false}). */
  async function link() {
    const p = await nativeReady();
    if (p) {
      let r;
      try { r = await p.authorize({ scopes: SCOPES, interactive: true }); } catch (e) {
        throw new GoogleError(/denied|cancel/i.test(codeOf(e)) ? "denied" : "api", codeOf(e));
      }
      let email = "";
      try { email = await whoAmI(r.accessToken); } catch (_) { /* the account still works without its name */ }
      deps.store.set(KEY, { mode: "native", access: r.accessToken, exp: deps.now() + NATIVE_LIFE, email, scope: SCOPES.join(" ") });
      return { done: true, email };
    }
    const state = random(24), verifier = random(48);
    const d = deps.direct();
    if (d) {
      deps.store.set(PENDING, { state, verifier, at: deps.now(), mode: "direct" });
      const url = AUTH + "?" + new URLSearchParams({ client_id: d.clientId, redirect_uri: d.redirect, response_type: "code",
        scope: SCOPES.join(" "), state, code_challenge: await challengeFor(verifier), code_challenge_method: "S256",
        access_type: "offline", prompt: "consent", include_granted_scopes: "true" });
      await deps.open(url);
      return { done: false, url };
    }
    deps.store.set(PENDING, { state, verifier, at: deps.now() });
    const url = serverRoot() + "/google/start?" + new URLSearchParams({ state, challenge: await challengeFor(verifier) });
    await deps.open(url);
    return { done: false, url };
  }

  /** Called with the app link Google sent the person back with. Returns the email that was linked. */
  async function finish(appUrl) {
    const q = new URL(appUrl.replace(/^[a-z0-9.+-]+:\/{0,2}/i, "https://app/")).searchParams;
    const pending = deps.store.get(PENDING);
    deps.store.del(PENDING);
    if (!pending || pending.state !== q.get("state") || deps.now() - pending.at > 15 * 60e3) {
      throw new GoogleError("api", "stale");
    }
    if (q.get("error") || !q.get("code")) throw new GoogleError("denied", q.get("error") || "no_code");
    if (pending.mode === "direct") return finishDirect(q.get("code"), pending.verifier);
    let r;
    try {
      r = await deps.fetch(deps.server() + "/google/token", { method: "POST", headers: headers(),
        body: JSON.stringify({ code: q.get("code"), verifier: pending.verifier }) });
    } catch (_) { throw new GoogleError("network"); }
    if (!r.ok) throw new GoogleError("api", "token " + r.status);
    const d = await r.json();
    if (!d.refresh_token) throw new GoogleError("api", "no refresh token");
    deps.store.set(KEY, { refresh: d.refresh_token, access: d.access_token, exp: deps.now() + (d.expires_in || 3000) * 1000,
      email: d.email || "", scope: d.scope || "" });
    return d.email || "";
  }

  async function postGoogle(url, form) {
    try { return await deps.post(url, form); } catch (_) { throw new GoogleError("network"); }
  }

  async function finishDirect(code, verifier) {
    const d = deps.direct();
    if (!d) throw new GoogleError("api", "not on iPhone");
    const r = await postGoogle(TOKEN, { client_id: d.clientId, code, code_verifier: verifier,
      grant_type: "authorization_code", redirect_uri: d.redirect });
    if (r.status !== 200 || !r.data.refresh_token) throw new GoogleError("api", "token " + r.status + " " + (r.data.error || ""));
    let email = "";
    try { email = await whoAmI(r.data.access_token); } catch (_) { /* the account still works without its name */ }
    deps.store.set(KEY, { mode: "direct", refresh: r.data.refresh_token, access: r.data.access_token,
      exp: deps.now() + (r.data.expires_in || 3000) * 1000, email, scope: r.data.scope || "" });
    return email;
  }

  async function unlink() {
    const s = saved();
    deps.store.del(KEY);
    const token = s && (s.refresh || (s.mode === "native" && s.access));
    if (token && s.mode === "direct") { await postGoogle(REVOKE, { token }).catch(() => null); return; }
    if (token) {
      await deps.fetch(deps.server() + "/google/revoke", { method: "POST", headers: headers(),
        body: JSON.stringify({ token }) }).catch(() => null);
    }
  }

  async function accessToken() {
    const s = saved();
    if (!s || !(s.refresh || s.mode === "native")) throw new GoogleError("not_linked");
    if (s.access && s.exp - 60e3 > deps.now()) return s.access;
    if (s.mode === "native") {
      const p = await nativeReady();
      if (!p) throw new GoogleError("relink");
      let r;
      try { r = await p.authorize({ scopes: held(s), interactive: false }); } catch (e) {
        throw new GoogleError(/needs_consent|denied/i.test(codeOf(e)) ? "relink" : "network", codeOf(e));
      }
      deps.store.set(KEY, { ...s, access: r.accessToken, exp: deps.now() + NATIVE_LIFE });
      return r.accessToken;
    }
    if (s.mode === "direct") {
      const d = deps.direct();
      if (!d) throw new GoogleError("relink");
      const r = await postGoogle(TOKEN, { client_id: d.clientId, grant_type: "refresh_token", refresh_token: s.refresh });
      if (r.status === 400 || r.status === 401) { deps.store.del(KEY); throw new GoogleError("relink"); }
      if (r.status !== 200 || !r.data.access_token) throw new GoogleError("network");
      deps.store.set(KEY, { ...s, access: r.data.access_token, exp: deps.now() + (r.data.expires_in || 3000) * 1000 });
      return r.data.access_token;
    }
    let r;
    try {
      r = await deps.fetch(deps.server() + "/google/refresh", { method: "POST", headers: headers(),
        body: JSON.stringify({ refresh_token: s.refresh }) });
    } catch (_) { throw new GoogleError("network"); }
    if (r.status === 401) { deps.store.del(KEY); throw new GoogleError("relink"); }
    if (!r.ok) throw new GoogleError("network");
    const d = await r.json();
    deps.store.set(KEY, { ...s, access: d.access_token, exp: deps.now() + (d.expires_in || 3000) * 1000 });
    return d.access_token;
  }

  async function call(method, url, { params, body, raw } = {}) {
    const token = await accessToken();
    const u = new URL(url);
    if (params) for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) v.forEach((x) => u.searchParams.append(k, x)); else if (v !== undefined) u.searchParams.set(k, v);
    }
    let r;
    try {
      r = await deps.fetch(u.toString(), { method, headers: { Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch (_) { throw new GoogleError("network"); }
    if (r.status === 401) { const s = saved(); if (s) deps.store.set(KEY, { ...s, access: "", exp: 0 }); throw new GoogleError("relink"); }
    if (!r.ok) {
      let message = "";
      try { message = ((await r.json()).error || {}).message || ""; } catch (_) { /* not json */ }
      throw new GoogleError("api", `Google ${r.status}: ${message.slice(0, 200)}`);
    }
    return raw ? r.text() : r.json();
  }

  /* --- Calendar ------------------------------------------------------------------------- */
  async function events(from, to, limit = 25) {
    const cals = ((await call("GET", `${CAL}/users/me/calendarList`, { params: { minAccessRole: "reader" } })).items || [])
      .filter((c) => c.selected || c.primary);
    const out = [];
    for (const c of cals.slice(0, 8)) {
      const data = await call("GET", `${CAL}/calendars/${encodeURIComponent(c.id)}/events`, { params: {
        timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: limit } });
      for (const ev of data.items || []) {
        if (ev.status === "cancelled") continue;
        const s = ev.start || {}, e = ev.end || {};
        out.push({ title: ev.summary || "(no title)", start: s.dateTime || s.date, end: e.dateTime || e.date,
          all_day: !!s.date, location: ev.location || "", calendar: c.summaryOverride || c.summary || "", link: ev.htmlLink || "" });
      }
    }
    out.sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1));
    return out.slice(0, limit);
  }

  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function addDays(dateStr, n) {
    const d = new Date(dateStr + "T12:00:00");
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  /** "2026-12-20T15:00" (phone's local time) -> RFC 3339 with the phone's offset. */
  function withZone(local) {
    if (/[zZ]|[+-]\d\d:\d\d$/.test(local)) return local;
    const d = new Date(local);
    if (isNaN(d)) throw new GoogleError("api", "bad date: " + local);
    const off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-";
    return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  }

  async function addEvent({ title, start, end, all_day: allDay, location, description }) {
    let body;
    if (allDay) {
      const first = String(start).slice(0, 10), last = end ? String(end).slice(0, 10) : first;
      body = { start: { date: first }, end: { date: addDays(last, 1) } };
    } else {
      const begin = withZone(start);
      const finish = end ? withZone(end) : withZone(new Date(new Date(begin).getTime() + 3600e3).toISOString());
      body = { start: { dateTime: begin }, end: { dateTime: finish } };
    }
    body = { summary: title, ...body };
    if (location) body.location = location;
    if (description) body.description = description;
    const made = await call("POST", `${CAL}/calendars/primary/events`, { body });
    return { title: made.summary || title, start: body.start, link: made.htmlLink || "" };
  }

  /* --- Tasks ---------------------------------------------------------------------------- */
  async function tasks(limit = 30) {
    const lists = ((await call("GET", `${TASKS}/users/@me/lists`, { params: { maxResults: 10 } })).items || []).slice(0, 5);
    const out = [];
    for (const l of lists) {
      const data = await call("GET", `${TASKS}/lists/${encodeURIComponent(l.id)}/tasks`,
        { params: { showCompleted: "false", showHidden: "false", maxResults: 100 } });
      for (const t of data.items || []) {
        if (t.status === "completed" || !t.title) continue;
        out.push({ title: t.title, due: (t.due || "").slice(0, 10) || null, notes: t.notes || "", list: l.title || "" });
      }
    }
    out.sort((a, b) => (a.due === b.due ? 0 : a.due === null ? 1 : b.due === null ? -1 : a.due.localeCompare(b.due)));
    return out.slice(0, limit);
  }

  async function addTask({ title, due, notes }) {
    const body = { title, notes: notes || "" };
    if (due) body.due = String(due).slice(0, 10) + "T00:00:00.000Z";
    const made = await call("POST", `${TASKS}/lists/@default/tasks`, { body });
    return { title: made.title || title, due: due || null };
  }

  /* --- Gmail ---------------------------------------------------------------------------- */
  const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
  const unescapeHtml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] !== undefined ? NAMED[e.toLowerCase()] : m;
  });

  async function mailSearch(query, limit = 8) {
    const ids = (await call("GET", `${GMAIL}/messages`, { params: { q: query, maxResults: limit } })).messages || [];
    const out = [];
    for (const m of ids.slice(0, limit)) {
      const msg = await call("GET", `${GMAIL}/messages/${m.id}`, { params: { format: "metadata", metadataHeaders: ["From", "Subject", "Date"] } });
      const h = {};
      ((msg.payload || {}).headers || []).forEach((x) => { h[x.name.toLowerCase()] = x.value; });
      out.push({ id: msg.id, from: h.from || "", subject: h.subject || "", date: h.date || "",
        snippet: unescapeHtml(msg.snippet || ""), unread: (msg.labelIds || []).includes("UNREAD") });
    }
    return out;
  }

  function decode(data) {
    const bin = atob(data.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (data.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }
  function* parts(p) { yield p; for (const c of p.parts || []) yield* parts(c); }
  function plain(markup) {
    return unescapeHtml(String(markup).replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>|<\/tr>/gi, "\n").replace(/<[^>]+>/g, ""))
      .replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
  }

  async function mailRead(id) {
    const msg = await call("GET", `${GMAIL}/messages/${encodeURIComponent(id)}`, { params: { format: "full" } });
    const payload = msg.payload || {};
    const h = {};
    (payload.headers || []).forEach((x) => { h[x.name.toLowerCase()] = x.value; });
    let text = null, html = null;
    for (const p of parts(payload)) {
      const data = (p.body || {}).data;
      if (!data) continue;
      if (p.mimeType === "text/plain" && text === null) text = decode(data);
      else if (p.mimeType === "text/html" && html === null) html = decode(data);
    }
    const body = (text !== null ? text : plain(html || "")).trim();
    return { id, from: h.from || "", subject: h.subject || "", date: h.date || "", body: body.slice(0, MAX_TEXT) };
  }

  /* --- Drive ---------------------------------------------------------------------------- */
  async function driveSearch(query, limit = 10) {
    const q = String(query).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const data = await call("GET", `${DRIVE}/files`, { params: {
      q: `(name contains '${q}' or fullText contains '${q}') and trashed = false`, pageSize: limit,
      fields: "files(id,name,mimeType,modifiedTime,webViewLink)" } });
    return (data.files || []).map((f) => ({ id: f.id, name: f.name || "", type: f.mimeType || "",
      modified: (f.modifiedTime || "").slice(0, 10), link: f.webViewLink || "" }));
  }

  async function driveRead(id) {
    const meta = await call("GET", `${DRIVE}/files/${encodeURIComponent(id)}`, { params: { fields: "id,name,mimeType,webViewLink" } });
    const mime = meta.mimeType || "";
    let text = null;
    if (EXPORTS[mime]) text = await call("GET", `${DRIVE}/files/${encodeURIComponent(id)}/export`, { params: { mimeType: EXPORTS[mime] }, raw: true });
    else if (mime.startsWith("text/") || mime === "application/json") text = await call("GET", `${DRIVE}/files/${encodeURIComponent(id)}`, { params: { alt: "media" }, raw: true });
    return { name: meta.name || "", link: meta.webViewLink || "", text: text === null ? null : String(text).slice(0, MAX_TEXT),
      note: text === null ? "This kind of file cannot be read as text here." : undefined };
  }

  const isLinkBack = (u) => typeof u === "string" && (u.startsWith("app.stark.assistant://google") || u.startsWith(IOS_SCHEME + ":"));

  return { setup, link, finish, unlink, isLinkBack, linked, can, email, accessToken, events, addEvent, tasks, addTask, mailSearch, mailRead,
    driveSearch, driveRead, withZone, GoogleError, _challengeFor: challengeFor };
})();
if (typeof window !== "undefined") window.Google = Google;
if (typeof module !== "undefined" && module.exports) module.exports = Google;
