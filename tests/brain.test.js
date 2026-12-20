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

test("the brain on the phone gets a short prompt that stays the same all day, so it never re-reads it", () => {
  const morning = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 19, 9, 0), { local: true });
  const night = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 19, 23, 59), { local: true });
  const full = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 19, 9, 0));
  assert.equal(morning, night);
  assert.match(morning, /2026-12-19 \(Saturday\)/);
  assert.match(morning, /Your name is Stark/);
  assert.match(morning, /أنا/);                          // still told who is "I" and who is "you"
  assert.match(morning, /إنت/);
  assert.match(morning, /Iraqi Arabic/);
  assert.ok(morning.length < full.length * 0.7, `${morning.length} vs ${full.length}`);
  const msgs = Brain.toApi(Brain.DEFAULTS, [{ role: "user", content: "هلا" }], new Date(2026, 11, 19, 9, 0), { local: true });
  assert.equal(msgs[0].content, morning);
});

test("the brain on the phone is given no sample replies: a small model copies them word for word", () => {
  const p = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 20, 9, 0), { local: true });
  assert.doesNotMatch(p, /[«»]/, "no quoted Arabic sample lines");
  assert.doesNotMatch(p, /شلونك|هلا بيك/);
  assert.match(p, /answer it|Answer the/i);
});

test("Stark's own manner is warm and easy-going, not dry", () => {
  const p = Brain.DEFAULTS.personality;
  assert.doesNotMatch(p, /جاد|ما تستخدم نكت/);
  assert.match(p, /ودود|دافئ/);
  const full = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 20, 9, 0));
  assert.match(full, /warm/i);
});

test("a personality saved before still being the old default is brought up to the new one; their own words are kept", () => {
  const OLD = "أنت Stark، مساعد ذكي وجاد. أسلوبك عقلاني ودقيق ومنظم: تفكر بالسؤال قبل ما تجاوب، تشرح بوضوح وبخطوات، وتعطي حلول عملية وكود نظيف ومشروح. ما تستخدم نكت ولا مزاح ولا إيموجي. إذا ما متأكد من شي، تكول بصراحة.";
  assert.equal(Brain.upgradePersonality(OLD), Brain.DEFAULTS.personality);
  assert.equal(Brain.upgradePersonality("كون مختصر"), "كون مختصر");
  assert.equal(Brain.upgradePersonality(""), "");
  const p = Brain.systemPrompt({ personality: OLD }, new Date(2026, 11, 20, 9, 0));
  assert.ok(p.includes(Brain.DEFAULTS.personality));
});

test("the brain is told to write math as LaTeX the app draws, and never to cram it into tables", () => {
  const full = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 20, 9, 0));
  assert.match(full, /LaTeX/);
  assert.match(full, /\$\$/);
  assert.match(full, /table/i);
});

test("the brain knows what Stark can do in the app, so it never says it cannot make a file", () => {
  const full = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 20, 9, 0), { tools: true });
  assert.match(full, /make_pdf/);
  assert.match(full, /PDF/);
  assert.match(full, /never (say|claim)/i);
});

test("streams Groq's answer and names the source", async () => {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body), auth: opts.headers.Authorization }); return sse(["هلا", " بيك"]); };
  const events = (await collect(Brain.answer({ settings: { groqKey: "gsk_x" }, messages: [{ role: "user", content: "هلو" }], fetchFn })))
    .filter((e) => e.type !== "trying");
  assert.equal(events[0].type, "source");
  assert.equal(events[0].model, "qwen/qwen3.8-27b");
  assert.equal(events.filter((e) => e.type === "text").map((e) => e.text).join(""), "هلا بيك");
  assert.equal(events.at(-1).type, "done");
  assert.equal(calls[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(calls[0].auth, "Bearer gsk_x");
  assert.equal(calls[0].body.reasoning_effort, "none");
  assert.equal(calls[0].body.stream, true);
});

test("with the person's own Gemini key, Gemini's newest free brains answer first, Groq after them", () => {
  const order = Brain.plan(keys, false).map((t) => t.model);
  assert.deepEqual(order.slice(0, 3), ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  assert.deepEqual(order.slice(3), Brain.GROQ_MODELS);
  assert.equal(Brain.plan({ geminiKey: "k" }, false, true)[0].model, "gemini-4-hydrogen", "building too");
});

test("when Gemini's allowance for today is used up, the next Gemini and then Groq answer, and a spent one rests", async () => {
  Brain.resetRest();
  const seen = [];
  const fetchFn = async (url, opts) => {
    const model = JSON.parse(opts.body).model;
    seen.push(model);
    if (model === "gemini-4-hydrogen" || model === "gemini-3.8-flash") {
      return new Response('{"error":{"message":"Resource has been exhausted (e.g. check quota)."}}', { status: 429 });
    }
    return sse(["تمام"]);
  };
  const events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn }));
  assert.deepEqual(seen, ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  assert.equal(events.find((e) => e.type === "source").model, "gemini-3.5-flash-lite");
  seen.length = 0;
  await collect(Brain.answer({ settings: keys, messages: [], fetchFn }));
  assert.deepEqual(seen, ["gemini-3.5-flash-lite"], "the spent ones are not asked again right away");
  Brain.resetRest();
});

test("busy or limited models hand over, all the way from Gemini to Groq", async () => {
  Brain.resetRest();
  const seen = [];
  const fetchFn = async (url, opts) => {
    const model = JSON.parse(opts.body).model;
    seen.push(model);
    if (!url.includes("groq")) return new Response('{"error":{"message":"quota"}}', { status: 429 });
    return sse(["من Groq"]);
  };
  const events = await collect(Brain.answer({ settings: keys, messages: [], fetchFn }));
  assert.deepEqual(seen, ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite", "qwen/qwen3.8-27b"]);
  assert.equal(events.find((e) => e.type === "source").provider, "groq");
  Brain.resetRest();
});

test("a wrong Groq key skips the other Groq models", async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push(JSON.parse(opts.body).model);
    if (url.includes("groq")) return new Response('{"error":{"message":"Invalid API Key"}}', { status: 401 });
    return sse(["ok"]);
  };
  await collect(Brain.answer({ settings: { groqKey: "gsk_x" }, messages: [], fetchFn }));
  assert.deepEqual(seen, ["qwen/qwen3.8-27b"]);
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
  assert.ok(total <= 16000 + 600);   // room for an attached file and a few follow-ups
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

/* ---------- the day's allowance on Stark's server ---------- */

const viaServer = { ...Brain.DEFAULTS, deviceId: "0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11" };
const limitReply = (plan = "free", limit = 40) => new Response(JSON.stringify({ error: { message: "daily limit reached",
  code: "daily_limit", plan, limit } }), { status: 429, headers: { "Content-Type": "application/json" } });

test("when the day's free messages run out it says so plainly and stops trying", async () => {
  const calls = [];
  const events = await collect(Brain.answer({ settings: viaServer, messages: [],
    fetchFn: async (u, o) => { calls.push(u); return limitReply(); } }));
  const last = events.at(-1);
  assert.equal(last.type, "error");
  assert.equal(last.limit, true);
  assert.equal(last.plan, "free");
  assert.equal(last.message, I18n.t("nLimitFree", { n: 40, pro: 200 }));
  assert.equal(calls.length, 1);
});

test("a subscriber who used the day's 200 is told they renew at midnight", async () => {
  const events = await collect(Brain.answer({ settings: viaServer, messages: [], fetchFn: async () => limitReply("pro", 200) }));
  assert.equal(events.at(-1).message, I18n.t("nLimitPro", { n: 200 }));
});

test("with the server out for the day, an own Gemini key still answers", async () => {
  const s = { ...viaServer, geminiKey: "AIza_y" };
  const events = await collect(Brain.answer({ settings: s, messages: [],
    fetchFn: async (u) => (u.includes("generativelanguage") ? sse(["هلا"]) : limitReply()) }));
  assert.equal(events.at(-1).type, "done");
  assert.equal(events.at(-1).provider, "gemini");
});

test("Groq being busy is not mistaken for the daily limit", async () => {
  let n = 0;
  const events = await collect(Brain.answer({ settings: viaServer, messages: [],
    fetchFn: async () => (++n === 1 ? new Response("{}", { status: 429 }) : sse(["تمام"])) }));
  assert.equal(events.at(-1).type, "done");
  assert.equal(n, 2);
});

test("how many messages are left today is passed on to the app", async () => {
  const events = await collect(Brain.answer({ settings: viaServer, messages: [], fetchFn: async () => {
    const r = sse(["هلا"]);
    return new Response(r.body, { status: 200, headers: { "X-Stark-Left": "3", "X-Stark-Plan": "free" } });
  } }));
  const left = events.find((e) => e.type === "left");
  assert.deepEqual(left, { type: "left", left: 3, plan: "free" });
});

test("a subscription code is sent to the server with the phone's id", async () => {
  const calls = [];
  const r = await Brain.redeem(viaServer, " stark-abcd-efgh-jkmn ", async (u, o) => {
    calls.push({ u, o });
    return new Response(JSON.stringify({ plan: "pro", limit: 200, until: 1800000000000 }), { status: 200 });
  });
  assert.equal(r.ok, true);
  assert.equal(r.plan.plan, "pro");
  assert.equal(calls[0].u, Brain.SERVER_URL + "/redeem");
  assert.equal(calls[0].o.headers["X-Stark-Device"], viaServer.deviceId);
  assert.equal(JSON.parse(calls[0].o.body).code, "stark-abcd-efgh-jkmn");
});

test("a refused code gets a clear reason", async () => {
  const refuse = (code) => async () => new Response(JSON.stringify({ error: { code } }), { status: 400 });
  assert.equal((await Brain.redeem(viaServer, "STARK-AAAA-BBBB-CCCC", refuse("unknown"))).message, I18n.t("codeUnknown"));
  assert.equal((await Brain.redeem(viaServer, "STARK-AAAA-BBBB-CCCC", refuse("expired"))).message, I18n.t("codeExpired"));
  assert.equal((await Brain.redeem(viaServer, "STARK-AAAA-BBBB-CCCC", refuse("used"))).message, I18n.t("codeUsed"));
  const offline = await Brain.redeem(viaServer, "STARK-AAAA-BBBB-CCCC", async () => { throw new TypeError("Load failed"); });
  assert.equal(offline.message, I18n.t("nNet"));
});

test("the owner's key goes only to the code-making address", async () => {
  const calls = [];
  const r = await Brain.makeCodes("owner-key-123", 2, async (u, o) => {
    calls.push({ u, o });
    return new Response(JSON.stringify({ codes: ["STARK-AAAA-BBBB-CCCC", "STARK-DDDD-EEEE-FFFF"] }), { status: 200 });
  });
  assert.deepEqual(r.codes, ["STARK-AAAA-BBBB-CCCC", "STARK-DDDD-EEEE-FFFF"]);
  assert.equal(calls[0].u, Brain.SERVER_URL + "/owner/codes");
  assert.equal(calls[0].o.headers.Authorization, "Bearer owner-key-123");
  const wrong = await Brain.makeCodes("nope", 1, async () => new Response("{}", { status: 401 }));
  assert.equal(wrong.message, I18n.t("ownerNotOwner"));
});

test("the phone can ask the server for its plan", async () => {
  const p = await Brain.getPlan(viaServer, async (u, o) => {
    assert.equal(u, Brain.SERVER_URL + "/plan");
    assert.equal(o.headers["X-Stark-Device"], viaServer.deviceId);
    return new Response(JSON.stringify({ plan: "free", used: 5, limit: 40, free: 40, pro: 200 }), { status: 200 });
  });
  assert.equal(p.used, 5);
  assert.equal(await Brain.getPlan({ ...viaServer, deviceId: "" }, async () => { throw new Error("should not ask"); }), null);
});

/* ---------- files and tools in what the brain receives ---------- */

test("an attached file rides along with the message it came with", () => {
  const history = [{ role: "user", content: "لخّصه", files: [{ name: "r.pdf", block: "[Attached file: r.pdf (PDF, 2 pages)]\n<<<\nنص\n>>>" }] }];
  const api = Brain.toApi(Brain.DEFAULTS, history, new Date(2026, 11, 19, 9, 0));
  assert.equal(api.at(-1).content, "لخّصه\n\n[Attached file: r.pdf (PDF, 2 pages)]\n<<<\nنص\n>>>");
});

test("a file sent without any words still reaches the brain", () => {
  const api = Brain.toApi(Brain.DEFAULTS, [{ role: "user", content: "", files: [{ name: "a.txt", block: "BLOCK" }] }], new Date());
  assert.equal(api.at(-1).content, "BLOCK");
});

test("the brain is told how to use tools only when it has them", () => {
  const without = Brain.toApi(Brain.DEFAULTS, [{ role: "user", content: "هلو" }], new Date());
  const withTools = Brain.toApi(Brain.DEFAULTS, [{ role: "user", content: "هلو" }], new Date(), { tools: true });
  assert.doesNotMatch(without[0].content, /web_search/);
  assert.match(withTools[0].content, /web_search/);
  assert.match(withTools[0].content, /never invent/i);
});

/* ---------- careful Arabic ---------- */

test("the brain is told who is 'I' and who is 'you' in Arabic, with a wrong and a right example", () => {
  const p = Brain.systemPrompt(Brain.DEFAULTS, new Date());
  assert.match(p, /first person/);
  assert.match(p, /عندك أي سؤال/);
  assert.match(p, /عندي أي استفسار/);
  assert.match(p, /greet/i);
});

test("answers are asked for with calm sampling, so the dialect stays tidy", async () => {
  const bodies = [];
  await collect(Brain.answer({ settings: keys, messages: [], fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return sse(["هلا"]); } }));
  assert.equal(bodies[0].temperature, 0.6);
  assert.equal(bodies[0].top_p, 0.9);
});

/* ---------- building things: the strongest coder first ---------- */

test("asking Stark to build or code something is recognised, in Arabic and English", () => {
  for (const t of ["سويلي لعبة الثعبان", "اريد موقع لمطعمي", "اكتب كود بايثون يحسب المعدل", "صمملي بطاقة دعوة",
    "build me a calculator app", "write a python script", "make a landing page in html"]) {
    assert.equal(Brain.wantsBuild([{ role: "user", content: t }]), true, t);
  }
  for (const t of ["هلا", "شلونك", "شنو الطقس اليوم", "what time is it in Tokyo"]) {
    assert.equal(Brain.wantsBuild([{ role: "user", content: t }]), false, t);
  }
  assert.equal(Brain.wantsBuild([{ role: "user", content: [{ type: "text", text: "سويلي تطبيق ملاحظات" }] }]), true);
});

test("for building, Stark's server tries the coder first, then the big model; your own key never uses the coder", () => {
  const p = Brain.plan(viaServer, false, true).map((t) => t.model);
  assert.equal(p[0], "stark/coder");
  assert.ok(p.indexOf("openai/gpt-oss-120b") < p.indexOf("qwen/qwen3.8-27b"));
  assert.ok(!Brain.plan(viaServer, false, false).some((t) => t.model === "stark/coder"));
  assert.ok(!Brain.plan({ ...viaServer, groqKey: "gsk_mine" }, false, true).some((t) => t.model === "stark/coder"));
});

test("the coder gets room for a whole app; the big model thinks harder when building", async () => {
  const bodies = [];
  let n = 0;
  const fetchFn = async (u, o) => { bodies.push(JSON.parse(o.body)); n++; return n === 1 ? new Response("{}", { status: 429 }) : sse(["<html>"]); };
  await collect(Brain.answer({ settings: viaServer, messages: [{ role: "user", content: "سويلي لعبة" }], fetchFn }));
  assert.equal(bodies[0].model, "stark/coder");
  assert.equal(bodies[0].reasoning_effort, undefined);
  assert.equal(bodies[0].max_completion_tokens, 8192);
  assert.equal(bodies[1].model, "openai/gpt-oss-120b");
  assert.equal(bodies[1].reasoning_effort, "medium");
});

test("the online brain is told to deliver a build as one working page the app can run", () => {
  const p = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 20, 10, 0));
  assert.match(p, /```html/);
  assert.match(p, /self-contained/);
  assert.match(p, /```python/);
});

test("a brain that says nothing for too long is let go, and the next one answers (no endless waiting)", async () => {
  Brain.resetRest();
  const seen = [];
  const silent = () => new Response(new ReadableStream({ start() {} }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
  const fetchFn = async (url, opts) => {
    const model = JSON.parse(opts.body).model;
    seen.push(model);
    if (model === "gemini-4-hydrogen") {
      return new Promise((resolve, reject) => {
        opts.signal.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")));
      });                                               // never even answers
    }
    if (model === "gemini-3.8-flash") return silent();  // answers, then says nothing
    return sse(["تمام"]);
  };
  const started = Date.now();
  const events = await collect(Brain.answer({ settings: keys, messages: [{ role: "user", content: "اشرحلي المصفوفات بالتفصيل مع أمثلة" }],
    fetchFn, waits: { first: 60, long: 60 } }));
  assert.ok(Date.now() - started < 2000, "moved on quickly");
  assert.deepEqual(seen, ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
  assert.equal(events.filter((e) => e.type === "text").map((e) => e.text).join(""), "تمام");
  assert.ok(!events.some((e) => e.type === "error"));
  const log = Brain.recent();
  assert.deepEqual(log.slice(-3).map((l) => [l.model, l.result]),
    [["gemini-4-hydrogen", "slow"], ["gemini-3.8-flash", "slow"], ["gemini-3.5-flash-lite", "ok"]]);
});

test("small talk goes to the quickest brain; real work goes to the strongest", () => {
  const hi = [{ role: "user", content: "مرحبا" }];
  const work = [{ role: "user", content: "لخص الحلول وحطها بملف pdf" }];
  assert.equal(Brain.plan(keys, false, false, Brain.isLight(hi))[0].model, "qwen/qwen3.8-27b");
  assert.equal(Brain.plan(keys, false, false, Brain.isLight(work))[0].model, "gemini-4-hydrogen");
  assert.ok(Brain.isLight([{ role: "user", content: "شلونك؟" }]));
  assert.ok(!Brain.isLight([{ role: "user", content: [{ type: "text", text: "شوف" }, { type: "image_url", image_url: { url: "x" } }] }]));
  assert.ok(!Brain.isLight([{ role: "user", content: "x".repeat(400) }]));
  assert.ok(!Brain.isLight([{ role: "user", content: "حل هالمعادلة 2x+3=7" }]));
  assert.equal(Brain.plan({ geminiKey: "k" }, false, false, true)[0].model, "gemini-3.5-flash-lite", "Gemini only: its quickest");
});

test("the brain says who it is asking, so the screen can show it", async () => {
  const events = await collect(Brain.answer({ settings: { groqKey: "gsk_x" }, messages: [{ role: "user", content: "هلو" }],
    fetchFn: async () => sse(["هلا"]) }));
  const trying = events.find((e) => e.type === "trying");
  assert.ok(trying && trying.model === "qwen/qwen3.8-27b" && trying.provider === "groq");
  assert.ok(events.indexOf(trying) < events.findIndex((e) => e.type === "text"));
});

test("what the person asked Stark to remember is in its instructions", () => {
  const p = Brain.systemPrompt({ memory: ["يدرس هندسة", "يحب الشرح المختصر"] }, new Date(2026, 11, 20, 9, 0));
  assert.match(p, /remember/i);
  assert.ok(p.includes("- يدرس هندسة") && p.includes("- يحب الشرح المختصر"));
  assert.doesNotMatch(Brain.systemPrompt({}, new Date(2026, 11, 20, 9, 0)), /asked you to remember/);
});

test("Iraqi stays Iraqi: the brain is told which Gulf and Egyptian words to avoid", () => {
  const p = Brain.systemPrompt(Brain.DEFAULTS, new Date(2026, 11, 20, 9, 0));
  assert.match(p, /وش/);
  assert.match(p, /شنو/);
});

test("with a Gemini key, an earlier attached file stays in the chat for follow-up questions", () => {
  const file = "سؤال ".repeat(6000);   // a 30,000-character file sent earlier
  const history = [{ role: "user", content: "حل هالملف", files: [{ block: file }] }, { role: "assistant", content: "تم" },
    { role: "user", content: "اشرحلي السؤال 7" }];
  const withGemini = Brain.toApi({ ...Brain.DEFAULTS, geminiKey: "AIza" }, history, new Date());
  assert.ok(JSON.stringify(withGemini).includes(file.slice(0, 50)), "Gemini still sees the file");
  const small = Brain.toApi({ ...Brain.DEFAULTS, groqKey: "gsk" }, history, new Date());
  assert.ok(!JSON.stringify(small).includes(file.slice(0, 50)), "small brains keep only what fits");
});

test("trimming never leaves a tool result without the request it answers", () => {
  const msgs = [{ role: "system", content: "s" }, { role: "user", content: "x".repeat(5000) },
    { role: "assistant", content: "y".repeat(5000), tool_calls: [{ id: "a", type: "function", function: { name: "f", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "a", content: "r" }, { role: "assistant", content: "ok" }];
  const kept = Brain.trim(msgs, 3000);
  assert.notEqual(kept[1] && kept[1].role, "tool");
});
