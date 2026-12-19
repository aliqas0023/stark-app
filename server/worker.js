// Stark's small server (Cloudflare Worker).
// It lets anyone who installs the app talk to Groq without a key of their own, while the key stays hidden here.
// Privacy: it passes requests through and never keeps what anyone says: no logs, no chats, no accounts.
// Each phone sends a random id it made itself (not tied to a person). For that id the server keeps only
// how many messages it used today and, for subscribers, the day the subscription ends.
// Free: 40 messages a day. A subscription code opens 200 a day for 30 days.

const GROQ = "https://api.groq.com/openai/v1";

const CHAT_MODELS = new Set(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
const STT_MODELS = new Set(["whisper-large-v3-turbo", "whisper-large-v3"]);
const TTS_MODELS = new Set(["canopylabs/orpheus-arabic-saudi", "canopylabs/orpheus-v1-english"]);
const CHAT_FIELDS = ["model", "messages", "stream", "temperature", "top_p", "reasoning_effort", "max_completion_tokens", "stop"];
const MAX_ANSWER = 4096;
const MAX_BODY = 12 * 1024 * 1024;

const FREE_DAILY = 40;
const PRO_DAILY = 200;
const VOICE_FREE_DAILY = 60;     // voice to text and back, so voice chat cannot run up the bill unseen
const VOICE_PRO_DAILY = 400;
const DAY = 86400e3;
const IRAQ = 3 * 3600e3;         // the day turns over at midnight in Baghdad

// the app's own pages: Android, iPhone, and the browser version
const ORIGINS = new Set(["https://localhost", "http://localhost", "capacitor://localhost", "https://stark-ali.pages.dev"]);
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
  };
}

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- the daily count and the subscription of one phone (one Durable Object per phone id) ---------- */

export class Meter {
  constructor(state) { this.storage = state.storage; }

  async load(day) {
    const s = (await this.storage.get("s")) || { day, chat: 0, voice: 0, until: 0, code: "" };
    if (s.day !== day) { s.day = day; s.chat = 0; s.voice = 0; }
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
      const pro = s.until > q.now;
      const cap = q.kind === "voice" ? (pro ? q.lim.voicePro : q.lim.voiceFree) : (pro ? q.lim.pro : q.lim.free);
      if (s[q.kind] >= cap) return Response.json({ ok: false, ...this.view(s, q.now, q.lim) });
      s[q.kind] += 1;
      await this.storage.put("s", s);
      return Response.json({ ok: true, ...this.view(s, q.now, q.lim) });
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

async function chat(request, env, origin) {
  let body;
  try { body = await request.json(); } catch (_) { return reply(400, "bad request", origin); }
  if (!body || !CHAT_MODELS.has(body.model) || !Array.isArray(body.messages)) return reply(400, "bad request", origin);
  const clean = {};
  for (const k of CHAT_FIELDS) if (body[k] !== undefined) clean[k] = body[k];
  const asked = Number(body.max_completion_tokens || body.max_tokens || MAX_ANSWER);
  clean.max_completion_tokens = Math.min(MAX_ANSWER, asked > 0 ? asked : MAX_ANSWER);
  const upstream = await fetch(GROQ + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.GROQ_API_KEY },
    body: JSON.stringify(clean),
  });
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

const ROUTES = { "/v1/chat/completions": chat, "/v1/audio/transcriptions": transcribe, "/v1/audio/speech": speech };

/** What a phone can see about itself: free or subscribed, messages used today, and how to subscribe. */
async function planFor(env, device, now) {
  const lim = limits(env);
  const base = env.METER ? await call(env.METER, device, "/status", { day: today(now), now, lim })
    : { plan: "free", used: 0, limit: lim.free, until: 0 };
  return { ...base, free: lim.free, pro: lim.pro, price: env.PRICE || "", contact: env.CONTACT || "" };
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

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (pathname === "/health") return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });

    const known = ROUTES[pathname] || pathname === "/v1/plan" || pathname === "/v1/redeem" || pathname === "/v1/owner/codes";
    if (!known) return reply(404, "not found", origin);
    const wantGet = pathname === "/v1/plan";
    if (request.method !== (wantGet ? "GET" : "POST")) return reply(405, "method not allowed", origin);
    // browsers always send Origin on these requests; a page from another site is turned away
    if (origin && !ORIGINS.has(origin)) return reply(403, "not allowed", origin);
    const now = Date.now();

    if (pathname === "/v1/owner/codes") {
      try { return await makeCodes(request, env, origin, now); } catch (_) { return reply(502, "try again", origin); }
    }

    const device = request.headers.get("X-Stark-Device") || "";
    if (!DEVICE.test(device)) return reply(401, "missing phone id", origin);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";

    if (pathname === "/v1/plan") {
      try { return json(await planFor(env, device, now), origin); } catch (_) { return reply(502, "try again", origin); }
    }
    if (pathname === "/v1/redeem") {
      if (!(await allowed(env, device, ip, true))) return reply(429, "slow down", origin, { "Retry-After": "20" });
      try { return await redeem(request, env, origin, device, now); } catch (_) { return reply(502, "try again", origin); }
    }

    if (!env.GROQ_API_KEY) return reply(503, "the server has no key yet", origin);
    if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return reply(413, "too big", origin);

    const voice = pathname !== "/v1/chat/completions";
    if (!(await allowed(env, device, ip, voice))) {
      return reply(429, "slow down", origin, { "Retry-After": "20" });
    }

    // the day's allowance: taken before asking Groq, given back if Groq does not answer
    const kind = voice ? "voice" : "chat";
    const lim = limits(env);
    let meter = null;
    if (env.METER) {
      meter = await call(env.METER, device, "/reserve", { kind, day: today(now), now, lim });
      if (!meter.ok) {
        return reply(429, "daily limit reached", origin, { "X-Stark-Plan": meter.plan, "X-Stark-Left": "0" },
          { code: "daily_limit", plan: meter.plan, limit: meter.limit });
      }
    }
    let res;
    try {
      res = await ROUTES[pathname](request, env, origin);
    } catch (_) {
      res = reply(502, "the brain is not answering right now", origin);
    }
    if (meter) {
      if (!res.ok) await call(env.METER, device, "/refund", { kind, day: today(now), now, lim }).catch(() => {});
      else if (!voice) {
        res.headers.set("X-Stark-Plan", meter.plan);
        res.headers.set("X-Stark-Left", String(Math.max(0, meter.limit - meter.used)));
      }
    }
    return res;
  },
};
