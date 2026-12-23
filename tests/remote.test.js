// Control the laptop from the phone: the phone seals exactly as the laptop does, and talks to it through the relay.
const test = require("node:test");
const assert = require("node:assert/strict");
const Remote = require("../www/remote.js");

// the same example is checked on the laptop (tests/test_remote.py in the laptop app)
const SECRET = Remote.b64url(Uint8Array.from({ length: 32 }, (_, i) => i));
const NONCE = Uint8Array.from({ length: 16 }, (_, i) => i);
const VECTOR = "v1.AAECAwQFBgcICQoLDA0ODwa4kUMHllYGGZI2f0ea99uXBN2aOCnlehCLZFHostV1AIqYHKRIQO95dvF9kRwvYNQ1ACSTBsltnwJc6Ik";

test("the phone seals a message exactly like the laptop", async () => {
  const k = await Remote.derive(SECRET);
  assert.equal(k.room, "557f9a5f785201627dbcaea27d41071f");
  assert.equal(k.token, "e3e76e0e33b6ff9893a5f35edfcb5b1826ef1082d90a1685205650e8a2230e56");
  assert.equal(await Remote.seal(k, { type: "hi", text: "هلا" }, NONCE), VECTOR);
  assert.deepEqual(await Remote.open(k, VECTOR), { type: "hi", text: "هلا" });
});

test("a changed message, or one with another key, does not open", async () => {
  const k = await Remote.derive(SECRET);
  const flipped = VECTOR.slice(0, 20) + (VECTOR[20] === "A" ? "B" : "A") + VECTOR.slice(21);
  assert.equal(await Remote.open(k, flipped), null);
  assert.equal(await Remote.open(await Remote.derive(Remote.b64url(new Uint8Array(32))), VECTOR), null);
  assert.equal(await Remote.open(k, "hello"), null);
});

test("long messages (a whole answer) seal and open", async () => {
  const k = await Remote.derive(SECRET);
  const text = "سطر طويل ".repeat(3000);
  assert.equal((await Remote.open(k, await Remote.seal(k, { text }))).text, text);
});

class FakeSocket {
  static all = [];
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeSocket.all.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 5); }
  send(m) { this.sent.push(m); }
  close() { this.readyState = 3; this.onclose && this.onclose(); }
  hear(data) { this.onmessage && this.onmessage({ data }); }
}

test("the phone joins its pair on the relay and hears if the laptop is there", async () => {
  await Remote.start(SECRET, { WebSocket: FakeSocket });
  await new Promise((r) => setTimeout(r, 20));
  const sock = FakeSocket.all.at(-1);
  assert.ok(sock.url.startsWith("wss://stark.idarb333.workers.dev/v1/remote/557f9a5f785201627dbcaea27d41071f?side=phone&token=e3e7"));
  const waiting = Remote.ready(SECRET, 1000);
  sock.hear(JSON.stringify({ relay: "status", laptop: true }));
  assert.equal(await waiting, true);
});

test("messages from the laptop arrive once, and only while fresh", async () => {
  const sock = FakeSocket.all.at(-1);
  const k = await Remote.derive(SECRET);
  const got = [];
  const off = Remote.on((m) => { if (m.type === "text") got.push(m.text); });
  const one = await Remote.seal(k, { id: "a1", t: Date.now(), type: "text", text: "هلا" });
  sock.hear(one);
  sock.hear(one);
  sock.hear(await Remote.seal(k, { id: "a2", t: Date.now() - 11 * 60e3, type: "text", text: "قديم" }));
  await new Promise((r) => setTimeout(r, 30));
  off();
  assert.deepEqual(got, ["هلا"]);
});

test("what the phone sends is sealed for the laptop", async () => {
  const sock = FakeSocket.all.at(-1);
  const id = await Remote.send({ type: "chat", text: "افتح المتصفح" });
  const k = await Remote.derive(SECRET);
  const msg = await Remote.open(k, sock.sent.at(-1));
  assert.equal(msg.type, "chat");
  assert.equal(msg.text, "افتح المتصفح");
  assert.equal(msg.id, id);
  assert.ok(Math.abs(msg.t - Date.now()) < 5000);
  Remote.stop();
});

test("the laptop's tools have words for what it is doing", () => {
  assert.equal(Remote.label("run_code", "ar"), "يشغّل الكود ويتأكد منه");
  assert.ok(Remote.label("something_new", "en").includes("laptop"));
});

test("Auto sends work for the laptop there, and keeps plain questions on the phone", () => {
  const R = require("../www/remote.js");
  for (const yes of ["افتح this pc", "شغّل الكود عاللابتوب", "سكر كروم بلابتوبي", "Open my laptop's Downloads folder",
    "شوف الشاشة شنو بيها", "افتح مجلد التنزيلات", "on the laptop, run the snake game", "طفي الحاسبة"]) {
    assert.equal(R.wantsLaptop(yes), true, yes);
  }
  for (const no of ["شنو أحسن لابتوب أشتريه؟", "هلا شلونك", "اكتبلي قصيدة عن بغداد", "سويلي لعبة ثعبان", "", "what is a computer?"]) {
    assert.equal(R.wantsLaptop(no), false, no);
  }
});
