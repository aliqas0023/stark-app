"use strict";

/* Loads a library file the first time it is needed, in three ways, so one quirk of a phone can't stop it:
   1. as a normal script from the app's own files;
   2. by reading that file and running its text (when the phone won't load it as a script);
   3. from this same release on the jsDelivr CDN (when the app's own copy can't be reached at all).
   ready() says whether the library really arrived. If every way fails, the error lists why, for each. */
const Loader = (() => {
  let cdns = [];
  const pending = new Map();

  /** The CDN copies of this release, newest choice first: e.g. ["https://cdn.jsdelivr.net/gh/o/r@v1.0.39/www/"]. */
  function setCdn(bases) { cdns = (Array.isArray(bases) ? bases : [bases]).filter(Boolean); }

  function tag(src) {
    return new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => ok();
      s.onerror = () => { s.remove(); fail(new Error("not loaded")); };
      document.head.appendChild(s);
    });
  }

  async function inline(src) {
    const r = await fetch(src, { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const code = await r.text();
    if (!code.trim()) throw new Error("empty");
    const s = document.createElement("script");
    s.textContent = code + "\n//# sourceURL=" + src;
    document.head.appendChild(s);
  }

  function script(src, { ready } = {}) {
    const arrived = () => (ready ? !!ready() : true);
    if (ready && arrived()) return Promise.resolve("already");
    if (pending.has(src)) return pending.get(src);
    const job = (async () => {
      const why = [];
      const attempt = async (name, run) => {
        try { await run(); if (arrived()) return true; why.push(name + ": ran but nothing arrived"); }
        catch (e) { why.push(name + ": " + ((e && e.message) || e)); }
        return false;
      };
      if (await attempt("file", () => tag(src))) return "file";
      if (await attempt("read", () => inline(src))) return "read";
      for (const base of cdns) if (await attempt("cdn", () => tag(base + src))) return "cdn";
      throw new Error(`could not load ${src} (${why.join("; ")})`);
    })();
    pending.set(src, job);
    job.catch(() => pending.delete(src));
    return job;
  }

  return { script, setCdn };
})();
if (typeof window !== "undefined") window.Loader = Loader;
if (typeof module !== "undefined" && module.exports) module.exports = Loader;
