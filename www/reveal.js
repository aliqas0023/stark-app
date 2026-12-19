"use strict";

/* Shows a streaming answer the way a person reads it: whole words at an even pace, quicker when the answer is far
   ahead, and each new word fading in softly. The model's text arrives in bursts; this smooths them out. */
const Reveal = (() => {
  const MIN_CPS = 55;        // letters per second when the model is slow
  const CATCH_UP = 0.45;     // seconds to clear what has piled up
  const END_CATCH_UP = 0.28; // once the answer is complete, finish a bit faster
  const LONG_WORD = 18;      // never wait longer than this for a word to end
  const FADE_MS = 260;       // how long a new word takes to fade in

  /** Moves the visible end forward to the end of the current word. */
  function wordEnd(text, pos) {
    if (pos >= text.length) return text.length;
    if (/\s/.test(text[pos])) return pos;
    const limit = Math.min(text.length, pos + LONG_WORD);
    for (let i = pos; i < limit; i++) if (/\s/.test(text[i])) return i;
    return limit;
  }

  /** One animation frame: how much of `target` is visible now. st = {shown, carry, cps}. */
  function advance(st, target, dt, finishing) {
    if (st.shown > target.length) { st.shown = target.length; st.carry = 0; }
    const backlog = target.length - st.shown;
    if (backlog <= 0) { st.carry = 0; return st.shown; }
    let want = Math.max(MIN_CPS, backlog / CATCH_UP);
    if (finishing) {
      // the answer is complete: show the rest within a fixed short time
      if (st.left === undefined) st.left = END_CATCH_UP;
      want = Math.max(want, backlog / Math.max(st.left, dt));
      st.left -= dt;
    }
    st.cps = st.cps ? st.cps + (want - st.cps) * Math.min(1, dt * 8) : want;   // ease speed changes
    st.carry += st.cps * dt;
    if (st.carry < 1) return st.shown;
    const pos = wordEnd(target, st.shown + Math.floor(st.carry));
    st.carry -= pos - st.shown;   // a whole word may run ahead; the pace evens out on the next frames
    st.shown = pos;
    return st.shown;
  }

  /** Closes markdown that is still open in a half-written answer, so it never shows raw ** or ` marks. */
  function closeOpen(text) {
    const fences = (text.match(/^```/gm) || []).length;
    if (fences % 2) return text + "\n```";
    const outside = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
    let out = text;
    if ((outside.match(/`/g) || []).length % 2) out += "`";
    else if ((outside.match(/\*\*/g) || []).length % 2) out += "**";
    return out;
  }

  /** Wraps the most recently shown letters in spans that fade in. marks: [{len, t}] of visible text length over time. */
  function fadeTail(root, marks, now) {
    const live = [];
    for (let i = marks.length - 1; i >= 0 && now - marks[i].t < FADE_MS; i--) {
      const start = i > 0 ? marks[i - 1].len : 0;
      if (marks[i].len > start) live.push({ start, end: marks[i].len, opacity: 0.12 + 0.88 * Math.max(0, (now - marks[i].t) / FADE_MS) });
    }
    if (!live.length) return false;
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) { nodes.push({ n, at: offset }); offset += n.data.length; }
    for (const seg of live) {   // latest first, so earlier offsets stay valid
      for (let k = nodes.length - 1; k >= 0; k--) {
        const { n, at } = nodes[k];
        const len = n.data.length;
        const a = Math.max(seg.start, at) - at, b = Math.min(seg.end, at + len) - at;
        if (b <= a) { if (at + len <= seg.start) break; continue; }
        const middle = a > 0 ? n.splitText(a) : n;
        if (b - a < middle.data.length) middle.splitText(b - a);
        const span = document.createElement("span");
        span.className = "fresh";
        span.style.opacity = seg.opacity.toFixed(2);
        middle.parentNode.insertBefore(span, middle);
        span.appendChild(middle);
      }
    }
    return true;
  }

  return { advance, closeOpen, fadeTail, wordEnd, FADE_MS };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Reveal;
