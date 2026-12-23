// The relay between the owner's phone and laptop: it passes sealed messages it cannot read, and keeps a few for a
// side that is away for a moment.
const test = require("node:test");
const assert = require("node:assert/strict");

let Relay;
test.before(async () => { Relay = (await import("../server/worker.js")).Relay; });

function memory() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); },
    delete: async (k) => m.delete(k) };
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
