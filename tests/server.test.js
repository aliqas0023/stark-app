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
  const tools = [{ type: "function", function: { name: "web_search", parameters: { type: "object", properties: {} } } }];
  await worker.fetch(chat({ ...good, tools, n: 9, user: "someone", reasoning_effort: "none" }), env());
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(sent.tools, tools);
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

/* ---------- tools, pictures, Google linking, location ---------- */

test("a request with too many or too large tools is refused", async () => {
  const calls = [];
  upstream(calls);
  const many = Array.from({ length: 30 }, (_, i) => ({ type: "function", function: { name: "t" + i } }));
  assert.equal((await worker.fetch(chat({ ...good, tools: many }), env())).status, 400);
  const huge = [{ type: "function", function: { name: "t", description: "x".repeat(50000) } }];
  assert.equal((await worker.fetch(chat({ ...good, tools: huge }), env())).status, 400);
  assert.equal(calls.length, 0);
});

async function formOf(input) {
  assert.ok(input.multipart && /multipart\/form-data/.test(input.multipart.contentType), "sent as a form");
  return new Response(input.multipart.body, { headers: { "content-type": input.multipart.contentType } }).formData();
}

function ai(calls, out = { image: "QUJD" }) {
  return { run: async (model, input) => { calls.push({ model, input }); return out; } };
}

test("a picture is drawn on the owner's Cloudflare account", async () => {
  const calls = [];
  const e = await metered({ AI: ai(calls) });
  const res = await worker.fetch(post("/v1/image", { prompt: "a calm desert at sunset" }), e);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.image, "QUJD");
  assert.equal(calls[0].model, "@cf/black-forest-labs/flux-2-klein-4b");
  const form = await formOf(calls[0].input);
  assert.equal(form.get("prompt"), "a calm desert at sunset");
  assert.equal(form.get("input_image_0"), null, "a new picture has no reference");
  assert.equal(res.headers.get("X-Stark-Left"), "4");
});

test("editing a picture sends the earlier one as the reference", async () => {
  const calls = [];
  const e = await metered({ AI: ai(calls) });
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString("base64");
  const res = await worker.fetch(post("/v1/image", { prompt: "the same cat, now wearing a red hat", image: jpeg }), e);
  assert.equal(res.status, 200);
  const form = await formOf(calls[0].input);
  assert.equal(form.get("prompt"), "the same cat, now wearing a red hat");
  const ref = form.get("input_image_0");
  assert.ok(ref && ref.size === 9, "the earlier picture went with it");
  const bad = await worker.fetch(post("/v1/image", { prompt: "a cat", image: "x".repeat(900001) }), e);
  assert.equal(bad.status, 400, "a reference that is too big is refused");
});

test("if the newer picture model fails, the older one still draws a new picture", async () => {
  const calls = [];
  const e = await metered({ AI: { run: async (model, input) => {
    calls.push(model);
    if (model.includes("klein")) throw new Error("capacity");
    return { image: "QUJD" };
  } } });
  const res = await worker.fetch(post("/v1/image", { prompt: "a quiet lake" }), e);
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ["@cf/black-forest-labs/flux-2-klein-4b", "@cf/black-forest-labs/flux-1-schnell"]);
});

test("a free phone gets 5 pictures a day", async () => {
  const e = await metered({ AI: ai([]) });
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await worker.fetch(post("/v1/image", { prompt: "a red apple " + i }), e)).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
  // pictures do not use up messages
  upstream([]);
  assert.equal((await worker.fetch(chat(good), e)).status, 200);
});

test("pictures that must not be drawn are refused before reaching the model", async () => {
  const calls = [];
  const e = await metered({ AI: ai(calls) });
  const res = await worker.fetch(post("/v1/image", { prompt: "a nude person" }), e);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "refused");
  assert.equal(calls.length, 0);
  const plan = await (await worker.fetch(get("/v1/plan"), e)).json();
  assert.equal(plan.used, 0);
});

test("without a Workers AI binding pictures say so and use nothing up", async () => {
  const e = await metered();
  const res = await worker.fetch(post("/v1/image", { prompt: "a cat" }), e);
  assert.equal(res.status, 503);
});

const google = { GOOGLE_CLIENT_ID: "cid.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "gsecret" };
const STATE = "abcdefghijklmnop1234";
const CHALLENGE = "a".repeat(43);

test("linking Google starts at Google's own page with this server as the way back", async () => {
  const res = await worker.fetch(new Request(`https://stark.example.workers.dev/google/start?state=${STATE}&challenge=${CHALLENGE}`), env(google));
  assert.equal(res.status, 302);
  const to = new URL(res.headers.get("Location"));
  assert.equal(to.origin + to.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(to.searchParams.get("client_id"), google.GOOGLE_CLIENT_ID);
  assert.equal(to.searchParams.get("redirect_uri"), "https://stark.example.workers.dev/oauth/google");
  assert.equal(to.searchParams.get("code_challenge_method"), "S256");
  assert.equal(to.searchParams.get("state"), STATE);
  assert.equal(to.searchParams.get("access_type"), "offline");
  assert.match(to.searchParams.get("scope"), /calendar\.events/);
  assert.doesNotMatch(to.searchParams.get("scope"), /gmail|drive/, "only what Google lets every app ask for once it is verified");
  assert.ok(!res.headers.get("Location").includes("gsecret"));
});

test("a bad start request or a server without Google set up is refused", async () => {
  assert.equal((await worker.fetch(new Request(`https://x/google/start?state=short&challenge=${CHALLENGE}`), env(google))).status, 400);
  assert.equal((await worker.fetch(new Request(`https://x/google/start?state=${STATE}&challenge=${CHALLENGE}`), env())).status, 503);
});

test("Google's answer is handed back to the app, and only the expected parts of it", async () => {
  const res = await worker.fetch(new Request(`https://x/oauth/google?code=4/0AbC-dEf_123456&state=${STATE}&scope=x`), env(google));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /app\.stark\.assistant:\/\/google\?state=abcdefghijklmnop1234&code=4%2F0AbC-dEf_123456/);
  const denied = await (await worker.fetch(new Request(`https://x/oauth/google?error=access_denied&state=${STATE}`), env(google))).text();
  assert.match(denied, /error=access_denied/);
  const evil = await (await worker.fetch(new Request(`https://x/oauth/google?code=<script>&state=${STATE}`), env(google))).text();
  assert.ok(!evil.includes("<script>&"));
  assert.match(evil, /error=no_code/);
});

test("the one-time code is swapped for tokens with the secret, which never leaves the server", async () => {
  const calls = [];
  const idToken = "x." + Buffer.from(JSON.stringify({ email: "ali@example.com" })).toString("base64url") + ".y";
  upstream(calls, () => new Response(JSON.stringify({ access_token: "ya29.a", expires_in: 3599, refresh_token: "1//r", id_token: idToken,
    scope: "s" }), { status: 200 }));
  const res = await worker.fetch(post("/v1/google/token", { code: "4/0AbC-dEf_123456", verifier: "v".repeat(50) }), env(google));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { access_token: "ya29.a", expires_in: 3599, refresh_token: "1//r", scope: "s", email: "ali@example.com" });
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
  const form = new URLSearchParams(calls[0].init.body);
  assert.equal(form.get("client_secret"), "gsecret");
  assert.equal(form.get("code_verifier"), "v".repeat(50));
  assert.equal(form.get("redirect_uri"), "https://x/oauth/google");
  assert.ok(!JSON.stringify(body).includes("gsecret"));
});

test("an expired Google link asks the phone to link again", async () => {
  upstream([], () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
  const res = await worker.fetch(post("/v1/google/refresh", { refresh_token: "1//old-token" }), env(google));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error.code, "relink");
  upstream([], () => new Response(JSON.stringify({ access_token: "ya29.b", expires_in: 3599 }), { status: 200 }));
  const ok = await (await worker.fetch(post("/v1/google/refresh", { refresh_token: "1//good-token" }), env(google))).json();
  assert.equal(ok.access_token, "ya29.b");
});

test("unlinking tells Google to forget the token", async () => {
  const calls = [];
  upstream(calls, () => new Response("", { status: 200 }));
  const res = await worker.fetch(post("/v1/google/revoke", { token: "1//good-token" }), env(google));
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/revoke");
});

test("the phone can learn roughly where it is, for weather and news", async () => {
  const req = new Request("https://x/v1/where", { headers: { Origin: ORIGIN } });
  Object.defineProperty(req, "cf", { value: { country: "TR", city: "Ankara", latitude: "39.93", longitude: "32.86", timezone: "Europe/Istanbul" } });
  const res = await worker.fetch(req, env());
  assert.deepEqual(await res.json(), { country: "TR", city: "Ankara", region: "", lat: 39.93, lon: 32.86, tz: "Europe/Istanbul" });
});

test("Stark has a public home page, privacy policy and terms (Google needs them before anyone can link)", async () => {
  for (const [path, words] of [["/", ["Stark", "privacy"]], ["/privacy", ["Calendar", "Tasks", "idarb333@gmail.com", "الخصوصية", "delete"]],
    ["/terms", ["Stark", "الشروط"]]]) {
    const res = await worker.fetch(new Request("https://stark.idarb333.workers.dev" + path), env());
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("Content-Type"), /text\/html/);
    const html = await res.text();
    for (const w of words) assert.ok(html.includes(w), `${path} mentions ${w}`);
    assert.match(res.headers.get("Content-Security-Policy"), /default-src 'none'/);
  }
  const privacy = await (await worker.fetch(new Request("https://stark.idarb333.workers.dev/privacy"), env())).text();
  assert.match(privacy, /not sell|لا (?:نبيع|يبيع)/i);
  assert.match(privacy, /Limited Use/);   // Google's API Services User Data Policy wording
});

/* Automatic backup: Cloudflare's own brains on the same account, free each day. */
function sse(chunks) {
  const enc = new TextEncoder();
  return new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); } });
}
function fakeAI(runs, answer = () => sse(['data: {"response":"هلا"}\n\n', "data: [DONE]\n\n"])) {
  return { run: async (model, input) => { runs.push({ model, input }); return answer(model, input); } };
}
async function textOf(res) { return new TextDecoder().decode(new Uint8Array(await res.arrayBuffer())); }

test("when Groq is busy, the server answers from Cloudflare's brain instead, in the same format", async () => {
  const calls = [], runs = [];
  upstream(calls, () => new Response("{}", { status: 429 }));
  const res = await worker.fetch(chat({ ...good, tools: [{ type: "function", function: { name: "web_search", parameters: {} } }] }),
    env({ AI: fakeAI(runs) }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Stark-Backup"), "cloudflare");
  assert.equal(runs[0].model, "@cf/openai/gpt-oss-120b");
  assert.equal(runs[0].input.stream, true);
  assert.equal(runs[0].input.tools, undefined, "tools stay with Groq");
  const out = await textOf(res);
  assert.match(out, /"choices":\[\{"index":0,"delta":\{"content":"هلا"\}/);
  assert.match(out, /data: \[DONE\]/);
});

test("code and design requests go to Cloudflare's strongest coder, and its own stream passes through", async () => {
  const calls = [], runs = [];
  upstream(calls);
  const chunk = 'data: {"choices":[{"index":0,"delta":{"content":"<html>"}}]}\n\n';
  const res = await worker.fetch(chat({ model: "stark/coder", messages: [{ role: "user", content: "سويلي لعبة" },
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "web_search", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", content: "نتيجة" }], stream: true, max_completion_tokens: 9000 }),
  env({ AI: fakeAI(runs, () => sse([chunk, "data: [DONE]\n\n"])) }));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0, "Groq is not asked");
  assert.equal(runs[0].model, "@cf/moonshotai/kimi-k2.7-code");
  assert.ok(runs[0].input.max_tokens <= 8192);
  assert.ok(runs[0].input.messages.every((m) => ["system", "user", "assistant"].includes(m.role)), "tool turns become plain text");
  assert.match(JSON.stringify(runs[0].input.messages), /نتيجة/);
  assert.match(await textOf(res), /<html>/);
});

test("if the coder is unavailable, Cloudflare's next brain answers; if all are used up, the app hears 'busy'", async () => {
  const runs = [];
  const flaky = fakeAI(runs, (model) => { if (model.includes("kimi")) throw new Error("4006: daily free allocation used"); return sse(['data: {"response":"ok"}\n\n']); });
  const res = await worker.fetch(chat({ model: "stark/coder", messages: [{ role: "user", content: "x" }], stream: true }), env({ AI: flaky }));
  assert.equal(res.status, 200);
  assert.deepEqual(runs.map((r) => r.model), ["@cf/moonshotai/kimi-k2.7-code", "@cf/openai/gpt-oss-120b"]);
  const dead = { run: async () => { throw new Error("4006"); } };
  const res2 = await worker.fetch(chat({ model: "stark/coder", messages: [{ role: "user", content: "x" }], stream: true }), env({ AI: dead }));
  assert.equal(res2.status, 429);
});

test("without Cloudflare's brain, Groq being busy is still passed on as before", async () => {
  const calls = [];
  upstream(calls, () => new Response("{}", { status: 429 }));
  const res = await worker.fetch(chat(good), env());
  assert.equal(res.status, 429);
});

/* ---------- Explore's news with pictures, fetched by the server (phones can't always reach Bing themselves) ---------- */

const BING_FEED = `<?xml version="1.0" encoding="utf-8"?><rss xmlns:News="x" version="2.0"><channel>
<item><title>خبر مع صورة</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fexample.com%2fa&amp;c=1</link><description>ملخص &amp; تفاصيل</description><pubDate>Tue, 22 Dec 2026 17:49:08 GMT</pubDate><News:Source>رويترز</News:Source><News:Image>http://www.bing.com/th?id=ONUT.abc-1_x&amp;pid=News</News:Image></item>
<item><title>بلا صورة</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fexample.com%2fb</link><News:Source>BBC</News:Source></item>
</channel></rss>`;

test("the server reads Bing's news feed and gives the phone the stories with pictures it serves itself", async () => {
  const calls = [];
  upstream(calls, () => new Response(BING_FEED, { status: 200, headers: { "Content-Type": "application/rss+xml" } }));
  const res = await worker.fetch(new Request("https://stark.example.workers.dev/v1/news?q=" + encodeURIComponent("العراق") + "&lang=ar",
    { headers: { Origin: ORIGIN } }), env());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 2);
  assert.equal(body.items[0].title, "خبر مع صورة");
  assert.equal(body.items[0].link, "https://example.com/a");
  assert.equal(body.items[0].summary, "ملخص & تفاصيل");
  assert.equal(body.items[0].image, "https://stark.example.workers.dev/v1/img?id=ONUT.abc-1_x");
  assert.equal(body.items[1].image, "");
  const asked = new URL(calls[0].url);
  assert.equal(asked.hostname, "www.bing.com");
  assert.equal(asked.searchParams.get("q"), "العراق");
  assert.equal(asked.searchParams.get("setlang"), "ar");
});

test("a news picture comes through the server, cached, and only Bing's news pictures", async () => {
  const calls = [];
  upstream(calls, () => new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200, headers: { "Content-Type": "image/jpeg" } }));
  const res = await worker.fetch(new Request("https://x/v1/img?id=ONUT.abc-1_x"), env());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/jpeg");
  assert.match(res.headers.get("Cache-Control"), /max-age=\d{4,}/);
  const u = new URL(calls[0].url);
  assert.equal(u.hostname, "www.bing.com");
  assert.equal(u.searchParams.get("id"), "ONUT.abc-1_x");
  assert.equal(u.searchParams.get("w"), "640");
  const bad = await worker.fetch(new Request("https://x/v1/img?id=" + encodeURIComponent("../../etc?x=1")), env());
  assert.equal(bad.status, 400);
});

test("asking for news needs a question", async () => {
  const res = await worker.fetch(new Request("https://x/v1/news?q=", { headers: { Origin: ORIGIN } }), env());
  assert.equal(res.status, 400);
});

test("Google can send people back through Stark's website (an address Google lets us prove is ours)", async () => {
  const site = { ...google, GOOGLE_BACK: "https://stark-ali.pages.dev/oauth/google" };
  const res = await worker.fetch(new Request(`https://stark.example.workers.dev/google/start?state=${STATE}&challenge=${CHALLENGE}`), env(site));
  assert.equal(new URL(res.headers.get("Location")).searchParams.get("redirect_uri"), "https://stark-ali.pages.dev/oauth/google");
  const calls = [];
  upstream(calls, () => new Response(JSON.stringify({ access_token: "a", expires_in: 1, refresh_token: "r" }), { status: 200 }));
  await worker.fetch(post("/v1/google/token", { code: "4/0AbC-dEf_123456", verifier: "v".repeat(50) }), env(site));
  assert.equal(new URLSearchParams(calls[0].init.body).get("redirect_uri"), "https://stark-ali.pages.dev/oauth/google",
    "the code is swapped with the same address it was given for");
});

test("the backup brain is never shown notes it could copy, and learns from words what a tool gave back", async () => {
  const runs = [];
  upstream([], () => new Response("{}", { status: 429 }));
  const messages = [{ role: "system", content: "You are Stark." }, { role: "user", content: "Search it" },
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "web_search", arguments: '{"query":"tea"}' } }] },
    { role: "tool", tool_call_id: "c1", content: "Tea is a plant." }];
  const tools = [{ type: "function", function: { name: "web_search", description: "Search the web.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } }];
  await worker.fetch(chat({ ...good, messages, tools }), env({ AI: fakeAI(runs) }));
  let sent = runs[0].input.messages;
  assert.doesNotMatch(JSON.stringify(sent.filter((m) => m.role === "assistant")), /used|web_search/);
  assert.match(sent.at(-1).content, /web_search[^]*Tea is a plant/);
  assert.match(sent[0].content, /^You are Stark\.[^]*no tools/i);   // an app that can't read written requests: he answers in words
  // an app that can: he is told the tools and how to ask for one
  await worker.fetch(chat({ ...good, messages, tools, written_tools: true }), env({ AI: fakeAI(runs) }));
  sent = runs[1].input.messages;
  assert.match(sent[0].content, /"name"[^]*"arguments"[^]*web_search\(query\)[^]*Search the web/);
  assert.equal(runs[1].input.written_tools, undefined);
  // and with no tools at all nothing is added
  await worker.fetch(chat({ ...good, messages: messages.slice(0, 2) }), env({ AI: fakeAI(runs) }));
  assert.equal(runs[2].input.messages[0].content, "You are Stark.");
});

test("the note about written tools never reaches Groq", async () => {
  const calls = [];
  upstream(calls);
  await worker.fetch(chat({ ...good, written_tools: true }), env());
  assert.ok(!String(calls[0].init ? calls[0].init.body : calls[0].body).includes("written_tools"));
});
