// Stark's website: where people download the app, and what Google reads before it lets everyone link an account.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const site = (f) => fs.readFileSync(path.join(__dirname, "..", "site", f), "utf8");

test("the home page downloads the Android app, explains the Google data it reads, and links the privacy policy", () => {
  const html = site("index.html");
  assert.match(html, /https:\/\/github\.com\/aliqas0023\/stark-app\/releases\/latest\/download\/Stark-android\.apk/);
  assert.match(html, /href="privacy\.html"/);
  assert.match(html, /href="terms\.html"/);
  assert.match(html, /تقويم Google/);
  assert.match(html, /Google Calendar and Google Tasks/);
  assert.doesNotMatch(html, /Gmail/, "it reads only what new links give");
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.stark-ali\.eu\.cc\/">/, "the address given to Google as the home page");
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
  const pictures = [...site("index.html").matchAll(/<img[^>]*src="(shots\/[^"]+)"[^>]*>/g)];
  assert.ok(pictures.length >= 8);
  for (const [tag, src] of pictures) {
    const size = fs.statSync(path.join(__dirname, "..", "site", src)).size;
    assert.ok(size > 3000 && size < 150 * 1024, `${src}: ${size} bytes`);
    assert.match(tag, /alt="[^"]{12,}"/, src);
    assert.match(tag, /width="\d+" height="\d+"/, src);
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
