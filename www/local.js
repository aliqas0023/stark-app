"use strict";

/* The brain that lives on the phone: a small open model run by llama.cpp.
   In the app it runs natively (StarkLlama plugin: the GPU on iPhone, every fast core on Android) and the model file is
   downloaded once into the app's own storage. If the native brain cannot start, llama.cpp runs inside the page
   instead (wllama, MIT); in a browser that is the only way and wllama keeps its own copy of the model. */
const Local = (() => {
  const words = typeof I18n !== "undefined" ? I18n : typeof require === "function" ? require("./i18n.js") : null;
  const t = (key, vars) => (words ? words.t(key, vars) : key);
  const cap = window.Capacitor;
  const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const platform = native && cap.getPlatform ? cap.getPlatform() : "web";
  /* Google's Gemma 4 E2B, in the form each phone runs best: on iPhone the GPU (Metal) reads Q4_K_M; on Android the
     CPU has a fast path for Q4_0 (llama.cpp rearranges it for ARM's dot-product instructions). About 3 GB, so it runs
     only in the phone's own engine (the page engine can't hold it), and most of it (its per-layer word tables) stays
     in the file instead of in memory. */
  const GEMMA = {
    ios: { file: "gemma-4-E2B-it-Q4_K_M.gguf", sizeMB: 3107, detail: "Gemma 4 E2B · iPhone" },
    android: { file: "gemma-4-E2B-it-Q4_0.gguf", sizeMB: 3041, detail: "Gemma 4 E2B · Android" },
  }[platform];
  const MODELS = [
    GEMMA && {
      id: "gemma4-e2b", get title() { return t("mGemma"); }, detail: GEMMA.detail, sizeMB: GEMMA.sizeMB,
      file: GEMMA.file, url: "https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/" + GEMMA.file,
      get note() { return t("mGemmaNote"); }, format: "gemma", nativeOnly: true,
      sampling: { temp: 0.8, topP: 0.95, topK: 64, repeat: 1.05 },   // close to Google's own settings for Gemma
    },
    {
      id: "qwen3-1.7b", get title() { return t("mLight"); }, detail: "Qwen3 1.7B", sizeMB: 1107,
      file: "Qwen3-1.7B-Q4_K_M.gguf",
      url: "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
      get note() { return t("mLightNote"); }, format: "chatml",
    },
  ].filter(Boolean);
  // brains that were offered before and are gone now: forgotten, and their file removed from the phone
  const RETIRED = { "qwen3-0.6b": "Qwen3-0.6B-Q4_K_M.gguf" };
  const KEY = "stark.local";
  const N_CTX = 4096;
  const MAX_CHARS = 6000;
  const MAX_TOKENS = 900;
  const ENGINE_VERSION = 1;   // a new native engine gets another chance after earlier failures
  const SAMPLING = { temp: 0.7, topP: 0.8, topK: 20, repeat: 1.1 };

  const FS = native ? cap.Plugins.Filesystem : null;
  const NB = native && cap.isPluginAvailable && cap.isPluginAvailable("StarkLlama") ? cap.Plugins.StarkLlama : null;

  let engine = null;      // Wllama instance
  let engineFactory = null;
  let kind = null;        // "native" or "web" once a model is loaded
  let nativeOff = false;  // the native brain failed in this run
  let loadedId = null;
  let loading = null;     // promise while a model is loading
  let downloading = null; // {id, abort}
  let last = null;        // how the latest answer went: {engine, backend, speed}

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  /** What the phone remembers, without brains that are no longer offered (their files are cleared away once). */
  function saved() {
    const s = read();
    const known = (id) => MODELS.some((m) => m.id === id);
    const gone = [...new Set([s.installed].concat(Array.isArray(s.have) ? s.have : []))].filter((id) => id && !known(id));
    if (!gone.length) return s;
    for (const id of gone) {
      if (native && RETIRED[id]) FS.deleteFile({ path: "models/" + RETIRED[id], directory: "DATA" }).catch(() => {});
    }
    const have = (Array.isArray(s.have) ? s.have : []).filter(known);
    const fixed = Object.assign({}, s, { have, installed: known(s.installed) ? s.installed : have[0] || null });
    if (!fixed.installed) delete fixed.installed;
    localStorage.setItem(KEY, JSON.stringify(fixed));
    return fixed;
  }
  const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));
  const patch = (v) => save(Object.assign(saved(), v));
  const model = (id) => MODELS.find((m) => m.id === id) || null;
  const installedId = () => saved().installed || null;   // the brain in use
  const ready = () => !!installedId();
  /** Every brain on the phone. Phones from before both could stay knew only the one in use. */
  function downloaded() {
    const s = saved();
    const have = Array.isArray(s.have) ? s.have : s.installed ? [s.installed] : [];
    return MODELS.map((m) => m.id).filter((id) => have.includes(id));
  }
  const has = (id) => downloaded().includes(id);

  async function makeEngine() {
    if (engine) return engine;
    if (engineFactory) { engine = await engineFactory(); return engine; }
    const { Wllama } = await import("./vendor/wllama/index.js");
    engine = new Wllama({ default: new URL("vendor/wllama/wllama.wasm", location.href).href }, { allowOffline: true });
    return engine;
  }

  async function unload() {
    if (engine && loadedId) { try { await engine.exit(); } catch (_) {} engine = null; }
    if (NB && kind === "native") { try { await NB.unload(); } catch (_) {} }
    loadedId = null;
    kind = null;
  }

  /** The native brain is tried unless it already failed in this run, or twice on this phone. */
  function nativeAllowed() {
    if (!NB || nativeOff) return false;
    const s = saved();
    return !(s.engine === ENGINE_VERSION && (s.nativeFails || 0) >= 2);
  }

  async function loadNative(m) {
    const { uri } = await FS.getUri({ path: "models/" + m.file, directory: "DATA" });
    const path = decodeURIComponent(uri.replace(/^file:\/\//, ""));
    try {
      const info = await NB.load({ path, nCtx: N_CTX });
      patch({ nativeFails: 0, engine: ENGINE_VERSION, backend: (info && info.backend) || "" });
      return true;
    } catch (e) {
      nativeOff = true;
      const s = saved();
      const fails = s.engine === ENGINE_VERSION ? (s.nativeFails || 0) + 1 : 1;
      patch({ nativeFails: fails, engine: ENGINE_VERSION, nativeError: String((e && e.message) || e).slice(0, 200) });
      return false;
    }
  }

  /** Downloads a model once. onProgress(0..1). */
  async function download(id, onProgress) {
    const m = model(id);
    if (!m) throw new Error(t("lUnknown"));
    if (downloading) throw new Error(t("lBusy"));
    downloading = { id };
    try {
      if (native) {
        const listener = await FS.addListener("progress", (p) => {
          if (p.contentLength > 0) onProgress(Math.min(1, p.bytes / p.contentLength));
        });
        try {
          await FS.mkdir({ path: "models", directory: "DATA", recursive: true }).catch(() => {});
          await FS.downloadFile({ url: m.url, path: "models/" + m.file, directory: "DATA", progress: true });
        } finally {
          listener.remove();
        }
        // the other brain stays on the phone, so switching back needs no download
      } else {
        // in a browser wllama keeps its own copy
        await unload();
        const e = await makeEngine();
        await e.loadModelFromUrl(m.url, { n_ctx: N_CTX, progressCallback: ({ loaded, total }) => total && onProgress(loaded / total) });
        loadedId = id;
      }
      save({ installed: id, have: downloaded().filter((x) => x !== id).concat(id) });
      onProgress(1);
    } finally {
      downloading = null;
    }
  }

  async function removeFile(m) {
    if (native && m) await FS.deleteFile({ path: "models/" + m.file, directory: "DATA" }).catch(() => {});
  }

  /** Is this brain's file really still on the phone? */
  async function onPhone(m) {
    if (!native) return true;   // in a browser wllama keeps its own copy and fetches it again if it was cleared
    try { await FS.stat({ path: "models/" + m.file, directory: "DATA" }); return true; } catch (_) { return false; }
  }

  /** Switches to a brain already on the phone, at once and without downloading. false: it has to be downloaded. */
  async function use(id) {
    const m = model(id);
    if (!m || !has(id)) return false;
    if (!(await onPhone(m))) {
      patch({ have: downloaded().filter((x) => x !== id) });
      return false;
    }
    patch({ installed: id });   // the next answer loads it (ensureLoaded swaps brains)
    return true;
  }

  /** Removes one brain from the phone (the one in use when none is named); the other one, if there, takes over. */
  async function remove(id) {
    const gone = id || installedId();
    const m = model(gone);
    if (loadedId === gone || installedId() === gone) await unload();
    await removeFile(m);
    const have = downloaded().filter((x) => x !== gone);
    if (!native && !have.length) {
      await unload();
      try { const e = await makeEngine(); await e.cacheManager.clear(); } catch (_) {}
      engine = null;
    }
    const s = saved();
    if (!have.length) { save({}); return; }
    patch({ have, installed: s.installed && s.installed !== gone ? s.installed : have[0] });
  }

  async function ensureLoaded(onProgress) {
    const id = installedId();
    if (!id) throw new Error("NOT_INSTALLED");
    if (loadedId === id) return;
    if (loading) return loading;
    loading = (async () => {
      await unload();
      const m = model(id);
      if (nativeAllowed() && await loadNative(m)) {
        kind = "native";
        loadedId = id;
        return;
      }
      if (m.nativeOnly) throw new Error(t("lNativeOnly") + (saved().nativeError ? " (" + saved().nativeError + ")" : ""));
      const e = await makeEngine();
      const progressCallback = ({ loaded, total }) => onProgress && total && onProgress(loaded / total);
      if (native) {
        const { uri } = await FS.getUri({ path: "models/" + m.file, directory: "DATA" });
        await e.loadModelFromUrl(cap.convertFileSrc(uri), { n_ctx: N_CTX, useCache: false, progressCallback });
      } else {
        await e.loadModelFromUrl(m.url, { n_ctx: N_CTX, progressCallback });
      }
      kind = "web";
      loadedId = id;
    })();
    try { await loading; } finally { loading = null; }
  }

  /** Text only and the newest messages: the small brain has a small memory. */
  function fit(messages) {
    const flat = messages.map((m) => ({
      role: m.role,
      content: typeof m.content === "string" ? m.content : (m.content || []).filter((p) => p.type === "text").map((p) => p.text).join("\n"),
    }));
    const head = flat[0] && flat[0].role === "system" ? [flat[0]] : [];
    const rest = flat.slice(head.length);
    const kept = [];
    let total = head.reduce((n, m) => n + m.content.length, 0);
    for (let i = rest.length - 1; i >= 0; i--) {
      total += rest[i].content.length;
      if (kept.length && total > MAX_CHARS) break;
      kept.unshift(rest[i]);
    }
    return head.concat(kept);
  }

  /** Drops <think>…</think> blocks while text streams in. Call with "" and done=true at the end. */
  function thinkFilter() {
    const OPEN = "<think>", CLOSE = "</think>";
    let inside = false, buf = "";
    const heldBack = (text, tag) => {
      // the longest tail of text that could still turn into tag
      for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) if (tag.startsWith(text.slice(-n))) return n;
      return 0;
    };
    return (piece, done) => {
      buf += piece || "";
      let out = "";
      for (;;) {
        if (inside) {
          const end = buf.indexOf(CLOSE);
          if (end < 0) { buf = done ? "" : buf.slice(buf.length - heldBack(buf, CLOSE)); return out; }
          buf = buf.slice(end + CLOSE.length).replace(/^\s+/, "");
          inside = false;
        } else {
          const start = buf.indexOf(OPEN);
          if (start < 0) {
            const keep = done ? 0 : heldBack(buf, OPEN);
            out += buf.slice(0, buf.length - keep);
            buf = buf.slice(buf.length - keep);
            return out;
          }
          out += buf.slice(0, start);
          buf = buf.slice(start + OPEN.length);
          inside = true;
        }
      }
    };
  }

  /** Qwen's chat form, ending with an empty think block so the model answers straight away. */
  function chatml(messages) {
    let s = "";
    for (const m of messages) s += "<|im_start|>" + m.role + "\n" + m.content + "<|im_end|>\n";
    return s + "<|im_start|>assistant\n<think>\n\n</think>\n\n";
  }

  /** Gemma 4's chat form (the engine adds the start-of-text mark itself). Without <|think|> it answers straight away. */
  function gemma(messages) {
    let s = "";
    for (const m of messages) s += "<|turn>" + (m.role === "assistant" ? "model" : m.role) + "\n" + m.content + "<turn|>\n";
    return s + "<|turn>model\n";
  }

  /** The prompt in the form the loaded brain was taught. */
  function promptFor(messages, id) {
    const m = model(id || loadedId || installedId());
    return m && m.format === "gemma" ? gemma(messages) : chatml(messages);
  }

  function systemPart(system, id) {
    const m = model(id || loadedId || installedId());
    return m && m.format === "gemma" ? "<|turn>system\n" + system + "<turn|>\n" : "<|im_start|>system\n" + system + "<|im_end|>\n";
  }

  const samplingFor = (id) => Object.assign({}, SAMPLING, (model(id || loadedId) || {}).sampling || {});

  /** Drops the oldest half of the conversation (the system message and the newest message stay). */
  function shorter(messages) {
    const head = messages[0] && messages[0].role === "system" ? [messages[0]] : [];
    const rest = messages.slice(head.length);
    if (rest.length <= 1) return null;
    return head.concat(rest.slice(Math.ceil(rest.length / 2)));
  }

  /** Runs one native answer, yielding text pieces as they arrive; returns the plugin's result. */
  async function* nativeRun(prompt, signal) {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const queue = [];
    let wake = null, finished = null;
    const poke = () => { if (wake) { const w = wake; wake = null; w(); } };
    const handle = await NB.addListener("text", (d) => { if (d && d.id === id) { queue.push(d.text); poke(); } });
    const onAbort = () => { NB.stop().catch(() => {}); };
    if (signal) signal.addEventListener("abort", onAbort);
    NB.generate({ id, prompt, maxTokens: MAX_TOKENS, ...samplingFor() })
      .then((r) => { finished = { r: r || {} }; poke(); }, (e) => { finished = { e }; poke(); });
    try {
      for (;;) {
        if (queue.length) { yield queue.shift(); continue; }
        if (finished) break;
        await new Promise((res) => { wake = res; });
      }
    } finally {
      if (signal) signal.removeEventListener("abort", onAbort);
      try { await handle.remove(); } catch (_) {}
    }
    if (finished.e) throw finished.e;
    return finished.r;
  }

  /** Reads the fixed instructions into the native brain's memory ahead of time (writes nothing), so the first answer
      only has to read the person's words. */
  async function prime(system) {
    if (kind !== "native" || !system) return;
    try { await NB.generate({ id: "prime", prompt: systemPart(system), maxTokens: 0, ...samplingFor() }); }
    catch (_) { /* only a head start */ }
  }

  async function* answerNative(messages, signal) {
    let msgs = fit(messages);
    const clean = thinkFilter();
    let firstAt = 0;
    for (let tries = 0; ; tries++) {
      const run = nativeRun(promptFor(msgs), signal);
      let step, r;
      try {
        while (!(step = await run.next()).done) {
          if (!firstAt) firstAt = Date.now();
          const piece = clean(step.value);
          if (piece) yield { type: "text", text: piece };
        }
        r = step.value;
      } catch (e) {
        yield { type: "error", message: t("lStopped") + ((e && e.message) || e) };
        return;
      }
      if (r.code === -2 && tries < 4 && (msgs = shorter(msgs))) continue;
      if (r.code) {
        yield { type: "error", message: t("lFailed", { code: r.code }) };
        return;
      }
      const rest = clean("", true);
      if (rest) yield { type: "text", text: rest };
      if (firstAt && r.tokens > 1) {
        last = { engine: "native", backend: saved().backend || "", speed: Math.round((r.tokens * 10000) / Math.max(1, Date.now() - firstAt)) / 10 };
      }
      if (r.tokens >= MAX_TOKENS) yield { type: "truncated" };
      return;
    }
  }

  /** Same events as Brain.answer: source, text, truncated, done or error. */
  async function* answer({ messages, signal, onLoad }) {
    if (!ready()) {
      yield { type: "error", message: t("lMissing") };
      return;
    }
    try {
      await ensureLoaded(onLoad);
    } catch (e) {
      yield { type: "error", message: t("lStartFailed") + (e.message || e) };
      return;
    }
    yield { type: "source", provider: "local", model: loadedId };
    if (kind === "native") {
      let failed = false;
      for await (const ev of answerNative(messages, signal)) {
        if (ev.type === "error") failed = true;
        yield ev;
      }
      if (!failed) yield { type: "done", provider: "local", model: loadedId };
      return;
    }
    const clean = thinkFilter();
    let stream, firstAt = 0, pieces = 0;
    try {
      stream = await engine.createChatCompletion({
        messages: fit(messages), stream: true, abortSignal: signal, max_tokens: 900, temperature: 0.6,
        chat_template_kwargs: { enable_thinking: false },
      });
      for await (const chunk of stream) {
        const choice = (chunk.choices || [])[0] || {};
        const piece = clean((choice.delta || {}).content || "");
        if (!firstAt) firstAt = Date.now();
        pieces++;
        if (piece) yield { type: "text", text: piece };
        if (choice.finish_reason === "length") yield { type: "truncated" };
      }
      const rest = clean("", true);
      if (rest) yield { type: "text", text: rest };
    } catch (e) {
      if (signal && signal.aborted) throw e;
      yield { type: "error", message: t("lStopped") + (e.message || e) };
      return;
    }
    if (firstAt && pieces > 1) last = { engine: "web", backend: "web", speed: Math.round((pieces * 10000) / Math.max(1, Date.now() - firstAt)) / 10 };
    yield { type: "done", provider: "local", model: loadedId };
  }

  /** Which engine answered last and how many pieces of text it wrote a second (for Settings). */
  function stats() {
    if (last) return last;
    return kind ? { engine: kind, backend: kind === "native" ? saved().backend || "" : "web", speed: 0 } : null;
  }

  return { MODELS, prime, stats, model, native, installedId, ready, downloaded, has, use, download, remove, answer, ensureLoaded, fit, thinkFilter, chatml,
    gemma, promptFor, platform,
    isDownloading: () => !!downloading,
    engineKind: () => kind,
    backend: () => (kind === "native" ? saved().backend || "" : kind === "web" ? "web" : ""),
    _useEngineFactory: (fn) => { engineFactory = fn; engine = null; } };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Local;
