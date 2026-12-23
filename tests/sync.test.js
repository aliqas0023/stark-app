// The same chats on the phone and on the laptop: what each side sends, keeps and refuses.
const test = require("node:test");
const assert = require("node:assert/strict");

function setup(chats = [], { here = true, busyId = null } = {}) {
  const ls = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); } };
  globalThis.localStorage = ls;
  delete require.cache[require.resolve("../www/sync.js")];
  const Sync = require("../www/sync.js");
  const sent = [], events = [];
  let listener = null;
  const remote = {
    isLaptopHere: () => here,
    send: async (m) => { sent.push(m); return "id"; },
    on: (fn) => { listener = fn; return () => {}; },
  };
  const app = { list: chats, saves: 0, changes: [] };
  Sync.init({
    chats: () => app.list,
    replace: (l) => { app.list = l; },
    save: () => { app.saves++; },
    busy: (id) => id === busyId,
    changed: (id, removed) => app.changes.push([id, !!removed]),
  }, remote);
  return { Sync, sent, app, emit: (ev) => listener(ev), events };
}

const chat = (id, updated, ...pairs) => ({ id, title: "t", created: updated - 1, updated,
  messages: pairs.flatMap(([q, a]) => [{ role: "user", content: q }, { role: "assistant", content: a, via: "online" }]) });

test("when the laptop is reachable, the phone says what it has and what it deleted", () => {
  const { sent } = setup([chat("abcd1", 1000, ["هلا", "أهلين"]), Object.assign(chat("efgh2", 900), { laptopChat: "f".repeat(32) })]);
  assert.equal(sent[0].type, "sync");
  assert.deepEqual(sent[0].have, [{ sid: "abcd1", updated: 1000 }, { sid: "efgh2", updated: 900 }]);
  assert.deepEqual(sent[0].links, [{ sid: "efgh2", laptop: "f".repeat(32) }], "older Laptop-mode chats are tied together");
});

test("the laptop asks for chats and gets them without their pictures", () => {
  const c = chat("abcd1", 1000, ["شوف", "شفتها"]);
  c.messages[0].images = ["data:image/png;base64,AAAA"];
  const { sent, emit } = setup([c]);
  emit({ type: "sync-want", sids: ["abcd1"], gone: {} });
  const put = sent.find((m) => m.type === "sync-put");
  assert.equal(put.chat.sid, "abcd1");
  assert.deepEqual(put.chat.messages[0], { role: "user", content: "شوف", hadImage: true });
  assert.ok(!JSON.stringify(put).includes("base64"), "pictures stay on the phone");
});

test("a chat from the laptop is added, a newer one replaces it, an older one doesn't", () => {
  const { emit, app } = setup([chat("abcd1", 1000, ["1", "a"])]);
  emit({ type: "sync-chat", chat: { sid: "f".repeat(32), title: "من اللابتوب", created: 500, updated: 2000,
    messages: [{ role: "user", content: "laptop q" }, { role: "assistant", content: "laptop a", via: "groq" }] } });
  assert.equal(app.list[0].id, "f".repeat(32), "newest first");
  assert.equal(app.list[0].messages[1].via, "groq");
  emit({ type: "sync-chat", chat: { sid: "abcd1", title: "t", updated: 900, messages: [] } });
  assert.equal(app.list.find((c) => c.id === "abcd1").messages.length, 2, "an older copy is ignored");
  emit({ type: "sync-chat", chat: { sid: "abcd1", title: "t", updated: 3000,
    messages: [{ role: "user", content: "1" }, { role: "assistant", content: "a" }, { role: "user", content: "2" },
      { role: "assistant", content: "b" }] } });
  assert.equal(app.list.find((c) => c.id === "abcd1").messages.length, 4);
  assert.equal(app.list[0].id, "abcd1");
});

test("a newer copy that lacks the last messages never drops them", () => {
  const { emit, app } = setup([chat("abcd1", 1000, ["1", "a"], ["2", "b"])]);
  emit({ type: "sync-chat", chat: { sid: "abcd1", title: "جديد", updated: 5000, messages: [{ role: "user", content: "1" }] } });
  const c = app.list[0];
  assert.equal(c.messages.length, 4);
  assert.equal(c.title, "جديد");
});

test("the chat being answered right now is left alone", () => {
  const { emit, app } = setup([chat("abcd1", 1000, ["1", "a"])], { busyId: "abcd1" });
  emit({ type: "sync-chat", chat: { sid: "abcd1", title: "t", updated: 9000, messages: [] } });
  assert.equal(app.list[0].messages.length, 2);
});

test("deleting goes both ways, and a deleted chat doesn't come back", () => {
  const now = Date.now();
  const { Sync, emit, app, sent } = setup([chat("abcd1", now - 9000, ["1", "a"]), chat("efgh2", now - 9000)]);
  emit({ type: "sync-gone", gone: { abcd1: now - 5000 } });
  assert.deepEqual(app.list.map((c) => c.id), ["efgh2"]);
  assert.deepEqual(app.changes.at(-1), ["abcd1", true], "the open chat closes if it was this one");
  emit({ type: "sync-chat", chat: { sid: "abcd1", title: "t", updated: now - 7000, messages: [] } });
  assert.deepEqual(app.list.map((c) => c.id), ["efgh2"], "an old copy from the laptop doesn't bring it back");
  Sync.deleted(app.list[0]);
  const g = sent.find((m) => m.type === "sync-gone");
  assert.ok(g && g.gone.efgh2 > 0, "the laptop hears what was deleted here");
});

test("a new answer here goes to the laptop once, and a chat from the laptop isn't sent back", async () => {
  const { Sync, emit, app, sent } = setup([chat("abcd1", 1000, ["1", "a"])]);
  Sync._sent.set("abcd1", 1000);
  emit({ type: "sync-chat", chat: { sid: "f".repeat(32), title: "x", updated: 2000, messages: [] } });
  app.list[1].updated = 3000;
  app.list[1].messages.push({ role: "user", content: "2" });
  Sync.changed();
  Sync.changed();
  await new Promise((r) => setTimeout(r, 1700));
  const puts = sent.filter((m) => m.type === "sync-put");
  assert.deepEqual(puts.map((p) => p.chat.sid), ["abcd1"]);
});

test("junk from the line is refused", () => {
  const { emit, app } = setup([]);
  for (const bad of [null, {}, { sid: "../../x" }, { sid: "a b" }]) emit({ type: "sync-chat", chat: bad });
  assert.equal(app.list.length, 0);
});
