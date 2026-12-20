"use strict";

/* Math in Stark's answers. The formulas are taken out of the text before it is formatted (the formatter would eat
   their backslashes, dollar signs and |bars|), then drawn back in place as real equations with KaTeX (MIT), which is
   loaded the first time an answer has math. Code is never touched. */
const MathText = (() => {
  const OPEN = "\uE000", CLOSE = "\uE001";          // private-use marks: never typed, never changed by the formatter
  const token = (i) => OPEN + i + CLOSE;

  /** Where the code is: fenced blocks (to the end if still open) and `inline` code. [[start, end), ...] */
  function codeSpans(text) {
    const spans = [];
    const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*$/gm;
    let m;
    while ((m = fence.exec(text))) {
      const mark = m[1];
      const close = new RegExp("^ {0,3}" + mark[0] + "{" + mark.length + ",}[ \\t]*$", "gm");
      close.lastIndex = m.index + m[0].length;
      const c = close.exec(text);
      const end = c ? c.index + c[0].length : text.length;
      spans.push([m.index, end]);
      fence.lastIndex = end;
    }
    const inline = /(`+)([^`\n]|[^`\n][\s\S]*?[^`])\1(?!`)/g;
    while ((m = inline.exec(text))) {
      if (!spans.some(([a, b]) => m.index >= a && m.index < b)) spans.push([m.index, m.index + m[0].length]);
    }
    return spans.sort((a, b) => a[0] - b[0]);
  }

  /** Finds the end of an unescaped `close` after `from`; -1 when not there (still being written). */
  function find(text, close, from, end) {
    for (let i = from; i <= end - close.length; i++) {
      if (text[i] === "\\" && close[0] !== "\\") { i++; continue; }
      if (text.startsWith(close, i)) return i;
    }
    return -1;
  }

  /** One stretch of plain text (no code): its math becomes tokens. */
  function scan(text, start, end, items, out) {
    let i = start, last = start;
    const take = (from, to, tex, display) => {
      out.push(text.slice(last, from), token(items.length));
      items.push({ tex: tex.trim(), display });
      last = i = to;
    };
    while (i < end) {
      const ch = text[i];
      if (ch === "\\" && (text[i + 1] === "[" || text[i + 1] === "(")) {
        const close = text[i + 1] === "[" ? "\\]" : "\\)";
        const j = find(text, close, i + 2, end);
        if (j > i + 2) { take(i, j + 2, text.slice(i + 2, j), close === "\\]"); continue; }
        i += 2;
        continue;
      }
      if (ch === "\\") { i += 2; continue; }                       // \$ and other escapes stay as they are
      if (ch === "$" && text[i + 1] === "$") {
        const j = find(text, "$$", i + 2, end);
        if (j > i + 2) { take(i, j + 2, text.slice(i + 2, j), true); continue; }
        if (j < 0) break;                                           // still being written: leave the rest as text
        i += 2;
        continue;
      }
      if (ch === "$") {
        const next = text[i + 1];
        if (next && !/\s|\$/.test(next)) {
          const lineEnd = Math.min(end, (text.indexOf("\n", i) + 1 || text.length + 1) - 1);
          let j = i + 1, found = -1;
          while ((j = find(text, "$", j, lineEnd)) >= 0) {
            if (!/\s/.test(text[j - 1]) && !/\d/.test(text[j + 1] || "")) { found = j; break; }
            j++;
          }
          if (found > i + 1) { take(i, found + 1, text.slice(i + 1, found), false); continue; }
        }
      }
      i++;
    }
    out.push(text.slice(last, end));
  }

  /** Text with each formula replaced by a token, and the formulas: {text, items: [{tex, display}]}. */
  function extract(text) {
    text = String(text || "");
    const items = [], out = [];
    let at = 0;
    for (const [a, b] of codeSpans(text)) {
      if (a < at) continue;
      scan(text, at, a, items, out);
      out.push(text.slice(a, b));
      at = b;
    }
    scan(text, at, text.length, items, out);
    return { text: out.join(""), items };
  }

  const has = (text) => /\$[^\s$]|\\\(|\\\[/.test(String(text || ""));

  /* ---------- drawing (in the page only) ---------- */
  let loading = null;
  let base = "vendor/";                                // where the libraries are (the laptop serves them elsewhere)
  const setBase = (b) => { base = b; };
  const ready = () => typeof window !== "undefined" && !!window.katex;

  function load() {
    if (ready()) return Promise.resolve(true);
    if (loading) return loading;
    loading = new Promise((resolve) => {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = base + "katex/katex.min.css";
      document.head.appendChild(css);
      if (window.Loader) {
        window.Loader.script(base + "katex/katex.min.js", { ready: () => window.katex })
          .then(() => resolve(true), () => { loading = null; resolve(false); });
        return;
      }
      const js = document.createElement("script");
      js.src = base + "katex/katex.min.js";
      js.onload = () => resolve(true);
      js.onerror = () => { loading = null; resolve(false); };
      document.head.appendChild(js);
    });
    return loading;
  }

  function draw(item) {
    const el = document.createElement("span");
    el.className = item.display ? "math math-block" : "math";
    if (ready()) {
      try {
        el.innerHTML = window.katex.renderToString(item.tex, { displayMode: item.display, throwOnError: false, strict: "ignore",
          trust: false, output: "html" });
        return el;
      } catch (_) { /* shown as written below */ }
    }
    el.classList.add("math-raw");
    el.textContent = item.tex;
    return el;
  }

  /** Puts the formulas back where their tokens are in the formatted answer. */
  function fill(root, items) {
    if (!items.length) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (walker.currentNode.nodeValue.includes(OPEN)) nodes.push(walker.currentNode);
    const re = new RegExp(OPEN + "(\\d+)" + CLOSE, "g");
    for (const node of nodes) {
      const frag = document.createDocumentFragment();
      let last = 0, m;
      const s = node.nodeValue;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        const item = items[Number(m[1])];
        frag.appendChild(item ? draw(item) : document.createTextNode(""));
        last = m.index + m[0].length;
      }
      if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
      node.replaceWith(frag);
    }
  }

  return { extract, has, load, ready, fill, setBase };
})();
if (typeof window !== "undefined") window.MathText = MathText;
if (typeof module !== "undefined" && module.exports) module.exports = MathText;
