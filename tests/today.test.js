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
  const google = { linked: () => true,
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
