// Each person's own Google account on the phone: linking safely, and talking to Google's APIs.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Google = require("../www/google.js");

const SERVER = "https://stark.example.workers.dev/v1";
function memory() {
  const m = new Map();
  return { m, get: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), set: (k, v) => m.set(k, JSON.stringify(v)), del: (k) => m.delete(k) };
}
function setup({ replies = [], now = 1_800_000_000_000 } = {}) {
  const store = memory(), calls = [], opened = [];
  const clock = { now };
  Google.setup({ server: () => SERVER, device: () => "dev-1234567890abcdef", store, now: () => clock.now,
    open: async (u) => { opened.push(u); },
    fetch: async (u, o = {}) => {
      calls.push({ u, o });
      const r = typeof replies === "function" ? replies(u, o) : replies.shift();
      return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200 });
    } });
  return { store, calls, opened, clock };
}
const linkedStore = (store, over = {}) => store.set("stark.google", { refresh: "1//r", access: "ya29.ok", exp: 1_800_000_000_000 + 3600e3,
  email: "ali@example.com", ...over });

test("linking opens Stark's server with a one-time S256 challenge, and keeps the secret half on the phone", async () => {
  const { store, opened } = setup();
  await Google.link();
  const u = new URL(opened[0]);
  assert.equal(u.origin + u.pathname, "https://stark.example.workers.dev/google/start");
  const pending = store.get("stark.google.pending");
  const expected = crypto.createHash("sha256").update(pending.verifier).digest("base64url");
  assert.equal(u.searchParams.get("challenge"), expected);
  assert.equal(u.searchParams.get("state"), pending.state);
  assert.ok(!opened[0].includes(pending.verifier));
  assert.ok(pending.verifier.length >= 43);
});

test("coming back with the right state swaps the code for tokens and remembers the account", async () => {
  const { store, calls } = setup({ replies: [{ access_token: "ya29.a", refresh_token: "1//r", expires_in: 3599, email: "ali@example.com" }] });
  await Google.link();
  const { state, verifier } = store.get("stark.google.pending");
  const email = await Google.finish(`app.stark.assistant://google?state=${state}&code=4%2F0Abc`);
  assert.equal(email, "ali@example.com");
  assert.equal(calls[0].u, SERVER + "/google/token");
  assert.deepEqual(JSON.parse(calls[0].o.body), { code: "4/0Abc", verifier });
  assert.equal(Google.linked(), true);
  assert.equal(store.get("stark.google.pending"), null);
});

test("a link back that this phone did not start is ignored", async () => {
  const { calls } = setup();
  await Google.link();
  await assert.rejects(Google.finish("app.stark.assistant://google?state=someone-elses-state-1234&code=4%2F0Abc"));
  assert.equal(calls.length, 0);
  assert.equal(Google.linked(), false);
});

test("saying no on Google's page is reported as such", async () => {
  const { store } = setup();
  await Google.link();
  const { state } = store.get("stark.google.pending");
  await assert.rejects(Google.finish(`app.stark.assistant://google?state=${state}&error=access_denied`), (e) => e.kind === "denied");
});

test("an old access token is renewed through the server; a dead link asks to link again", async () => {
  let dead = false;
  const { store, calls, clock } = setup({ replies: () => (dead ? new Response("{}", { status: 401 })
    : { access_token: "ya29.new", expires_in: 3599 }) });
  linkedStore(store, { exp: 0 });
  assert.equal(await Google.accessToken(), "ya29.new");
  assert.equal(calls[0].u, SERVER + "/google/refresh");
  assert.equal(await Google.accessToken(), "ya29.new");
  assert.equal(calls.length, 1);
  clock.now += 2 * 3600e3;
  dead = true;
  await assert.rejects(Google.accessToken(), (e) => e.kind === "relink");
  assert.equal(Google.linked(), false);
});

test("today's events come from every shown calendar, all-day first", async () => {
  const { store, calls } = setup({ replies: (u) => {
    if (u.includes("calendarList")) return { items: [{ id: "a@x", summary: "Me", primary: true }, { id: "hidden", selected: false }] };
    return { items: [
      { summary: "Meeting", start: { dateTime: "2026-12-20T15:00:00+03:00" }, end: { dateTime: "2026-12-20T16:00:00+03:00" } },
      { summary: "Holiday", start: { date: "2026-12-20" }, end: { date: "2026-12-21" } },
      { summary: "Gone", status: "cancelled", start: { date: "2026-12-20" } }] };
  } });
  linkedStore(store);
  const list = await Google.events(new Date("2026-12-20T00:00:00Z"), new Date("2026-12-21T00:00:00Z"));
  assert.deepEqual(list.map((e) => e.title), ["Holiday", "Meeting"]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].o.headers.Authorization, "Bearer ya29.ok");
  assert.match(calls[1].u, /calendars\/a%40x\/events/);
});

test("an all-day event ends the day after, as Google expects; a timed one gets the phone's offset", async () => {
  const bodies = [];
  const { store } = setup({ replies: (u, o) => { bodies.push(JSON.parse(o.body)); return { summary: "x", htmlLink: "L" }; } });
  linkedStore(store);
  await Google.addEvent({ title: "Trip", start: "2026-12-24", all_day: true });
  assert.deepEqual(bodies[0].start, { date: "2026-12-24" });
  assert.deepEqual(bodies[0].end, { date: "2026-12-25" });
  await Google.addEvent({ title: "Call", start: "2026-12-24T15:30" });
  assert.match(bodies[1].start.dateTime, /^2026-12-24T15:30:00[+-]\d\d:\d\d$/);
  const s = new Date(bodies[1].start.dateTime), e = new Date(bodies[1].end.dateTime);
  assert.equal(e - s, 3600e3);
});

test("a mail is read in Arabic, from plain text or from HTML", async () => {
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
  const { store } = setup({ replies: [{ payload: { headers: [{ name: "Subject", value: "موعد" }],
    parts: [{ mimeType: "text/html", body: { data: b64("<p>مرحباً&nbsp;علي</p><script>x()</script>") } }] } }] });
  linkedStore(store);
  const m = await Google.mailRead("m1");
  assert.equal(m.subject, "موعد");
  assert.equal(m.body, "مرحباً علي");
});

test("a Drive search with a quote in it cannot break out of the query", async () => {
  const { store, calls } = setup({ replies: [{ files: [] }] });
  linkedStore(store);
  await Google.driveSearch("ali's ' or true");
  const q = new URL(calls[0].u).searchParams.get("q");
  assert.match(q, /name contains 'ali\\'s \\' or true'/);
});

test("unlinking forgets the account here and asks Google to forget the token", async () => {
  const { store, calls } = setup({ replies: [{ ok: true }] });
  linkedStore(store);
  await Google.unlink();
  assert.equal(Google.linked(), false);
  assert.equal(calls[0].u, SERVER + "/google/revoke");
  assert.equal(JSON.parse(calls[0].o.body).token, "1//r");
});
