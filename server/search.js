/* Looking things up from the server: Bing's own feeds (the web and the day's news). No key, nothing kept. */
export const IMG_ID = /^[A-Za-z0-9._-]{4,120}$/;

export function unxml(s) {
  return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

export function parseBingFeed(xml, base, limit = 10) {
  const out = [];
  for (const item of String(xml).split(/<item>/i).slice(1)) {
    const tag = (name) => unxml((item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i")) || [])[1] || "");
    const title = tag("title");
    let link = tag("link");
    try { const direct = new URL(link).searchParams.get("url"); if (direct) link = direct; } catch (_) {}
    link = link.replace(/^http:\/\//, "https://");
    if (!title || !/^https:\/\//.test(link)) continue;
    let image = "";
    try {
      const u = new URL(tag("News:Image"));
      const id = u.searchParams.get("id");
      if (/(^|\.)bing\.(com|net)$/.test(u.hostname) && id && IMG_ID.test(id)) image = `${base}/v1/img?id=${encodeURIComponent(id)}`;
    } catch (_) {}
    out.push({ title, source: tag("News:Source"), link, time: tag("pubDate"), summary: tag("description").slice(0, 400), image });
    if (out.length >= limit) break;
  }
  return out;
}

const site = (link) => { try { return new URL(link).hostname.replace(/^www\./, ""); } catch (_) { return ""; } };

/** What the web and today's news say about something: [{ title, source, time, summary }], best first. */
export async function lookUp(q, ar, { web = 5, fresh = 4 } = {}) {
  const get = async (path, limit) => {
    const url = `https://www.bing.com/${path}?` + new URLSearchParams({ q: q.slice(0, 160), format: "rss", setlang: ar ? "ar" : "en", cc: ar ? "IQ" : "US" });
    try {
      const r = await fetch(url, { headers: { "Accept-Language": ar ? "ar,en;q=0.7" : "en" }, cf: { cacheTtl: 600 } });
      return r.ok ? parseBingFeed(await r.text(), "", limit) : [];
    } catch (_) { return []; }
  };
  const [pages, news] = await Promise.all([get("search", web), get("news/search", fresh)]);
  return pages.concat(news).map((i) => ({ title: i.title, source: i.source || site(i.link), time: i.time, summary: i.summary }));
}
