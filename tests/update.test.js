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
  const list = Array.isArray(body) ? body : [body];
  return async (url) => { calls.push(url); return { ok: true, json: async () => list }; };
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
  assert.match(calls[0], /api\.github\.com\/repos\/aliqas0023\/stark-app\/releases\?per_page=\d+$/);
});

const only = (tag, platforms) => ({ ...release, tag_name: tag, body: "Stark\nPlatforms: " + platforms });

test("Android and iPhone each follow their own updates", async () => {
  const list = [only("v1.0.12", "ios"), only("v1.0.11", "android"), only("v1.0.10", "android, ios"), release];
  const a = await Update.check({ current: "1.0.9", platform: "android", fetchFn: fakeFetch(list, []), store: memoryStore(), now: 1 });
  const i = await Update.check({ current: "1.0.9", platform: "ios", fetchFn: fakeFetch(list, []), store: memoryStore(), now: 1 });
  assert.equal(a.version, "1.0.11");
  assert.equal(i.version, "1.0.12");
  assert.match(i.url, /\.ipa$/);
});

test("an update made only for iPhone is never offered to Android", async () => {
  const list = [only("v1.0.12", "ios"), { ...release, tag_name: "v1.0.9" }];
  assert.equal(await Update.check({ current: "1.0.9", platform: "android", fetchFn: fakeFetch(list, []), store: memoryStore(), now: 1 }), null);
});

test("a release that names no platform is for both, and drafts or test builds are skipped", async () => {
  const list = [{ ...release, tag_name: "v1.0.14", draft: true }, { ...release, tag_name: "v1.0.13", prerelease: true }, release];
  const a = await Update.check({ current: "1.0.7", platform: "android", fetchFn: fakeFetch(list, []), store: memoryStore(), now: 1 });
  assert.equal(a.version, "1.0.9");
  assert.deepEqual(Update.platformsOf({ body: "Platforms: Android , iOS" }), ["android", "ios"]);
  assert.equal(Update.platformsOf({ body: "no line here" }), null);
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

// ---------- updates that arrive inside the app (web files only) ----------

const crypto = require("node:crypto");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

function manifest(files, native = 1) {
  const out = { native, files: {} };
  for (const [p, body] of Object.entries(files)) out.files[p] = { sha256: sha(body), size: enc(body).length };
  return out;
}

function memoryFs() {
  const files = {};
  return {
    files,
    async remove(dir) { for (const k of Object.keys(files)) if (k === dir || k.startsWith(dir + "/")) delete files[k]; },
    async write(p, bytes) { files[p] = dec(bytes); },
    async uri(p) { return "/data/app/files/" + p; },
  };
}

function web(map, calls) {
  return async (url) => {
    calls.push(url);
    if (!(url in map)) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    const b = enc(map[url]);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  };
}

const RAW = "https://raw.githubusercontent.com/aliqas0023/stark-app/v1.0.9/www/";
const ORIGIN = "https://localhost";

test("only changed or new files are fetched; the rest are copied from the running app", () => {
  const cur = manifest({ "app.js": "old", "vendor/big.wasm": "WASM", "gone.js": "x" });
  const next = manifest({ "app.js": "new", "vendor/big.wasm": "WASM", "added.js": "y" });
  const p = Update.plan(cur, next);
  assert.deepEqual(p.fetch.sort(), ["added.js", "app.js"]);
  assert.deepEqual(p.copy, ["vendor/big.wasm"]);
});

test("a web update is prepared in its own folder, checked file by file", async () => {
  const cur = manifest({ "app.js": "old", "vendor/big.wasm": "WASM" });
  const next = manifest({ "app.js": "new", "vendor/big.wasm": "WASM" });
  const calls = [];
  const fs = memoryFs();
  const fetchFn = web({ [RAW + "app.js"]: "new", [ORIGIN + "/vendor/big.wasm"]: "WASM" }, calls);
  const path = await Update.prepareWeb({ version: "1.0.9", current: cur, next, fs, fetchFn, origin: ORIGIN });
  const dir = "NoCloud/ionic_built_snapshots/web-1.0.9";
  assert.equal(path, "/data/app/files/" + dir);
  assert.equal(fs.files[dir + "/app.js"], "new");
  assert.equal(fs.files[dir + "/vendor/big.wasm"], "WASM");
  assert.deepEqual(JSON.parse(fs.files[dir + "/release.json"]), next);
  assert.ok(!calls.includes(RAW + "vendor/big.wasm"), "unchanged big files are not downloaded");
});

test("a file that does not match its fingerprint stops the update and leaves nothing behind", async () => {
  const cur = manifest({ "app.js": "old" });
  const next = manifest({ "app.js": "new", "style.css": "css" });
  const fs = memoryFs();
  const fetchFn = web({ [RAW + "app.js"]: "tampered", [RAW + "style.css"]: "css" }, []);
  await assert.rejects(Update.prepareWeb({ version: "1.0.9", current: cur, next, fs, fetchFn, origin: ORIGIN }));
  assert.deepEqual(Object.keys(fs.files), []);
});

test("a copied file that differs from the record is downloaded instead", async () => {
  const cur = manifest({ "lib.js": "same" });
  const next = manifest({ "lib.js": "same" });
  const calls = [];
  const fs = memoryFs();
  const fetchFn = web({ [ORIGIN + "/lib.js"]: "edited-on-phone", [RAW + "lib.js"]: "same" }, calls);
  await Update.prepareWeb({ version: "1.0.9", current: cur, next, fs, fetchFn, origin: ORIGIN });
  assert.equal(fs.files["NoCloud/ionic_built_snapshots/web-1.0.9/lib.js"], "same");
  assert.ok(calls.includes(RAW + "lib.js"));
});

test("a web update that needs newer native code waits for a full update", () => {
  assert.equal(Update.webAllowed({ native: 1, files: {} }, 1), true);
  assert.equal(Update.webAllowed({ native: 2, files: {} }, 1), false);
  assert.equal(Update.webAllowed(null, 1), false);
  assert.equal(Update.webAllowed({ native: 1, files: {} }, 0), false, "an app without the updater cannot take web updates");
});

test("the manifest of a release is read from that release's files", async () => {
  const calls = [];
  const next = manifest({ "a.js": "a" });
  const got = await Update.fetchManifest("1.0.9", web({ [RAW + "release.json"]: JSON.stringify(next) }, calls));
  assert.deepEqual(got, next);
  assert.deepEqual(calls, [RAW + "release.json"]);
});

test("the running copy is recognised however its path is written", () => {
  // the app keeps the path as a file:// address; Android and iPhone report a plain path, and on iPhone the
  // app's folder can move after AltStore reinstalls it
  assert.equal(Update.sameBundle("file:///data/user/0/app.stark.assistant/files/NoCloud/ionic_built_snapshots/web-1.0.11",
    "/data/user/0/app.stark.assistant/files/NoCloud/ionic_built_snapshots/web-1.0.11"), true);
  assert.equal(Update.sameBundle("file:///var/mobile/Containers/Data/Application/AAAA/Library/NoCloud/ionic_built_snapshots/web-1.0.11/",
    "/var/mobile/Containers/Data/Application/BBBB/Library/NoCloud/ionic_built_snapshots/web-1.0.11"), true);
  assert.equal(Update.sameBundle("/x/NoCloud/ionic_built_snapshots/web-1.0.11", "/x/NoCloud/ionic_built_snapshots/web-1.0.12"), false);
  assert.equal(Update.sameBundle("/x/web-1.0.11", "/android_asset/public"), false);
  assert.equal(Update.sameBundle("", ""), false);
});

test("an update that is already in its folder is not downloaded again", async () => {
  const next = manifest({ "app.js": "new" });
  const fs = memoryFs();
  const dir = "NoCloud/ionic_built_snapshots/web-1.0.9";
  fs.files[dir + "/app.js"] = "new";
  fs.files[dir + "/release.json"] = JSON.stringify(next);
  fs.read = async (p) => { if (!(p in fs.files)) throw new Error("missing"); return fs.files[p]; };
  const calls = [];
  const path = await Update.prepareWeb({ version: "1.0.9", current: manifest({ "app.js": "old" }), next, fs, fetchFn: web({}, calls), origin: ORIGIN });
  assert.equal(path, "/data/app/files/" + dir);
  assert.equal(calls.length, 0);
  assert.equal(fs.files[dir + "/app.js"], "new");
});

test("this release needs the new app: phones with the old one get the full download, not a web update", () => {
  const release = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "www", "release.json"), "utf8"));
  assert.equal(release.native, 5);   // 4: the share sheet for PDF files; 5: phone reminders
  assert.equal(Update.webAllowed(release, 4), false);
  assert.equal(Update.webAllowed(release, 5), true);
});

// ---------- faster updates: a new version lands right when Stark is opened ----------

test("GitHub is asked again after a quarter of an hour, so a new version is noticed the next time Stark opens", async () => {
  const calls = [];
  const store = memoryStore();
  const fetchFn = fakeFetch(release, calls);
  await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 });
  await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 + 10 * 60e3 });
  assert.equal(calls.length, 1, "not again within ten minutes");
  await Update.check({ current: "1.0.7", platform: "android", fetchFn, store, now: 1000 + 16 * 60e3 });
  assert.equal(calls.length, 2, "asked again after a quarter of an hour");
});

function movableFs() {
  const fs = memoryFs();
  fs.read = async (p) => { if (!(p in fs.files)) throw new Error("missing"); return fs.files[p]; };
  fs.rename = async (from, to) => {
    for (const k of Object.keys(fs.files)) {
      if (k.startsWith(from + "/")) { fs.files[to + k.slice(from.length)] = fs.files[k]; delete fs.files[k]; }
    }
  };
  fs.removeFile = async (p) => { delete fs.files[p]; };
  fs.writes = [];
  const write = fs.write;
  fs.write = async (p, bytes) => { fs.writes.push(p); return write(p, bytes); };
  return fs;
}

test("an older downloaded copy is reused: only files that differ from it are written", async () => {
  const S = "NoCloud/ionic_built_snapshots";
  const spareFiles = { "app.js": "v7", "vendor/big.wasm": "WASM", "old.js": "gone" };
  const spare = manifest(spareFiles);
  const fs = movableFs();
  for (const [p, b] of Object.entries(spareFiles)) fs.files[`${S}/web-1.0.7/${p}`] = b;
  fs.files[`${S}/web-1.0.7/release.json`] = JSON.stringify(spare);
  const cur = manifest({ "app.js": "v8", "vendor/big.wasm": "WASM" });
  const next = manifest({ "app.js": "v9", "vendor/big.wasm": "WASM", "new.js": "n" });
  const calls = [];
  const fetchFn = web({ [RAW + "app.js"]: "v9", [RAW + "new.js"]: "n" }, calls);
  const path = await Update.prepareWeb({ version: "1.0.9", current: cur, next, fs, fetchFn, origin: ORIGIN, spare: `${S}/web-1.0.7` });
  const dir = `${S}/web-1.0.9`;
  assert.equal(path, "/data/app/files/" + dir);
  assert.equal(fs.files[`${dir}/vendor/big.wasm`], "WASM");
  assert.equal(fs.files[`${dir}/app.js`], "v9");
  assert.equal(fs.files[`${dir}/new.js`], "n");
  assert.ok(!(`${dir}/old.js` in fs.files), "files the new version no longer has are removed");
  assert.ok(!fs.writes.includes(`${dir}/vendor/big.wasm`), "the big file it already had is not written again");
  assert.ok(!calls.some((u) => u.endsWith("big.wasm")), "nor read again");
  assert.deepEqual(JSON.parse(fs.files[`${dir}/release.json`]), next);
  assert.ok(!Object.keys(fs.files).some((k) => k.startsWith(`${S}/web-1.0.7/`)), "the old copy became the new one");
});

test("a reused copy whose making was cut off is not trusted again", async () => {
  // the record is taken away first and written back last, so a copy left half-made has no record
  const S = "NoCloud/ionic_built_snapshots";
  const fs = movableFs();
  fs.files[`${S}/web-1.0.7/app.js`] = "v7";
  fs.files[`${S}/web-1.0.7/release.json`] = JSON.stringify(manifest({ "app.js": "v7" }));
  const next = manifest({ "app.js": "v9", "b.js": "b" });
  const fetchFn = web({ [RAW + "app.js"]: "v9" }, []);   // b.js is missing: the update fails half way
  await assert.rejects(Update.prepareWeb({ version: "1.0.9", current: manifest({}), next, fs, fetchFn, origin: ORIGIN, spare: `${S}/web-1.0.7` }));
  assert.deepEqual(Object.keys(fs.files), [], "nothing half-made is left behind");
});

test("a spare copy without its record is not used", async () => {
  const S = "NoCloud/ionic_built_snapshots";
  const fs = movableFs();
  fs.files[`${S}/web-1.0.7/app.js`] = "v9-looking-but-unchecked";
  const next = manifest({ "app.js": "v9" });
  const calls = [];
  await Update.prepareWeb({ version: "1.0.9", current: manifest({}), next, fs, fetchFn: web({ [RAW + "app.js"]: "v9" }, calls), origin: ORIGIN, spare: `${S}/web-1.0.7` });
  assert.equal(fs.files[`${S}/web-1.0.9/app.js`], "v9");
  assert.ok(calls.includes(RAW + "app.js"));
});

test("the update reports its progress, file by file", async () => {
  const next = manifest({ "a.js": "a", "b.js": "b", "c.js": "c" });
  const seen = [];
  await Update.prepareWeb({ version: "1.0.9", current: manifest({}), next, fs: memoryFs(),
    fetchFn: web({ [RAW + "a.js"]: "a", [RAW + "b.js"]: "b", [RAW + "c.js"]: "c" }, []), origin: ORIGIN,
    onProgress: (done, total) => seen.push([done, total]) });
  assert.deepEqual(seen[seen.length - 1], [3, 3]);
  assert.ok(seen.every(([d, t]) => t === 3 && d <= 3));
});

test("several files are fetched at the same time", async () => {
  const files = {};
  for (let i = 0; i < 8; i++) files[`f${i}.js`] = "x" + i;
  const next = manifest(files);
  let open = 0, most = 0;
  const map = {};
  for (const [p, b] of Object.entries(files)) map[RAW + p] = b;
  const slow = web(map, []);
  const fetchFn = async (url, o) => { open++; most = Math.max(most, open); await new Promise((r) => setTimeout(r, 10)); open--; return slow(url, o); };
  await Update.prepareWeb({ version: "1.0.9", current: manifest({}), next, fs: memoryFs(), fetchFn, origin: ORIGIN });
  assert.ok(most >= 3, `fetched ${most} at a time`);
});
