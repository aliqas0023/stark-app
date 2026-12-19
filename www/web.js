"use strict";

/* Searching the web and reading a page, from the person's own phone (not through Stark's server):
   DuckDuckGo's plain page for search, with Wikipedia as a fallback. No key, nothing to pay, nothing kept.
   In the app the phone's native HTTP is used, so websites that do not allow browser pages still answer. */
const Web = (() => {
  const UA = "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
  const MAX_TEXT = 6000;

  function nativeHttp() {
    const cap = typeof window !== "undefined" && window.Capacitor;
    if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return null;
    return (cap.Plugins && cap.Plugins.CapacitorHttp) || null;
  }

  let deps = {
    async get(url, { signal } = {}) {
      const native = nativeHttp();
      if (native) {
        const r = await native.request({ url, method: "GET", headers: { "User-Agent": UA, "Accept-Language": "ar,en;q=0.8" },
          responseType: "text", connectTimeout: 15000, readTimeout: 15000 });
        return { status: r.status, text: typeof r.data === "string" ? r.data : JSON.stringify(r.data), url: r.url || url };
      }
      const r = await fetch(url, { signal });
      return { status: r.status, text: await r.text(), url: r.url || url };
    },
  };
  function setup(over) { deps = Object.assign({}, deps, over); }

  const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  function unescape(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return NAMED[e.toLowerCase()] !== undefined ? NAMED[e.toLowerCase()] : m;
    });
  }
  const stripTags = (s) => unescape(String(s).replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

  /** A DuckDuckGo result link is either the page itself or //duckduckgo.com/l/?uddg=<page>. */
  function realUrl(href) {
    const h = unescape(href);
    try {
      const u = new URL(h, "https://duckduckgo.com");
      if (u.hostname.endsWith("duckduckgo.com") && u.pathname === "/l/") return u.searchParams.get("uddg") || "";
      if (u.hostname.endsWith("duckduckgo.com")) return "";   // ads and DuckDuckGo's own pages
      return u.toString();
    } catch (_) { return ""; }
  }

  function parseResults(html, limit) {
    const out = [];
    const blocks = String(html).split(/class="result__a"/).slice(1);
    for (const b of blocks) {
      const href = (b.match(/href="([^"]+)"/) || [])[1] || "";
      const title = stripTags((b.match(/>([\s\S]*?)<\/a>/) || [])[1] || "");
      const snippet = stripTags((b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/) || [])[1] || "");
      const url = realUrl(href);
      if (!url || !title || /^https?:\/\/[^/]*duckduckgo\.com/.test(url)) continue;
      if (out.some((r) => r.url === url)) continue;
      out.push({ title, url, snippet });
      if (out.length >= limit) break;
    }
    return out;
  }

  async function wikipedia(query, limit, signal) {
    const lang = /[\u0600-\u06FF]/.test(query) ? "ar" : "en";
    const url = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: "query", list: "search", srsearch: query,
      srlimit: String(limit), format: "json", origin: "*" });
    const r = await deps.get(url, { signal });
    if (r.status !== 200) return [];
    const data = JSON.parse(r.text);
    return ((data.query || {}).search || []).map((x) => ({ title: x.title,
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, "_"))}`, snippet: stripTags(x.snippet || "") }));
  }

  async function search(query, { limit = 6, signal } = {}) {
    const q = String(query || "").trim().slice(0, 300);
    if (!q) return { results: [], error: "empty query" };
    let results = [];
    try {
      const r = await deps.get("https://html.duckduckgo.com/html/?" + new URLSearchParams({ q }), { signal });
      if (r.status === 200) results = parseResults(r.text, limit);
    } catch (e) { if (signal && signal.aborted) throw e; }
    let source = "duckduckgo";
    if (!results.length) {
      try { results = await wikipedia(q, limit, signal); source = "wikipedia"; } catch (e) { if (signal && signal.aborted) throw e; }
    }
    if (!results.length) return { results: [], error: "search is not reachable right now" };
    return { query: q, source, results };
  }

  function safeUrl(raw) {
    let u;
    try { u = new URL(String(raw || "")); } catch (_) { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname;
    if (host === "localhost" || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      || host === "[::1]" || host.endsWith(".local") || host.endsWith(".internal")) return null;
    return u.toString();
  }

  function readable(html) {
    const title = stripTags((String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
    let body = String(html).replace(/<(script|style|noscript|svg|template|iframe|nav|footer|header|form|aside)\b[\s\S]*?<\/\1>/gi, " ");
    const main = body.match(/<(article|main)\b[\s\S]*?<\/\1>/i);
    if (main && stripTags(main[0]).length > 400) body = main[0];
    const text = unescape(body.replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "))
      .replace(/[ \t\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return { title, text };
  }

  async function openPage(url, { signal } = {}) {
    const safe = safeUrl(url);
    if (!safe) return { error: "only public http(s) pages can be opened" };
    let r;
    try { r = await deps.get(safe, { signal }); } catch (e) {
      if (signal && signal.aborted) throw e;
      return { url: safe, error: "the page could not be reached" };
    }
    if (r.status >= 400) return { url: safe, error: `the page answered ${r.status}` };
    const { title, text } = readable(r.text);
    return { url: safe, title, text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT };
  }

  const get = (url, opts) => deps.get(url, opts);
  return { setup, search, openPage, get, _parseResults: parseResults, _readable: readable, _safeUrl: safeUrl };
})();
if (typeof window !== "undefined") window.Web = Web;
if (typeof module !== "undefined" && module.exports) module.exports = Web;
