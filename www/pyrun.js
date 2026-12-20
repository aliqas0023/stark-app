"use strict";

/* Python for Stark's brain: it can calculate and check its own answers (numbers, algebra with sympy, data with
   pandas) before it tells the person, the way a careful teacher works a problem out first. The code runs in a sealed
   box with no access to the app, its storage or keys; Python itself is loaded the first time (needs internet once). */
const PyRun = (() => {
  const VERSION = "0.29.5";
  let CORE = `https://cdn.jsdelivr.net/npm/pyodide@${VERSION}/`;
  let PACKAGES = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;
  /** Where Python is loaded from (a local copy, in tests or on a laptop). */
  const setBase = (core, packages) => { CORE = core; PACKAGES = packages || core; reset(); };
  const LIMIT_MS = 90000;          // first time includes loading Python
  const OUTPUT = 6000;

  let frame = null, ready = null, seq = 0;
  const waiting = new Map();

  const box = () => `<!doctype html><meta charset="utf-8"><script src="${CORE}pyodide.js"></script><script>
let py = null;
async function python() {
  if (!py) py = await loadPyodide({ indexURL: "${CORE}", packageBaseUrl: "${PACKAGES}" });
  return py;
}
addEventListener("message", async (e) => {
  const job = e.data || {};
  if (!job.id) return;
  const out = [];
  let error = null;
  try {
    const p = await python();
    p.setStdout({ batched: (s) => out.push(s) });
    p.setStderr({ batched: (s) => out.push(s) });
    await p.loadPackagesFromImports(job.code);
    const r = await p.runPythonAsync(job.code);
    if (r !== undefined && r !== null && !out.length) out.push(String(r));
  } catch (err) {
    error = String((err && err.message) || err).split("\\n").slice(-12).join("\\n");
  }
  parent.postMessage({ id: job.id, out: out.join("\\n"), error }, "*");
});
parent.postMessage({ ready: true }, "*");
<\/script>`;

  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow) return;
    const msg = e.data || {};
    if (msg.ready && ready) { ready.resolve(); return; }
    const job = waiting.get(msg.id);
    if (!job) return;
    waiting.delete(msg.id);
    job.resolve(msg);
  }

  function open() {
    if (frame) return ready.promise;
    let resolve;
    ready = { promise: new Promise((r) => { resolve = r; }) };
    ready.resolve = resolve;
    frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");     // no same-origin: nothing of the app is reachable
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:1px;height:1px;left:-9999px;top:0;border:0;opacity:0";
    frame.srcdoc = box();
    window.addEventListener("message", onMessage);
    document.body.appendChild(frame);
    return ready.promise;
  }

  /** Throws away the box (a stuck or endless run); the next run starts a fresh one. */
  function reset() {
    if (frame) frame.remove();
    frame = null;
    ready = null;
    for (const job of waiting.values()) job.resolve({ error: "stopped" });
    waiting.clear();
  }

  /** Runs the code; → {output} or {error}. */
  async function run(code, { limit = LIMIT_MS } = {}) {
    const text = String(code || "");
    if (!text.trim()) return { error: "no code" };
    const started = Date.now();
    const timer = new Promise((r) => setTimeout(() => r({ late: true }), limit));
    const opened = await Promise.race([open().then(() => ({})), timer]);
    if (opened.late) { reset(); return { error: "Python could not start (it needs internet the first time)." }; }
    const id = ++seq;
    const answer = new Promise((resolve) => waiting.set(id, { resolve }));
    frame.contentWindow.postMessage({ id, code: text }, "*");
    const left = Math.max(1000, limit - (Date.now() - started));
    const msg = await Promise.race([answer, new Promise((r) => setTimeout(() => r({ late: true }), left))]);
    if (msg.late) { reset(); return { error: `It took longer than ${Math.round(limit / 1000)} seconds and was stopped.` }; }
    if (msg.error) return { error: msg.error, output: (msg.out || "").slice(0, OUTPUT) };
    const out = (msg.out || "").trim();
    return { output: out.length > OUTPUT ? out.slice(0, OUTPUT) + "\n…" : out || "(nothing printed: use print())" };
  }

  return { run, reset, setBase };
})();
if (typeof window !== "undefined") window.PyRun = PyRun;
