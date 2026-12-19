// Stark's small server (Cloudflare Worker).
// It lets anyone who installs the app talk to Groq without a key of their own, while the key stays hidden here.
// Privacy: it passes requests through and keeps nothing: no logs, no storage, no accounts.
// Each phone sends a random id it made itself (not tied to a person), used only to slow down heavy use.

const GROQ = "https://api.groq.com/openai/v1";

const CHAT_MODELS = new Set(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
const STT_MODELS = new Set(["whisper-large-v3-turbo", "whisper-large-v3"]);
const TTS_MODELS = new Set(["canopylabs/orpheus-arabic-saudi", "canopylabs/orpheus-v1-english"]);
const CHAT_FIELDS = ["model", "messages", "stream", "temperature", "top_p", "reasoning_effort", "max_completion_tokens", "stop"];
const MAX_ANSWER = 4096;
const MAX_BODY = 12 * 1024 * 1024;

// the app's own pages: Android, iPhone, and the browser version
const ORIGINS = new Set(["https://localhost", "http://localhost", "capacitor://localhost", "https://stark-ali.pages.dev"]);
const DEVICE = /^[A-Za-z0-9-]{16,64}$/;

function cors(origin) {
  const h = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Stark-Device",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function reply(status, message, origin, extra = {}) {
  return new Response(JSON.stringify({ error: { message } }), {
    status, headers: { "Content-Type": "application/json", ...cors(origin), ...extra },
  });
}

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

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (pathname === "/health") return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });

    const route = ROUTES[pathname];
    if (!route) return reply(404, "not found", origin);
    if (request.method !== "POST") return reply(405, "method not allowed", origin);
    // browsers always send Origin on these requests; a page from another site is turned away
    if (origin && !ORIGINS.has(origin)) return reply(403, "not allowed", origin);

    const device = request.headers.get("X-Stark-Device") || "";
    if (!DEVICE.test(device)) return reply(401, "missing phone id", origin);
    if (!env.GROQ_API_KEY) return reply(503, "the server has no key yet", origin);
    if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return reply(413, "too big", origin);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!(await allowed(env, device, ip, pathname !== "/v1/chat/completions"))) {
      return reply(429, "slow down", origin, { "Retry-After": "20" });
    }
    try {
      return await route(request, env, origin);
    } catch (_) {
      return reply(502, "the brain is not answering right now", origin);
    }
  },
};
