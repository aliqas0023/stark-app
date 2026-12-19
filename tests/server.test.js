// Stark's small server: anyone with the app can talk to Groq through it, without ever seeing the key.
const test = require("node:test");
const assert = require("node:assert/strict");

let worker;
test.before(async () => { worker = (await import("../server/worker.js")).default; });

const DEVICE = "0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11";
const ORIGIN = "https://localhost";

function limiter(max = Infinity) {
  const counts = {};
  return { counts, limit: async ({ key }) => { counts[key] = (counts[key] || 0) + 1; return { success: counts[key] <= max }; } };
}

function env(over = {}) {
  return { GROQ_API_KEY: "gsk_secret", PER_DEVICE: limiter(), PER_IP: limiter(), VOICE: limiter(), ...over };
}

function upstream(calls, reply = () => new Response("data: {}\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } })) {
  global.fetch = async (url, init) => { calls.push({ url, init }); return reply(url, init); };
}

function chat(body, headers = {}) {
  return new Request("https://stark.example.workers.dev/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "X-Stark-Device": DEVICE, "CF-Connecting-IP": "1.2.3.4", ...headers },
    body: JSON.stringify(body),
  });
}

const good = { model: "qwen/qwen3.8-27b", messages: [{ role: "user", content: "هلو" }], stream: true };

test("a chat request goes to Groq with the hidden key and streams back", async () => {
  const calls = [];
  upstream(calls);
  const res = await worker.fetch(chat(good), env());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "text/event-stream");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(calls[0].init.headers.Authorization, "Bearer gsk_secret");
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(sent.messages, good.messages);
  assert.equal(sent.model, good.model);
});

test("the key never reaches the phone", async () => {
  upstream([], () => new Response(JSON.stringify({ error: { message: "bad key gsk_secret" } }), { status: 401 }));
  const res = await worker.fetch(chat(good), env());
  const text = await res.text();
  assert.ok(!text.includes("gsk_secret"));
  assert.equal(res.status, 502);
});

test("Groq being busy is passed on, so the app can fall back", async () => {
  upstream([], () => new Response("{}", { status: 429, headers: { "Retry-After": "7" } }));
  const res = await worker.fetch(chat(good), env());
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "7");
});

test("only Stark's own models can be used", async () => {
  const calls = [];
  upstream(calls);
  const res = await worker.fetch(chat({ ...good, model: "some/other-model" }), env());
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test("answers are kept to a sane length", async () => {
  const calls = [];
  upstream(calls);
  await worker.fetch(chat({ ...good, max_tokens: 100000, max_completion_tokens: 100000 }), env());
  const sent = JSON.parse(calls[0].init.body);
  assert.ok(sent.max_completion_tokens <= 4096);
  assert.equal(sent.max_tokens, undefined);
});

test("only the fields Stark uses are passed on", async () => {
  const calls = [];
  upstream(calls);
  await worker.fetch(chat({ ...good, tools: [{ type: "function" }], n: 9, user: "someone", reasoning_effort: "none" }), env());
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.tools, undefined);
  assert.equal(sent.n, undefined);
  assert.equal(sent.user, undefined);
  assert.equal(sent.reasoning_effort, "none");
});

test("a request without a phone id is refused", async () => {
  const calls = [];
  upstream(calls);
  const res = await worker.fetch(chat(good, { "X-Stark-Device": "" }), env());
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test("too many requests from one phone are slowed down", async () => {
  const calls = [];
  upstream(calls);
  const e = env({ PER_DEVICE: limiter(2) });
  assert.equal((await worker.fetch(chat(good), e)).status, 200);
  assert.equal((await worker.fetch(chat(good), e)).status, 200);
  const third = await worker.fetch(chat(good), e);
  assert.equal(third.status, 429);
  assert.equal(calls.length, 2);
});

test("too many requests from one network are slowed down too", async () => {
  upstream([]);
  const e = env({ PER_IP: limiter(1) });
  await worker.fetch(chat(good), e);
  const res = await worker.fetch(chat(good, { "X-Stark-Device": "1f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11" }), e);
  assert.equal(res.status, 429);
});

test("voice to text and text to voice go through with the hidden key", async () => {
  const calls = [];
  upstream(calls, () => new Response("{\"text\":\"هلو\"}", { status: 200, headers: { "Content-Type": "application/json" } }));
  const form = new FormData();
  form.append("model", "whisper-large-v3-turbo");
  form.append("file", new Blob([new Uint8Array(10)]), "a.webm");
  const res = await worker.fetch(new Request("https://x/v1/audio/transcriptions",
    { method: "POST", body: form, headers: { Origin: ORIGIN, "X-Stark-Device": DEVICE } }), env());
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(calls[0].init.headers.Authorization, "Bearer gsk_secret");

  const speech = await worker.fetch(new Request("https://x/v1/audio/speech", { method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "X-Stark-Device": DEVICE },
    body: JSON.stringify({ model: "canopylabs/orpheus-arabic-saudi", voice: "abdullah", input: "هلا", response_format: "wav" }) }), env());
  assert.equal(speech.status, 200);
  assert.equal(calls[1].url, "https://api.groq.com/openai/v1/audio/speech");
});

test("unknown paths and wrong methods are refused", async () => {
  const calls = [];
  upstream(calls);
  assert.equal((await worker.fetch(new Request("https://x/v1/files", { method: "POST", headers: { "X-Stark-Device": DEVICE } }), env())).status, 404);
  assert.equal((await worker.fetch(new Request("https://x/v1/chat/completions", { method: "GET", headers: { "X-Stark-Device": DEVICE } }), env())).status, 405);
  assert.equal(calls.length, 0);
});

test("the app's pages may call it; other websites may not", async () => {
  upstream([]);
  const pre = await worker.fetch(new Request("https://x/v1/chat/completions", { method: "OPTIONS",
    headers: { Origin: "capacitor://localhost", "Access-Control-Request-Method": "POST" } }), env());
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "capacitor://localhost");
  assert.match(pre.headers.get("Access-Control-Allow-Headers"), /X-Stark-Device/i);
  const other = await worker.fetch(chat(good, { Origin: "https://evil.example" }), env());
  assert.equal(other.status, 403);
});

test("a health check answers without touching Groq", async () => {
  const calls = [];
  upstream(calls);
  const res = await worker.fetch(new Request("https://x/health"), env());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  assert.equal(calls.length, 0);
});

test("the server is set up without a key: it says so instead of failing oddly", async () => {
  upstream([]);
  const res = await worker.fetch(chat(good), env({ GROQ_API_KEY: "" }));
  assert.equal(res.status, 503);
});

/* ---------- daily allowance and subscriptions ---------- */

function memory() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); } };
}
function space(Cls) {
  const objs = new Map();
  return {
    objs,
    idFromName: (n) => n,
    get: (id) => {
      if (!objs.has(id)) objs.set(id, new Cls({ storage: memory() }));
      const o = objs.get(id);
      return { fetch: (url, init) => o.fetch(new Request(url, init)) };
    },
  };
}
let mod;
async function metered(over = {}) {
  mod = mod || (await import("../server/worker.js"));
  return env({ METER: space(mod.Meter), CODES: space(mod.Codes), OWNER_KEY: "owner-secret-key", ...over });
}
const PHONE_B = "2f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c22";
function get(path, device = DEVICE) {
  return new Request("https://x" + path, { headers: { Origin: ORIGIN, "X-Stark-Device": device } });
}
function post(path, body, headers = {}) {
  return new Request("https://x" + path, { method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "X-Stark-Device": DEVICE, ...headers } });
}
async function makeCodes(e, count = 1, days) {
  const res = await worker.fetch(post("/v1/owner/codes", { count, days }, { Authorization: "Bearer owner-secret-key" }), e);
  return (await res.json()).codes;
}
function at(time, fn) {
  const real = Date.now;
  Date.now = () => time;
  return Promise.resolve(fn()).finally(() => { Date.now = real; });
}

test("a free phone gets 40 messages a day; the 41st is refused without asking Groq", async () => {
  const calls = [];
  upstream(calls);
  const e = await metered();
  let last;
  for (let i = 0; i < 40; i++) last = await worker.fetch(chat(good), e);
  assert.equal(last.status, 200);
  assert.equal(last.headers.get("X-Stark-Left"), "0");
  assert.equal(last.headers.get("X-Stark-Plan"), "free");
  const over = await worker.fetch(chat(good), e);
  assert.equal(over.status, 429);
  const body = await over.json();
  assert.equal(body.error.code, "daily_limit");
  assert.equal(body.error.limit, 40);
  assert.equal(calls.length, 40);
});

test("an answer Groq could not give does not use up a message", async () => {
  upstream([], () => new Response("{}", { status: 429 }));
  const e = await metered();
  for (let i = 0; i < 45; i++) await worker.fetch(chat(good), e);
  const plan = await (await worker.fetch(get("/v1/plan"), e)).json();
  assert.equal(plan.used, 0);
});

test("the count starts again the next day, at midnight in Baghdad", async () => {
  upstream([]);
  const e = await metered({ FREE_DAILY: "2" });
  const evening = Date.parse("2026-12-19T20:30:00Z");     // 23:30 in Baghdad
  await at(evening, async () => {
    await worker.fetch(chat(good), e);
    await worker.fetch(chat(good), e);
    assert.equal((await worker.fetch(chat(good), e)).status, 429);
  });
  await at(evening + 40 * 60e3, async () => {               // 00:10 in Baghdad
    assert.equal((await worker.fetch(chat(good), e)).status, 200);
  });
});

test("only the owner can make subscription codes", async () => {
  const e = await metered();
  const wrong = await worker.fetch(post("/v1/owner/codes", { count: 2 }, { Authorization: "Bearer guess" }), e);
  assert.equal(wrong.status, 401);
  const none = await worker.fetch(post("/v1/owner/codes", { count: 2 }), e);
  assert.equal(none.status, 401);
  const codes = await makeCodes(e, 3);
  assert.equal(codes.length, 3);
  for (const c of codes) assert.match(c, /^STARK-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(new Set(codes).size, 3);
  const unset = await worker.fetch(post("/v1/owner/codes", { count: 1 }, { Authorization: "Bearer x" }), await metered({ OWNER_KEY: "" }));
  assert.equal(unset.status, 503);
});

test("a code opens 200 messages a day for 30 days", async () => {
  upstream([]);
  const e = await metered();
  const [code] = await makeCodes(e);
  const now = Date.parse("2026-12-19T10:00:00Z");
  await at(now, async () => {
    const res = await worker.fetch(post("/v1/redeem", { code: code.toLowerCase().replace(/-/g, " ") }), e);
    assert.equal(res.status, 200);
    const plan = await res.json();
    assert.equal(plan.plan, "pro");
    assert.equal(plan.limit, 200);
    assert.equal(plan.until, now + 30 * 86400e3);
    for (let i = 0; i < 200; i++) assert.equal((await worker.fetch(chat(good), e)).status, 200);
    assert.equal((await worker.fetch(chat(good), e)).status, 429);
  });
  await at(now + 31 * 86400e3, async () => {
    const plan = await (await worker.fetch(get("/v1/plan"), e)).json();
    assert.equal(plan.plan, "free");
    assert.equal(plan.limit, 40);
  });
});

test("a wrong code is refused and changes nothing", async () => {
  const e = await metered();
  const res = await worker.fetch(post("/v1/redeem", { code: "STARK-AAAA-BBBB-CCCC" }), e);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "unknown");
  const plan = await (await worker.fetch(get("/v1/plan"), e)).json();
  assert.equal(plan.plan, "free");
});

test("a code follows its owner to a new phone, and the old phone loses it", async () => {
  const e = await metered();
  const [code] = await makeCodes(e);
  await worker.fetch(post("/v1/redeem", { code }), e);
  const moved = await worker.fetch(post("/v1/redeem", { code }, { "X-Stark-Device": PHONE_B }), e);
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).plan, "pro");
  const old = await (await worker.fetch(get("/v1/plan", DEVICE), e)).json();
  assert.equal(old.plan, "free");
  // using it again on the same phone is harmless
  const again = await worker.fetch(post("/v1/redeem", { code }, { "X-Stark-Device": PHONE_B }), e);
  assert.equal((await again.json()).plan, "pro");
});

test("a code cannot be passed around forever", async () => {
  const e = await metered();
  const [code] = await makeCodes(e);
  const phones = [DEVICE, PHONE_B, "3f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c33", "4f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c44",
    "5f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c55"];
  const statuses = [];
  for (const p of phones) statuses.push((await worker.fetch(post("/v1/redeem", { code }, { "X-Stark-Device": p }), e)).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 400]);
});

test("a second code adds 30 more days to what is left", async () => {
  const e = await metered();
  const [one, two] = await makeCodes(e, 2);
  const now = Date.parse("2026-12-19T10:00:00Z");
  await at(now, () => worker.fetch(post("/v1/redeem", { code: one }), e));
  const later = now + 10 * 86400e3;
  const plan = await at(later, async () => (await worker.fetch(post("/v1/redeem", { code: two }), e)).json());
  assert.equal(plan.until, now + 60 * 86400e3);
});

test("the plan says how to subscribe", async () => {
  const e = await metered({ PRICE: "$5 / month", CONTACT: "https://t.me/example" });
  const plan = await (await worker.fetch(get("/v1/plan"), e)).json();
  assert.equal(plan.free, 40);
  assert.equal(plan.pro, 200);
  assert.equal(plan.price, "$5 / month");
  assert.equal(plan.contact, "https://t.me/example");
});

test("voice has its own daily allowance", async () => {
  upstream([]);
  const e = await metered({ VOICE_FREE_DAILY: "1" });
  const speak = () => worker.fetch(post("/v1/audio/speech", { model: "canopylabs/orpheus-arabic-saudi", voice: "abdullah", input: "هلا" }), e);
  assert.equal((await speak()).status, 200);
  assert.equal((await speak()).status, 429);
  assert.equal((await worker.fetch(chat(good), e)).status, 200);
});
