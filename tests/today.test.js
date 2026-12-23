// The Today summary: weather where the person is, news for their country, and their day when Google allows.
const test = require("node:test");
const assert = require("node:assert/strict");
const Today = require("../www/today.js");

const RSS = `<?xml version="1.0"?><rss><channel><title>x</title>
<item><title>ارتفاع أسعار النفط - رويترز</title><link>https://news.google.com/rss/articles/A1</link><pubDate>Sat, 19 Dec 2026 10:00:00 GMT</pubDate><source url="https://r">رويترز</source></item>
<item><title><![CDATA[افتتاح جسر &amp; طريق]]></title><link>https://news.google.com/rss/articles/B2</link><source url="https://s">الشرق</source></item>
<item><title>bad link</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

function setup({ settings = {}, where = { country: "TR", city: "Ankara", lat: 39.93, lon: 32.86 }, gps, zone = "Asia/Baghdad",
  google = null, allowed = () => false, newsStatus = 200 } = {}) {
  const urls = [], store = new Map();
  Today.setup({
    settings: () => settings, lang: () => "ar", server: () => (where ? "https://s/v1" : ""),
    fetch: async (u) => {
      urls.push(u);
      if (u.endsWith("/where")) return new Response(JSON.stringify(where), { status: 200 });
      if (u.includes("geocoding")) return new Response(JSON.stringify({ results: [{ name: "Erbil", country_code: "IQ", latitude: 36.19, longitude: 44.01 }] }), { status: 200 });
      if (u.includes("forecast")) return new Response(JSON.stringify({ current: { temperature_2m: 17.6, weather_code: 2 },
        daily: { temperature_2m_max: [21.2], temperature_2m_min: [8.7] } }), { status: 200 });
      return new Response("{}", { status: 404 });
    },
    get: async (u) => { urls.push(u); return { status: newsStatus, text: RSS }; },
    gps, google, allowed,
    store: { get: (k) => store.get(k) || null, set: (k, v) => store.set(k, v) },
    now: () => new Date(2026, 11, 19, 9, 0), zone: () => zone,
  });
  return { urls, store };
}

test("weather and news follow where the phone is, from its network", async () => {
  const { urls } = setup();
  const b = await Today.brief({ refresh: true });
  assert.equal(b.place.source, "network");
  assert.equal(b.place.city, "Ankara");
  assert.deepEqual(b.weather, { temp: 18, sky: "partlyCloudy", max: 21, min: 9 });
  const forecast = new URL(urls.find((u) => u.includes("forecast")));
  assert.equal(forecast.searchParams.get("latitude"), "39.93");
  const news = new URL(urls.find((u) => u.includes("news.google.com")));
  assert.equal(news.searchParams.get("q"), "تركيا when:1d");
  assert.equal(news.searchParams.get("hl"), "ar");
  assert.deepEqual(b.news.map((n) => n.title), ["ارتفاع أسعار النفط", "افتتاح جسر & طريق"]);
  assert.equal(b.news[0].source, "رويترز");
  assert.equal(b.country, "تركيا");
});

test("a city the person typed comes first", async () => {
  setup({ settings: { city: "أربيل" } });
  const p = await Today.place();
  assert.deepEqual(p, { city: "Erbil", country: "IQ", lat: 36.19, lon: 44.01, source: "city" });
});

test("their GPS is used only when they allowed it", async () => {
  let asked = 0;
  const gps = async () => { asked += 1; return { lat: 37.0, lon: 35.3 }; };
  setup({ gps });
  assert.equal((await Today.place()).source, "network");
  assert.equal(asked, 0);
  setup({ gps, settings: { gps: true } });
  const p = await Today.place();
  assert.equal(p.source, "gps");
  assert.equal(p.lat, 37.0);
  assert.equal(p.country, "TR");
});

test("with no server, the phone's time zone still gives a place", async () => {
  setup({ where: null, zone: "Asia/Baghdad" });
  const p = await Today.place();
  assert.deepEqual(p, { city: "Baghdad", country: "IQ", lat: 33.31, lon: 44.36, source: "zone" });
});

test("news failing does not hide the weather", async () => {
  setup({ newsStatus: 503 });
  const b = await Today.brief({ refresh: true });
  assert.ok(b.weather);
  assert.equal(b.newsError, true);
});

test("Google parts appear only for what the person allowed", async () => {
  const calls = [];
  const google = { linked: () => true, can: () => true,
    events: async () => { calls.push("events"); return [{ title: "Meeting", start: "2026-12-19T15:00:00+03:00" }]; },
    tasks: async () => { calls.push("tasks"); return []; },
    mailSearch: async (q) => { calls.push("mail:" + q); return [{ subject: "Bank" }]; } };
  setup({ google, allowed: (g) => g === "calendar" || g === "gmail" });
  const b = await Today.brief({ refresh: true });
  assert.deepEqual(calls.sort(), ["events", "mail:is:unread is:important newer_than:2d"]);
  assert.equal(b.google.events[0].title, "Meeting");
  assert.equal(b.google.tasks, undefined);
  setup({ google, allowed: () => false });
  const none = await Today.brief({ refresh: true, forBrain: true });
  assert.equal(none.google.asked, false);
  assert.match(none.google.note, /use calendar_events/);
});

test("opening the app twice in a row does not fetch everything again", async () => {
  const { urls } = setup();
  await Today.brief();
  const n = urls.length;
  await Today.brief();
  assert.equal(urls.length, n);
  await Today.brief({ refresh: true });
  assert.ok(urls.length > n);
});

test("Explore can ask for the day's news on any topic, in the app's language", async () => {
  const { urls } = setup();
  const items = await Today.search("تكنولوجيا");
  assert.equal(items.length, 2);
  const u = new URL(urls.at(-1));
  assert.equal(u.searchParams.get("q"), "تكنولوجيا when:1d");
  assert.equal(u.searchParams.get("hl"), "ar");
});

// ---------- Explore: the day's news with pictures ----------

const BING = `<?xml version="1.0" encoding="utf-8"?><rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss" version="2.0"><channel><title>x</title>
<item><title>افتتاح مطار جديد في بغداد</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=1&amp;url=https%3a%2f%2fwww.example.com%2fnews%2fairport&amp;c=1&amp;mkt=ar-iq</link><description>افتتح اليوم مطار &amp; محطة جديدة.</description><pubDate>Tue, 22 Dec 2026 17:49:08 GMT</pubDate><News:Source>رويترز</News:Source><News:Image>http://www.bing.com/th?id=ONUT.abc&amp;pid=News</News:Image><News:ImageSize>w={0}&amp;h={1}&amp;c=14</News:ImageSize></item>
<item><title>خبر بلا صورة</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fb.example%2fx</link><pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate><News:Source>BBC</News:Source></item>
<item><title>bad</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

test("Bing's news feed gives each story its picture, summary, source and the article's own link", () => {
  const items = Today.parseBing(BING, 6);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "افتتاح مطار جديد في بغداد");
  assert.equal(items[0].source, "رويترز");
  assert.equal(items[0].link, "https://www.example.com/news/airport");
  assert.equal(items[0].summary, "افتتح اليوم مطار & محطة جديدة.");
  assert.equal(items[0].image, "https://www.bing.com/th?id=ONUT.abc&pid=News&w=640&h=360&c=14");
  assert.equal(items[1].image, "");
});

function setupVisual(bing, server = null) {
  const urls = [];
  Today.setup({
    settings: () => ({}), lang: () => "ar", server: () => (server ? "https://s/v1" : ""),
    fetch: async (u) => { urls.push(u); return server ? server(u) : new Response("{}", { status: 404 }); },
    get: async (u) => { urls.push(u); if (u.includes("bing.com")) return bing; return { status: 200, text: RSS }; },
    store: { get: () => null, set: () => {} }, now: () => new Date(2026, 11, 22, 20, 0), zone: () => "Asia/Baghdad",
  });
  return urls;
}

test("Explore's news come with pictures from Bing, in the app's language", async () => {
  const urls = setupVisual({ status: 200, text: BING });
  const items = await Today.visual("العراق");
  assert.equal(items[0].image.startsWith("https://www.bing.com/th?"), true);
  const u = new URL(urls[0]);
  assert.equal(u.hostname, "www.bing.com");
  assert.equal(u.searchParams.get("q"), "العراق");
  assert.equal(u.searchParams.get("format"), "rss");
  assert.equal(u.searchParams.get("setlang"), "ar");
});

test("when Bing has nothing, Explore still gets the day's headlines from Google News", async () => {
  const urls = setupVisual({ status: 503, text: "" });
  const items = await Today.visual("العراق");
  assert.equal(items.length, 2);
  assert.ok(urls.some((u) => u.includes("news.google.com")));
});

test("Explore asks Stark's server first: it reads Bing and serves the pictures itself", async () => {
  const items = [{ title: "خبر", source: "رويترز", link: "https://example.com/a", time: "", summary: "ملخص",
    image: "https://s/v1/img?id=ONUT.abc" }];
  const urls = setupVisual({ status: 200, text: BING }, () => new Response(JSON.stringify({ items }), { status: 200 }));
  const got = await Today.visual("العراق");
  assert.equal(got[0].image, "https://s/v1/img?id=ONUT.abc");
  const u = new URL(urls[0]);
  assert.equal(u.pathname, "/v1/news");
  assert.equal(u.searchParams.get("q"), "العراق");
  assert.equal(u.searchParams.get("lang"), "ar");
  assert.ok(!urls.some((x) => x.includes("bing.com")), "the phone doesn't ask Bing itself then");
});

test("when the server has no news, the phone reads Bing itself", async () => {
  const urls = setupVisual({ status: 200, text: BING }, () => new Response(JSON.stringify({ items: [] }), { status: 200 }));
  const got = await Today.visual("العراق");
  assert.equal(got[0].title, "افتتاح مطار جديد في بغداد");
  assert.ok(urls.some((x) => x.includes("bing.com")));
});

test("an account linked without mail gets no mail in the day's summary", async () => {
  const calls = [];
  const google = { linked: () => true, can: (k) => k !== "gmail",
    events: async () => { calls.push("events"); return []; },
    tasks: async () => { calls.push("tasks"); return []; },
    mailSearch: async () => { calls.push("mail"); return []; } };
  setup({ google, allowed: () => true });
  await Today.brief({ refresh: true });
  assert.deepEqual(calls.sort(), ["events", "tasks"]);
});
