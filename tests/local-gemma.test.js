// Gemma 4 as the strongest offline brain: the right file for each phone, its own chat form, never the page engine.
const test = require("node:test");
const assert = require("node:assert/strict");

function fresh(platform, stored, nativeLoad) {
  const store = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
  if (stored) store.setItem("stark.local", JSON.stringify(stored));
  global.localStorage = store;
  const calls = { load: [], generate: [], deleted: [], pageEngine: 0 };
  const StarkLlama = {
    load: async (o) => { calls.load.push(o); if (nativeLoad) return nativeLoad(o); return { backend: platform === "ios" ? "Metal" : "CPU" }; },
    unload: async () => {},
    stop: async () => {},
    addListener: async () => ({ remove: async () => {} }),
    generate: async (o) => { calls.generate.push(o); return { tokens: 0 }; },
  };
  const Filesystem = {
    getUri: async ({ path }) => ({ uri: "file:///data/" + path }),
    deleteFile: async ({ path }) => { calls.deleted.push(path); },
    stat: async () => ({ size: 1 }),
  };
  global.window = platform === "web" ? {} : {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => platform,
      isPluginAvailable: (n) => n === "StarkLlama",
      convertFileSrc: (u) => u,
      Plugins: { StarkLlama, Filesystem },
    },
  };
  delete require.cache[require.resolve("../www/local.js")];
  const Local = require("../www/local.js");
  Local._useEngineFactory(async () => { calls.pageEngine++; return { loadModelFromUrl: async () => {}, exit: async () => {} }; });
  return { Local, calls, store };
}

test("the iPhone gets Gemma 4 for its GPU, Android the form its CPU runs fastest, a browser only the light one", () => {
  const ios = fresh("ios").Local, android = fresh("android").Local, web = fresh("web").Local;
  assert.equal(ios.MODELS[0].id, "gemma4-e2b");
  assert.equal(ios.MODELS[0].file, "gemma-4-E2B-it-Q4_K_M.gguf");
  assert.equal(android.MODELS[0].file, "gemma-4-E2B-it-Q4_0.gguf");
  for (const L of [ios, android]) {
    assert.match(L.MODELS[0].url, /^https:\/\/huggingface\.co\/unsloth\/gemma-4-E2B-it-GGUF\/resolve\/main\/gemma-4-E2B-it-Q4_(K_M|0)\.gguf$/);
    assert.ok(L.MODELS[0].sizeMB > 3000);
    assert.deepEqual(L.MODELS.map((m) => m.id), ["gemma4-e2b", "qwen3-1.7b"], "Gemma takes the place of the 0.6B brain");
  }
  assert.deepEqual(web.MODELS.map((m) => m.id), ["qwen3-1.7b"]);
});

test("Gemma is spoken to in its own chat form and with its own sampling", async () => {
  const { Local, calls } = fresh("ios", { installed: "gemma4-e2b", have: ["gemma4-e2b"] });
  const chat = [{ role: "system", content: "SYS" }, { role: "user", content: "هلا" }, { role: "assistant", content: "أهلين" },
    { role: "user", content: "شلونك؟" }];
  for await (const _ of Local.answer({ messages: chat })) { /* drain */ }
  const p = calls.generate[0].prompt;
  assert.equal(p, "<|turn>system\nSYS<turn|>\n<|turn>user\nهلا<turn|>\n<|turn>model\nأهلين<turn|>\n<|turn>user\nشلونك؟<turn|>\n<|turn>model\n");
  assert.ok(!p.includes("<|im_start|>") && !p.includes("<|think|>"), "no Qwen marks, and no thinking: it answers at once");
  assert.equal(calls.generate[0].topK, 64);
  await Local.prime("SYS");
  assert.equal(calls.generate.at(-1).prompt, "<|turn>system\nSYS<turn|>\n", "the same beginning, so the prepared memory is used");
});

test("Qwen keeps its own chat form", async () => {
  const { Local, calls } = fresh("android", { installed: "qwen3-1.7b", have: ["qwen3-1.7b"] });
  for await (const _ of Local.answer({ messages: [{ role: "user", content: "hi" }] })) { /* drain */ }
  assert.equal(calls.generate[0].prompt, Local.chatml([{ role: "user", content: "hi" }]));
});

test("when the phone's engine can't start Gemma, it says so instead of loading 3 GB into the page", async () => {
  const { Local, calls } = fresh("android", { installed: "gemma4-e2b", have: ["gemma4-e2b"] },
    async () => { throw new Error("not enough memory for the model"); });
  const evs = [];
  for await (const ev of Local.answer({ messages: [{ role: "user", content: "hi" }] })) evs.push(ev);
  assert.equal(calls.pageEngine, 0, "the page engine is never started for Gemma");
  assert.equal(evs.at(-1).type, "error");
  assert.match(evs.at(-1).message, /not enough memory/);
});

test("a phone that used the old 0.6B brain forgets it and frees its file", () => {
  const { Local, calls, store } = fresh("ios", { installed: "qwen3-0.6b", have: ["qwen3-0.6b", "qwen3-1.7b"] });
  assert.equal(Local.installedId(), "qwen3-1.7b", "the brain still on the phone takes over");
  assert.deepEqual(Local.downloaded(), ["qwen3-1.7b"]);
  assert.deepEqual(calls.deleted, ["models/Qwen3-0.6B-Q4_K_M.gguf"]);
  assert.deepEqual(JSON.parse(store.getItem("stark.local")).have, ["qwen3-1.7b"]);
  const only = fresh("android", { installed: "qwen3-0.6b" }).Local;
  assert.equal(only.ready(), false, "with nothing left the picker shows again");
});
