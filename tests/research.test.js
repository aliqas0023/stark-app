// Deep research on the phone: planned, searched, read, and written with the numbers of its sources.
const test = require("node:test");
const assert = require("node:assert/strict");
const Research = require("../www/research.js");
const Rank = require("../www/rank.js");

const hit = (n, snippet = "", site = `s${n}.example`) => ({ title: `Page ${n}`, url: `https://${site}/${n}`, snippet, date: `2026-01-0${(n % 9) + 1}` });
function fakeWeb(results, pages = {}) {
  const w = { asked: [], read: [], search: async (q) => { w.asked.push(q); const r = results[q] || results["*"]; return r ? { results: r } : { results: [], error: "cut" }; },
    readMany: async (urls) => { w.read.push(...urls); return urls.map((u) => (pages[u] ? { url: u, title: "", text: pages[u] } : null)); } };
  return w;
}
function brain(answers, seen = [], room = 20000) {
  return (fit) => (async function* () { seen.push(fit(room)); for (const e of answers.shift()) yield typeof e === "string" ? { type: "text", text: e } : e; })();
}
async function run(over) { const out = []; for await (const e of Research.run({ pause: 0, now: () => new Date(2026, 11, 25), ...over })) out.push(e); return out; }

test("the words that ask for it", () => {
  for (const yes of ["سويلي بحث عميق عن القهوة", "ابحثلي عن التضخم بشكل عميق", "do a deep research on tea", "Research this in depth"]) assert.match(yes, Research.ASKED);
  for (const no of ["ابحث عن سعر الذهب", "بحثت البارحة", "deep sea fish"]) assert.doesNotMatch(no, Research.ASKED);
});

test("a whole research, from the plan to a numbered report", async () => {
  const seen = [], long = "The Tigris river is about 1,750 km long and rises in eastern Turkey. ".repeat(10);
  const web = fakeWeb({ "tigris length": [hit(1, "tigris"), hit(2, "tigris river 1,900 km")], "tigris source": [hit(1), hit(3, "Lake Hazar is the tigris source")], "tigris dams": [hit(4, "dams on the tigris")] }, { "https://s1.example/1": long });
  const evs = await run({ question: "How long is the Tigris?", web, ask: brain([['```json\n{"questions": ["Where does it rise?"], "searches": ["tigris length", "tigris source"]}\n```'], ['{"searches": ["tigris dams", "tigris length"]}'],
    ["It is 1,750 km [1], ", "or 1,900 [2][9]. It has dams [4]."]], seen) });
  assert.deepEqual(web.asked, ["tigris length", "tigris source", "tigris dams"]);
  assert.deepEqual(evs.filter((e) => e.type === "step").map((e) => e.key), ["plan", "search", "search", "read", "missing", "search", "read", "write"]);
  assert.match(seen[0][0].content, /Today is 2026-12-25/);
  const { text } = evs.at(-1);
  assert.equal(evs.at(-1).type, "done");
  assert.ok(text.startsWith("It is 1,750 km [[1]](<https://s1.example/1>), or 1,900 [[2]](<https://s2.example/2>). It has dams [[3]](<https://s4.example/4>)."), text);
  assert.match(text, /## Sources\n\n1\. \[Page 1\]\(<https:\/\/s1\.example\/1>\) \(s1\.example · 2026-01-02\)\n2\./);
});

test("Stark's free server gets two questions only, and a day that is used up ends it at once", async () => {
  const seen = [];
  await run({ question: "tea", quick: true, web: fakeWeb({ "*": [hit(1, "tea leaves")] }), ask: brain([['{"searches": ["tea"]}'], ["Tea [1]"]], seen) });
  assert.equal(seen.length, 2);
  const evs = await run({ question: "tea", web: fakeWeb({ "*": [hit(1, "tea")] }), ask: brain([[{ type: "error", message: "used up", limit: true }]]) });
  assert.deepEqual(evs.map((e) => e.type), ["step", "error", "done"]);
});

test("files attached to the message are sources, and the writer is told they are his", async () => {
  const seen = [];
  const evs = await run({ question: "كم طول دجلة؟", quick: true, web: fakeWeb({ "*": [hit(1, "نهر دجلة 1750 كم")] }), files: [{ name: "محاضرة.pdf", text: "طول نهر دجلة 1900 كم وينبع من تركيا حسب المحاضرة الرابعة." }],
    ask: brain([['{"searches": ["دجلة"]}'], ["طوله 1900 [1] أو 1750 [٢]."]], seen) });
  assert.match(seen[1][1].content, /\[1\] محاضرة\.pdf \(the user's own file\)/);
  assert.match(seen[1][0].content, /own files are among the sources: \[1\]/);
  assert.match(evs.at(-1).text, /1900 \[1\] أو 1750 \[\[2\]\]\(<https:\/\/s1\.example\/1>\)[^]*## المصادر\n\n1\. 📄 محاضرة\.pdf \(من ملفاتك\)/);
});

test("no internet and nothing found are said differently, and no report is made up", async () => {
  assert.equal((await run({ question: "x", web: fakeWeb({}), ask: brain([["no plan"]]) })).at(-2).key, "deepNoNet");
  const only = { ...fakeWeb({ "*": [hit(1, "a", "www.youtube.com")] }) };
  assert.equal((await run({ question: "x", web: only, ask: brain([[]]) })).at(-2).key, "deepNothing");
});

test("pressing stop ends it", async () => {
  const ac = new AbortController();
  const web = fakeWeb({ "*": [hit(1, "tea")] });
  const old = web.readMany;
  web.readMany = async (u) => { ac.abort(); return old(u); };
  await assert.rejects(run({ question: "tea", web, signal: ac.signal, ask: brain([["{}"], ["x"]]) }), /stopped/);
});

test("the pack fits its room, every source gets a word, and one site can't fill it", async () => {
  const sources = Array.from({ length: 6 }, (_, n) => Research.source(`S${n}`, { url: `https://s${n}.example/`, passages: Array.from({ length: 10 }, (_, i) => `tigris river fact ${n} ${i} ` + "x".repeat(700)) }));
  const text = Research.pack(sources, ["tigris river"], 6000);
  assert.ok(text.length <= 6000 && sources.every((_, n) => text.includes(`[${n + 1}] S${n}`)));
  const web = fakeWeb({ "*": [hit(1, "a", "same.example"), hit(2, "a", "same.example"), hit(3, "a", "same.example"), hit(4, "a")] });
  await run({ question: "tea", quick: true, web, ask: brain([["{}"], ["Tea [1]"]]) });
  assert.deepEqual(web.read, ["https://same.example/1", "https://same.example/2", "https://s4.example/4"]);
});

test("words meet in Arabic and English whatever their shape", () => {
  assert.deepEqual(Rank.terms("المهندسين والمدرسة إلى الأنهار rivers"), ["مهندس", "مدرسه", "انهار", "river"]);
  const [a, b] = Rank.rank(["طول نهر دجلة"], ["نهر دجلة طوله ١٧٥٠", "وصفة كيك بالشوكولاتة"]);
  assert.ok(a > 1 && b === 0);
  const cut = Rank.pieces("جملة طويلة هنا. ".repeat(300), 500);
  assert.ok(cut.length > 5 && cut.every((p) => p.length <= 760));
});
