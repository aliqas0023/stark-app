"use strict";

/* Notices a newer Stark on GitHub and points at the right file: the APK on Android, the IPA (for AltStore) on iPhone. */
const Update = (() => {
  const REPO = "aliqas0023/stark-app";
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

  /** Returns {version, url, page} when GitHub has something newer than `current`, else null. */
  async function check({ current, platform, fetchFn, store, now = Date.now(), force = false }) {
    if (!current || !platform || platform === "web") return null;
    store = store || localStorage;
    fetchFn = fetchFn || ((...a) => fetch(...a));
    const saved = read(store);
    let found = saved.found || null;
    if (force || !saved.at || now - saved.at >= EVERY) {
      try {
        const r = await fetchFn(`https://api.github.com/repos/${REPO}/releases/latest`,
          { headers: { Accept: "application/vnd.github+json" } });
        if (!r.ok) return null;
        found = pick(await r.json(), platform);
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

  return { check, newer, pick, parse, later, shouldPrompt };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Update;
