// The relay between the owner's phone and laptop: it passes sealed messages it cannot read, and keeps a few for a
// side that is away for a moment.
const test = require("node:test");
const assert = require("node:assert/strict");

let Relay;
test.before(async () => { Relay = (await import("../server/worker.js")).Relay; });

function memory() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); },
    delete: async (k) => { for (const one of [].concat(k)) m.delete(one); },
    list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))),
    _m: m };
}
function socket(side) {
  const s = { side, sent: [], closed: null, att: null, pingAt: null };
  s.send = (m) => s.sent.push(m);
  s.close = (code, why) => { s.closed = [code, why]; };
  s.serializeAttachment = (a) => { s.att = a; };
  s.deserializeAttachment = () => s.att;
  return s;
}
function relayState() {
  const sockets = [];
  return {
    sockets,
    storage: memory(),
    acceptWebSocket: (ws, tags) => { ws.tags = tags; sockets.push(ws); },
    getWebSockets: (tag) => sockets.filter((w) => !w.closed && (!tag || w.tags.includes(tag))),
    getWebSocketAutoResponseTimestamp: (ws) => ws.pingAt,
    setWebSocketAutoResponse: () => {},
  };
}
const TOKEN = "a".repeat(64);
const relayMsgs = (ws) => ws.sent.map((m) => JSON.parse(m)).filter((m) => m.relay);

test("the first phone or laptop to arrive sets the room's lock; a wrong token is turned away", async () => {
  const st = relayState();
  const r = new Relay(st);
  const laptop = socket("laptop");
  assert.equal(await r.join(laptop, "laptop", TOKEN), true);
  const stranger = socket("phone");
  assert.equal(await r.join(stranger, "phone", "b".repeat(64)), false);
  assert.equal(st.getWebSockets("phone").length, 0);
});

test("messages pass between the phone and the laptop as they are", async () => {
  const r = new Relay(relayState());
  const laptop = socket("laptop"), phone = socket("phone");
  await r.join(laptop, "laptop", TOKEN);
  await r.join(phone, "phone", TOKEN);
  await r.message(phone, "v1.sealed-for-laptop");
  await r.message(laptop, "v1.sealed-for-phone");
  assert.ok(laptop.sent.includes("v1.sealed-for-laptop"));
  assert.ok(phone.sent.includes("v1.sealed-for-phone"));
  assert.ok(!phone.sent.includes("v1.sealed-for-laptop"), "nothing comes back to the side that sent it");
});

test("the phone is told whether the laptop is there, and when it comes and goes", async () => {
  const r = new Relay(relayState());
  const phone = socket("phone");
  await r.join(phone, "phone", TOKEN);
  assert.deepEqual(relayMsgs(phone).at(-1), { relay: "status", laptop: false });
  const laptop = socket("laptop");
  await r.join(laptop, "laptop", TOKEN);
  assert.deepEqual(relayMsgs(phone).at(-1), { relay: "status", laptop: true });
  laptop.closed = [1000, ""];
  await r.closed(laptop);
  assert.deepEqual(relayMsgs(phone).at(-1), { relay: "status", laptop: false });
});

test("a message for a side that is away waits for it, a little while only", async () => {
  let now = 1_000_000;
  const r = new Relay(relayState(), {}, () => now);
  const phone = socket("phone");
  await r.join(phone, "phone", TOKEN);
  await r.message(phone, "v1.first");
  now += 11 * 60e3;
  await r.message(phone, "v1.second");
  const laptop = socket("laptop");
  await r.join(laptop, "laptop", TOKEN);
  assert.deepEqual(laptop.sent.filter((m) => m.startsWith("v1.")), ["v1.second"], "old ones are dropped");
});

test("only sealed messages of a sane size pass; anything else is refused", async () => {
  const r = new Relay(relayState());
  const laptop = socket("laptop"), phone = socket("phone");
  await r.join(laptop, "laptop", TOKEN);
  await r.join(phone, "phone", TOKEN);
  await r.message(phone, "hello in the clear");
  await r.message(phone, "v1." + "x".repeat(700 * 1024));
  assert.equal(laptop.sent.filter((m) => !m.startsWith("{")).length, 0);
});

test("the phone can ask if the laptop is still there (its last sign of life)", async () => {
  let now = 5_000_000;
  const r = new Relay(relayState(), {}, () => now);
  const laptop = socket("laptop"), phone = socket("phone");
  await r.join(laptop, "laptop", TOKEN);
  await r.join(phone, "phone", TOKEN);
  laptop.pingAt = new Date(now - 10e3);
  await r.message(phone, JSON.stringify({ relay: "status?" }));
  assert.deepEqual(relayMsgs(phone).at(-1), { relay: "status", laptop: true });
  now += 6 * 60e3;   // later: the laptop went quiet (asleep, or the line dropped without a goodbye)
  laptop.pingAt = new Date(now - 5 * 60e3);
  await r.message(phone, JSON.stringify({ relay: "status?" }));
  assert.deepEqual(relayMsgs(phone).at(-1), { relay: "status", laptop: false });
});

test("the relay's address checks the room and side before anything else", async () => {
  const worker = (await import("../server/worker.js")).default;
  const res = await worker.fetch(new Request("https://x/v1/remote/not-a-room?side=phone&token=" + TOKEN), {});
  assert.equal(res.status, 400);
  const res2 = await worker.fetch(new Request("https://x/v1/remote/" + "c".repeat(32) + "?side=phone&token=" + TOKEN), {});
  assert.equal(res2.status, 426, "it is a WebSocket address");
});

test("Cloudflare makes the relay with its settings second: the relay still has a clock", () => {
  const r = new Relay(relayState(), { RELAY: {}, PER_IP: {} });
  assert.equal(typeof r.now(), "number");
});

const req = (path, init) => new Request("https://relay" + path, init);

test("a phone whose network cuts WebSockets uses plain web requests: it sends, and fetches what waits for it", async () => {
  const r = new Relay(relayState());
  const lap = socket("laptop");
  await r.join(lap, "laptop", TOKEN);
  const room = "/v1/remote/" + "b".repeat(32);
  const sent = await r.fetch(req(room + "/send?side=phone&token=" + TOKEN, { method: "POST", body: JSON.stringify(["v1.one", "v1.two", "plain"]) }));
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { ok: true, laptop: true }, "it hears the laptop is there");
  assert.deepEqual(lap.sent.filter((m) => m.startsWith("v1.")), ["v1.one", "v1.two"], "only sealed messages reach the laptop");
  await r.message(lap, "v1.answer-1");
  await r.message(lap, "v1.answer-2");
  const got = await (await r.fetch(req(room + "/fetch?side=phone&token=" + TOKEN))).json();
  assert.deepEqual(got, { laptop: true, msgs: ["v1.answer-1", "v1.answer-2"] }, "in order");
  const again = await (await r.fetch(req(room + "/fetch?side=phone&token=" + TOKEN))).json();
  assert.deepEqual(again.msgs, [], "each message once");
  const wrong = await r.fetch(req(room + "/fetch?side=phone&token=" + "c".repeat(64)));
  assert.equal(wrong.status, 403, "another token gets nothing");
});

test("what waits is kept ten minutes, and at most a few hundred messages", async () => {
  let now = 1e12;
  const st = relayState();
  const r = new Relay(st, {}, () => now);
  const lap = socket("laptop");
  await r.join(lap, "laptop", TOKEN);
  for (let i = 0; i < 305; i++) await r.message(lap, "v1.m" + i);
  let got = await r.waiting("phone");
  assert.equal(got.length, 300);
  assert.equal(got[0], "v1.m5", "the oldest go first");
  await r.message(lap, "v1.late");
  now += 11 * 60e3;
  got = await r.waiting("phone");
  assert.deepEqual(got, [], "too old to matter");
});
