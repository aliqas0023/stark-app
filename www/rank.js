"use strict";

/* Which passages (or skills) speak about a question: words brought to one shape in Arabic and English, then BM25
   (rare words count more, long passages count less). Used by the deep research and by the skills. */
const Rank = (() => {
  const WORD = /[0-9A-Za-z\u00c0-\u024f\u0400-\u04ff\u0600-\u06ff\u4e00-\u9fff]+/g;
  const STOP = new Set(("the a an of to in on for and or is are was were be been it its this that with as by at from how what which who when where why do does did can could should would will about into than then " +
    "i you he she we they my your his her our their me him them not no yes if but so there here have has had more most very just also " +
    "في من على الى إلى عن مع هذا هذه ذلك التي الذي هو هي ما لا لم لن كان كانت ان أن إن او أو ثم قد كل بعد قبل بين حول شنو شلون ليش هسه اللي مال هواي ماكو اكو وين منو كيف ماذا هل").split(" "));

  /** The same word in its usual shapes: letters written in more than one way, the Arabic "the" and "and", an English plural. */
  function root(word) {
    let w = word.toLowerCase();
    if (/^[\u0600-\u06ff]/.test(w)) {
      w = w.replace(/[\u064b-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
      w = w.replace(/^(?:وال|بال|كال|فال|لل|ال)(?=..)/, "");
      return w.replace(/^(.{3,})(?:ات|ون|ين|ها|هم)$/, "$1");
    }
    return w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
  }

  const terms = (text) => (String(text || "").match(WORD) || [])
    .filter((w) => !STOP.has(w.toLowerCase()) && (w.length > 1 || /^\d$/.test(w))).map(root);

  /** The text in passages of about this many letters, cut between paragraphs or sentences. */
  function pieces(text, size = 900) {
    const out = [];
    let now = "";
    for (let para of String(text || "").split(/\n\s*\n|\n(?=#|- )/)) {
      para = para.replace(/[ \t]+/g, " ").trim();
      while (para.length > size * 1.5) {   // one very long paragraph
        const near = para.slice(0, size);
        let cut = Math.max(...[". ", "؟ ", "! ", "? ", "\n"].map((s) => near.lastIndexOf(s)));
        if (cut < size / 2) cut = Math.max(near.lastIndexOf("، "), near.lastIndexOf(" "));
        cut = cut > 0 ? cut + 1 : size;
        if (now) { out.push(now); now = ""; }
        out.push(para.slice(0, cut).trim());
        para = para.slice(cut).trim();
      }
      if (now.length + para.length > size && now) { out.push(now); now = ""; }
      now = (now + "\n" + para).trim();
    }
    return out.concat(now).filter((p) => p.length > 30);
  }

  const count = (list) => { const m = new Map(); for (const w of list) m.set(w, (m.get(w) || 0) + 1); return m; };

  /** How well each passage speaks about the questions. */
  function rank(questions, passages) {
    const asked = count([].concat(...questions.map((q) => [...new Set(terms(q))])));
    const split = passages.map((p) => count(terms(p)));
    if (!asked.size || !split.length) return passages.map(() => 0);
    const size = (c) => { let n = 0; for (const v of c.values()) n += v; return n; };
    const lengths = split.map(size);
    const average = lengths.reduce((a, b) => a + b, 0) / split.length || 1;
    const here = new Map([...asked.keys()].map((w) => [w, split.filter((c) => c.has(w)).length]));
    return split.map((c, i) => {
      let s = 0;
      for (const [w, weight] of asked) {
        const n = c.get(w) || 0;
        if (!n) continue;
        const rare = Math.log(1 + (split.length - here.get(w) + 0.5) / (here.get(w) + 0.5));
        s += Math.min(weight, 3) * rare * n * 2.2 / (n + 1.2 * (0.25 + 0.75 * lengths[i] / average));
      }
      return s;
    });
  }

  return { terms, pieces, rank };
})();
if (typeof window !== "undefined") window.Rank = Rank;
if (typeof module !== "undefined" && module.exports) module.exports = Rank;
