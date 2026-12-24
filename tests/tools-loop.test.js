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

const pdfSpecs = [{ type: "function", function: { name: "make_pdf", description: "pdf", parameters: { type: "object" } } }];
const geminiFirst = { ...Brain.DEFAULTS, geminiKey: "AIza", groqKey: "gsk_x" };
// like a real network: nothing for a while, and a stop (abort) ends the wait with an error
const later = (ms, resp, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(() => resolve(resp), ms);
  signal.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("stopped", "AbortError")); });
});

test("Gemini gets time to write a long file: it sends nothing until its whole tool call is ready, and is not let go", async () => {
  Brain.resetRest();
  const asked = [];
  const replies = [(sig) => later(150, askFor("make_pdf", { title: "حلول", content: "## 1. a" }), sig), () => stream([text("تم"), end("stop")])];
  const events = await collect(Brain.answer({ settings: geminiFirst, messages: [{ role: "user", content: "حل كل الأسئلة بملف pdf" }],
    tools: { specs: pdfSpecs, run: async () => ({ ok: true }) }, waits: { first: 50, long: 2000 },
    fetchFn: async (u, o) => { asked.push(JSON.parse(o.body).model); return replies.shift()(o.signal); } }));
  assert.deepEqual(asked, ["gemini-4-hydrogen", "gemini-4-hydrogen"], "the same brain wrote it");
  assert.ok(events.some((e) => e.type === "tool" && e.name === "make_pdf"));
});

test("switching brains half way keeps the chat valid: another Gemini gets the bypass signature, Groq gets no Gemini fields", async () => {
  Brain.resetRest();
  const bodies = [];
  const extra = { extra_content: { google: { thought_signature: "sig-hydrogen" } } };
  const replies = [askFor("web_search", { query: "x" }, "g1", extra), new Response("{}", { status: 429 }),
    new Response("{}", { status: 429 }), new Response("{}", { status: 429 }), stream([text("تمام."), end("stop")])];
  await collect(Brain.answer({ settings: geminiFirst, messages: [{ role: "user", content: "دورلي على مصادر واشرح" }],
    tools: { specs, run: async () => "r" }, fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  Brain.resetRest();
  assert.deepEqual(bodies.map((b) => b.model), ["gemini-4-hydrogen", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite", "qwen/qwen3.8-27b"]);
  const callIn = (b) => b.messages.find((m) => m.tool_calls).tool_calls[0];
  assert.equal(callIn(bodies[1]).extra_content.google.thought_signature, "sig-hydrogen", "the same model gets its own signature");
  assert.equal(callIn(bodies[2]).extra_content.google.thought_signature, "skip_thought_signature_validator");
  assert.equal(callIn(bodies[4]).extra_content, undefined, "Groq is not sent Gemini's fields");
  assert.ok(!JSON.stringify(bodies[4].messages).includes("_by"), "nothing of Stark's own bookkeeping is sent");
});

test("earlier PDF parts are replaced by their section titles, so the next round knows where it stopped", async () => {
  const bodies = [];
  const replies = [askFor("make_pdf", { title: "حلول", content: "# حلول\n\n## 1. المصفوفة\nطويل\n\n## 2. المحدد\nطويل", part: 1, total: 4 }),
    stream([text("ok"), end("stop")])];
  await collect(Brain.answer({ settings, messages: [{ role: "user", content: "حل كل الأسئلة بملف" }],
    tools: { specs: pdfSpecs, run: async () => ({ ok: true }) }, fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  const kept = JSON.parse(bodies[1].messages.find((m) => m.tool_calls).tool_calls[0].function.arguments);
  assert.match(kept.content, /## 1\. المصفوفة/);
  assert.match(kept.content, /## 2\. المحدد/);
  assert.doesNotMatch(kept.content, /طويل/);
});

test("when the PDF is finished the answer ends at once, without asking the brain again", async () => {
  let n = 0;
  const events = await collect(Brain.answer({ settings, messages: [{ role: "user", content: "سويلي ملف pdf" }],
    tools: { specs: pdfSpecs, run: async () => ({ ok: true, finished: true, note: "ready" }) },
    fetchFn: async () => { n += 1; return askFor("make_pdf", { title: "a", content: "# a" }); } }));
  assert.equal(n, 1, "one request");
  assert.ok(events.filter((e) => e.type === "text").map((e) => e.text).join("").length > 0, "a short line says it is ready");
  assert.equal(events.at(-1).type, "done");
});

test("if Gemini can't answer a long file, Groq still gets the request with as much of the file as it can take", async () => {
  Brain.resetRest();
  const bodies = [];
  const file = "سؤال ".repeat(8000);
  const replies = [new Response("{}", { status: 429 }), new Response("{}", { status: 429 }), new Response("{}", { status: 429 }),
    stream([text("تمام"), end("stop")])];
  await collect(Brain.answer({ settings: geminiFirst, messages: [{ role: "system", content: "s" }, { role: "user", content: "حل كل الأسئلة\n" + file }],
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  Brain.resetRest();
  const groq = bodies[3];
  assert.equal(groq.model, "qwen/qwen3.8-27b");
  const user = groq.messages.find((m) => m.role === "user").content;
  assert.ok(user.startsWith("حل كل الأسئلة"), "the request is still there");
  assert.ok(user.length <= 13000, `cut to what Groq can take (${user.length})`);
  assert.ok(bodies[0].messages.find((m) => m.role === "user").content.length > 40000, "Gemini got all of it");
});

/* The server's backup brain has no tools of its own: it writes the request, and the app does it. */
const server = { ...Brain.DEFAULTS, groqKey: "", deviceId: "device-1234567890" };
const two = [...specs, { type: "function", function: { name: "open_page", description: "read", parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } } }];
two[0] = { type: "function", function: { ...specs[0].function, parameters: { ...specs[0].function.parameters, required: ["query"] } } };

async function wrote(first, words = "which year?") {
  const ran = [], bodies = [], replies = [stream([text(first.slice(0, 7)), text(first.slice(7)), end("stop")]), stream([text("In 2008."), end("stop")])];
  const events = await collect(Brain.answer({ settings: server, messages: [{ role: "user", content: words }], tools: { specs: two, run: async (name, args) => { ran.push([name, args]); return "ok"; } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  return { ran, bodies, shown: events.filter((e) => e.type === "text").map((e) => e.text).join("") };
}

test("a tool request written as plain text is done, and never shown", async () => {
  for (const first of ['{"name": "web_search", "arguments": {"query": "python 3"}}', '```json\n{"query": "python 3", "top_n": 5}\n```', '{"query": "python 3", "source": "news"}',
    '{"name": "browser.search", "arguments": "{\\"query\\": \\"python 3\\"}"}', '{"name": "web_search", "arguments": {"query": "python 3"}}\n{"name": "open_page", "arguments": {"url": "https://a"}}']) {
    const { ran, bodies, shown } = await wrote(first);
    assert.deepEqual(ran, [["web_search", { query: "python 3" }]], first);
    assert.equal(shown, "In 2008.", first);
    assert.equal(bodies[0].written_tools, true);
  }
});

test("JSON that is an answer stays an answer", async () => {
  for (const [first, words] of [['{"color": "red"}', "x"], ['{"query": "tea"}', "write me a json example"], ["{ is a brace in C.", "x"], ["```python\nprint(1)\n```", "x"]]) {
    const { ran, shown } = await wrote(first, words);
    assert.deepEqual([ran, shown], [[], first], first);
  }
});

test("other names for the web tools are understood, and a broken request goes back as sound JSON", async () => {
  const ran = [], bodies = [];
  const broken = stream([call({ index: 0, id: "a", type: "function", function: { name: "web_search", arguments: '{"query": "te' } }), end("tool_calls")]);
  const replies = [askFor("web.run_browser_query", { query: "tea" }), askFor("browser.open", { url: "https://a.example" }, "c2"), broken, stream([text("ok"), end("stop")])];
  await collect(Brain.answer({ settings, messages: [{ role: "user", content: "tea?" }], tools: { specs: two, run: async (n, a) => { ran.push([n, a]); return "ok"; } },
    fetchFn: async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); } }));
  assert.deepEqual(ran, [["web_search", { query: "tea" }], ["open_page", { url: "https://a.example" }]]);
  assert.equal(bodies[0].written_tools, undefined, "only Stark's server knows it");
  for (const m of bodies.at(-1).messages) for (const c of m.tool_calls || []) JSON.parse(c.function.arguments);
});

test("a job that packs its own material gets each brain's room, whatever words are in it", async () => {
  const rooms = [], models = [];
  const both = { ...server, geminiKey: "AIza-x" };
  const replies = [new Response("busy", { status: 503 }), new Response("busy", { status: 503 }), new Response("busy", { status: 503 }), stream([text("done"), end("stop")])];
  const events = await collect(Brain.answer({ settings: both, fit: (room) => { rooms.push(room); return [{ role: "user", content: "سويلي لعبة " + room }]; },
    fetchFn: async (u, o) => { models.push(JSON.parse(o.body).model); return replies.shift(); } }));
  assert.deepEqual(rooms, [90000, 90000, 90000, 11000]);
  assert.ok(!models.includes("stark/coder"));
  assert.equal(events.at(-1).type, "done");
  Brain.resetRest();
});
