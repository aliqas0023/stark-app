// The offline brain on the phone itself (native llama.cpp), with the in-page brain as a fallback.
const test = require("node:test");
const assert = require("node:assert/strict");

const store = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
global.localStorage = store;

const MODEL_FILE = "Qwen3-1.7B-Q4_K_M.gguf";

function phone({ load, generate }) {
  const listeners = [];
  const calls = { load: [], generate: [], stop: 0 };
  let stopped = null;
  const stopSignal = new Promise((r) => (stopped = r));
  const StarkLlama = {
    load: async (o) => { calls.load.push(o); return load(o); },
    generate: async (o) => {
      calls.generate.push(o);
      const emit = (text) => listeners.slice().forEach((fn) => fn({ id: o.id, text }));
      return generate(o, emit, stopSignal, calls.generate.length);
    },
    stop: async () => { calls.stop++; stopped(); },
    addListener: async (event, fn) => {
      assert.equal(event, "text");
      listeners.push(fn);
      return { remove: async () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); } };
    },
  };
  const Capacitor = {
    isNativePlatform: () => true,
    isPluginAvailable: (name) => name === "StarkLlama",
    convertFileSrc: (uri) => "capacitor://localhost/_capacitor_file_" + uri.replace("file://", ""),
    Plugins: { Filesystem: { getUri: async ({ path }) => ({ uri: "file:///data/app/files/" + path }) }, StarkLlama },
  };
  return { calls, listeners, window: { Capacitor } };
}

function freshLocal(win, installed = "qwen3-1.7b") {
  global.window = win;
  if (installed && !store._d["stark.local"]) store.setItem("stark.local", JSON.stringify({ installed }));
  delete require.cache[require.resolve("../www/local.js")];
  return require("../www/local.js");
}

async function collect(gen) {
  const out = [];
  for await (const ev of gen) out.push(ev);
  return out;
}

const textOf = (evs) => evs.filter((e) => e.type === "text").map((e) => e.text).join("");
const chat = [{ role: "system", content: "أنت Stark." }, { role: "user", content: "هلو" }];

test.beforeEach(() => { store._d = {}; });

test("the prompt is Qwen's chat form with thinking switched off", () => {
  const Local = freshLocal({});
  assert.equal(
    Local.chatml([{ role: "system", content: "s" }, { role: "user", content: "u" }, { role: "assistant", content: "a" }, { role: "user", content: "b" }]),
    "<|im_start|>system\ns<|im_end|>\n<|im_start|>user\nu<|im_end|>\n<|im_start|>assistant\na<|im_end|>\n" +
    "<|im_start|>user\nb<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n");
});

test("on the phone the native brain answers, streaming its text", async () => {
  const p = phone({
    load: async () => ({ backend: "Metal" }),
    generate: async (o, emit) => { emit("هلا"); emit(" بيك"); return { tokens: 4, reused: 0 }; },
  });
  const Local = freshLocal(p.window);
  const evs = await collect(Local.answer({ messages: chat }));
  assert.deepEqual(p.calls.load, [{ path: "/data/app/files/models/" + MODEL_FILE, nCtx: 4096 }]);
  assert.equal(p.calls.generate.length, 1);
  assert.equal(p.calls.generate[0].prompt, Local.chatml(Local.fit(chat)));
  assert.equal(evs[0].type, "source");
  assert.equal(evs[0].provider, "local");
  assert.equal(textOf(evs), "هلا بيك");
  assert.equal(evs.at(-1).type, "done");
  assert.equal(p.listeners.length, 0, "the text listener is removed afterwards");
  assert.equal(Local.engineKind(), "native");
});

test("the model is loaded once for several answers", async () => {
  const p = phone({ load: async () => ({ backend: "CPU" }), generate: async (o, emit) => { emit("ok"); return { tokens: 1 }; } });
  const Local = freshLocal(p.window);
  await collect(Local.answer({ messages: chat }));
  await collect(Local.answer({ messages: chat }));
  assert.equal(p.calls.load.length, 1);
  assert.equal(p.calls.generate.length, 2);
});

test("thinking that slips through is still hidden", async () => {
  const p = phone({
    load: async () => ({ backend: "Metal" }),
    generate: async (o, emit) => { emit("<think>hmm</th"); emit("ink>\n\nجواب"); return { tokens: 5 }; },
  });
  const Local = freshLocal(p.window);
  assert.equal(textOf(await collect(Local.answer({ messages: chat }))), "جواب");
});

test("when the native brain cannot start, the in-page brain answers instead", async () => {
  const p = phone({ load: async () => { throw new Error("not enough memory"); }, generate: async () => ({ tokens: 0 }) });
  const Local = freshLocal(p.window);
  const urls = [];
  Local._useEngineFactory(async () => ({
    loadModelFromUrl: async (url) => { urls.push(url); },
    exit: async () => {},
    createChatCompletion: async () => (async function* () {
      yield { choices: [{ delta: { content: "من الاحتياط" } }] };
    })(),
  }));
  const evs = await collect(Local.answer({ messages: chat }));
  assert.equal(textOf(evs), "من الاحتياط");
  assert.equal(urls.length, 1);
  assert.match(urls[0], /_capacitor_file_\/data\/app\/files\/models\/Qwen3-1\.7B-Q4_K_M\.gguf$/);
  assert.equal(Local.engineKind(), "web");
  assert.equal(JSON.parse(store.getItem("stark.local")).nativeFails, 1);

  // a later start tries the native brain again, until it has failed twice
  const p2 = phone({ load: async () => { throw new Error("again"); }, generate: async () => ({ tokens: 0 }) });
  const L2 = freshLocal(p2.window);
  L2._useEngineFactory(async () => ({ loadModelFromUrl: async () => {}, exit: async () => {},
    createChatCompletion: async () => (async function* () { yield { choices: [{ delta: { content: "x" } }] }; })() }));
  await collect(L2.answer({ messages: chat }));
  assert.equal(p2.calls.load.length, 1);
  const p3 = phone({ load: async () => ({ backend: "CPU" }), generate: async () => ({ tokens: 0 }) });
  const L3 = freshLocal(p3.window);
  L3._useEngineFactory(async () => ({ loadModelFromUrl: async () => {}, exit: async () => {},
    createChatCompletion: async () => (async function* () { yield { choices: [{ delta: { content: "y" } }] }; })() }));
  await collect(L3.answer({ messages: chat }));
  assert.equal(p3.calls.load.length, 0, "after two failures the native brain is left alone");
});

test("a native success clears earlier failures", async () => {
  store.setItem("stark.local", JSON.stringify({ installed: "qwen3-1.7b", nativeFails: 1, engine: 1 }));
  const p = phone({ load: async () => ({ backend: "Metal" }), generate: async (o, emit) => { emit("ok"); return { tokens: 1 }; } });
  const Local = freshLocal(p.window);
  await collect(Local.answer({ messages: chat }));
  assert.equal(JSON.parse(store.getItem("stark.local")).nativeFails, 0);
});

test("a conversation too long for the memory is retried with fewer messages", async () => {
  const long = [{ role: "system", content: "sys" }];
  for (let i = 0; i < 12; i++) long.push({ role: i % 2 ? "assistant" : "user", content: "كلام " + i + " ".repeat(200) });
  const p = phone({
    load: async () => ({ backend: "Metal" }),
    generate: async (o, emit, _stop, n) => { if (n === 1) return { code: -2 }; emit("تمام"); return { tokens: 2 }; },
  });
  const Local = freshLocal(p.window);
  const evs = await collect(Local.answer({ messages: long }));
  assert.equal(p.calls.generate.length, 2);
  assert.ok(p.calls.generate[1].prompt.length < p.calls.generate[0].prompt.length);
  assert.ok(p.calls.generate[1].prompt.startsWith("<|im_start|>system\nsys"));
  assert.ok(p.calls.generate[1].prompt.includes("كلام 11"), "the newest message is kept");
  assert.equal(textOf(evs), "تمام");
  assert.equal(evs.at(-1).type, "done");
});

test("a native failure while answering is shown as an error", async () => {
  const p = phone({ load: async () => ({ backend: "Metal" }), generate: async () => ({ code: -3 }) });
  const Local = freshLocal(p.window);
  const evs = await collect(Local.answer({ messages: chat }));
  assert.equal(evs.at(-1).type, "error");
});

test("Stop asks the native brain to stop and keeps what was written", async () => {
  const p = phone({
    load: async () => ({ backend: "Metal" }),
    generate: async (o, emit, stopSignal) => { emit("نص"); await stopSignal; return { tokens: 1 }; },
  });
  const Local = freshLocal(p.window);
  const ctrl = new AbortController();
  const evs = [];
  for await (const ev of Local.answer({ messages: chat, signal: ctrl.signal })) {
    evs.push(ev);
    if (ev.type === "text") ctrl.abort();
  }
  assert.equal(p.calls.stop, 1);
  assert.equal(textOf(evs), "نص");
});

test("a long answer that hits the limit is marked as cut", async () => {
  const p = phone({ load: async () => ({ backend: "Metal" }), generate: async (o, emit) => { emit("…"); return { tokens: o.maxTokens }; } });
  const Local = freshLocal(p.window);
  const evs = await collect(Local.answer({ messages: chat }));
  assert.ok(evs.some((e) => e.type === "truncated"));
});
