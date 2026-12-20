/* Stark runs what it builds, inside the app: pages, games and designs open in a sealed box, and JavaScript or Python
   runs and shows what it prints. The box has its own blank origin, so nothing in it can read Stark's storage or keys. */
(function (root) {
  "use strict";

  const PYODIDE = "0.29.5";
  const PY_CORE = `https://cdn.jsdelivr.net/npm/pyodide@${PYODIDE}/`;
  const PY_PACKAGES = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE}/full/`;
  // scripts may run; same-origin is left out on purpose, so the box cannot touch the app
  const SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads";
  const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';

  /** What a code block can do: "page" (open it), "js" or "python" (run it), or null (copy only). */
  function kind(lang, code = "") {
    const l = String(lang || "").toLowerCase();
    if (l === "html" || l === "htm" || l === "svg") return "page";
    if (l === "xml" && /^\s*<svg[\s>]/i.test(code)) return "page";
    if (l === "javascript" || l === "js") return "js";
    if (l === "python" || l === "py" || l === "python3") return "python";
    return null;
  }

  // text placed inside <script> must not be able to end it
  const scriptSafe = (s) => String(s).replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
  const dataSafe = (s) => JSON.stringify(String(s)).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

  const OUTPUT_HEAD = `<!doctype html><html><head><meta charset="utf-8">${VIEWPORT}
<style>body{margin:0;background:#06121c;color:#e8f4fa;font:15px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;padding:14px}
.out>div{white-space:pre-wrap;word-break:break-word;unicode-bidi:plaintext}.err{color:#ff8a80}.note{opacity:.6}</style></head>
<body><div class="out" id="o"></div>
<script>
const o = document.getElementById("o");
const show = (t, c) => { const d = document.createElement("div"); if (c) d.className = c; d.textContent = t; o.appendChild(d); };
const fmt = (a) => a.map((x) => typeof x === "string" ? x : (() => { try { return JSON.stringify(x, null, 2); } catch (_) { return String(x); } })()).join(" ");
["log", "info", "warn", "error", "debug"].forEach((k) => { console[k] = (...a) => show(fmt(a), k === "error" ? "err" : ""); });
window.onerror = (m, s, line) => { show(m + (line ? " (line " + line + ")" : ""), "err"); };
window.addEventListener("unhandledrejection", (e) => show(String(e.reason && e.reason.message || e.reason), "err"));
setTimeout(() => { if (!o.childNodes.length) show("(no output)", "note"); }, 400);
</script>`;

  /** The document the box shows. */
  function srcdoc(k, code, labels = {}) {
    if (k === "page") {
      const c = String(code);
      if (/^\s*<svg[\s>]/i.test(c)) {
        return `<!doctype html><html><head><meta charset="utf-8">${VIEWPORT}<style>html,body{height:100%;margin:0}` +
          `body{display:grid;place-items: center;background:#fff}svg{max-width:100%;max-height:100%}</style></head><body>${c}</body></html>`;
      }
      if (/<meta[^>]+name=["']?viewport/i.test(c)) return c;
      if (/<head[^>]*>/i.test(c)) return c.replace(/<head[^>]*>/i, (h) => h + VIEWPORT);
      if (/<html[^>]*>/i.test(c)) return c.replace(/<html[^>]*>/i, (h) => h + "<head>" + VIEWPORT + "</head>");
      return `<!doctype html><html><head><meta charset="utf-8">${VIEWPORT}</head><body>${c}</body></html>`;
    }
    if (k === "js") return `${OUTPUT_HEAD}\n<script>\n${scriptSafe(code)}\n</script></body></html>`;
    if (k === "python") {
      const loading = labels.loading || "Loading Python…";
      return `${OUTPUT_HEAD}
<div class="note" id="wait">${String(loading).replace(/[<>&]/g, "")}</div>
<script src="${PY_CORE}pyodide.js"></script>
<script>
const code = ${dataSafe(code)};
(async () => {
  const wait = document.getElementById("wait");
  try {
    const py = await loadPyodide({ indexURL: "${PY_CORE}", packageBaseUrl: "${PY_PACKAGES}" });
    py.setStdout({ batched: (s) => show(s) });
    py.setStderr({ batched: (s) => show(s, "err") });
    await py.loadPackagesFromImports(code);
    if (wait) wait.remove();
    await py.runPythonAsync(code);
  } catch (e) {
    if (wait) wait.remove();
    show(String(e && e.message || e), "err");
  }
})();
</script></body></html>`;
    }
    return "";
  }

  const api = { kind, srcdoc, SANDBOX, PYODIDE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Runner = api;
})(typeof window !== "undefined" ? window : globalThis);
