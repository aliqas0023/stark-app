// Web search and reading a page, done from the person's phone.
const test = require("node:test");
const assert = require("node:assert/strict");
const Web = require("../www/web.js");

const DDG = `<html><body>
<div class="result results_links results_links_deep web-result result--ad">
 <a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad_domain=shop.com&amp;u3=x">Buy now</a></div>
<div class="result results_links web-result">
 <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnews.example.com%2Fgold%3Fa%3D1%26b%3D2&amp;rut=abc">سعر <b>الذهب</b> اليوم</a></h2>
 <a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">ارتفع سعر <b>الذهب</b> &amp; الفضة</a></div>
<div class="result results_links web-result">
 <h2 class="result__title"><a rel="nofollow" class="result__a" href="https://direct.example.org/page">Direct &#x26; plain</a></h2>
 <a class="result__snippet" href="https://direct.example.org/page">A snippet</a></div>
</body></html>`;

test("search results come back clean: real links, no ads, no markup", async () => {
  const asked = [];
  Web.setup({ get: async (u) => { asked.push(u); return u.includes("you.com") ? { status: 500, text: "" } : { status: 200, text: DDG }; } });
  const r = await Web.search("سعر الذهب");
  assert.match(asked[1], /^https:\/\/html\.duckduckgo\.com\/html\/\?q=/);
  assert.equal(new URL(asked[1]).searchParams.get("q"), "سعر الذهب");
  assert.deepEqual(r.results, [
    { title: "سعر الذهب اليوم", url: "https://news.example.com/gold?a=1&b=2", snippet: "ارتفع سعر الذهب & الفضة" },
    { title: "Direct & plain", url: "https://direct.example.org/page", snippet: "A snippet" },
  ]);
  assert.equal(r.source, "duckduckgo");
});

test("when DuckDuckGo gives nothing, Wikipedia in the query's language is tried", async () => {
  const asked = [];
  Web.setup({ get: async (u) => {
    asked.push(u);
    if (u.includes("you.com")) return { status: 429, text: "" };
    if (u.includes("bing")) return { status: 200, text: "<rss></rss>" };
    if (u.includes("duckduckgo")) return { status: 200, text: "<html>anomaly</html>" };
    return { status: 200, text: JSON.stringify({ query: { search: [{ title: "بغداد", snippet: "<span>عاصمة</span> العراق" }] } }) };
  } });
  const r = await Web.search("بغداد");
  assert.match(asked[3], /^https:\/\/ar\.wikipedia\.org\/w\/api\.php/);
  assert.deepEqual(r.results, [{ title: "بغداد", url: "https://ar.wikipedia.org/wiki/%D8%A8%D8%BA%D8%AF%D8%A7%D8%AF", snippet: "عاصمة العراق" }]);
  assert.equal(r.source, "wikipedia");
});

test("with no way to search, it says so instead of making things up", async () => {
  Web.setup({ get: async () => { throw new TypeError("offline"); } });
  const r = await Web.search("anything");
  assert.equal(r.results.length, 0);
  assert.match(r.error, /not reachable/);
});

test("a page is read as plain text, without scripts, menus or footers", async () => {
  Web.setup({ get: async () => ({ status: 200, text: `<html><head><title>Gold &amp; silver</title><script>evil()</script></head>
<body><nav>Home | News</nav><article><h1>Gold rises</h1><p>The price went up&nbsp;today.</p><p>${"Details. ".repeat(80)}</p></article>
<footer>© site</footer></body></html>` }) });
  const r = await Web.openPage("https://news.example.com/gold");
  assert.equal(r.title, "Gold & silver");
  assert.match(r.text, /^Gold rises\nThe price went up today\./);
  assert.ok(!/evil|Home \| News|© site/.test(r.text));
});

test("only public web pages can be opened", async () => {
  let asked = 0;
  Web.setup({ get: async () => { asked += 1; return { status: 200, text: "" }; } });
  for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "http://localhost:8080/", "http://192.168.1.1/", "http://10.0.0.2/x",
    "intent://scan", "not a url"]) {
    const r = await Web.openPage(bad);
    assert.ok(r.error, bad);
  }
  assert.equal(asked, 0);
});

test("a long page is cut and says so", async () => {
  Web.setup({ get: async () => ({ status: 200, text: `<p>${"كلمة ".repeat(3000)}</p>` }) });
  const r = await Web.openPage("https://example.com/long");
  assert.ok(r.text.length <= 6000);
  assert.equal(r.cut, true);
});

test("a page without an article still loses its scripts, menus and footer", async () => {
  Web.setup({ get: async () => ({ status: 200, text: `<html><body><script>var secret = 1;</script><nav>Menu Links</nav>
<div><p>Useful text here.</p></div><style>.x{color:red}</style><footer>Copyright</footer></body></html>` }) });
  const r = await Web.openPage("https://example.com/plain");
  assert.equal(r.text, "Useful text here.");
});

test("You.com's free search answers first; when its share for today is used up it is left alone", async () => {
  const asked = [];
  let status = 200;
  Web._wake();
  Web.setup({ get: async (u, o) => {
    asked.push([u, o]);
    if (u.includes("you.com")) return { status, text: JSON.stringify({ results: { web: [{ title: "Tigris &amp; rivers", url: "https://en.wikipedia.org/wiki/Tigris", snippets: ["1,750 km", "Turkey"], page_age: "2026-10-20T00:00:00" },
      { title: "again", url: "https://en.wikipedia.org/wiki/Tigris" }], news: [{ title: "News", url: "https://n.example/1", description: "d" }] } }) };
    return { status: 200, text: DDG };
  } });
  const r = await Web.search("tigris", { limit: 5 });
  assert.equal(r.source, "you.com");
  assert.equal(new URL(asked[0][0]).searchParams.get("query"), "tigris");
  assert.match(asked[0][1].headers["User-Agent"], /^Stark/);
  assert.deepEqual(r.results, [{ title: "Tigris & rivers", url: "https://en.wikipedia.org/wiki/Tigris", snippet: "1,750 km … Turkey", date: "2026-10-20" }, { title: "News", url: "https://n.example/1", snippet: "d", date: "" }]);
  status = 429;
  assert.equal((await Web.search("x")).source, "duckduckgo");
  asked.length = 0;
  assert.equal((await Web.search("y")).source, "duckduckgo");
  assert.ok(!asked.some(([u]) => u.includes("you.com")), "not asked again for a while");
  Web._wake();
});

test("Bing answers when the first two don't", async () => {
  Web.setup({ get: async (u) => (u.includes("bing.com") ? { status: 200, text: "<rss><channel><item><title>A &amp; B</title><link>https://a.example/?x=1&amp;y=2</link><description>&lt;b&gt;hi&lt;/b&gt; there</description></item></channel></rss>" } : { status: 503, text: "" }) });
  const r = await Web.search("tea");
  assert.deepEqual([r.source, r.results], ["bing", [{ title: "A & B", url: "https://a.example/?x=1&y=2", snippet: "hi there" }]]);
});

test("several pages are read a few at a time, long, and one that hangs or fails is passed over", async () => {
  let now = 0, most = 0;
  Web.setup({ get: async (u) => {
    now += 1; most = Math.max(most, now);
    await new Promise((r) => setTimeout(r, 5));
    now -= 1;
    if (u.includes("/3")) throw new Error("cut");
    if (u.includes("/4")) return new Promise(() => {});
    return { status: 200, text: `<p>${"word ".repeat(5000)}</p>` };
  } });
  const got = await Web.readMany([1, 2, 3, 4, 5, 6].map((n) => `https://a.example/${n}`), { patience: 60 });
  assert.deepEqual(got.map((p) => !!p), [true, true, false, false, true, true]);
  assert.ok(got[0].text.length > 20000 && most <= 4);
});
