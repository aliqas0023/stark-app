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

/* ---------- Android: Google's own sign-in window inside the app (no browser, no secret) ---------- */

function nativeGoogle({ consent = true, available = true } = {}) {
  const calls = [];
  return { calls, plugin: {
    available: async () => ({ available }),
    authorize: async (o) => {
      calls.push(o);
      if (!o.interactive && !consent) { const e = new Error("needs_consent"); e.code = "needs_consent"; throw e; }
      return { accessToken: "ya29.native" + calls.length, grantedScopes: o.scopes };
    },
  } };
}

test("on Android, linking happens in Google's own window inside the app, with no browser", async () => {
  const { store, calls, opened } = setup({ replies: (u) => (u.includes("userinfo") ? { email: "ali@example.com" } : {}) });
  const g = nativeGoogle();
  Google.setup({ native: () => g.plugin });
  const r = await Google.link();
  assert.deepEqual(r, { done: true, email: "ali@example.com" });
  assert.equal(opened.length, 0);
  assert.equal(g.calls[0].interactive, true);
  assert.ok(g.calls[0].scopes.includes("https://www.googleapis.com/auth/calendar.events"));
  assert.equal(calls[0].u, "https://www.googleapis.com/oauth2/v3/userinfo");
  assert.equal(calls[0].o.headers.Authorization, "Bearer ya29.native1");
  assert.equal(store.get("stark.google").mode, "native");
  assert.equal(Google.linked(), true);
  assert.equal(Google.email(), "ali@example.com");
  Google.setup({ native: () => null });
});

test("on Android a fresh token is fetched quietly, without showing anything", async () => {
  const { store, clock } = setup();
  const g = nativeGoogle();
  Google.setup({ native: () => g.plugin });
  store.set("stark.google", { mode: "native", access: "ya29.old", exp: clock.now - 1, email: "a@b" });
  assert.equal(await Google.accessToken(), "ya29.native1");
  assert.equal(g.calls[0].interactive, false);
  assert.equal(await Google.accessToken(), "ya29.native1");
  assert.equal(g.calls.length, 1);
  Google.setup({ native: () => null });
});

test("if the person took the permission back in Google, Stark asks to link again", async () => {
  const { store, clock } = setup();
  const g = nativeGoogle({ consent: false });
  Google.setup({ native: () => g.plugin });
  store.set("stark.google", { mode: "native", access: "", exp: 0, email: "a@b" });
  clock.now += 1;
  await assert.rejects(Google.accessToken(), (e) => e.kind === "relink");
  Google.setup({ native: () => null });
});

test("closing Google's window counts as saying no", async () => {
  setup();
  Google.setup({ native: () => ({ available: async () => ({ available: true }),
    authorize: async () => { const e = new Error("denied"); e.code = "denied"; throw e; } }) });
  await assert.rejects(Google.link(), (e) => e.kind === "denied");
  assert.equal(Google.linked(), false);
  Google.setup({ native: () => null });
});

test("a phone without Google Play services uses the browser sheet instead", async () => {
  const { opened } = setup();
  Google.setup({ native: () => nativeGoogle({ available: false }).plugin });
  const r = await Google.link();
  assert.equal(r.done, false);
  assert.match(opened[0], /\/google\/start\?/);
  Google.setup({ native: () => null });
});

test("unlinking on Android asks Google to forget the access", async () => {
  const { store, calls } = setup({ replies: [{ ok: true }] });
  store.set("stark.google", { mode: "native", access: "ya29.live", exp: 1_900_000_000_000, email: "a@b" });
  await Google.unlink();
  assert.equal(Google.linked(), false);
  assert.equal(JSON.parse(calls[0].o.body).token, "ya29.live");
});

/* iPhone: Google's iOS client, no secret anywhere; the phone talks to Google directly. */
const IOS = { clientId: "123-abc.apps.googleusercontent.com", redirect: "com.googleusercontent.apps.123-abc:/oauth2redirect" };
function iphone(posts, reply) {
  Google.setup({ direct: () => IOS, post: async (url, form) => { posts.push({ url, form }); return reply(url, form); } });
}

test("on iPhone, linking opens Google's own page with Stark's iPhone client and a one-time challenge, without the server", async () => {
  const { store, opened } = setup();
  iphone([], () => ({ status: 200, data: {} }));
  const r = await Google.link();
  assert.equal(r.done, false);
  const u = new URL(opened[0]);
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(u.searchParams.get("client_id"), IOS.clientId);
  assert.equal(u.searchParams.get("redirect_uri"), IOS.redirect);
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.match(u.searchParams.get("scope"), /calendar\.events/);
  const pending = store.get("stark.google.pending");
  assert.equal(u.searchParams.get("code_challenge"), crypto.createHash("sha256").update(pending.verifier).digest("base64url"));
  assert.ok(!opened[0].includes(pending.verifier));
  Google.setup({ direct: () => null });
});

test("back on iPhone, the code is swapped with Google directly, with no secret, and the account is remembered", async () => {
  const { store, calls } = setup({ replies: (u) => (u.includes("userinfo") ? { email: "ali@example.com" } : {}) });
  const posts = [];
  iphone(posts, () => ({ status: 200, data: { access_token: "ya29.i", refresh_token: "1//ri", expires_in: 3599 } }));
  await Google.link();
  const { state, verifier } = store.get("stark.google.pending");
  const email = await Google.finish(`${IOS.redirect}?state=${state}&code=4%2F0Xyz&scope=email`);
  assert.equal(email, "ali@example.com");
  assert.equal(posts[0].url, "https://oauth2.googleapis.com/token");
  assert.deepEqual(posts[0].form, { client_id: IOS.clientId, code: "4/0Xyz", code_verifier: verifier,
    grant_type: "authorization_code", redirect_uri: IOS.redirect });
  assert.ok(!calls.some((c) => c.u.startsWith(SERVER)));
  assert.equal(store.get("stark.google").mode, "direct");
  assert.equal(Google.linked(), true);
  Google.setup({ direct: () => null });
});

test("on iPhone an old token is renewed with Google directly; a revoked one asks to link again", async () => {
  const { store, clock } = setup();
  const posts = [];
  let dead = false;
  iphone(posts, () => (dead ? { status: 400, data: { error: "invalid_grant" } } : { status: 200, data: { access_token: "ya29.n", expires_in: 3599 } }));
  store.set("stark.google", { mode: "direct", refresh: "1//ri", access: "", exp: 0, email: "a@b" });
  assert.equal(await Google.accessToken(), "ya29.n");
  assert.deepEqual(posts[0].form, { client_id: IOS.clientId, grant_type: "refresh_token", refresh_token: "1//ri" });
  clock.now += 2 * 3600e3;
  dead = true;
  await assert.rejects(Google.accessToken(), (e) => e.kind === "relink");
  assert.equal(Google.linked(), false);
  Google.setup({ direct: () => null });
});

test("unlinking on iPhone asks Google itself to forget the token", async () => {
  const { store } = setup();
  const posts = [];
  iphone(posts, () => ({ status: 200, data: {} }));
  store.set("stark.google", { mode: "direct", refresh: "1//ri", access: "ya29.i", exp: 1_900_000_000_000, email: "a@b" });
  await Google.unlink();
  assert.equal(Google.linked(), false);
  assert.deepEqual(posts[0], { url: "https://oauth2.googleapis.com/revoke", form: { token: "1//ri" } });
  Google.setup({ direct: () => null });
});

test("both ways back from Google's page are recognised, and nothing else", () => {
  assert.equal(Google.isLinkBack("app.stark.assistant://google?code=1"), true);
  assert.equal(Google.isLinkBack("com.googleusercontent.apps.427610245078-6a9nr9qq815ao36kjojk6d60057ggb5n:/oauth2redirect?code=1"), true);
  assert.equal(Google.isLinkBack("com.googleusercontent.apps.999-evil:/oauth2redirect?code=1"), false);
  assert.equal(Google.isLinkBack("https://example.com"), false);
});

test("the iPhone app answers to its Google client's link back", () => {
  const plist = require("node:fs").readFileSync(require("node:path").join(__dirname, "../ios/App/App/Info.plist"), "utf8");
  assert.match(plist, /<string>com\.googleusercontent\.apps\.427610245078-6a9nr9qq815ao36kjojk6d60057ggb5n<\/string>/);
});

const CAL_TASKS = "email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks";

test("a new link asks Google only for the calendar and tasks (no mail or Drive: Google lets everyone link those freely)", async () => {
  const { opened } = setup();
  Google.setup({ direct: () => ({ clientId: "c.apps", redirect: "com.c:/oauth2redirect" }) });
  await Google.link();
  const scope = new URL(opened[0]).searchParams.get("scope");
  assert.match(scope, /calendar\.events/);
  assert.match(scope, /auth\/tasks/);
  assert.doesNotMatch(scope, /gmail|drive/);
  Google.setup({ direct: () => null });
});

test("mail and Drive stay for an account that was linked with them before; a new account has the calendar and tasks", () => {
  const { store } = setup();
  linkedStore(store, { scope: CAL_TASKS });
  assert.equal(Google.can("calendar"), true);
  assert.equal(Google.can("tasks"), true);
  assert.equal(Google.can("gmail"), false);
  assert.equal(Google.can("drive"), false);
  linkedStore(store, { scope: CAL_TASKS + " https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.readonly" });
  assert.equal(Google.can("gmail"), true);
  assert.equal(Google.can("drive"), true);
  linkedStore(store);   // linked before the app kept what was granted: it was linked with everything
  assert.equal(Google.can("gmail"), true);
  store.del("stark.google");
  assert.equal(Google.can("calendar"), false);
});

test("Android renews its sign-in with the same permissions the account has", async () => {
  const { store } = setup();
  const asked = [];
  const plugin = { available: async () => ({ available: true }),
    authorize: async (o) => { asked.push(o.scopes); return { accessToken: "ya29.n" }; } };
  Google.setup({ native: () => plugin, fetch: async () => new Response(JSON.stringify({ email: "a@b.c" })) });
  await Google.link();
  assert.ok(!asked[0].some((x) => /gmail|drive/.test(x)), "a new link: calendar and tasks");
  assert.equal(Google.can("gmail"), false);
  store.set("stark.google", { mode: "native", access: "old", exp: 0, email: "a@b.c" });   // linked by an older version
  await Google.accessToken();
  assert.ok(asked[1].some((x) => /gmail/.test(x)), "an older link keeps mail");
  Google.setup({ native: () => null });
});
