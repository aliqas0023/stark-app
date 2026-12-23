"use strict";

/* The "Today" summary on the welcome screen: weather where the person is, news for their country, and (when they have
   linked Google and allowed it) today's events, open tasks and important unread mail. Each part is fetched on its own,
   so one failing part never hides the others. No AI is used. */
const Today = (() => {
  const GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";
  const FORECAST = "https://api.open-meteo.com/v1/forecast";
  const NEWS = "https://news.google.com/rss/search";
  const CACHE = "stark.today";
  const FRESH = 20 * 60e3;

  // a rough place for a phone that says nothing else: its time zone
  const ZONES = {
    "Asia/Baghdad": ["Baghdad", "IQ", 33.31, 44.36], "Europe/Istanbul": ["Istanbul", "TR", 41.01, 28.98],
    "Asia/Riyadh": ["Riyadh", "SA", 24.71, 46.68], "Asia/Dubai": ["Dubai", "AE", 25.2, 55.27], "Africa/Cairo": ["Cairo", "EG", 30.04, 31.24],
    "Asia/Amman": ["Amman", "JO", 31.95, 35.93], "Asia/Beirut": ["Beirut", "LB", 33.89, 35.5], "Asia/Damascus": ["Damascus", "SY", 33.51, 36.29],
    "Asia/Kuwait": ["Kuwait", "KW", 29.38, 47.99], "Asia/Qatar": ["Doha", "QA", 25.29, 51.53], "Asia/Tehran": ["Tehran", "IR", 35.69, 51.39],
    "Europe/London": ["London", "GB", 51.51, -0.13], "Europe/Berlin": ["Berlin", "DE", 52.52, 13.4], "America/New_York": ["New York", "US", 40.71, -74.01],
  };

  let deps = {
    settings: () => ({}), lang: () => "ar", server: () => "",
    fetch: (u, o) => fetch(u, o),                     // open-meteo and Stark's server allow browser pages
    get: null,                                        // native GET for Google News (Web.setup's), set by the app
    gps: null,                                        // () => Promise<{lat, lon}> when the person allowed location
    google: null, allowed: () => false,               // allowed(group): may Today read calendar/tasks/gmail without asking?
    store: {
      get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } },
      set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* full */ } },
    },
    now: () => new Date(),
    zone: () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) { return ""; } },
  };
  function setup(over) { deps = Object.assign({}, deps, over); }

  async function getJson(url) {
    const r = await deps.fetch(url);
    if (!r.ok) throw new Error("http " + r.status);
    return r.json();
  }

  /** Where the person is: the city they typed > their GPS (if allowed) > their network (Stark's server) > their time zone. */
  async function place() {
    const s = deps.settings();
    const city = (s.city || "").trim();
    if (city) {
      const d = await getJson(`${GEOCODE}?` + new URLSearchParams({ name: city, count: "1", language: deps.lang(), format: "json" }));
      const hit = (d.results || [])[0];
      if (hit) return { city: hit.name, country: hit.country_code || "", lat: hit.latitude, lon: hit.longitude, source: "city" };
    }
    let net = null;
    if (deps.server()) {
      try { net = await getJson(deps.server() + "/where"); } catch (_) { net = null; }
    }
    if (s.gps && deps.gps) {
      try {
        const g = await deps.gps();
        if (g) return { city: (net && net.city) || "", country: (net && net.country) || "", lat: g.lat, lon: g.lon, source: "gps" };
      } catch (_) { /* fall back */ }
    }
    if (net && net.lat !== null && net.lon !== null && net.country) {
      return { city: net.city || "", country: net.country, lat: net.lat, lon: net.lon, source: "network" };
    }
    const z = ZONES[deps.zone()];
    if (z) return { city: z[0], country: z[1], lat: z[2], lon: z[3], source: "zone" };
    return null;
  }

  // WMO weather codes, as open-meteo returns them
  const SKY = [[0, "clear"], [1, "mostlyClear"], [2, "partlyCloudy"], [3, "cloudy"], [48, "fog"], [57, "drizzle"], [67, "rain"],
    [77, "snow"], [82, "showers"], [86, "snow"], [99, "storm"]];
  const sky = (code) => (SKY.find(([max]) => code <= max) || [0, "cloudy"])[1];

  async function weather(p) {
    const d = await getJson(`${FORECAST}?` + new URLSearchParams({ latitude: String(p.lat), longitude: String(p.lon),
      current: "temperature_2m,weather_code", daily: "temperature_2m_max,temperature_2m_min", forecast_days: "1", timezone: "auto" }));
    return { temp: Math.round(d.current.temperature_2m), sky: sky(d.current.weather_code),
      max: Math.round(d.daily.temperature_2m_max[0]), min: Math.round(d.daily.temperature_2m_min[0]) };
  }

  function countryName(code, lang) {
    try { return new Intl.DisplayNames([lang], { type: "region" }).of(code) || code; } catch (_) { return code; }
  }

  const unescape = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

  function parseNews(xml, limit) {
    const out = [];
    for (const item of String(xml).split(/<item>/).slice(1)) {
      const tag = (name) => unescape((item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || "");
      const source = tag("source");
      let title = tag("title");
      if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
      const link = tag("link");
      if (!title || !/^https:\/\//.test(link)) continue;
      out.push({ title, source, link, time: tag("pubDate") });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** Headlines about the person's country, in the app's language (Google News search of the last day). */
  async function news(country, limit = 5) {
    if (!country || !deps.get) return [];
    const lang = deps.lang();
    const edition = lang === "ar" ? { hl: "ar", gl: "EG", ceid: "EG:ar" } : { hl: "en-US", gl: "US", ceid: "US:en" };
    const url = `${NEWS}?` + new URLSearchParams({ q: countryName(country, lang) + " when:1d", ...edition });
    const r = await deps.get(url);
    if (r.status !== 200) throw new Error("news " + r.status);
    return parseNews(r.text, limit);
  }

  /** The day's headlines on any topic (Explore), in the app's language. */
  async function search(query, limit = 6) {
    if (!query || !deps.get) return [];
    const lang = deps.lang();
    const edition = lang === "ar" ? { hl: "ar", gl: "EG", ceid: "EG:ar" } : { hl: "en-US", gl: "US", ceid: "US:en" };
    const r = await deps.get(`${NEWS}?` + new URLSearchParams({ q: query + " when:1d", ...edition }));
    if (r.status !== 200) throw new Error("news " + r.status);
    return parseNews(r.text, limit);
  }

  /* Explore shows the news with pictures: Bing's news feed gives each story a picture and a short summary. */
  const BING = "https://www.bing.com/news/search";

  function parseBing(xml, limit) {
    const out = [];
    for (const item of String(xml).split(/<item>/).slice(1)) {
      const tag = (name) => unescape((item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || "");
      const title = tag("title");
      let link = tag("link");
      try {   // Bing sends a redirect; the article's own address is inside it
        const direct = new URL(link).searchParams.get("url");
        if (direct) link = direct;
      } catch (_) {}
      link = link.replace(/^http:\/\//, "https://");
      if (!title || !/^https:\/\//.test(link)) continue;
      let image = tag("News:Image").replace(/^http:\/\//, "https://");
      if (image && !/^https:\/\/[a-z0-9.-]*bing\.(com|net)\//i.test(image)) image = "";
      if (image) image += "&w=640&h=360&c=14";
      out.push({ title, source: tag("News:Source"), link, time: tag("pubDate"), summary: tag("description"), image });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** The day's news on a topic with pictures (Bing), or the headlines alone (Google News) when Bing has nothing. */
  async function visual(query, limit = 8) {
    if (!query) return [];
    const lang = deps.lang();
    // Stark's server first: it reads Bing for the phone and serves the pictures itself (a phone's WebView may not)
    if (deps.server()) {
      try {
        const r = await deps.fetch(`${deps.server()}/news?` + new URLSearchParams({ q: query, lang: lang === "ar" ? "ar" : "en" }));
        if (r.ok) {
          const items = ((await r.json()).items || []).filter((n) => n && n.title && /^https:\/\//.test(n.link || ""));
          if (items.length) return items.slice(0, limit);
        }
      } catch (_) {}
    }
    if (!deps.get) return [];
    try {
      const r = await deps.get(`${BING}?` + new URLSearchParams({ q: query, format: "rss", setlang: lang === "ar" ? "ar" : "en",
        cc: lang === "ar" ? "IQ" : "US" }));
      if (r.status === 200) {
        const items = parseBing(r.text, limit);
        if (items.length) return items;
      }
    } catch (_) {}
    return search(query, limit);
  }

  const pad = (n) => String(n).padStart(2, "0");

  async function google(forBrain) {
    const g = deps.google;
    if (!g || !g.linked()) return { linked: false };
    const out = { linked: true };
    const may = (group) => deps.allowed(group);     // only what the person already allowed "always"; the brain can ask
    const now = deps.now();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const jobs = [];
    if (may("calendar")) jobs.push(g.events(start, new Date(start.getTime() + 86400e3), 8).then((v) => { out.events = v; }, (e) => { out.eventsError = e.kind || "error"; }));
    if (may("tasks")) jobs.push(g.tasks(6).then((v) => { out.tasks = v; }, (e) => { out.tasksError = e.kind || "error"; }));
    if (may("gmail") && g.can("gmail")) jobs.push(g.mailSearch("is:unread is:important newer_than:2d", 4).then((v) => { out.mail = v; }, (e) => { out.mailError = e.kind || "error"; }));
    out.asked = jobs.length > 0;
    if (forBrain && !out.asked) out.note = "Google data is not shown here until the user allows it; use calendar_events, tasks_list or gmail_search, which ask.";
    await Promise.all(jobs);
    return out;
  }

  /** Everything at once. Cached for a while so opening the app stays instant. */
  async function brief({ refresh = false, forBrain = false } = {}) {
    const cached = deps.store.get(CACHE);
    const lang = deps.lang();
    if (!refresh && !forBrain && cached && cached.lang === lang && deps.now().getTime() - cached.at < FRESH) return cached;
    const out = { at: deps.now().getTime(), lang };
    const p = await place().catch(() => null);
    out.place = p;
    const jobs = [google(forBrain).then((v) => { out.google = v; }, () => { out.google = { linked: false }; })];
    if (p) {
      out.country = countryName(p.country, lang);
      jobs.push(weather(p).then((v) => { out.weather = v; }, () => { out.weatherError = true; }));
      jobs.push(news(p.country).then((v) => { out.news = v; }, () => { out.newsError = true; }));
    }
    await Promise.all(jobs);
    if (!forBrain) deps.store.set(CACHE, out);
    return out;
  }

  const clockOf = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  return { setup, brief, place, weather, news, search, visual, parseNews, parseBing, sky, clockOf, countryName };
})();
if (typeof window !== "undefined") window.Today = Today;
if (typeof module !== "undefined" && module.exports) module.exports = Today;
