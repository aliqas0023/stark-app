// Stark's website: where people download the app, and what Google reads before it lets everyone link an account.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const site = (f) => fs.readFileSync(path.join(__dirname, "..", "site", f), "utf8");

const PAGES = [["index.html", "en", "https://www.stark-ali.eu.cc/"], ["ar.html", "ar", "https://www.stark-ali.eu.cc/ar"]];

test("both pages download the app, explain the Google data it reads, and link the privacy policy", () => {
  for (const [file, lang, address] of PAGES) {
    const html = site(file);
    assert.match(html, /https:\/\/github\.com\/aliqas0023\/stark-app\/releases\/latest\/download\/Stark-android\.apk/, file);
    assert.match(html, /href="Stark-Setup\.exe"/, file);
    assert.match(html, /href="privacy\.html"/, file);
    assert.match(html, /href="terms\.html"/, file);
    assert.match(html, lang === "ar" ? /تقويم Google/ : /Google Calendar and Google Tasks/, file);
    assert.doesNotMatch(html, /Gmail/, "it reads only what new links give");
    assert.ok(html.includes(`<html lang="${lang}"`), file);
    assert.ok(html.includes(`<link rel="canonical" href="${address}">`), "its own address");
    for (const id of ["screens", "windows", "install", "iphone"]) assert.ok(html.includes(`id="${id}"`), `${file} #${id}`);
  }
});

test("the site opens in English, with a button for all of it in Arabic and a short Arabic part on the way down", () => {
  const en = site("index.html"), ar = site("ar.html");
  assert.match(en, /<a class="lang" href="\/ar" lang="ar"/);
  assert.match(ar, /<a class="lang" href="\/" lang="en"/);
  const short = en.slice(en.indexOf('id="ar"'), en.indexOf("</section>", en.indexOf('id="ar"')));
  assert.match(short, /lang="ar" dir="rtl"/);
  assert.match(short, /مساعد ذكي مجاني/);
  assert.match(short, /href="\/ar"/);
  assert.ok(!/[\u0600-\u06ff]/.test(en.slice(en.indexOf("<main>"), en.indexOf('id="ar"'))), "nothing in Arabic before it");
});

test("the Windows version is there: a real installer small enough for the site, and the file Stark asks for a newer version", () => {
  const html = site("index.html");
  assert.match(html, /id="windows"/);
  assert.match(html, /href="Stark-Setup\.exe"/);
  const file = path.join(__dirname, "..", "site", "Stark-Setup.exe"), size = fs.statSync(file).size;
  assert.ok(size > 15e6 && size < 25 * 1024 * 1024, "Cloudflare Pages takes files up to 25 MB");
  const fd = fs.openSync(file, "r"), mz = Buffer.alloc(2);
  fs.readSync(fd, mz, 0, 2, 0);
  assert.equal(mz.toString(), "MZ");
  const newest = JSON.parse(site("windows.json"));
  assert.match(newest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(fs.existsSync(path.join(__dirname, "..", "site", "windows.jpg")));
});

test("the pictures of the app are all there, light, and described for people who can't see them", () => {
  for (const [file] of PAGES) {
  const pictures = [...site(file).matchAll(/<img[^>]*src="(shots\/[^"]+)"[^>]*>/g)];
  assert.ok(pictures.length >= 8, file);
  for (const [tag, src] of pictures) {
    const size = fs.statSync(path.join(__dirname, "..", "site", src)).size;
    assert.ok(size > 3000 && size < 150 * 1024, `${src}: ${size} bytes`);
    assert.match(tag, /alt="[^"]{12,}"/, src);
    assert.match(tag, /width="\d+" height="\d+"/, src);
  }
  }
});

test("Google's ownership file says exactly what Search Console expects", () => {
  assert.equal(site("google3371940acb4aaa92.html"), "google-site-verification: google3371940acb4aaa92.html");
});

test("the site's privacy policy and terms are the server's own pages", () => {
  execFileSync(process.execPath, [path.join(__dirname, "..", "scripts", "build-site.mjs")], { stdio: "ignore" });
  const privacy = site("privacy.html");
  assert.match(privacy, /Google Calendar and Google Tasks/);
  assert.match(privacy, /Limited Use/);
  assert.match(site("terms.html"), /Terms of use/);
});

test("Google's way back through the website goes straight on to Stark's server, with Google's answer as it came", () => {
  const html = site("oauth/google.html");
  assert.match(html, /<script src="\/oauth\/forward\.js"><\/script>/);
  const js = site("oauth/forward.js");
  const went = [];
  const location = { search: "?state=abc&code=4%2F0A", hash: "", replace: (u) => went.push(u) };
  new Function("location", js)(location);
  assert.deepEqual(went, ["https://stark.idarb333.workers.dev/oauth/google?state=abc&code=4%2F0A"]);
});

test("phones that kept the old web app's offline copy drop it and get the website", async () => {
  const js = site("sw.js");
  const handlers = {}, deleted = [], went = [];
  let unregistered = false, skipped = false;
  const self = {
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: () => { skipped = true; },
    registration: { unregister: async () => { unregistered = true; } },
    clients: { matchAll: async () => [{ url: "https://stark-ali.pages.dev/", navigate: (u) => went.push(u) }] },
  };
  const caches = { keys: async () => ["v12", "v13"], delete: async (k) => deleted.push(k) };
  new Function("self", "caches", js)(self, caches);
  assert.equal(handlers.fetch, undefined, "it serves nothing from the phone: everything comes from the website");
  handlers.install();
  assert.equal(skipped, true);
  let work;
  handlers.activate({ waitUntil: (p) => { work = p; } });
  await work;
  assert.deepEqual(deleted, ["v12", "v13"]);
  assert.equal(unregistered, true);
  assert.deepEqual(went, ["https://stark-ali.pages.dev/"]);
  assert.match(site("_headers"), /\/sw\.js\n  Cache-Control: no-cache/);
});

test("the skill list on the website is sound: tied to one version of open projects, nothing by a real person's name", () => {
  const list = JSON.parse(site("skills.json"));
  assert.equal(list.v, 1);
  assert.ok(list.skills.length > 4000 && list.from.length > 25, `${list.skills.length} from ${list.from.length}`);
  for (const f of list.from) assert.match(`${f.repo} ${f.commit}`, /^[\w-]+\/[\w.-]+ [0-9a-f]{40}$/);
  const kinds = new Set(["study", "write", "work", "plan", "sell", "money", "design", "data", "science", "code"]), names = new Set();
  for (const [name, about, kind, from, file, licence, print] of list.skills) {
    assert.match(name, /^[a-z0-9][a-z0-9-]{1,59}$/);
    assert.ok(about.length > 20 && about.length <= 225 && kinds.has(kind) && list.from[from], name);
    assert.ok(/(^|\/)SKILL\.md$/.test(file) && !file.includes("..") && /^[0-9a-f]{32}$/.test(print), name);
    assert.ok(["MIT", "Apache-2.0", "BSD", "CC0", "CC-BY-4.0", "ISC"].includes(licence), name);
    assert.doesNotMatch(name, /altman|musk|steve-jobs|bill-gates/);
    names.add(name);
  }
  assert.equal(names.size, list.skills.length);
  for (const n of list.first) assert.ok(names.has(n) && list.ar[n].title, n);
});

test("the privacy page says what a search on Windows sends, in both languages", () => {
  const page = site("privacy.html");
  assert.equal(page.match(/You\.com/g).length, 4);   // Windows and the phone, in two languages
  assert.match(page, /بعد ما توافق/);
});

test("the privacy page says what the phone's search, skills and tasks send, in both languages", () => {
  const page = site("privacy.html");
  assert.match(page, /<h2>Search, skills and tasks on the phone<\/h2>/);
  assert.match(page, /<h2>البحث والمهارات والمهام على التلفون<\/h2>/);
  assert.equal(page.match(/GitHub/g).length, 4);
});

test("the site tells about the phone's skills and scheduled tasks, and is honest that a tap is needed", () => {
  assert.match(site("index.html"), /Works at the time you set<\/b><span>[^<]*tap/);
  assert.match(site("ar.html"), /يشتغل بالموعد<\/b><span>[^<]*دوس/);
});
