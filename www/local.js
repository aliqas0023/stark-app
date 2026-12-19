"use strict";

/* The brain that lives on the phone: a small open model run by llama.cpp (wllama, MIT) inside the app.
   In the app the model file is downloaded once into the app's own storage; in a browser it is cached by wllama. */
const Local = (() => {
  const MODELS = [
    {
      id: "qwen3-0.6b", title: "سريع", detail: "Qwen3 0.6B", sizeMB: 397,
      file: "Qwen3-0.6B-Q4_K_M.gguf",
      url: "https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf",
      note: "ينفع لأغلب التلفونات.",
    },
    {
      id: "qwen3-1.7b", title: "أذكى", detail: "Qwen3 1.7B", sizeMB: 1107,
      file: "Qwen3-1.7B-Q4_K_M.gguf",
      url: "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
      note: "يفهم أحسن، بس أبطأ ويحتاج تلفون بيه ذاكرة كافية.",
    },
  ];
  const KEY = "stark.local";
  const N_CTX = 4096;
  const MAX_CHARS = 6000;

  const cap = window.Capacitor;
  const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const FS = native ? cap.Plugins.Filesystem : null;

  let engine = null;      // Wllama instance
  let loadedId = null;
  let loading = null;     // promise while a model is loading
  let downloading = null; // {id, abort}

  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));
  const model = (id) => MODELS.find((m) => m.id === id) || null;
  const installedId = () => saved().installed || null;
  const ready = () => !!installedId();

  async function makeEngine() {
    if (engine) return engine;
    const { Wllama } = await import("./vendor/wllama/index.js");
    engine = new Wllama({ default: new URL("vendor/wllama/wllama.wasm", location.href).href }, { allowOffline: true });
    return engine;
  }

  async function unload() {
    if (engine && loadedId) { try { await engine.exit(); } catch (_) {} engine = null; }
    loadedId = null;
  }

  /** Downloads a model once. onProgress(0..1). */
  async function download(id, onProgress) {
    const m = model(id);
    if (!m) throw new Error("ما أعرف هذا العقل.");
    if (downloading) throw new Error("دا ينزّل عقل هسه.");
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
        const old = installedId();
        if (old && old !== id) await removeFile(model(old));
      } else {
        // in a browser wllama keeps its own copy
        await unload();
        const e = await makeEngine();
        await e.loadModelFromUrl(m.url, { n_ctx: N_CTX, progressCallback: ({ loaded, total }) => total && onProgress(loaded / total) });
        loadedId = id;
      }
      save({ installed: id });
      onProgress(1);
    } finally {
      downloading = null;
    }
  }

  async function removeFile(m) {
    if (native && m) await FS.deleteFile({ path: "models/" + m.file, directory: "DATA" }).catch(() => {});
  }

  async function remove() {
    const m = model(installedId());
    await unload();
    await removeFile(m);
    if (!native && engine === null) {
      try { const e = await makeEngine(); await e.cacheManager.clear(); } catch (_) {}
      engine = null;
    }
    save({});
  }

  async function ensureLoaded(onProgress) {
    const id = installedId();
    if (!id) throw new Error("NOT_INSTALLED");
    if (loadedId === id) return;
    if (loading) return loading;
    loading = (async () => {
      await unload();
      const m = model(id);
      const e = await makeEngine();
      const progressCallback = ({ loaded, total }) => onProgress && total && onProgress(loaded / total);
      if (native) {
        const { uri } = await FS.getUri({ path: "models/" + m.file, directory: "DATA" });
        await e.loadModelFromUrl(cap.convertFileSrc(uri), { n_ctx: N_CTX, useCache: false, progressCallback });
      } else {
        await e.loadModelFromUrl(m.url, { n_ctx: N_CTX, progressCallback });
      }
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

  /** Same events as Brain.answer: source, text, truncated, done or error. */
  async function* answer({ messages, signal, onLoad }) {
    if (!ready()) {
      yield { type: "error", message: "العقل اللي على التلفون مو منزّل. نزّله من الإعدادات، العقل بدون نت." };
      return;
    }
    try {
      await ensureLoaded(onLoad);
    } catch (e) {
      yield { type: "error", message: "ما كدرت أشغّل العقل اللي على التلفون: " + (e.message || e) };
      return;
    }
    yield { type: "source", provider: "local", model: loadedId };
    const clean = thinkFilter();
    let stream;
    try {
      stream = await engine.createChatCompletion({
        messages: fit(messages), stream: true, abortSignal: signal, max_tokens: 900, temperature: 0.6,
        chat_template_kwargs: { enable_thinking: false },
      });
      for await (const chunk of stream) {
        const choice = (chunk.choices || [])[0] || {};
        const piece = clean((choice.delta || {}).content || "");
        if (piece) yield { type: "text", text: piece };
        if (choice.finish_reason === "length") yield { type: "truncated" };
      }
      const rest = clean("", true);
      if (rest) yield { type: "text", text: rest };
    } catch (e) {
      if (signal && signal.aborted) throw e;
      yield { type: "error", message: "العقل اللي على التلفون وكف: " + (e.message || e) };
      return;
    }
    yield { type: "done", provider: "local", model: loadedId };
  }

  return { MODELS, model, native, installedId, ready, download, remove, answer, ensureLoaded, fit, thinkFilter,
    isDownloading: () => !!downloading };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Local;
