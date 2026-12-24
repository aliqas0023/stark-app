// Work Stark does by himself on the phone: times, what is due, what the phone is asked to show, and doing it.
const test = require("node:test");
const assert = require("node:assert/strict");
const Tasks = require("../www/tasks.js");

const FRIDAY = () => new Date(2026, 11, 25, 9, 0);   // a Friday
function make(over = {}) {
  const w = { now: FRIDAY(), kept: over.kept || [], told: [], scheduled: null, chats: [] };
  Tasks.setup({ store: { get: () => w.kept, set: (v) => { w.kept = structuredClone(v); } }, now: () => new Date(w.now), lang: () => "ar", settings: () => ({ name: "ستارك", userName: "علي" }), title: () => "ملخص الصبح",
    think: async () => "صباح الخير علي.", answer: async () => "الدولار 1500.", research: async () => "تقرير.", day: async () => ({ weather: { temp: 12, min: 8, max: 14 }, place: { city: "Istanbul" } }), search: async () => "",
    keep: (t, text) => { w.chats.push([t.title, text]); return "chat-1"; }, tell: (e) => w.told.push(e), alarms: (t) => { w.scheduled = structuredClone(t); }, ...over });
  return w;
}
const fails = (run, key) => assert.throws(run, (e) => e.key === key || assert.fail(`${e.key || e} instead of ${key}`));

test("times are read the way a brain writes them", () => {
  make();
  const say = (s) => Tasks.describe(Tasks.readWhen(s));
  assert.equal(say("daily 08:00"), "كل يوم الساعة 08:00");
  assert.equal(say("sun,tue 9:30"), "الأحد، الثلاثاء الساعة 09:30");
  assert.equal(say("weekdays 7:15 pm"), "الاثنين، الثلاثاء، الأربعاء، الخميس، الجمعة الساعة 19:15");
  assert.equal(say("every 3 hours"), "كل 3 ساعات");
  assert.equal(say("hourly"), "كل ساعة");
  assert.equal(say("once 2026-12-26 17:00"), "مرة وحدة، السبت 26/12 الساعة 17:00");
  assert.equal(say("tomorrow at 6am"), "مرة وحدة، السبت 26/12 الساعة 06:00");
  assert.equal(say("in 20 minutes"), "مرة وحدة، الجمعة 25/12 الساعة 09:20");
  for (const bad of ["", "soon", "daily 25:00", "every 500 hours"]) assert.throws(() => Tasks.readWhen(bad), Tasks.TaskError, bad);
  make({ lang: () => "en" });
  assert.equal(Tasks.describe(Tasks.readWhen("sun,tue 09:30")), "Sunday, Tuesday at 09:30");
});

test("a task is kept with its next time; what makes no sense is refused with a reason", () => {
  const w = make();
  const t = Tasks.save({ kind: "morning", when: { kind: "days", at: "8:00" } });
  assert.deepEqual([t.title, t.next, t.on], ["ملخص الصبح", "2026-12-26T08:00", true]);
  assert.equal(w.kept.length, 1);
  fails(() => Tasks.save({ kind: "ask", when: { kind: "days", at: "8:00" } }), "tkNeedsWords");
  fails(() => Tasks.save({ kind: "remind", prompt: "x", when: { kind: "once", date: "2026-12-25T08:00" } }), "tkPast");
  fails(() => Tasks.save({ prompt: "x", when: { kind: "every", hours: 0 } }), "tkHours");
  fails(() => Tasks.save({ id: "zzz", on: false }), "tkGone");
  assert.equal(Tasks.save({ id: t.id, on: false }).on, false);
  assert.equal(Tasks.save({ id: t.id, on: true }).next, "2026-12-26T08:00");
  for (let i = 0; i < 19; i++) Tasks.save({ prompt: "x" + i, when: { kind: "every", hours: 1 } });
  fails(() => Tasks.save({ prompt: "one more", when: { kind: "every", hours: 1 } }), "tkTooMany");
});

test("what came due while Stark was closed is done when he opens, but no old reminder and no morning in the evening", async () => {
  const w = make();
  Tasks.save({ kind: "ask", title: "دولار", prompt: "سعر الدولار", when: { kind: "days", at: "10:00" } });
  Tasks.save({ kind: "remind", title: "دوا", prompt: "خذ الدوا", when: { kind: "days", at: "10:00" } });
  Tasks.save({ kind: "morning", title: "صبح", when: { kind: "days", at: "10:00" } });
  assert.deepEqual(Tasks.due(), []);
  w.now = new Date(2026, 11, 25, 20, 0);
  await Tasks.catchUp();
  assert.deepEqual(w.told.map((e) => e.title), ["دولار"]);
  assert.deepEqual(w.chats, [["دولار", "الدولار 1500."]]);
  assert.ok(Tasks.view().every((t) => t.next === "2026-12-26T10:00" && t.on));
  w.now = new Date(2026, 11, 26, 10, 1);
  await Tasks.catchUp();
  assert.deepEqual(w.told.slice(1).map((e) => e.title).sort(), ["دوا", "دولار", "صبح"].sort(), "on time, with Stark open, all three");
  await Tasks.catchUp();
  assert.equal(w.told.length, 4, "and only once");
});

test("a watch says nothing when nothing changed, and is told what it said last time", async () => {
  const asked = [], says = ["الدولار 1500.", "NOTHING_NEW", "صار 1550 بعد ما كان 1500."];
  const w = make({ answer: async (prompt, rules, allowed) => { asked.push([rules, allowed]); return says.shift(); } });
  const t = Tasks.save({ prompt: "سعر الدولار", watch: true, when: { kind: "every", hours: 3 } });
  await Tasks.run(t.id);
  assert.doesNotMatch(asked[0][0], /Last time/);
  assert.ok(asked[0][1].has("web_search") && !asked[0][1].has("make_pdf") && !asked[0][1].has("calendar_add_event"), "it only reads");
  const quiet = await Tasks.run(t.id);
  assert.match(asked[1][0], /Last time[^]*الدولار 1500/);
  assert.equal(quiet.quiet, true);
  assert.deepEqual([w.told.length, Tasks.get(t.id).last.fresh, Tasks.get(t.id).last.text], [1, false, "الدولار 1500."]);
  await Tasks.run(t.id);
  assert.equal(w.told.length, 2);
});

test("when it fails it says so and keeps its last result; deleting it while it works ends it", async () => {
  let gate;
  const w = make({ answer: () => { throw new Error("no net"); }, research: () => new Promise((r) => { gate = r; }) });
  const t = Tasks.save({ prompt: "x", when: { kind: "every", hours: 3 } });
  const e = await Tasks.run(t.id);
  assert.deepEqual([e.ok, Tasks.get(t.id).last.ok, Tasks.get(t.id).chat], [false, false, undefined]);
  const r = Tasks.save({ prompt: "y", kind: "research", when: { kind: "every", hours: 3 } });
  const going = Tasks.run(r.id);
  assert.equal(await Tasks.run(r.id), null, "not twice at once");
  Tasks.remove(r.id);
  gate("report");
  assert.equal(await going, null);
  assert.equal(w.chats.length, 0);
});

test("the morning is told by the brain, or plainly when none answers", async () => {
  const seen = [];
  const w = make({ think: async (rules, data) => { seen.push([rules, data]); return ""; } });
  const t = Tasks.save({ kind: "morning", speak: true, prompt: "وأخبار ريال مدريد", when: { kind: "days", at: "08:00" } });
  const e = await Tasks.run(t.id);
  assert.match(seen[0][0], /talking to علي[^]*Iraqi Arabic/);
  assert.match(seen[0][1], /"temp":12[^]*ريال مدريد/);
  assert.deepEqual([e.text, e.speak, w.told.length], ["Istanbul 12° (8° - 14°).", true, 1]);
});

test("the phone is asked to show a notification at the time, also when Stark is closed", () => {
  const w = make();
  const words = (t) => [t.title, "اضغط"];
  Tasks.save({ kind: "morning", title: "صبح", when: { kind: "days", at: "08:05" } });
  Tasks.save({ kind: "remind", title: "دوا", prompt: "x", when: { kind: "days", at: "21:00", days: [6, 1] } });
  Tasks.save({ kind: "remind", title: "مرة", prompt: "x", when: { kind: "once", date: "2026-12-27T10:00" } });
  Tasks.save({ prompt: "كل ساعة", when: { kind: "every", hours: 1 } });
  const off = Tasks.save({ prompt: "واكفة", when: { kind: "days", at: "10:00" } });
  Tasks.save({ id: off.id, on: false });
  const got = Tasks.notices(w.scheduled, words);
  assert.deepEqual(got.map((n) => [n.title, n.schedule.on || n.schedule.at.getTime()]), [["صبح", { hour: 8, minute: 5 }], ["دوا", { weekday: 3, hour: 21, minute: 0 }], ["دوا", { weekday: 1, hour: 21, minute: 0 }],
    ["مرة", new Date(2026, 11, 27, 10, 0).getTime()]]);
  assert.ok(got.every((n) => n.schedule.allowWhileIdle && n.task));
});

test("he can be asked for it in a chat, and shows it before making it", async () => {
  make();
  assert.equal(Tasks.tool("ذكرني باجر الساعة 5", async () => true), null, "one reminder is a reminder");
  const shown = [];
  let yes = false;
  const tool = Tasks.tool("كل يوم الساعة 8 كلي سعر الدولار", async (lines) => { shown.push(lines); return yes; });
  const args = { title: "الدولار", prompt: "سعر الدولار بالعراق", when: "daily 08:00", kind: "ask" };
  assert.match((await tool.run(args)).error, /chose not/);
  assert.deepEqual([shown[0], Tasks.view().length], [["الدولار", "كل يوم الساعة 08:00", "سعر الدولار بالعراق"], 0]);
  yes = true;
  assert.match((await tool.run(args)).note, /notification and a tap/);
  assert.equal(Tasks.view().length, 1);
  assert.match((await tool.run({ ...args, when: "sometimes" })).error, /not clear/);
});

test("only the beginning of an answer is said aloud, without its signs", () => {
  assert.equal(Tasks.spoken("**السعر** 1500 [[1]](<https://a.example/x>) حسب [البنك](https://b.example).\n\n## التفاصيل\nهواي"), "السعر 1500 حسب البنك.");
});
