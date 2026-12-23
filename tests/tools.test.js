// The tools the brain may use, and the permission each needs.
const test = require("node:test");
const assert = require("node:assert/strict");
const Tools = require("../www/tools.js");

function fakeGoogle(linked = true) {
  const calls = [];
  const g = { calls, linked: () => linked, can: (k) => linked && (g.has || ["calendar", "tasks", "gmail", "drive"]).includes(k) };
  for (const n of ["events", "addEvent", "tasks", "addTask", "mailSearch", "mailRead", "driveSearch", "driveRead"]) {
    g[n] = async (...a) => { calls.push([n, ...a]); return n === "events" ? [{ title: "Meeting" }] : { ok: n }; };
  }
  return g;
}
function setup({ answers = [], confirm = true, perms = {}, google = fakeGoogle(), device = "dev-1234567890abcdef", fetch } = {}) {
  let settings = { perms };
  const asked = [], confirmed = [], shown = [], docs = [];
  Tools.setup({
    settings: () => settings, save: (p) => { settings = { ...settings, ...p }; },
    server: () => "https://s/v1", device: () => device, google,
    web: { search: async (q) => ({ results: [{ title: q }] }), openPage: async (u) => ({ url: u }) },
    today: { brief: async () => ({ weather: "sunny" }) },
    fetch: fetch || (async () => new Response("{}", { status: 500 })),
    ui: { ask: async (q) => { asked.push(q.group); return answers.shift() || "no"; },
      confirm: async (q) => { confirmed.push(q); return confirm; }, showImage: (b64) => shown.push(b64),
      showDoc: (d) => docs.push(d) },
    t: (k) => k, now: () => new Date(2026, 11, 20, 9, 0),
  });
  return { asked, confirmed, shown, docs, settings: () => settings, google };
}
const names = () => Tools.specs().map((s) => s.function.name);

test("Google tools are offered only when Google is linked; pictures only with Stark's server", () => {
  setup({ google: fakeGoogle(false) });
  assert.deepEqual(names(), ["web_search", "open_page", "today_brief", "make_pdf", "make_file", "make_chart", "remember", "forget", "make_image"]);
  setup();
  assert.ok(names().includes("gmail_search") && names().includes("calendar_add_event"));
  setup({ device: "" });
  assert.ok(!names().includes("make_image"));
});

test("searching the web needs no permission", async () => {
  const { asked } = setup();
  assert.deepEqual(await Tools.run("web_search", { query: "gold" }), { results: [{ title: "gold" }] });
  assert.deepEqual(asked, []);
});

test("the first time Google is needed, Stark asks once for all of it, and it stays allowed", async () => {
  const { asked, settings, google } = setup({ answers: ["always"] });
  const r = await Tools.run("calendar_events", {});
  assert.deepEqual(r.events, [{ title: "Meeting" }]);
  assert.equal(r.from, "2026-12-20");
  assert.deepEqual(settings().perms, { calendar: "always", tasks: "always", gmail: "always", drive: "always" });
  await Tools.run("calendar_events", { from_date: "2026-12-22", days: 3 });
  await Tools.run("gmail_search", { query: "is:unread" });
  await Tools.run("drive_search", { query: "x" });
  await Tools.run("tasks_list", {});
  assert.deepEqual(asked, ["google"]);
  const [, from, to] = google.calls[1];
  assert.equal(to - from, 3 * 86400e3);
});

test("once allowed, nothing is asked again", async () => {
  const { asked } = setup({ perms: { calendar: "always", tasks: "always", gmail: "always", drive: "always" } });
  for (let i = 0; i < 3; i++) await Tools.run("gmail_read", { id: "m" + i });
  assert.deepEqual(asked, []);
});

test("one kind turned off in Settings asks again, and allowing turns it back on without touching the rest", async () => {
  const { asked, settings } = setup({ answers: ["always"], perms: { calendar: "always", tasks: "always", gmail: "always" } });
  await Tools.run("drive_search", { query: "x" });
  assert.deepEqual(asked, ["google"]);
  assert.deepEqual(settings().perms, { calendar: "always", tasks: "always", gmail: "always", drive: "always" });
});

test("saying no means Google is not touched, the brain is told, and nothing is remembered", async () => {
  const { google, settings } = setup({ answers: ["no"] });
  const r = await Tools.run("gmail_search", { query: "x" });
  assert.match(r.error, /did not allow/);
  assert.equal(google.calls.length, 0);
  assert.deepEqual(settings().perms, {});
});

test("adding an event is always shown to the person first, even with calendar allowed", async () => {
  const { confirmed, google } = setup({ perms: { calendar: "always" }, confirm: false });
  const r = await Tools.run("calendar_add_event", { title: "Dentist", start: "2026-12-22T15:00" });
  assert.match(r.error, /chose not to add/);
  assert.equal(google.calls.length, 0);
  assert.deepEqual(confirmed[0].lines, ["Dentist", "2026-12-22 15:00"]);
  setup({ perms: { calendar: "always" }, confirm: true });
  const ok = await Tools.run("calendar_add_event", { title: "Dentist", start: "2026-12-22T15:00" });
  assert.ok(ok.added);
});

test("adding a task is shown first too", async () => {
  const { confirmed, google } = setup({ perms: { tasks: "always" }, confirm: true });
  await Tools.run("tasks_add", { title: "Buy bread", due: "2026-12-21" });
  assert.deepEqual(confirmed[0].lines, ["Buy bread", "2026-12-21"]);
  assert.equal(google.calls[0][0], "addTask");
});

test("an expired Google link becomes a plain instruction for the brain", async () => {
  const google = fakeGoogle();
  google.tasks = async () => { const e = new Error("relink"); e.kind = "relink"; throw e; };
  setup({ google, perms: { tasks: "always" } });
  assert.match((await Tools.run("tasks_list", {})).error, /link Google again/);
});

test("a picture is drawn by Stark's server and shown in the chat", async () => {
  const sent = [];
  const { shown } = setup({ fetch: async (u, o) => { sent.push({ u, o }); return new Response(JSON.stringify({ image: "QUJD" }), { status: 200 }); } });
  const r = await Tools.run("make_image", { prompt: "a red apple on a table" });
  assert.equal(r.ok, true);
  assert.deepEqual(shown, ["QUJD"]);
  assert.equal(sent[0].u, "https://s/v1/image");
  assert.equal(sent[0].o.headers["X-Stark-Device"], "dev-1234567890abcdef");
});

test("when today's pictures are used up, the brain is told to say so", async () => {
  setup({ fetch: async () => new Response(JSON.stringify({ error: { code: "daily_limit", limit: 5 } }), { status: 429 }) });
  assert.match((await Tools.run("make_image", { prompt: "x y z" })).error, /\(5\) are used up/);
});

test("Stark can always make a PDF: no permission and no internet needed; the card appears in the answer", async () => {
  const { docs, asked } = setup({ google: fakeGoogle(false), device: "" });
  assert.ok(names().includes("make_pdf"));
  const r = await Tools.run("make_pdf", { title: "ملخص الفصل", content: "# ملخص\n\n$x^2$" });
  assert.equal(r.ok, true);
  assert.match(r.note, /ready/i);
  assert.deepEqual(docs, [{ title: "ملخص الفصل", markdown: "# ملخص\n\n$x^2$", writing: false }]);
  assert.deepEqual(asked, []);
  assert.equal(Tools.statusKey("make_pdf"), "toolPdf");
});

test("an empty document is not made; the brain is told to write it", async () => {
  const { docs } = setup();
  const r = await Tools.run("make_pdf", { title: "x", content: "  " });
  assert.ok(r.error);
  assert.equal(docs.length, 0);
});

test("a long document comes in parts with the same title and becomes one PDF", async () => {
  const { docs } = setup();
  const a = await Tools.run("make_pdf", { title: "حلول MAT104", content: "# الأسئلة 1-5", part: 1 });
  assert.match(a.note, /next part/i);
  await Tools.run("make_pdf", { title: "حلول MAT104", content: "## الأسئلة 6-10", part: 2 });
  const c = await Tools.run("make_pdf", { title: "حلول MAT104", content: "## الأسئلة 11-15", part: 3, last: true });
  assert.match(c.note, /ready/i);
  assert.equal(docs.length, 1, "one card");
  assert.equal(docs[0].markdown, "# الأسئلة 1-5\n\n## الأسئلة 6-10\n\n## الأسئلة 11-15");
});

test("the colours the user asked for are used when they suit a page; a dark or broken colour is left out", async () => {
  const { docs } = setup();
  await Tools.run("make_pdf", { title: "a", content: "x", accent: "#9C6B30", paper: "#FFF8EE" });
  assert.deepEqual([docs[0].accent, docs[0].paper], ["#9c6b30", "#fff8ee"]);
  await Tools.run("make_pdf", { title: "b", content: "x", accent: "red; background:url(x)", paper: "#101010" });
  assert.equal(docs[1].accent, undefined);
  assert.equal(docs[1].paper, undefined, "a dark page would be hard to read");
  await Tools.run("make_pdf", { title: "c", content: "x", accent: "#fdf6e3" });
  assert.equal(docs[2].accent, undefined, "an accent too pale to read on white is left out");
});

test("Python is offered when the app has it, and runs what the brain wrote", async () => {
  const ran = [];
  setup();
  Tools.setup({ python: async (code) => { ran.push(code); return { output: "42" }; } });
  assert.ok(names().includes("run_python"));
  const r = await Tools.run("run_python", { code: "print(6*7)" });
  assert.deepEqual(r, { output: "42" });
  assert.deepEqual(ran, ["print(6*7)"]);
  assert.equal(Tools.statusKey("run_python"), "toolPython");
  Tools.setup({ python: null });
  assert.ok(!names().includes("run_python"));
});

test("Word, Excel and PowerPoint files come as a card; empty ones are refused", async () => {
  const { docs } = setup();
  assert.ok(names().includes("make_file"));
  let r = await Tools.run("make_file", { kind: "xlsx", title: "ميزانية", sheets: [{ name: "x", rows: [[1]] }], accent: "#2f6fb0" });
  assert.equal(r.ok, true);
  assert.deepEqual(docs[0], { kind: "xlsx", title: "ميزانية", sheets: [{ name: "x", rows: [[1]] }], accent: "#2f6fb0" });
  r = await Tools.run("make_file", { kind: "docx", title: "a", content: "" });
  assert.ok(r.error);
  r = await Tools.run("make_file", { kind: "exe", title: "a" });
  assert.ok(r.error);
  assert.equal(docs.length, 1);
  assert.equal(Tools.statusKey("make_file"), "toolFile");
});

test("a chart is drawn and shown as a picture in the answer", async () => {
  const { shown } = setup();
  Tools.setup({ chart: async (spec) => "JPEG:" + spec.type });
  const r = await Tools.run("make_chart", { type: "pie", labels: ["a", "b"], series: [{ name: "x", values: [1, 2] }] });
  assert.equal(r.ok, true);
  assert.deepEqual(shown, ["JPEG:pie"]);
});

test("Stark remembers what the person asks it to, and forgets it on request", async () => {
  const { settings } = setup();
  assert.ok(names().includes("remember") && names().includes("forget"));
  let r = await Tools.run("remember", { fact: "يدرس هندسة بجامعة إسطنبول" });
  assert.equal(r.ok, true);
  await Tools.run("remember", { fact: "يفضّل الشرح بالعراقي" });
  await Tools.run("remember", { fact: "يفضّل الشرح بالعراقي" });
  assert.deepEqual(settings().memory, ["يدرس هندسة بجامعة إسطنبول", "يفضّل الشرح بالعراقي"], "no repeats");
  r = await Tools.run("forget", { fact: "هندسة" });
  assert.equal(r.ok, true);
  assert.deepEqual(settings().memory, ["يفضّل الشرح بالعراقي"]);
  assert.ok((await Tools.run("remember", { fact: " " })).error);
});

test("reminders: set for a time to come, listed, and cancelled; a past time is refused", async () => {
  const set = [];
  setup();
  Tools.setup({ now: () => new Date(2026, 11, 20, 18, 0), remind: {
    set: async (r) => { set.push(r); return { id: 7 }; },
    list: async () => set.map((r, i) => ({ id: 7 + i, text: r.text, at: r.at })),
    cancel: async (id) => { set.splice(id - 7, 1); return true; } } });
  assert.ok(names().includes("set_reminder"));
  let r = await Tools.run("set_reminder", { text: "اتصل بأمي", at: "2026-12-20T20:30" });
  assert.equal(r.ok, true);
  assert.equal(set[0].text, "اتصل بأمي");
  assert.equal(set[0].at.getHours(), 20);
  assert.equal(set[0].at.getMinutes(), 30);
  r = await Tools.run("set_reminder", { text: "x", at: "2026-12-20T09:00" });
  assert.match(r.error, /past/);
  r = await Tools.run("list_reminders", {});
  assert.equal(r.reminders.length, 1);
  r = await Tools.run("cancel_reminder", { id: 7 });
  assert.equal(r.ok, true);
  assert.equal(set.length, 0);
  Tools.setup({ remind: null });
  assert.ok(!names().includes("set_reminder"), "no reminders without the phone app");
});

test("one answer makes one PDF: parts join even if the brain changes the title or starts again", async () => {
  const { docs } = setup();
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "الجبر الخطي - الجزء الأول", content: "# الجبر الخطي\n\n## 1. أ\nx\n\n## 2. ب\ny", part: 1, total: 4 });
  const b = await Tools.run("make_pdf", { title: "الجبر الخطي - الجزء الثاني", content: "## 3. ج\nz", part: 2 });
  assert.equal(docs.length, 1, "one card");
  assert.equal(docs[0].title, "الجبر الخطي - الجزء الأول");
  assert.match(b.note, /1–3/, "the brain is told what is already written");
  assert.match(b.note, /question 4/i, "and where to carry on");
  assert.equal(docs[0].writing, true, "the card shows it is still being written");
  await Tools.run("make_pdf", { title: "x", content: "## 4. د\nw", part: 1, last: true });
  assert.equal(docs.length, 1, "starting again at part 1 still joins the open PDF");
  assert.equal(docs[0].writing, false);
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "ملف ثاني", content: "## 1. a", part: 2 });
  assert.equal(docs.length, 2, "a new answer starts a new PDF");
});

test("a PDF with missing questions is not finished: the brain is told which to write, and they land in order", async () => {
  const { docs } = setup();
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "حلول", content: "# حلول\n\n## 1. أ\na\n\n## ٢. ب\nb", part: 1, total: 7 });
  let r = await Tools.run("make_pdf", { title: "حلول", content: "## 5. هـ\ne\n\n## 6. و\nf\n\n## الخلاصة\n| س | ج |", part: 2, last: true });
  assert.ok(r.error, "not finished while questions are missing");
  assert.match(r.error, /3, 4, 7/);
  assert.equal(docs[0].writing, true);
  r = await Tools.run("make_pdf", { title: "حلول", content: "## 3. ج\nc\n\n## 4. د\nd\n\n## 7. ز\ng\n\n## 2. ب\nlonger b answer", part: 3, last: true });
  assert.equal(r.ok, true);
  assert.equal(r.finished, true);
  const heads = docs[0].markdown.split("\n").filter((l) => l.startsWith("#"));
  assert.deepEqual(heads, ["# حلول", "## 1. أ", "## 2. ب", "## 3. ج", "## 4. د", "## 5. هـ", "## 6. و", "## 7. ز", "## الخلاصة"]);
  assert.ok(docs[0].markdown.includes("longer b answer") && !docs[0].markdown.includes("\nb\n"), "a question written twice keeps the fuller copy");
});

test("the missing-questions check gives up after two tries, so it can never loop", async () => {
  setup();
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "t", content: "## 1. a\nx", part: 1, total: 3 });
  assert.ok((await Tools.run("make_pdf", { title: "t", content: "## 3. c\nx", part: 2, last: true })).error);
  assert.ok((await Tools.run("make_pdf", { title: "t", content: "## 3. c\nxx", part: 3, last: true })).error);
  const r = await Tools.run("make_pdf", { title: "t", content: "## 3. c\nxxx", part: 4, last: true });
  assert.equal(r.finished, true);
});

test("changing a picture sends the latest one in the chat with the new description", async () => {
  const sent = [];
  setup({ fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return new Response(JSON.stringify({ image: "TkVX" }), { status: 200 }); } });
  Tools.setup({ lastPicture: async () => "T0xE" });
  const spec = Tools.specs().find((s) => s.function.name === "make_image");
  assert.ok(spec.function.parameters.properties.edit, "the brain can ask for a change");
  await Tools.run("make_image", { prompt: "the same apple, now green", edit: true });
  assert.deepEqual(sent[0], { prompt: "the same apple, now green", image: "T0xE" });
  await Tools.run("make_image", { prompt: "a new house" });
  assert.deepEqual(sent[1], { prompt: "a new house" }, "a new picture sends no reference");
  Tools.setup({ lastPicture: async () => null });
  await Tools.run("make_image", { prompt: "the same apple, now blue", edit: true });
  assert.deepEqual(sent[2], { prompt: "the same apple, now blue" }, "no picture yet: it simply draws");
});

test("changing only the colours of a PDF already made is instant: the same document, new colours, no rewriting", async () => {
  const { docs } = setup();
  Tools.setup({ lastDoc: () => ({ title: "ميكانيكا", markdown: "# ميكانيكا\n\n## 1. a", accent: "#9c6b30", paper: "#fffaf3" }) });
  assert.ok(names().includes("restyle_pdf"));
  const r = await Tools.run("restyle_pdf", { text: "#000000" });
  assert.equal(r.finished, true);
  assert.equal(docs.length, 1, "a new card");
  assert.deepEqual(docs[0], { title: "ميكانيكا", markdown: "# ميكانيكا\n\n## 1. a", accent: "#9c6b30", paper: "#fffaf3", text: "#000000", writing: false });
  assert.ok((await Tools.run("restyle_pdf", { text: "#fafafa" })).error, "writing too pale to read is refused");
  Tools.setup({ lastDoc: () => null });
  assert.match((await Tools.run("restyle_pdf", { accent: "#123456" })).error, /no PDF/);
});

test("the writing colour of a new PDF can be chosen, as long as it is dark enough to read", async () => {
  const { docs } = setup();
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "a", content: "x", text: "#1A1A1A" });
  assert.equal(docs[0].text, "#1a1a1a");
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "b", content: "x", text: "#eeeeee" });
  assert.equal(docs[1].text, undefined);
});

test("Stark may change a photo the person sent (background, place, style) keeping the face, never into anything sexual or fake", () => {
  setup();
  const d = Tools.specs().find((s) => s.function.name === "make_image").function.description;
  assert.match(d, /photo the user sent/i);
  assert.match(d, /keep the face/i);
  assert.match(d, /never.*(nude|sexual)/i);
  assert.match(d, /public figures/i);
  assert.doesNotMatch(d, /Never draw sexual content, real people/);
});

test("a heading for a range of questions ('## 6-10') is not taken for question 6", async () => {
  const { docs } = setup();
  Tools.newAnswer();
  await Tools.run("make_pdf", { title: "t", content: "# t\n\n## 1-5\na", part: 1 });
  const r = await Tools.run("make_pdf", { title: "t", content: "## 6-10\nb", part: 2, last: true });
  assert.equal(r.finished, true);
  assert.equal(docs[0].markdown, "# t\n\n## 1-5\na\n\n## 6-10\nb");
});

test("mail and Drive tools are offered only to an account that gave Google permission for them", () => {
  const google = fakeGoogle();
  google.has = ["calendar", "tasks"];
  setup({ google });
  assert.ok(names().includes("calendar_events") && names().includes("tasks_add"));
  assert.ok(!names().some((n) => /^(gmail|drive)_/.test(n)));
});
