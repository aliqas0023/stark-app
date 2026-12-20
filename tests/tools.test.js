// The tools the brain may use, and the permission each needs.
const test = require("node:test");
const assert = require("node:assert/strict");
const Tools = require("../www/tools.js");

function fakeGoogle(linked = true) {
  const calls = [];
  const g = { calls, linked: () => linked };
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
  assert.deepEqual(names(), ["web_search", "open_page", "today_brief", "make_pdf", "make_image"]);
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
  assert.deepEqual(docs, [{ title: "ملخص الفصل", markdown: "# ملخص\n\n$x^2$" }]);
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
