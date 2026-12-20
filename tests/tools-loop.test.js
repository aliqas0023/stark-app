// The brain can use tools: it asks for one, the phone runs it, the result goes back, and then it answers.
const test = require("node:test");
const assert = require("node:assert/strict");
const Brain = require("../www/brain.js");

const settings = { ...Brain.DEFAULTS, groqKey: "gsk_x" };

function stream(chunks) {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  const parts = [body.slice(0, 11), body.slice(11, 60), body.slice(60)];
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); } }),
    { status: 200 });
}
const text = (s) => ({ choices: [{ delta: { content: s } }] });
const end = (reason) => ({ choices: [{ delta: {}, finish_reason: reason }] });
const call = (delta) => ({ choices: [{ delta: { tool_calls: [delta] } }] });

function askFor(name, args, id = "call_1", extra) {
  const json = JSON.stringify(args);
  return stream([
    call({ index: 0, id, type: "function", function: { name, arguments: "" }, ...(extra || {}) }),
    call({ index: 0, function: { arguments: json.slice(0, 5) } }),
    call({ index: 0, function: { arguments: json.slice(5) } }),
    end("tool_calls"),
  ]);
}

async function collect(gen) { const out = []; for await (const e of gen) out.push(e); return out; }

const specs = [{ type: "function", function: { name: "web_search", description: "search", parameters: { type: "object", properties: { query: { type: "string" } } } } }];

test("the brain asks for a tool, gets the result, and then answers", async () => {
  const bodies = [], ran = [];
  const replies = [askFor("web_search", { query: "سعر الذهب اليوم" }), stream([text("السعر "), text("كذا."), end("stop")])];
  const events = await collect(Brain.answer({ settings, messages: [{ role: "user", content: "شكد سعر الذهب؟" }],
    tools: { specs, run: async (name, args) => { ran.push({ name, args }); return { results: [{ title: "Gold", url: "https://x" }] }; } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.deepEqual(ran, [{ name: "web_search", args: { query: "سعر الذهب اليوم" } }]);
  assert.deepEqual(bodies[0].tools, specs);
  const second = bodies[1].messages;
  const asked = second.at(-2), answered = second.at(-1);
  assert.equal(asked.role, "assistant");
  assert.equal(asked.tool_calls[0].id, "call_1");
  assert.equal(asked.tool_calls[0].function.name, "web_search");
  assert.equal(asked.tool_calls[0].function.arguments, JSON.stringify({ query: "سعر الذهب اليوم" }));
  assert.equal(answered.role, "tool");
  assert.equal(answered.tool_call_id, "call_1");
  assert.deepEqual(JSON.parse(answered.content), { results: [{ title: "Gold", url: "https://x" }] });
  assert.ok(events.some((e) => e.type === "tool" && e.name === "web_search"));
  assert.equal(events.filter((e) => e.type === "text").map((e) => e.text).join(""), "السعر كذا.");
  assert.equal(events.at(-1).type, "done");
});

test("without tools nothing changes: no tools are sent", async () => {
  let body;
  await collect(Brain.answer({ settings, messages: [], fetchFn: async (u, o) => { body = JSON.parse(o.body); return stream([text("هلا"), end("stop")]); } }));
  assert.equal(body.tools, undefined);
});

test("a tool that fails tells the brain what went wrong instead of stopping", async () => {
  const bodies = [];
  const replies = [askFor("web_search", { query: "x" }), stream([text("ما كدرت أبحث."), end("stop")])];
  const events = await collect(Brain.answer({ settings, messages: [],
    tools: { specs, run: async () => { throw new Error("no internet"); } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.match(bodies[1].messages.at(-1).content, /no internet/);
  assert.equal(events.at(-1).type, "done");
});

test("words written before a tool call are taken back, so the answer reads cleanly", async () => {
  const replies = [stream([text("خليني أدور… "), call({ index: 0, id: "c", type: "function", function: { name: "web_search", arguments: "{}" } }),
    end("tool_calls")]), stream([text("الجواب."), end("stop")])];
  const events = await collect(Brain.answer({ settings, messages: [], tools: { specs, run: async () => "ok" },
    fetchFn: async () => replies.shift() }));
  const kinds = events.map((e) => e.type);
  assert.ok(kinds.indexOf("reset") > kinds.indexOf("text") && kinds.indexOf("reset") < kinds.indexOf("tool"));
});

test("the brain cannot loop on tools forever: the last round must answer", async () => {
  const bodies = [];
  let n = 0;
  const events = await collect(Brain.answer({ settings, messages: [], tools: { specs, run: async () => "again" },
    fetchFn: async (u, o) => {
      const b = JSON.parse(o.body);
      bodies.push(b);
      n += 1;
      return b.tool_choice === "none" ? stream([text("خلص."), end("stop")]) : askFor("web_search", { query: "q" + n }, "c" + n);
    } }));
  assert.equal(events.at(-1).type, "done");
  assert.ok(bodies.length <= 7, `stopped after ${bodies.length} rounds`);
  assert.equal(bodies.at(-1).tool_choice, "none");
});

test("Gemini's thought signature travels back with its tool call", async () => {
  const bodies = [];
  const extra = { extra_content: { google: { thought_signature: "sig123" } } };
  const replies = [askFor("web_search", { query: "x" }, "g1", extra), stream([text("تم."), end("stop")])];
  await collect(Brain.answer({ settings: { ...Brain.DEFAULTS, geminiKey: "AIza" }, messages: [], tools: { specs, run: async () => "r" },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.deepEqual(bodies[1].messages.at(-2).tool_calls[0].extra_content, extra.extra_content);
});

test("if a brain fails half way, the next one carries on with the results already gathered", async () => {
  const bodies = [], ran = [];
  const replies = [askFor("web_search", { query: "x" }), new Response("{}", { status: 429 }), stream([text("تمام."), end("stop")])];
  const events = await collect(Brain.answer({ settings, messages: [], tools: { specs, run: async (n, a) => { ran.push(a); return "r"; } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.equal(ran.length, 1);
  assert.notEqual(bodies[2].model, bodies[0].model);
  assert.equal(bodies[2].messages.at(-1).role, "tool");
  assert.equal(events.at(-1).type, "done");
});

test("a very long tool result is cut down before it goes to the brain", async () => {
  const bodies = [];
  const replies = [askFor("web_search", { query: "x" }), stream([text("ok"), end("stop")])];
  await collect(Brain.answer({ settings, messages: [], tools: { specs, run: async () => "ب".repeat(20000) },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.ok(bodies[1].messages.at(-1).content.length <= 6100);
});

test("arguments that are not valid JSON reach the brain as an error, and the tool is not run", async () => {
  let ran = 0;
  const bodies = [];
  const replies = [stream([call({ index: 0, id: "b", type: "function", function: { name: "web_search", arguments: "{oops" } }), end("tool_calls")]),
    stream([text("ok"), end("stop")])];
  await collect(Brain.answer({ settings, messages: [], tools: { specs, run: async () => { ran += 1; return "r"; } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.equal(ran, 0);
  assert.match(bodies[1].messages.at(-1).content, /not valid JSON/);
});

test("a long PDF written in parts: every part is added, parts do not use up the tool rounds, and the document is not re-sent each round", async () => {
  const bodies = [], ran = [];
  const big = "سؤال ".repeat(400);
  const replies = [];
  for (let i = 1; i <= 7; i++) replies.push(askFor("make_pdf", { title: "حلول", content: `# جزء ${i}\n${big}`, part: i, last: i === 7 }, `call_${i}`));
  replies.push(stream([text("الملف جاهز."), end("stop")]));
  const events = await collect(Brain.answer({ settings, messages: [{ role: "user", content: "حل كل الأسئلة بملف" }],
    tools: { specs: [{ type: "function", function: { name: "make_pdf", description: "pdf", parameters: { type: "object" } } }],
      run: async (name, args) => { ran.push(args.part); return { ok: true }; } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.deepEqual(ran, [1, 2, 3, 4, 5, 6, 7], "all seven parts were made");
  assert.equal(events.filter((e) => e.type === "text").map((e) => e.text).join(""), "الملف جاهز.");
  const last = bodies.at(-1);
  assert.ok(Array.isArray(last.tools), "tools were still offered after seven parts");
  const sent = JSON.stringify(last.messages);
  assert.ok(sent.length < big.length * 2, `earlier parts are not sent again in full (${sent.length} characters)`);
  const firstCall = last.messages.find((m) => m.tool_calls && m.tool_calls[0].function.name === "make_pdf");
  const kept = JSON.parse(firstCall.tool_calls[0].function.arguments);
  assert.equal(kept.title, "حلول");
  assert.equal(kept.part, 1);
});
