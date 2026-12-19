const test = require("node:test");
const assert = require("node:assert/strict");
const Brain = require("../www/brain.js");
const I18n = require("../www/i18n.js");

function sse(pieces, finish = "stop") {
  const lines = pieces.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`);
  lines.push(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\n`, "data: [DONE]\n\n");
  const body = lines.join("");
  // split in odd places, like a real network does
  const parts = [body.slice(0, 7), body.slice(7, 40), body.slice(40)];
  return new Response(new ReadableStream({
    start(c) { parts.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); },
  }), { status: 200 });
}

async function collect(gen) {
  const out = [];
  for await (const ev of gen) out.push(ev);
  return out;
}

const keys = { groqKey: "gsk_x", geminiKey: "AIza_y" };

test("system prompt has the name, Iraqi default and today's date", () => {
  const p = Brain.systemPrompt({ name: "Stark" }, new Date(2026, 11, 18, 21, 5));
  assert.match(p, /Your name is Stark/);
  assert.match(p, /Iraqi Arabic dialect/);
  assert.match(p, /2026-12-18 \(Friday\); the time is 21:05/);
  assert.match(p, /phone/);
});

test("streams Groq's answer and names the source", async () => {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body), auth: opts.headers.Authorization }); return sse(["هلا", " بيك"]); };
  const events = await collect(Brain.answer({ settings: keys, messages: [{ role: "user", content: "هلو" }], fetchFn }));
  assert.equal(events[0].type, "source");
  assert.equal(events[0].model, "qwen/qwen3.8-27b");
  assert.equal(events.filter((e) => e.type === "text").map((e) => e.text).join(""), "هلا بيك");
  assert.equal(events.at(-1).type, "done");
  assert.equal(calls[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(calls[0].auth, "Bearer gsk_x");
  assert.equal(calls[0].body.reasoning_effort, "none");
  assert.equal(calls[0].body.stream, true);
});

test("busy or limited models hand over, all the way to Gemini", async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    const model = JSON.parse(opts.body).model;
    seen.push(model);
    if (url.includes("groq")) return new Response('{"error":{"message":"Rate limit reached"}}', { status: 429 });
    return sse(["من Gemini"]);
  };
  const events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn }));
  assert.deepEqual(seen, [...Brain.GROQ_MODELS, "gemini-flash-latest"]);
  assert.equal(events.find((e) => e.type === "source").provider, "gemini");
});

test("a wrong Groq key skips the other Groq models", async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push(JSON.parse(opts.body).model);
    if (url.includes("groq")) return new Response('{"error":{"message":"Invalid API Key"}}', { status: 401 });
    return sse(["ok"]);
  };
  await collect(Brain.answer({ settings: keys, messages: [], fetchFn }));
  assert.deepEqual(seen, ["qwen/qwen3.8-27b", "gemini-flash-latest"]);
});

test("Gemini refusing the thinking setting is retried without it", async () => {
  const bodies = [];
  const fetchFn = async (url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push(body);
    if (body.reasoning_effort) return new Response('{"error":{"message":"Thinking level is not supported"}}', { status: 400 });
    return sse(["ok"]);
  };
  const events = await collect(Brain.answer({ settings: { geminiKey: "k" }, messages: [], fetchFn }));
  assert.equal(bodies[0].reasoning_effort, "low");
  assert.equal(bodies[1].reasoning_effort, undefined);
  assert.equal(events.at(-1).type, "done");
});

test("pictures go to Gemini first", () => {
  assert.equal(Brain.plan(keys, true)[0].provider, "gemini");
  assert.ok(Brain.plan(keys, true).every((t) => t.provider === "gemini" || t.model.startsWith("qwen/")));
});

test("no keys, no internet, and everything busy each get a plain answer", async () => {
  let events = await collect(Brain.answer({ settings: {}, messages: [] }));
  assert.equal(events[0].type, "error");
  assert.equal(events[0].message, I18n.DICT.ar.nNoKey);
  events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn: async () => { throw new TypeError("Load failed"); } }));
  assert.equal(events.at(-1).message, I18n.DICT.ar.nNet);
  events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn: async () => new Response("{}", { status: 503 }) }));
  assert.equal(events.at(-1).message, I18n.DICT.ar.nAll);
});

test("the plain answers follow the app's language", async () => {
  I18n.setLang("en");
  try {
    const events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn: async () => { throw new TypeError("Load failed"); } }));
    assert.equal(events.at(-1).message, "No internet right now. Check your connection and try again.");
  } finally { I18n.setLang("ar"); }
});

test("a cut-off answer is flagged so the app can carry on", async () => {
  const events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn: async () => sse(["نص"], "length") }));
  assert.ok(events.some((e) => e.type === "truncated"));
});

test("history keeps the newest messages within the budget and pictures only on the last one", () => {
  const history = [];
  for (let i = 0; i < 40; i++) history.push({ role: i % 2 ? "assistant" : "user", content: "x".repeat(600) });
  history.push({ role: "user", content: "هاي الصورة", images: ["AAAA"] });
  const api = Brain.toApi({}, history, new Date());
  assert.equal(api[0].role, "system");
  const total = api.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 1500), 0);
  assert.ok(total <= 12000 + 600);
  assert.ok(api.length < history.length);
  const last = api.at(-1);
  assert.equal(last.content[1].image_url.url, "data:image/jpeg;base64,AAAA");
});

test("speech skips code and splits by language", () => {
  const chunks = Brain.speechChunks("هذا الحل:\n```python\nprint(1)\n```\nThen run it.");
  assert.deepEqual(chunks.map((c) => c.lang), ["ar", "en"]);
  assert.match(chunks[0].text, /الكود موجود بالشاشة/);
  assert.ok(!chunks.some((c) => c.text.includes("print")));
});

test("laptop link round-trips keys and rejects anything else", () => {
  const code = Brain.encodeLink({ v: 1, groq: "gsk_1", gemini: "AIza_2", name: "ستارك", voice_ar: "fahad" });
  const back = Brain.decodeLink("https://stark.example/#stark=" + code);
  assert.deepEqual(back, { groqKey: "gsk_1", geminiKey: "AIza_2", name: "ستارك", voiceAr: "fahad" });
  assert.equal(Brain.decodeLink("https://evil.example/#other=abc"), null);
  assert.equal(Brain.decodeLink("stark=" + Brain.encodeLink({ v: 2, groq: "x" })), null);
  assert.equal(Brain.decodeLink("stark=%%%"), null);
});

// ---------- no keys: the app uses Stark's own server ----------

test("without keys, Groq is reached through Stark's server with the phone's own id and no key", async () => {
  const s = { ...Brain.DEFAULTS, deviceId: "0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11" };
  assert.ok(Brain.plan(s, false).every((t) => t.provider === "groq"));
  assert.ok(Brain.plan(s, false).length > 0);
  const access = Brain.groqAccess(s);
  assert.equal(access.url, Brain.SERVER_URL);
  assert.equal(access.headers["X-Stark-Device"], s.deviceId);
  assert.equal(access.headers.Authorization, undefined);
  const calls = [];
  const fetchFn = async (url, init) => { calls.push({ url, init }); return sse(["هلا"]); };
  const events = [];
  for await (const ev of Brain.answer({ settings: s, messages: [{ role: "user", content: "هلو" }], fetchFn })) events.push(ev);
  assert.equal(calls[0].url, Brain.SERVER_URL + "/chat/completions");
  assert.equal(calls[0].init.headers["X-Stark-Device"], s.deviceId);
  assert.ok(!("Authorization" in calls[0].init.headers));
  assert.ok(events.some((e) => e.type === "text" && e.text === "هلا"));
});

test("a person's own Groq key goes straight to Groq, not through the server", () => {
  const s = { ...Brain.DEFAULTS, groqKey: "gsk_mine", deviceId: "0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11" };
  const access = Brain.groqAccess(s);
  assert.equal(access.url, Brain.GROQ_URL);
  assert.equal(access.headers.Authorization, "Bearer gsk_mine");
  assert.equal(access.headers["X-Stark-Device"], undefined);
});

test("Gemini is only used with a person's own key", () => {
  const s = { ...Brain.DEFAULTS, deviceId: "0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11" };
  assert.ok(Brain.plan(s, false).every((t) => t.provider !== "gemini"));
  assert.ok(Brain.plan(s, true).every((t) => t.provider !== "gemini"));
});

test("the app knows it has a brain when the server is there", () => {
  assert.equal(Brain.hasBrain({ ...Brain.DEFAULTS }), false);
  assert.equal(Brain.hasBrain({ ...Brain.DEFAULTS, deviceId: "0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11" }), true);
  assert.equal(Brain.hasBrain({ ...Brain.DEFAULTS, geminiKey: "AIza" }), true);
});
