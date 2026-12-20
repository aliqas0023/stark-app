"use strict";

/* Keeps Stark up to date.
   - Web updates (the interface and most features) arrive inside the app: only the changed files are downloaded from
     the release, each one checked against its fingerprint, into a new folder that the app opens from next time.
   - When an update needs new native code, the app offers the full update: the APK on Android, AltStore on iPhone. */
const Update = (() => {
  const REPO = "aliqas0023/stark-app";
  const SNAPSHOTS = "NoCloud/ionic_built_snapshots";   // where Capacitor looks for web bundles on iPhone
  const KEY = "stark.update";
  const EVERY = 6 * 3600e3;   // ask GitHub at most every six hours

  const read = (store) => { try { return JSON.parse(store.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const write = (store, v) => { try { store.setItem(KEY, JSON.stringify(v)); } catch (_) {} };

  function parse(v) {
    const m = String(v || "").match(/(\d+)\.(\d+)\.(\d+)/);
    return m ? m.slice(1).map(Number) : null;
  }

  /** Is version a newer than version b? */
  function newer(a, b) {
    const x = parse(a), y = parse(b);
    if (!x || !y) return false;
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  }

  function pick(release, platform) {
    const ending = platform === "ios" ? ".ipa" : ".apk";
    const asset = (release.assets || []).find((a) => a.name && a.name.endsWith(ending));
    return {
      version: String(release.tag_name || "").replace(/^v/, ""),
      url: asset ? asset.browser_download_url : release.html_url,
      page: release.html_url,
    };
  }

  /** Which phones a release is for, from its "Platforms: android, ios" line; null when it names none (= both). */
  function platformsOf(release) {
    const m = /^\s*platforms?\s*:\s*([a-z ,]+)$/im.exec((release && release.body) || "");
    if (!m) return null;
    const list = m[1].split(",").map((p) => p.trim().toLowerCase()).filter(Boolean);
    return list.length ? list : null;
  }

  /** The newest finished release meant for this phone: Android and iPhone each follow their own updates. */
  function newestFor(releases, platform) {
    for (const r of Array.isArray(releases) ? releases : [releases]) {
      if (!r || r.draft || r.prerelease) continue;
      const ps = platformsOf(r);
      if (!ps || ps.includes(platform)) return r;
    }
    return null;
  }

  /** Returns {version, url, page} when GitHub has something newer than `current`, else null. */
  async function check({ current, platform, fetchFn, store, now = Date.now(), force = false }) {
    if (!current || !platform || platform === "web") return null;
    store = store || localStorage;
    fetchFn = fetchFn || ((...a) => fetch(...a));
    const saved = read(store);
    let found = saved.found || null;
    if (force || !saved.at || now - saved.at >= EVERY) {
      try {
        const r = await fetchFn(`https://api.github.com/repos/${REPO}/releases?per_page=20`,
          { headers: { Accept: "application/vnd.github+json" } });
        if (!r.ok) return null;
        const mine = newestFor(await r.json(), platform);
        found = mine ? pick(mine, platform) : null;
        write(store, Object.assign(saved, { at: now, found }));
      } catch (_) {
        return null;
      }
    }
    return found && newer(found.version, current) ? found : null;
  }

  /** The owner said "later" to this version: do not bring it up again by itself. */
  function later(version, store) {
    store = store || localStorage;
    write(store, Object.assign(read(store), { later: version }));
  }

  function shouldPrompt(version, store) {
    return read(store || localStorage).later !== version;
  }

  const raw = (version) => `https://raw.githubusercontent.com/${REPO}/v${version}/www/`;

  async function sha256(bytes) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function getBytes(fetchFn, url) {
    const r = await fetchFn(url, { cache: "no-store" });
    if (!r.ok) throw new Error("could not fetch " + url + " (" + r.status + ")");
    return new Uint8Array(await r.arrayBuffer());
  }

  /** The file list of a release, read from the release's own files. */
  async function fetchManifest(version, fetchFn) {
    fetchFn = fetchFn || ((...a) => fetch(...a));
    const bytes = await getBytes(fetchFn, raw(version) + "release.json");
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  /** Which files must be downloaded and which can be copied from the app as it is now. */
  function plan(current, next) {
    const have = (current && current.files) || {};
    const fetchList = [], copy = [];
    for (const [p, f] of Object.entries(next.files)) {
      if (have[p] && have[p].sha256 === f.sha256) copy.push(p);
      else fetchList.push(p);
    }
    return { fetch: fetchList, copy };
  }

  /** Can this app take this web update, or does it need the full update first? */
  function webAllowed(next, nativeApi) {
    return !!(next && next.files && nativeApi >= 1 && (next.native || 1) <= nativeApi);
  }

  /**
   * Builds the new version in its own folder and returns the folder's path on the phone.
   * fs: { remove(dir), write(path, bytes), uri(path) } relative to the app's Library folder.
   * Any problem removes the folder and throws, so a half-made update is never used.
   */
  async function prepareWeb({ version, current, next, fs, fetchFn, origin }) {
    fetchFn = fetchFn || ((...a) => fetch(...a));
    const dir = `${SNAPSHOTS}/web-${version}`;
    const { fetch: fetchList, copy } = plan(current, next);
    if (fs.read) {   // already made earlier (for example, before the app was closed): use it as it is
      try {
        if (await fs.read(`${dir}/release.json`) === JSON.stringify(next)) return await fs.uri(dir);
      } catch (_) {}
    }
    await fs.remove(dir);
    try {
      const place = async (p, bytes) => {
        if (await sha256(bytes) !== next.files[p].sha256) throw new Error("fingerprint mismatch: " + p);
        await fs.write(`${dir}/${p}`, bytes);
      };
      for (const p of fetchList) await place(p, await getBytes(fetchFn, raw(version) + p));
      for (const p of copy) {
        let bytes = null;
        try { bytes = await getBytes(fetchFn, `${origin}/${p}`); } catch (_) {}
        if (!bytes || await sha256(bytes) !== next.files[p].sha256) bytes = await getBytes(fetchFn, raw(version) + p);
        await place(p, bytes);
      }
      await fs.write(`${dir}/release.json`, new TextEncoder().encode(JSON.stringify(next)));
      return await fs.uri(dir);
    } catch (e) {
      await fs.remove(dir).catch(() => {});
      throw e;
    }
  }

  /** The folder name of a downloaded copy ("web-1.0.11"), whatever form its path is written in. */
  function bundleName(p) {
    let s = String(p || "").replace(/^file:\/\//, "");
    try { s = decodeURIComponent(s); } catch (_) {}
    return s.replace(/\/+$/, "").split("/").pop();
  }

  /** Do two paths point at the same downloaded copy? (The phone may report it differently than it was saved.) */
  function sameBundle(a, b) {
    const x = bundleName(a);
    return x.startsWith("web-") && x === bundleName(b);
  }

  return { check, newer, pick, platformsOf, newestFor, parse, later, shouldPrompt, plan, webAllowed, prepareWeb, fetchManifest, sha256, SNAPSHOTS,
    bundleName, sameBundle };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Update;
