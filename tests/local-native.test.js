// The offline brain inside the app (native llama.cpp through the StarkLlama plugin), with a stand-in plugin.
const test = require("node:test");
const assert = require("node:assert/strict");

const calls = [];
let listener = null;
const StarkLlama = {
  load: async (o) => { calls.push(["load", o]); return { backend: "CPU" }; },
  unload: async () => {},
  stop: async () => {},
  addListener: async (ev, fn) => { listener = fn; return { remove: async () => { listener = null; } }; },
  generate: async (o) => {
    calls.push(["generate", o]);
    if (!o.maxTokens) return { tokens: 0 };
    for (const w of ["هلا", " بيك"]) listener && listener({ id: o.id, text: w });
    await new Promise((r) => setTimeout(r, 50));
    return { tokens: 10 };
  },
};
global.window = {
  Capacitor: {
    isNativePlatform: () => true,
    isPluginAvailable: (n) => n === "StarkLlama",
    convertFileSrc: (u) => u,
    Plugins: { StarkLlama, Filesystem: { getUri: async ({ path }) => ({ uri: "file:///data/" + path }) } },
  },
};
global.localStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
localStorage.setItem("stark.local", JSON.stringify({ installed: "qwen3-1.7b" }));
const Local = require("../www/local.js");

test("warming up loads the brain and reads the fixed instructions ahead of time, writing nothing", async () => {
  await Local.ensureLoaded();
  await Local.prime("SYS");
  const gen = calls.filter((c) => c[0] === "generate");
  assert.equal(gen.length, 1);
  assert.equal(gen[0][1].prompt, "<|im_start|>system\nSYS<|im_end|>\n");
  assert.equal(gen[0][1].maxTokens, 0);
});

test("the real answer begins with exactly what was read ahead, so none of it is read again", () => {
  const p = Local.chatml([{ role: "system", content: "SYS" }, { role: "user", content: "هلا" }]);
  assert.ok(p.startsWith(calls.find((c) => c[0] === "generate")[1].prompt));
});

test("Settings can show which engine answered and how fast it wrote", async () => {
  const out = [];
  for await (const ev of Local.answer({ messages: [{ role: "system", content: "SYS" }, { role: "user", content: "هلا" }] })) out.push(ev);
  assert.equal(out.filter((e) => e.type === "text").map((e) => e.text).join(""), "هلا بيك");
  const st = Local.stats();
  assert.equal(st.engine, "native");
  assert.equal(st.backend, "CPU");
  assert.ok(st.speed > 0 && st.speed < 1000, String(st.speed));
});
