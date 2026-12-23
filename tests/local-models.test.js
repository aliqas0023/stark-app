// Both offline brains can live on the phone: each is downloaded once, and switching between them is instant.
const test = require("node:test");
const assert = require("node:assert/strict");

const files = new Set();          // what is on the phone's storage
const log = [];
let progress = null;
const Filesystem = {
  getUri: async ({ path }) => ({ uri: "file:///data/" + path }),
  mkdir: async () => {},
  addListener: async (ev, fn) => { progress = fn; return { remove: () => { progress = null; } }; },
  downloadFile: async ({ path }) => { log.push(["download", path]); progress && progress({ bytes: 5, contentLength: 10 }); files.add(path); return {}; },
  deleteFile: async ({ path }) => { log.push(["delete", path]); files.delete(path); },
  stat: async ({ path }) => { if (!files.has(path)) throw new Error("File does not exist"); return { size: 1 }; },
};
const StarkLlama = {
  load: async (o) => { log.push(["load", o.path]); return { backend: "CPU" }; },
  unload: async () => { log.push(["unload"]); },
  stop: async () => {},
  addListener: async () => ({ remove: async () => {} }),
  generate: async () => ({ tokens: 0 }),
};
global.window = {
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => "android",
    isPluginAvailable: (n) => n === "StarkLlama",
    convertFileSrc: (u) => u,
    Plugins: { StarkLlama, Filesystem },
  },
};
global.localStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
const FAST = "gemma4-e2b", SMART = "qwen3-1.7b";
const fileOf = (id) => "models/" + require("../www/local.js").model(id).file;

// a phone from before this change: it remembers only the one model it had
files.add("models/Qwen3-1.7B-Q4_K_M.gguf");
localStorage.setItem("stark.local", JSON.stringify({ installed: SMART }));
const Local = require("../www/local.js");

test("a phone that had one brain before still knows it is on the phone", () => {
  assert.equal(Local.installedId(), SMART);
  assert.ok(Local.has(SMART));
  assert.ok(!Local.has(FAST));
  assert.deepEqual(Local.downloaded(), [SMART]);
});

test("downloading the second brain keeps the first one on the phone", async () => {
  await Local.download(FAST, () => {});
  assert.equal(Local.installedId(), FAST, "the new one is the one in use");
  assert.ok(Local.has(FAST) && Local.has(SMART));
  assert.ok(!log.some((c) => c[0] === "delete"), "nothing was deleted");
  assert.ok(files.has(fileOf(SMART)));
});

test("switching to a brain already on the phone is instant: nothing is downloaded again", async () => {
  log.length = 0;
  assert.equal(await Local.use(SMART), true);
  assert.equal(Local.installedId(), SMART);
  assert.ok(!log.some((c) => c[0] === "download"), "no download");
  await Local.ensureLoaded();
  assert.deepEqual(log.filter((c) => c[0] === "load").map((c) => c[1]), ["/data/" + fileOf(SMART)]);
  log.length = 0;
  assert.equal(await Local.use(FAST), true);
  await Local.ensureLoaded();
  assert.deepEqual(log.filter((c) => c[0] === "load").map((c) => c[1]), ["/data/" + fileOf(FAST)], "the other brain answers next");
  assert.ok(!log.some((c) => c[0] === "download"));
});

test("a brain whose file has gone missing is not switched to: it must be downloaded again", async () => {
  files.delete(fileOf(SMART));
  assert.equal(await Local.use(SMART), false);
  assert.equal(Local.installedId(), FAST, "the working brain stays in use");
  assert.ok(!Local.has(SMART));
  files.add(fileOf(SMART));
  await Local.download(SMART, () => {});
});

test("removing the brain in use switches to the other one still on the phone; removing the last leaves none", async () => {
  assert.equal(Local.installedId(), SMART);
  await Local.remove();
  assert.ok(!files.has(fileOf(SMART)), "its file is gone");
  assert.equal(Local.installedId(), FAST);
  assert.deepEqual(Local.downloaded(), [FAST]);
  assert.ok(Local.ready());
  await Local.remove();
  assert.equal(Local.installedId(), null);
  assert.deepEqual(Local.downloaded(), []);
  assert.ok(!Local.ready());
});
