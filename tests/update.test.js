// The app notices a newer Stark on GitHub and offers the right file for the phone it runs on.
const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
const Update = require("../www/update.js");

const release = {
  tag_name: "v1.0.9",
  html_url: "https://github.com/aliqas0023/stark-app/releases/tag/v1.0.9",
  assets: [
    { name: "Stark-android.apk", browser_download_url: "https://github.com/aliqas0023/stark-app/releases/download/v1.0.9/Stark-android.apk" },
    { name: "Stark-iphone.ipa", browser_download_url: "https://github.com/aliqas0023/stark-app/releases/download/v1.0.9/Stark-iphone.ipa" },
  ],
};

function memoryStore() {
  return { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = String(v); } };
}

function fakeFetch(body, calls) {
  return async (url) => { calls.push(url); return { ok: true, json: async () => body }; };
}

test("versions compare by number, not by text", () => {
  assert.equal(Update.newer("1.0.10", "1.0.9"), true);
  assert.equal(Update.newer("1.0.9", "1.0.10"), false);
  assert.equal(Update.newer("1.0.9", "1.0.9"), false);
  assert.equal(Update.newer("v1.1.0", "1.0.99"), true);
  assert.equal(Update.newer("nonsense", "1.0.0"), false);
});

test("Android gets the APK and iPhone gets the IPA", () => {
  assert.match(Update.pick(release, "android").url, /Stark-android\.apk$/);
  assert.match(Update.pick(release, "ios").url, /Stark-iphone\.ipa$/);
  assert.equal(Update.pick(release, "android").version, "1.0.9");
  assert.equal(Update.pick({ tag_name: "v2.0.0", html_url: "https://x/page", assets: [] }, "android").url, "https://x/page");
});

test("a newer release is offered", async () => {
  const calls = [];
  const found = await Update.check({ current: "1.0.7", platform: "android", fetchFn: fakeFetch(release, calls), store: memoryStore(), now: 1000 });
  assert.equal(found.version, "1.0.9");
  assert.match(found.url, /\.apk$/);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /api\.github\.com\/repos\/aliqas0023\/stark-app\/releases\/latest$/);
});

test("nothing is offered when the app is up to date", async () => {
  const found = await Update.check({ current: "1.0.9", platform: "ios", fetchFn: fakeFetch(release, []), store: memoryStore(), now: 1000 });
  assert.equal(found, null);
});

test("GitHub is asked at most every few hours, unless asked by hand", async () => {
  const calls = [];
  const store = memoryStore();
  const fetchFn = fakeFetch(release, calls);
  await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 });
  const again = await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 + 60e3 });
  assert.equal(calls.length, 1);
  assert.equal(again.version, "1.0.9", "the remembered answer is still offered");
  await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 + 60e3, force: true });
  assert.equal(calls.length, 2);
  await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 + 7 * 3600e3 });
  assert.equal(calls.length, 3);
});

test("no network or a GitHub error just means no offer", async () => {
  const down = async () => { throw new Error("offline"); };
  assert.equal(await Update.check({ current: "1.0.7", platform: "android", fetchFn: down, store: memoryStore() }), null);
  const bad = async () => ({ ok: false, json: async () => ({}) });
  assert.equal(await Update.check({ current: "1.0.7", platform: "android", fetchFn: bad, store: memoryStore() }), null);
});

test("the browser version never asks", async () => {
  const calls = [];
  assert.equal(await Update.check({ current: "1.0.7", platform: "web", fetchFn: fakeFetch(release, calls), store: memoryStore() }), null);
  assert.equal(calls.length, 0);
});

test("a version the owner said 'later' to is not offered again on its own", () => {
  const store = memoryStore();
  assert.equal(Update.shouldPrompt("1.0.9", store), true);
  Update.later("1.0.9", store);
  assert.equal(Update.shouldPrompt("1.0.9", store), false);
  assert.equal(Update.shouldPrompt("1.0.10", store), true);
});
