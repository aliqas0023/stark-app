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
