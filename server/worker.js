// Stark's small server (Cloudflare Worker).
// It lets anyone who installs the app talk to Groq without a key of their own, while the key stays hidden here.
// Privacy: it passes requests through and never keeps what anyone says: no logs, no chats, no accounts.
// Each phone sends a random id it made itself (not tied to a person). For that id the server keeps only
// how many messages it used today and, for subscribers, the day the subscription ends.
// Free: 40 messages a day. A subscription code opens 200 a day for 30 days.

import { IMG_ID, parseBingFeed } from "./search.js";
import { Insta, back as instaBack, connect as instaConnect, owner as instaOwner, webhook as instaWebhook } from "./instagram.js";
export { Insta };

const GROQ = "https://api.groq.com/openai/v1";

const CHAT_MODELS = new Set(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "stark/coder"]);
/* Cloudflare's own brains on the same account (free each day): the strongest coder for code and designs, and an
   automatic backup when Groq is busy. Tried in order; each one's daily allowance running out moves to the next. */
const CF_CODER = ["@cf/moonshotai/kimi-k2.7-code", "@cf/openai/gpt-oss-120b"];
const CF_BACKUP = ["@cf/openai/gpt-oss-120b"];
const CF_MAX_ANSWER = 8192;
const STT_MODELS = new Set(["whisper-large-v3-turbo", "whisper-large-v3"]);
const TTS_MODELS = new Set(["canopylabs/orpheus-arabic-saudi", "canopylabs/orpheus-v1-english"]);
const CHAT_FIELDS = ["model", "messages", "stream", "temperature", "top_p", "reasoning_effort", "max_completion_tokens", "stop",
  "tools", "tool_choice", "parallel_tool_calls"];
const MAX_TOOLS = 24;
const MAX_TOOLS_JSON = 40000;
const MAX_ANSWER = 4096;
const MAX_BODY = 12 * 1024 * 1024;

const FREE_DAILY = 40;
const PRO_DAILY = 200;
const VOICE_FREE_DAILY = 60;     // voice to text and back, so voice chat cannot run up the bill unseen
const VOICE_PRO_DAILY = 400;
const IMAGE_FREE_DAILY = 5;      // pictures are drawn on the owner's Cloudflare account; its free share is small
const IMAGE_PRO_DAILY = 20;
// FLUX.2 [klein] 4B: newer and sharper, and it can change a picture it is given; FLUX.1 [schnell] stays as the backup
const IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const IMAGE_BACKUP = "@cf/black-forest-labs/flux-1-schnell";
const MAX_REFERENCE = 900000;   // base64 characters of the picture being changed (the phone sends it at 512px)
const DAY = 86400e3;
const IRAQ = 3 * 3600e3;         // the day turns over at midnight in Baghdad

// the app's own pages: Android, iPhone, and the browser version
const ORIGINS = new Set(["https://localhost", "http://localhost", "capacitor://localhost", "https://stark-ali.pages.dev", "https://www.stark-ali.eu.cc"]);
const DEVICE = /^[A-Za-z0-9-]{16,64}$/;

function cors(origin) {
  const h = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Stark-Device, Authorization",
    "Access-Control-Expose-Headers": "X-Stark-Plan, X-Stark-Left",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function reply(status, message, origin, extra = {}, more = {}) {
  return new Response(JSON.stringify({ error: { message, ...more } }), {
    status, headers: { "Content-Type": "application/json", ...cors(origin), ...extra },
  });
}

function json(data, origin) {
  return new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(origin) },
  });
}

const today = (now) => new Date(now + IRAQ).toISOString().slice(0, 10);
const num = (v, d) => (Number(v) > 0 ? Number(v) : d);

function limits(env) {
  return {
    free: num(env.FREE_DAILY, FREE_DAILY), pro: num(env.PRO_DAILY, PRO_DAILY),
    voiceFree: num(env.VOICE_FREE_DAILY, VOICE_FREE_DAILY), voicePro: num(env.VOICE_PRO_DAILY, VOICE_PRO_DAILY),
    imageFree: num(env.IMAGE_FREE_DAILY, IMAGE_FREE_DAILY), imagePro: num(env.IMAGE_PRO_DAILY, IMAGE_PRO_DAILY),
  };
}

const KINDS = ["chat", "voice", "image"];
function capFor(kind, pro, lim) {
  if (kind === "voice") return pro ? lim.voicePro : lim.voiceFree;
  if (kind === "image") return pro ? lim.imagePro : lim.imageFree;
  return pro ? lim.pro : lim.free;
}

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- the relay between the owner's phone and laptop (one Durable Object per pair) ----------
   The phone and the laptop each keep a WebSocket here. Their messages are sealed with a key only they have
   ("v1." + ciphertext): the relay passes them on as they are and cannot read them. A message for a side that is away
   waits up to ten minutes. The pair's lock is a fingerprint of its token, set by whichever side arrives first. */
const ROOM = /^[0-9a-f]{32}$/;
const ROOM_TOKEN = /^[0-9a-f]{64}$/;
const RELAY_MAX = 600 * 1024;
const RELAY_KEEP = 10 * 60e3;
const RELAY_QUEUE = 300;      // messages that wait for a side that is away (a chat sync can be many)
const RELAY_BATCH = 40;       // messages in one web request (the phone's way when its network cuts WebSockets)

async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class Relay {
  // Cloudflare makes it with (state, env); tests add a clock as the third
  constructor(state, env, now) {
    this.state = state;
    this.storage = state.storage;
    this.now = typeof now === "function" ? now : () => Date.now();
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (_) {}
  }

  other(side) { return side === "laptop" ? "phone" : "laptop"; }

  laptopHere() {
    const t = this.now();
    return this.state.getWebSockets("laptop").some((ws) => {
      const at = this.state.getWebSocketAutoResponseTimestamp ? this.state.getWebSocketAutoResponseTimestamp(ws) : null;
      const joined = (ws.deserializeAttachment() || {}).at || 0;
      return Math.max(at ? at.getTime() : 0, joined) > t - 90e3;
    });
  }

  tellPhones() {
    const status = JSON.stringify({ relay: "status", laptop: this.laptopHere() });
    for (const ws of this.state.getWebSockets("phone")) { try { ws.send(status); } catch (_) {} }
  }

  /** Is this the pair's token? The first one to arrive sets the lock. */
  async allowed(token) {
    const fp = await sha256Hex(token);
    const lock = await this.storage.get("lock");
    if (lock && lock !== fp) return false;
    if (!lock) await this.storage.put("lock", fp);
    return true;
  }

  /** A message waits for a side that is away: each in its own place, oldest dropped past the limit. */
  async keep(to, text) {
    this.seq = ((this.seq || 0) + 1) % 1e6;   // keeps the order of messages within the same millisecond
    const key = "m-" + to + "-" + String(this.now()).padStart(15, "0") + "-" + String(this.seq).padStart(6, "0");
    await this.storage.put(key, text);
    const all = await this.storage.list({ prefix: "m-" + to + "-" });
    const old = [...all.keys()].filter((k) => Number(k.split("-")[2]) < this.now() - RELAY_KEEP);
    const over = [...all.keys()].slice(0, Math.max(0, all.size - RELAY_QUEUE));
    const drop = [...new Set(old.concat(over))];
    if (drop.length) await this.storage.delete(drop);
  }

  /** What waited for this side (in order), taken away. */
  async waiting(side) {
    const out = [];
    const legacy = (await this.storage.get("q-" + side)) || [];   // kept by an earlier version
    for (const m of legacy) if (m.at > this.now() - RELAY_KEEP) out.push(m.text);
    if (legacy.length) await this.storage.delete("q-" + side);
    const all = await this.storage.list({ prefix: "m-" + side + "-" });
    for (const [k, v] of all) if (Number(k.split("-")[2]) > this.now() - RELAY_KEEP) out.push(v);
    if (all.size) await this.storage.delete([...all.keys()]);
    return out;
  }

  /** A side arrives: check its token, hand it what waited for it. Returns false when it is turned away. */
  async join(ws, side, token) {
    if (!(await this.allowed(token))) return false;
    this.state.acceptWebSocket(ws, [side]);
    ws.serializeAttachment({ side, at: this.now() });
    for (const text of await this.waiting(side)) { try { ws.send(text); } catch (_) {} }
    if (side === "laptop") this.tellPhones();
    else ws.send(JSON.stringify({ relay: "status", laptop: this.laptopHere() }));
    return true;
  }

  /** A sealed message from `side`: to the other side's line, or kept for it. */
  async pass(side, text) {
    if (typeof text !== "string" || !text.startsWith("v1.") || text.length > RELAY_MAX) return;   // only sealed messages pass
    const to = this.other(side);
    const there = this.state.getWebSockets(to);
    if (there.length) {
      for (const w of there) { try { w.send(text); } catch (_) {} }
      return;
    }
    await this.keep(to, text);
  }

  async message(ws, text) {
    const side = (ws.deserializeAttachment() || {}).side;
    if (!side || typeof text !== "string") return;
    if (text.startsWith("{")) {   // a question for the relay itself
      try { if (JSON.parse(text).relay === "status?") ws.send(JSON.stringify({ relay: "status", laptop: this.laptopHere() })); } catch (_) {}
      return;
    }
    await this.pass(side, text);
  }

  async closed(ws) {
    const side = (ws.deserializeAttachment() || {}).side;
    try { ws.close(1000, "bye"); } catch (_) {}
    if (side === "laptop") this.tellPhones();
  }

  async fetch(request) {
    const url = new URL(request.url);
    const side = url.searchParams.get("side");
    const action = url.pathname.split("/")[4] || "";
    if (action) {
      // the same line as plain web requests, for a phone whose network cuts WebSockets: it sends with POST and
      // fetches what waits for it (and whether the laptop is there) every few seconds
      if (!(await this.allowed(url.searchParams.get("token") || ""))) return new Response("this pair has another lock", { status: 403 });
      if (action === "send" && request.method === "POST") {
        let list = [];
        try { list = await request.json(); } catch (_) { return new Response("bad body", { status: 400 }); }
        for (const text of (Array.isArray(list) ? list : []).slice(0, RELAY_BATCH)) await this.pass(side, text);
        return Response.json({ ok: true, laptop: this.laptopHere() });
      }
      if (action === "fetch") return Response.json({ laptop: this.laptopHere(), msgs: await this.waiting(side) });
      return new Response("unknown", { status: 404 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    if (!(await this.join(server, side, url.searchParams.get("token") || ""))) {
      return new Response("this pair has another lock", { status: 403 });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) { await this.message(ws, typeof message === "string" ? message : ""); }
  async webSocketClose(ws) { await this.closed(ws); }
  async webSocketError(ws) { await this.closed(ws); }
}

async function remote(request, env, pathname) {
  const [room, action = ""] = pathname.slice("/v1/remote/".length).split("/");
  const url = new URL(request.url);
  const side = url.searchParams.get("side");
  const token = url.searchParams.get("token") || "";
  if (!ROOM.test(room) || !["phone", "laptop"].includes(side) || !ROOM_TOKEN.test(token) || !["", "send", "fetch"].includes(action)) {
    return new Response("bad pair", { status: 400 });
  }
  if (!action && (request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return new Response("websocket only", { status: 426 });
  if (env.PER_IP) {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.PER_IP.limit({ key: "relay:" + ip });
    if (!success) return new Response("slow down", { status: 429 });
  }
  const answer = await env.RELAY.get(env.RELAY.idFromName(room)).fetch(request);
  if (!action) return answer;
  // the phone's web requests come from its app page: they need the same permission headers as the app's other calls
  const origin = request.headers.get("Origin") || "";
  const headers = new Headers(answer.headers);
  for (const [k, v] of Object.entries(cors(origin))) headers.set(k, v);
  headers.set("Cache-Control", "no-store");
  return new Response(answer.body, { status: answer.status, headers });
}

/* ---------- the daily count and the subscription of one phone (one Durable Object per phone id) ---------- */

export class Meter {
  constructor(state) { this.storage = state.storage; }

  async load(day) {
    const s = (await this.storage.get("s")) || { day, until: 0, code: "" };
    if (s.day !== day) { s.day = day; for (const k of KINDS) s[k] = 0; }
    for (const k of KINDS) s[k] = s[k] || 0;
    return s;
  }

  view(s, now, lim) {
    const pro = s.until > now;
    return { plan: pro ? "pro" : "free", used: s.chat, limit: pro ? lim.pro : lim.free, until: pro ? s.until : 0 };
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    const q = await request.json();
    const s = await this.load(q.day);
    if (pathname === "/reserve") {
      if (!KINDS.includes(q.kind)) return Response.json({ ok: false }, { status: 400 });
      const cap = capFor(q.kind, s.until > q.now, q.lim);
      if (s[q.kind] >= cap) return Response.json({ ok: false, kindLimit: cap, ...this.view(s, q.now, q.lim) });
      s[q.kind] += 1;
      await this.storage.put("s", s);
      return Response.json({ ok: true, kindUsed: s[q.kind], kindLimit: cap, ...this.view(s, q.now, q.lim) });
    }
    if (pathname === "/refund") {
      if (s[q.kind] > 0) { s[q.kind] -= 1; await this.storage.put("s", s); }
      return Response.json({ ok: true });
    }
    if (pathname === "/grant") {
      s.until = q.until; s.code = q.code;
      await this.storage.put("s", s);
      return Response.json({ ok: true, ...this.view(s, q.now, q.lim) });
    }
    if (pathname === "/revoke") {
      if (s.code === q.code) { s.until = 0; s.code = ""; await this.storage.put("s", s); }
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, ...this.view(s, q.now, q.lim) });   // /status
  }
}

/* ---------- subscription codes (one Durable Object for all of them; only a hash of each code is kept) ---------- */

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // no 0/O or 1/I/L, so a code read out loud is not mistaken
const MAX_MOVES = 3;                                   // a code can follow its owner to a new phone a few times

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => LETTERS[b % LETTERS.length]).join("");
  return "STARK-" + chars.slice(0, 4) + "-" + chars.slice(4, 8) + "-" + chars.slice(8, 12);
}
const cleanCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export class Codes {
  constructor(state) { this.storage = state.storage; }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    const q = await request.json();
    if (pathname === "/make") {
      const codes = [];
      for (let i = 0; i < q.count; i++) {
        const code = newCode();
        await this.storage.put("c:" + (await sha256(cleanCode(code))), { days: q.days, made: q.now, device: "", until: 0, moves: 0 });
        codes.push(code);
      }
      return Response.json({ codes });
    }
    if (pathname === "/redeem") {
      const key = "c:" + q.hash;
      const c = await this.storage.get(key);
      if (!c) return Response.json({ ok: false, reason: "unknown" });
      if (c.device === q.device) return Response.json({ ok: true, until: c.until, previous: "" });
      if (!c.device) {
        c.until = Math.max(q.base, q.now) + c.days * DAY;   // a renewal adds on to what is left
        c.device = q.device;
        await this.storage.put(key, c);
        return Response.json({ ok: true, until: c.until, previous: "" });
      }
      if (c.until <= q.now) return Response.json({ ok: false, reason: "expired" });
      if (c.moves >= MAX_MOVES) return Response.json({ ok: false, reason: "used" });
      const previous = c.device;
      c.device = q.device; c.moves += 1;
      await this.storage.put(key, c);
      return Response.json({ ok: true, until: c.until, previous });
    }
    return Response.json({ ok: false }, { status: 404 });
  }
}

const call = (ns, name, path, body) =>
  ns.get(ns.idFromName(name)).fetch("https://do" + path, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());

async function allowed(env, device, ip, voice) {
  const checks = [
    env.PER_IP && env.PER_IP.limit({ key: "ip:" + ip }),
    voice ? env.VOICE && env.VOICE.limit({ key: "v:" + device }) : env.PER_DEVICE && env.PER_DEVICE.limit({ key: "d:" + device }),
  ].filter(Boolean);
  const results = await Promise.all(checks);
  return results.every((r) => r.success);
}

/** Groq's answer goes back as it streams; errors are reduced to a status so nothing about the key leaks. */
async function relay(upstream, origin) {
  if (upstream.ok) {
    const type = upstream.headers.get("Content-Type") || "application/octet-stream";
    return new Response(upstream.body, { status: 200, headers: { "Content-Type": type, "Cache-Control": "no-store", ...cors(origin) } });
  }
  if (upstream.status === 429) {
    return reply(429, "busy", origin, { "Retry-After": upstream.headers.get("Retry-After") || "10" });
  }
  if (upstream.status === 400 || upstream.status === 413) return reply(upstream.status, "bad request", origin);
  return reply(502, "the brain is not answering right now", origin);
}

/** Messages for a brain without tools: what the tools gave back becomes plain text it can read. Nothing is put in the
    brain's own mouth: it copies notes like "(used: …)" into its next answers. */
function plainMessages(messages) {
  const out = [], names = {};
  for (const m of messages) {
    if (!m || typeof m !== "object") continue;
    const text = typeof m.content === "string" ? m.content
      : Array.isArray(m.content) ? m.content.filter((p) => p && p.type === "text").map((p) => p.text).join("\n") : "";
    if (m.role === "tool") out.push({ role: "user", content: "(This is what the tool " + (names[m.tool_call_id] || m.name || "") + " gave back, not the user's words.)\n" + text });
    else if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      for (const c of m.tool_calls) if (c && c.id) names[c.id] = (c.function && c.function.name) || "";
      if (text.trim()) out.push({ role: "assistant", content: text });
    } else if (["system", "user", "assistant"].includes(m.role)) out.push({ role: m.role, content: text });
  }
  return out;
}

const NO_TOOLS = "In this answer you have no tools. Never write a tool request, JSON for one, or a note about one. Answer in words, from "
  + "what the tools already gave back above and what you know, and say plainly what you could not look up or do.";

/** How a brain without tools can still ask for one, when the app understands it: it writes the request as its whole answer. */
function writtenTools(tools) {
  const lines = tools.map((t) => (t && t.function) || {}).filter((f) => f.name).map((f) => {
    const p = f.parameters || {}, needed = new Set(p.required || []);
    const args = Object.keys(p.properties || {}).map((k) => (needed.has(k) ? k : k + "?")).join(", ");
    return "- " + f.name + "(" + args + "): " + String(f.description || "").slice(0, 260);
  });
  return 'When a tool is needed for this answer, write only one line of JSON and nothing around it: {"name": "tool", "arguments": {"key": "value"}}. '
    + "You then get what it gave back, and go on. Otherwise answer in words, with no JSON and no notes about tools. Never say a tool did "
    + "something when you didn't see its result. The tools (? means it can be left out):\n" + lines.join("\n");
}

/** Cloudflare streams either OpenAI-style chunks or {"response": "..."}; the app always gets OpenAI-style chunks. */
function asOpenAI(stream) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  let buf = "";
  const line = (raw, c) => {
    const l = raw.trim();
    if (!l.startsWith("data:")) return;
    const data = l.slice(5).trim();
    if (data === "[DONE]") { c.enqueue(enc.encode("data: [DONE]\n\n")); return; }
    let j;
    try { j = JSON.parse(data); } catch (_) { return; }
    if (j && Array.isArray(j.choices)) { c.enqueue(enc.encode("data: " + JSON.stringify(j) + "\n\n")); return; }
    if (j && typeof j.response === "string" && j.response) {
      c.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: j.response } }] }) + "\n\n"));
    }
  };
  return stream.pipeThrough(new TransformStream({
    transform(chunk, c) {
      buf += dec.decode(chunk, { stream: true });
      const parts = buf.split("\n");
      buf = parts.pop();
      for (const p of parts) line(p, c);
    },
    flush(c) { if (buf) line(buf, c); },
  }));
}

/** Answers from Cloudflare's brains, trying each in turn; null when none of them can answer right now. */
async function cloudflare(env, models, clean, origin, tag, written = false) {
  if (!env.AI) return null;
  const messages = plainMessages(clean.messages);
  if (Array.isArray(clean.tools) && clean.tools.length) {
    const note = written ? writtenTools(clean.tools) : NO_TOOLS;
    if (messages[0] && messages[0].role === "system") messages[0].content += "\n\n" + note;
    else messages.unshift({ role: "system", content: note });
  }
  const input = { messages, stream: true,
    max_tokens: Math.min(CF_MAX_ANSWER, Number(clean.max_completion_tokens) || CF_MAX_ANSWER) };
  if (typeof clean.temperature === "number") input.temperature = clean.temperature;
  for (const model of models) {
    try {
      const out = await env.AI.run(model, input);
      if (!out || typeof out.pipeThrough !== "function") continue;
      return new Response(asOpenAI(out), { status: 200, headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store",
        "X-Stark-Backup": tag, ...cors(origin) } });
    } catch (_) { /* this one's allowance is used up or it is down: try the next */ }
  }
  return null;
}

async function chat(request, env, origin) {
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  if (!body || !CHAT_MODELS.has(body.model) || !Array.isArray(body.messages)) return reply(400, "bad request", origin);
  if (body.tools !== undefined && (!Array.isArray(body.tools) || body.tools.length > MAX_TOOLS
    || JSON.stringify(body.tools).length > MAX_TOOLS_JSON)) return reply(400, "bad request", origin);
  const clean = {};
  for (const k of CHAT_FIELDS) if (body[k] !== undefined) clean[k] = body[k];
  const asked = Number(body.max_completion_tokens || body.max_tokens || MAX_ANSWER);
  if (body.model === "stark/coder") {
    clean.max_completion_tokens = Math.min(CF_MAX_ANSWER, asked > 0 ? asked : CF_MAX_ANSWER);
    return (await cloudflare(env, CF_CODER, clean, origin, "coder")) || reply(429, "busy", origin, { "Retry-After": "10" });
  }
  clean.max_completion_tokens = Math.min(MAX_ANSWER, asked > 0 ? asked : MAX_ANSWER);
  let upstream;
  try {
    upstream = await fetch(GROQ + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.GROQ_API_KEY },
      body: JSON.stringify(clean),
    });
  } catch (_) { upstream = null; }
  // Groq busy or down: the server switches to Cloudflare's brain by itself
  if (!upstream || upstream.status === 429 || upstream.status >= 500) {
    const backup = await cloudflare(env, CF_BACKUP, clean, origin, "cloudflare", body.written_tools === true);
    if (backup) return backup;
    if (!upstream) return reply(502, "the brain is not answering right now", origin);
  }
  return relay(upstream, origin);
}

async function transcribe(request, env, origin) {
  let form;
  try { form = await request.formData(); } catch (_) { return reply(400, "bad request", origin); }
  if (!STT_MODELS.has(form.get("model"))) return reply(400, "bad request", origin);
  const upstream = await fetch(GROQ + "/audio/transcriptions", {
    method: "POST", headers: { Authorization: "Bearer " + env.GROQ_API_KEY }, body: form,
  });
  return relay(upstream, origin);
}

async function speech(request, env, origin) {
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  if (!body || !TTS_MODELS.has(body.model) || typeof body.input !== "string" || body.input.length > 1000) {
    return reply(400, "bad request", origin);
  }
  const upstream = await fetch(GROQ + "/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.GROQ_API_KEY },
    body: JSON.stringify({ model: body.model, voice: body.voice, input: body.input, response_format: "wav" }),
  });
  return relay(upstream, origin);
}

/* ---------- pictures, drawn on the owner's Cloudflare account (Workers AI) ---------- */

// a plain first line of defence; the brain's own rules come first, and Cloudflare's model has its own limits
const NOT_DRAWN = /\b(nude|naked|nsfw|porn|sex|sexual|erotic|gore|beheading|child\s*abuse|cp)\b/i;

async function image(request, env, origin) {
  if (!env.AI) return reply(503, "pictures are not set up yet", origin);
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  const prompt = String((body && body.prompt) || "").trim();
  if (prompt.length < 3 || prompt.length > 1500) return reply(400, "bad request", origin);
  if (NOT_DRAWN.test(prompt)) return reply(400, "not drawn", origin, {}, { code: "refused" });
  const ref = body.image === undefined ? "" : String(body.image);
  if (ref.length > MAX_REFERENCE || (ref && !/^[A-Za-z0-9+/=]+$/.test(ref))) return reply(400, "bad request", origin);
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", "1024");
  form.append("height", "1024");
  if (ref) form.append("input_image_0", new Blob([Uint8Array.from(atob(ref), (c) => c.charCodeAt(0))], { type: "image/jpeg" }), "picture.jpg");
  const sent = new Response(form);
  let out = null;
  try {
    out = await env.AI.run(IMAGE_MODEL, { multipart: { body: sent.body, contentType: sent.headers.get("content-type") } });
  } catch (_) {
    if (ref) return reply(502, "the picture could not be changed right now", origin);
    out = await env.AI.run(IMAGE_BACKUP, { prompt, steps: 4 });
  }
  if (!out || !out.image) return reply(502, "no picture came back", origin);
  return json({ image: out.image, type: "image/jpeg" }, origin);
}

/* ---------- linking a Google account from the phone ----------
   The phone opens /google/start in the system browser; Google sends the person back to /oauth/google, which hands
   the one-time code to the app (app.stark.assistant://google). The app swaps it for tokens through /v1/google/token,
   because that swap needs the client secret, which lives only here. Tokens pass through and are never kept. */

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const GOOGLE_SCOPES = [
  "openid", "email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
];
const APP_LINK = "app.stark.assistant://google";
const TOKENISH = /^[A-Za-z0-9._~\-]{16,128}$/;

// where Google sends people back: Stark's website when set (GOOGLE_BACK; Google can check we own it), else this server
const back = (request, env) => (env && env.GOOGLE_BACK) || new URL(request.url).origin + "/oauth/google";

function page(title, body, status = 200) {
  const safe = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  return new Response(`<!doctype html><html lang="ar" dir="auto"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title)}</title>
<body style="font-family:system-ui,sans-serif;background:#071723;color:#e8f4fa;display:grid;place-items:center;min-height:90vh;text-align:center;padding:1.5rem">
<div>${body}</div></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" } });
}

function googleStart(request, env) {
  const q = new URL(request.url).searchParams;
  const state = q.get("state") || "", challenge = q.get("challenge") || "";
  if (!env.GOOGLE_CLIENT_ID) return page("Stark", "<p>ربط Google غير جاهز بعد. / Google linking isn't set up yet.</p>", 503);
  if (!TOKENISH.test(state) || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return page("Stark", "<p>Bad request</p>", 400);
  const url = new URL(GOOGLE_AUTH);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: back(request, env), response_type: "code", scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
    code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return Response.redirect(url.toString(), 302);
}

function googleBack(request) {
  const q = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  const code = q.get("code") || "", state = q.get("state") || "", error = q.get("error") || "";
  if (TOKENISH.test(state)) params.set("state", state);
  if (code && /^[A-Za-z0-9/_.\-]{10,1024}$/.test(code)) params.set("code", code);
  else params.set("error", /^[a-z_]{1,40}$/.test(error) ? error : "no_code");
  const link = APP_LINK + "?" + params.toString();
  return page("Stark", `<p style="font-size:1.1rem">ارجع إلى Stark… / Back to Stark…</p>
<p><a href="${link}" style="color:#4fe3f0;font-size:1.1rem">افتح Stark / Open Stark</a></p>
<script>location.replace(${JSON.stringify(link)})</script>`);
}

function emailFrom(idToken) {
  try {
    const part = String(idToken || "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4))).email || "";
  } catch (_) { return ""; }
}

async function googleForm(url, fields) {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString() });
}

async function googleToken(request, env, origin) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return reply(503, "google linking not set up yet", origin);
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  const code = String((body && body.code) || ""), verifier = String((body && body.verifier) || "");
  if (!/^[A-Za-z0-9/_.\-]{10,1024}$/.test(code) || !/^[A-Za-z0-9._~\-]{43,128}$/.test(verifier)) return reply(400, "bad request", origin);
  const r = await googleForm(GOOGLE_TOKEN, { code, code_verifier: verifier, client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: back(request, env), grant_type: "authorization_code" });
  if (!r.ok) return reply(400, "google refused", origin, {}, { code: "google_refused" });
  const d = await r.json();
  return json({ access_token: d.access_token, expires_in: d.expires_in, refresh_token: d.refresh_token || "",
    scope: d.scope || "", email: emailFrom(d.id_token) }, origin);
}

async function googleRefresh(request, env, origin) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return reply(503, "google linking not set up yet", origin);
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  const token = String((body && body.refresh_token) || "");
  if (token.length < 10 || token.length > 2048) return reply(400, "bad request", origin);
  const r = await googleForm(GOOGLE_TOKEN, { refresh_token: token, client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: "refresh_token" });
  if (r.status === 400 || r.status === 401) return reply(401, "link again", origin, {}, { code: "relink" });
  if (!r.ok) return reply(502, "google is not answering", origin);
  const d = await r.json();
  return json({ access_token: d.access_token, expires_in: d.expires_in, scope: d.scope || "" }, origin);
}

async function googleRevoke(request, env, origin) {
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  const token = String((body && body.token) || "");
  if (token.length < 10 || token.length > 2048) return reply(400, "bad request", origin);
  await googleForm(GOOGLE_REVOKE, { token }).catch(() => null);
  return json({ ok: true }, origin);
}

/** Roughly where the phone is, from its network (Cloudflare knows this for every request): for weather and news. */
function where(request, origin) {
  const cf = request.cf || {};
  const n = (v) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));
  return json({ country: cf.country || "", city: cf.city || "", region: cf.region || "",
    lat: n(cf.latitude), lon: n(cf.longitude), tz: cf.timezone || "" }, origin);
}

/* ---------- Explore's news with pictures ----------
   The phone asks here instead of Bing itself: phones are sometimes given a different page, and their WebView may not
   show Bing's pictures. The server reads Bing's news feed (cached for ten minutes) and serves the pictures itself. */
async function news(request, origin) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 120);
  if (!q) return reply(400, "what news?", origin);
  const ar = url.searchParams.get("lang") !== "en";
  const feed = "https://www.bing.com/news/search?" + new URLSearchParams({ q, format: "rss", setlang: ar ? "ar" : "en", cc: ar ? "IQ" : "US" });
  let items = [];
  try {
    const r = await fetch(feed, { headers: { "Accept-Language": ar ? "ar,en;q=0.7" : "en" }, cf: { cacheTtl: 600 } });
    if (r.ok) items = parseBingFeed(await r.text(), url.origin);
  } catch (_) {}
  return json({ items }, origin);
}

async function newsImage(request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!IMG_ID.test(id)) return new Response("bad picture", { status: 400 });
  const src = "https://www.bing.com/th?" + new URLSearchParams({ id, pid: "News", w: "640", h: "360", c: "14" });
  try {
    const r = await fetch(src, { cf: { cacheTtl: 86400, cacheEverything: true } });
    const type = r.headers.get("Content-Type") || "";
    if (!r.ok || !type.startsWith("image/")) return new Response("no picture", { status: 404 });
    return new Response(r.body, { status: 200, headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400",
      "Access-Control-Allow-Origin": "*" } });
  } catch (_) {
    return new Response("no picture", { status: 502 });
  }
}

const ROUTES = { "/v1/chat/completions": chat, "/v1/audio/transcriptions": transcribe, "/v1/audio/speech": speech };

/** What a phone can see about itself: free or subscribed, messages used today, and how to subscribe. */
async function planFor(env, device, now) {
  const lim = limits(env);
  const base = env.METER ? await call(env.METER, device, "/status", { day: today(now), now, lim })
    : { plan: "free", used: 0, limit: lim.free, until: 0 };
  return { ...base, free: lim.free, pro: lim.pro, price: env.PRICE || "", contact: env.CONTACT || "",
    // what each plan gives, for the comparison on the Premium page
    images: { free: lim.imageFree, pro: lim.imagePro }, voice: { free: lim.voiceFree, pro: lim.voicePro } };
}

async function redeem(request, env, origin, device, now) {
  if (!env.METER || !env.CODES) return reply(503, "subscriptions are not set up yet", origin);
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  const code = cleanCode(body && body.code);
  if (code.length < 12 || code.length > 40) return reply(400, "bad code", origin, {}, { code: "bad_code" });
  const lim = limits(env);
  const mine = await call(env.METER, device, "/status", { day: today(now), now, lim });
  const r = await call(env.CODES, "codes", "/redeem", { hash: await sha256(code), device, base: mine.until || 0, now });
  if (!r.ok) return reply(400, "code not accepted", origin, {}, { code: r.reason });
  const hash = await sha256(code);
  if (r.previous) await call(env.METER, r.previous, "/revoke", { day: today(now), now, lim, code: hash });
  await call(env.METER, device, "/grant", { day: today(now), now, lim, until: r.until, code: hash });
  return json(await planFor(env, device, now), origin);
}

/** Only the owner (who holds OWNER_KEY) can make codes, from the owner screen in their own Stark. */
async function makeCodes(request, env, origin, now) {
  const auth = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!env.OWNER_KEY || !env.CODES) return reply(503, "owner key not set up yet", origin);
  if (!auth || (await sha256(auth)) !== (await sha256(env.OWNER_KEY))) return reply(401, "not the owner", origin);
  let body = {};
  try { body = await request.json(); } catch (_) { /* defaults */ }
  const count = Math.min(20, Math.max(1, Math.floor(Number(body.count) || 1)));
  const days = Math.min(366, Math.max(1, Math.floor(Number(body.days) || 30)));
  return json(await call(env.CODES, "codes", "/make", { count, days, now }), origin);
}

// addresses opened in the phone's browser while linking Google (no app origin, no phone id)
/* Public pages: Google shows the home page and privacy policy on its sign-in screen, and needs them before anyone
   outside the test list can link an account. */
const CONTACT_EMAIL = "idarb333@gmail.com";
function doc(title, body) {
  return new Response(`<!doctype html><html lang="ar"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font-family:system-ui,sans-serif;background:#071723;color:#e8f4fa;max-width:46rem;margin:0 auto;padding:1.5rem;line-height:1.7">
<style>a{color:#5fd4e8}h1{font-size:1.6rem}h2{font-size:1.15rem;margin-top:1.6rem}section{margin-bottom:2rem}[dir=ltr]{text-align:left}</style>
${body}
<p style="opacity:.7;margin-top:2rem"><a href="/">Stark</a> · <a href="/privacy">الخصوصية / Privacy</a> · <a href="/terms">الشروط / Terms</a> · ${CONTACT_EMAIL}</p>
</body></html>`, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}

const home = () => doc("Stark", `
<section dir="rtl"><h1>Stark</h1>
<p>مساعد ذكاء اصطناعي للأندرويد والآيفون يحجي عربي وإنجليزي، ويشتغل حتى بدون إنترنت بعقل على التلفون نفسه.
يكدر يربط بحساب Google حتى يقرا مواعيدك ومهامك ويضيف عليها لما تطلب.</p>
<p><a href="https://github.com/aliqas0023/stark-app/releases/latest">تنزيل Stark</a></p></section>
<section dir="ltr"><p>Stark is an AI assistant for Android and iPhone that speaks Arabic and English and keeps working offline with a
brain that runs on the phone. It can link a Google account to read your calendar and tasks, and add to them, when you ask.
See the <a href="/privacy">privacy policy</a> and <a href="/terms">terms</a>.</p></section>`);

const privacy = () => doc("Stark – الخصوصية / Privacy", `
<section dir="rtl"><h1>سياسة الخصوصية</h1>
<h2>شنو يوصل للسيرفر</h2>
<p>رسائلك تمر عبر سيرفر Stark إلى خدمة الذكاء الاصطناعي (Groq أو Cloudflare) فقط حتى يطلع الجواب. السيرفر ما يحفظ الرسائل.
يحسب عدد الرسائل باليوم لكل جهاز برقم عشوائي، بدون اسمك أو حسابك.</p>
<h2>حساب Google</h2>
<p>إذا ربطت حسابك، Stark يقرا تقويم Google ومهام Google، ويضيف موعد أو مهمة بس لما تطلب وتوافق. الربط الجديد ما يعطي Stark بريدك ولا ملفات Drive؛ إذا ربطت بنسخة قديمة طلبتهن، يقراهن (قراءة فقط) لما تطلب لحد ما تفك الربط.
مفتاح الربط يبقى على تلفونك، وسيرفر Stark ما يحتفظ بيه. اللي يقراه Stark يروح للعقل بس حتى يجاوبك، وما يستخدم لأي شي ثاني.
تكدر تفك الربط بأي وقت من الإعدادات ← حساب Google، أو من myaccount.google.com/permissions.</p>
<h2>البحث والمهارات والمهام على التلفون</h2>
<p>من يدور Stark بالنت، كلمات البحث تروح من تلفونك لمحرك بحث (You.com، وإذا ما رد DuckDuckGo أو Bing أو Wikipedia)، ويفتح الصفحات منه مباشرة، واللي يقراه يروح للعقل بس حتى يكتبلك الجواب.
المهارات تنزل من GitHub وتنحفظ على تلفونك. المهام ومواعيدها ونتائجها محفوظة على التلفون بس، والمهمة تقرا وتدور بس، وما ترسل ولا تغيّر شي وحدها.</p>
<h2>Stark على إنستغرام</h2>
<p>لما أحد يكتب اسم حساب Stark (@) بتعليق، إنستغرام يدز للسيرفر نص التعليق واسم صاحبه ومنشوره، وStark يجاوب تحته بتعليق عام. النص يروح للعقل وللبحث بس حتى يطلع الجواب، وما ينحفظ.
السيرفر يحتفظ برقم التعليق ثلاثة أيام حتى ما يجاوبه مرتين، وبعدّاد يومي مشفّر لكل شخص. حتى تمسح جواب Stark: امسح تعليقك، أو راسلنا على البريد جوه ونمسحه.</p>
<h2>Stark على ويندوز</h2>
<p>محادثاتك وإعداداتك ومفاتيحك محفوظة على اللابتوب نفسه بس. إذا حطيت مفتاحك (Groq أو Gemini أو غيرهم)، رسائلك تروح من لابتوبك للخدمة مباشرة، مو عن طريق سيرفرنا.
من يشتغل Stark بملفاتك أو بالشاشة أو بالمتصفح اللي بيه، اللي يحتاجه من نص الصفحة أو أسماء الملفات أو صورة الشاشة يروح للعقل بس حتى يكمل طلبك. من تحذف البرنامج يسألك تمسح محادثاتك وإعداداتك لو تبقى.
من يدور Stark بالنت، كلمات البحث تروح من لابتوبك لمحرك بحث (You.com، وإذا ما رد DuckDuckGo أو Bing أو Wikipedia)، ويفتح الصفحات منه مباشرة.
البحث بملفاتك يصير على اللابتوب نفسه وبعد ما توافق، ويروح للعقل بس المقاطع اللي تخص سؤالك. الملفات اللي اسمها يدل على كلمات سر أو أوراق رسمية ما تنفتح. المهارات اللي تضيفها تنزل من GitHub.
كلما ينفتح يسأل موقعنا إذا أكو نسخة جديدة، بدون ما يرسل أي شي عنك.</p>
<h2>الموقع</h2><p>للطقس والأخبار يستخدم مدينتك التقريبية، والموقع الدقيق بس إذا سمحت.</p>
<h2>حذف بياناتك</h2><p>محادثاتك وإعداداتك محفوظة على جهازك بس. تكدر تمسح أي محادثة من التطبيق، وإذا حذفت التطبيق تنمسح كلها.
فك ربط Google يلغي مفتاح الربط عند Google نفسها. السيرفر ما عنده شي يخصك حتى ينمسح، غير عدّاد الرسائل اليومي اللي ينتهي وحده.</p>
<h2>اللي ما نسويه</h2><p>لا نبيع بياناتك، ولا إعلانات، ولا تتبّع.</p>
<p>للتواصل: ${CONTACT_EMAIL}</p></section>
<section dir="ltr"><h1>Privacy policy</h1>
<h2>What reaches the server</h2>
<p>Your messages pass through Stark's server to the AI service (Groq or Cloudflare) only to produce an answer. The server does
not store them. It counts messages per day for each device using a random device number, not your name or account.</p>
<h2>Google account</h2>
<p>If you link Google, Stark reads your Google Calendar and Google Tasks, and adds an event or task only when you ask and
confirm. A new link gives Stark no access to your mail or Drive files; if you linked with an older version that asked for them,
Stark can still read them (read-only) when you ask, until you unlink. The link key stays on your phone; Stark's server does not keep it. What Stark reads is sent to the AI
only to answer you and is used for nothing else. You can unlink at any time in Settings → Google account, or at
myaccount.google.com/permissions.</p>
<p>Stark's use and transfer of information received from Google APIs adheres to the
<a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>,
including the Limited Use requirements.</p>
<h2>Search, skills and tasks on the phone</h2>
<p>When Stark searches the web, the search words go from your phone to a search engine (You.com, or DuckDuckGo, Bing or Wikipedia when it
doesn't answer), and he opens the pages from there himself; what he reads goes to the AI only to write your answer. Skills are downloaded from
GitHub and kept on your phone. Your scheduled tasks, their times and their results are kept on the phone only, and a task only reads and looks
things up: it never sends or changes anything by itself.</p>
<h2>Stark on Instagram</h2>
<p>When someone writes Stark's account name (@) in a comment, Instagram sends the server the text of that comment, who wrote it and the
post it is under, and Stark answers with a public comment. The text goes to the AI and to web search only to produce the answer, and is not
stored. The server keeps the comment's number for three days, so it never answers twice, and a scrambled daily count for each person.
To remove an answer, delete your comment or write to us at the address below and we will delete it.</p>
<h2>Stark for Windows</h2>
<p>Your chats, settings and keys are kept on that computer only. If you add your own key (Groq, Gemini or another), your messages go
from your computer straight to that service, not through our server. When Stark works with your files, your screen or his browser, the
page text, file names or screenshot he needs go to the AI only to finish what you asked. When he searches the web, the search words go from
your computer to a search engine (You.com, or DuckDuckGo, Bing or Wikipedia when it doesn't answer), and he opens the pages from there himself.
Looking in your files happens on the computer itself, after you allow it, and only the passages about your question go to the AI; files whose names
suggest passwords or identity papers are never opened. Skills you add are downloaded from GitHub. The uninstaller asks whether to erase your chats
and settings. Each time it opens it asks our website whether there is a newer version, and sends nothing about you.</p>
<h2>Location</h2><p>Weather and news use your approximate city; precise location only if you allow it.</p>
<h2>Deleting your data</h2><p>Your chats and settings are kept on your own device only. You can delete any chat in the app, and deleting
the app deletes them all. Unlinking Google revokes the link key at Google itself. The server keeps nothing about you to delete,
apart from the daily message count, which expires by itself.</p>
<h2>What we don't do</h2><p>We do not sell your data, show ads or track you.</p>
<p>Contact: ${CONTACT_EMAIL}</p></section>`);

const terms = () => doc("Stark – الشروط / Terms", `
<section dir="rtl"><h1>شروط الاستخدام</h1>
<p>Stark مجاني بحدود يومية، ويُقدَّم مثل ما هو. الذكاء الاصطناعي ممكن يغلط، فتأكد من المعلومات المهمة.
لا تستخدمه لأذية أحد أو لشي مخالف للقانون. ممكن نغيّر الخدمة أو حدودها بأي وقت.</p></section>
<section dir="ltr"><h1>Terms of use</h1>
<p>Stark is free within daily limits and provided as is. AI can make mistakes, so check anything important. Don't use it to
harm anyone or to break the law. The service and its limits may change at any time. Contact: ${CONTACT_EMAIL}</p></section>`);

// the same privacy policy and terms also go on Stark's website (scripts/build-site.mjs)
export const PUBLIC_PAGES = { privacy, terms };

const BROWSER_PAGES = { "/google/start": googleStart, "/oauth/google": googleBack, "/": home, "/privacy": privacy, "/terms": terms };
// what the app asks for; METERED ones count against the phone's day
const APP_GET = new Set(["/v1/plan", "/v1/where", "/v1/news"]);
const APP_POST = new Set(["/v1/chat/completions", "/v1/audio/transcriptions", "/v1/audio/speech", "/v1/image", "/v1/redeem",
  "/v1/owner/codes", "/v1/google/token", "/v1/google/refresh", "/v1/google/revoke"]);
const METERED = { "/v1/chat/completions": "chat", "/v1/audio/transcriptions": "voice", "/v1/audio/speech": "voice", "/v1/image": "image" };

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (pathname === "/health") return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    if (pathname.startsWith("/v1/remote/")) return remote(request, env, pathname);
    if (pathname === "/instagram") return instaWebhook(request, env);
    if (pathname === "/instagram/connect" && request.method === "GET") return instaConnect(request, env);
    if (pathname === "/instagram/back" && request.method === "GET") return instaBack(request, env);
    if (pathname.startsWith("/instagram/")) return instaOwner(request, env, pathname.slice(11));
    if (pathname === "/v1/img" && request.method === "GET") return newsImage(request);
    if (BROWSER_PAGES[pathname]) {
      if (request.method !== "GET") return reply(405, "method not allowed", origin);
      return BROWSER_PAGES[pathname](request, env);
    }

    const isGet = APP_GET.has(pathname), isPost = APP_POST.has(pathname);
    if (!isGet && !isPost) return reply(404, "not found", origin);
    if (request.method !== (isGet ? "GET" : "POST")) return reply(405, "method not allowed", origin);
    // browsers always send Origin on these requests; a page from another site is turned away
    if (origin && !ORIGINS.has(origin)) return reply(403, "not allowed", origin);
    const now = Date.now();

    if (pathname === "/v1/owner/codes") {
      try { return await makeCodes(request, env, origin, now); } catch (_) { return reply(502, "try again", origin); }
    }
    if (pathname === "/v1/where") return where(request, origin);
    if (pathname === "/v1/news") return news(request, origin);

    const device = request.headers.get("X-Stark-Device") || "";
    if (!DEVICE.test(device)) return reply(401, "missing phone id", origin);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";

    if (pathname === "/v1/plan") {
      try { return json(await planFor(env, device, now), origin); } catch (_) { return reply(502, "try again", origin); }
    }
    if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return reply(413, "too big", origin);

    const kind = METERED[pathname];
    if (!(await allowed(env, device, ip, kind !== "chat"))) {
      return reply(429, "slow down", origin, { "Retry-After": "20" });
    }
    if (!kind) {
      const handlers = { "/v1/redeem": () => redeem(request, env, origin, device, now),
        "/v1/google/token": () => googleToken(request, env, origin), "/v1/google/refresh": () => googleRefresh(request, env, origin),
        "/v1/google/revoke": () => googleRevoke(request, env, origin) };
      try { return await handlers[pathname](); } catch (_) { return reply(502, "try again", origin); }
    }

    if (kind !== "image" && !env.GROQ_API_KEY) return reply(503, "the server has no key yet", origin);

    // the day's allowance: taken before the work, given back if it does not come through
    const lim = limits(env);
    let meter = null;
    if (env.METER) {
      meter = await call(env.METER, device, "/reserve", { kind, day: today(now), now, lim });
      if (!meter.ok) {
        return reply(429, "daily limit reached", origin, { "X-Stark-Plan": meter.plan, "X-Stark-Left": "0" },
          { code: "daily_limit", kind, plan: meter.plan, limit: kind === "chat" ? meter.limit : meter.kindLimit });
      }
    }
    let res;
    try {
      res = kind === "image" ? await image(request, env, origin) : await ROUTES[pathname](request, env, origin);
    } catch (_) {
      res = reply(502, "the brain is not answering right now", origin);
    }
    if (meter) {
      if (!res.ok) await call(env.METER, device, "/refund", { kind, day: today(now), now, lim }).catch(() => {});
      else if (kind === "chat") {
        res.headers.set("X-Stark-Plan", meter.plan);
        res.headers.set("X-Stark-Left", String(Math.max(0, meter.limit - meter.used)));
      } else if (kind === "image") {
        res.headers.set("X-Stark-Left", String(Math.max(0, meter.kindLimit - meter.kindUsed)));
      }
    }
    return res;
  },
};
