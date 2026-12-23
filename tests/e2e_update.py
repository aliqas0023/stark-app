"""In-app web update, end to end in a browser that pretends to be the Android app.
GitHub and the native plugins are stood in for; the page's own update code runs for real.
Run: python3 tests/e2e_update.py"""
import asyncio, hashlib, json, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "www"
PORT = 8793
FAILS = []

def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)

def manifest_with(changes):
    m = json.loads((WWW / "release.json").read_text())
    for path, body in changes.items():
        b = body.encode()
        m["files"][path] = {"sha256": hashlib.sha256(b).hexdigest(), "size": len(b)}
    return m

STAND_INS = """
window.__calls = { useBundle: [], writes: {}, rmdir: [], opened: [], renames: [], deleted: [], github: [] };
window.__t0 = Date.now();
window.open = (u) => { __calls.opened.push(u); return null; };
const b64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
window.Capacitor = {
  getPlatform: () => 'android', isNativePlatform: () => true, isPluginAvailable: () => false,
  convertFileSrc: (u) => u,
  Plugins: {
    App: { getInfo: async () => ({ version: '1.0.7', build: '7' }), addListener: () => ({ remove() {} }) },
    StarkWeb: {
      info: async () => ({ nativeApi: 5, path: '' }),
      useBundle: async (o) => { __calls.useBundle.push(o); },
      useBuiltIn: async () => {},
    },
    Filesystem: {
      rmdir: async (o) => { __calls.rmdir.push(o.path); },
      readdir: async () => ({ files: [] }),
      writeFile: async (o) => { __calls.writes[o.path] = b64(o.data); },
      getUri: async (o) => ({ uri: 'file:///data/user/0/app.stark.assistant/files/' + o.path }),
    },
  },
};
"""

async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(WWW)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    new_app = (WWW / "app.js").read_text() + "\n// a newer interface\n"
    nxt = manifest_with({"app.js": new_app, "brand-new.txt": "hello"})
    release = {"tag_name": "v1.0.9", "html_url": "https://github.com/aliqas0023/stark-app/releases/tag/v1.0.9",
               "assets": [{"name": "Stark-android.apk", "browser_download_url": "https://github.com/aliqas0023/stark-app/releases/download/v1.0.9/Stark-android.apk"}]}
    raw = "https://raw.githubusercontent.com/aliqas0023/stark-app/v1.0.9/www/"
    downloaded = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 412, "height": 900})
            asked = []
            async def github(r):
                asked.append(time.time())
                await r.fulfill(status=200, content_type="application/json", body=json.dumps([release]), headers={"Access-Control-Allow-Origin": "*"})
            await ctx.route("https://api.github.com/**", github)
            async def raw_route(route):
                name = route.request.url[len(raw):]
                downloaded.append(name)
                bodies = {"release.json": json.dumps(nxt), "app.js": new_app, "brand-new.txt": "hello"}
                if name in bodies:
                    if name != "release.json":
                        await asyncio.sleep(0.4)   # a real line takes a moment: long enough to see the update screen
                    await route.fulfill(status=200, body=bodies[name], headers={"Access-Control-Allow-Origin": "*"})
                else:
                    await route.fulfill(status=404, body="", headers={"Access-Control-Allow-Origin": "*"})
            await ctx.route(raw + "**", raw_route)
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.add_init_script(STAND_INS)
            opened = time.time()
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_function("document.getElementById('update-cover') && !document.getElementById('update-cover').hidden", timeout=10000)
            check(asked and asked[0] - opened < 1.8, f"GitHub is asked right after opening ({(asked[0] - opened) if asked else None:.2f}s)")
            cover = await page.text_content("#update-cover")
            check("1.0.9" in cover, f"an update screen shows while the new version is put in place [{cover.strip()}]")
            await page.wait_for_function("window.__calls.useBundle.length > 0", timeout=30000)
            calls = await page.evaluate("window.__calls")
            dir_ = "NoCloud/ionic_built_snapshots/web-1.0.9"
            check(sorted(downloaded) == ["app.js", "brand-new.txt", "release.json"],
                  f"only the changed files were downloaded {sorted(downloaded)}")
            check(calls["writes"].get(dir_ + "/app.js") == new_app, "the new interface file was written")
            check(calls["writes"].get(dir_ + "/brand-new.txt") == "hello", "a new file was written")
            check(len([k for k in calls["writes"] if k.startswith(dir_ + "/")]) == len(nxt["files"]) + 1,
                  "every file of the new version is in its folder")
            await page.wait_for_function("window.__calls.useBundle.length > 1", timeout=10000)
            calls = await page.evaluate("window.__calls")
            path = "file:///data/user/0/app.stark.assistant/files/" + dir_
            check(calls["useBundle"][0] == {"path": path, "now": False}, f"the update is kept for the next start {calls['useBundle'][0]}")
            check(calls["useBundle"][1] == {"path": path, "now": True}, "and, with nothing going on, switched to straight away")
            state = json.loads(await page.evaluate("localStorage.getItem('stark.web')"))
            check(state.get("pending", {}).get("version") == "1.0.9", "the app remembers which copy it switched to")
            check(not await page.is_visible("#sheet"), "no pop-up interrupts the owner")
            toast = (await page.text_content("#toast") or "") if await page.query_selector("#toast") else ""
            check("تفتح التطبيق مرة ثانية" not in toast, "nobody is asked to close and reopen the app")
            check(not errors, f"no page errors {errors}")

            # the new copy starts: the phone reports the folder as a plain path, and the app knows it is updated
            ctx3 = await b.new_context(viewport={"width": 412, "height": 900})
            page3 = await ctx3.new_page()
            plain = "/data/user/0/app.stark.assistant/files/" + dir_
            await page3.add_init_script(STAND_INS.replace("path: ''", "path: '" + plain + "'") +
                "localStorage.setItem('stark.web', JSON.stringify({ pending: { version: '1.0.9', path: 'file://" + plain + "' } }));")
            await ctx3.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json",
                body=json.dumps(release), headers={"Access-Control-Allow-Origin": "*"}))
            await page3.goto(f"http://127.0.0.1:{PORT}/")
            await page3.wait_for_timeout(3500)
            st3 = json.loads(await page3.evaluate("localStorage.getItem('stark.web')"))
            check((st3.get("active") or {}).get("version") == "1.0.9" and not st3.get("pending"), f"the new copy knows it is running {st3}")
            t3 = (await page3.text_content("#toast") or "")
            check("1.0.9" in t3, f"the owner is told it updated [{t3.strip()}]")
            calls3 = await page3.evaluate("window.__calls")
            check(calls3["useBundle"] == [], "and it does not download or switch again")

            # a downloaded version that cannot start goes back to the built-in one by itself
            ctx2 = await b.new_context(viewport={"width": 412, "height": 900})
            await ctx2.route("**/app.js", lambda r: r.fulfill(status=200, body="throw new Error('broken update')"))
            page2 = await ctx2.new_page()
            bundle = "file:///data/user/0/app.stark.assistant/files/" + dir_
            await page2.add_init_script(STAND_INS.replace("path: ''", "path: '" + bundle.replace("file://", "") + "'") +
                "window.Capacitor.Plugins.StarkWeb.useBuiltIn = async () => { __calls.builtIn = true; };" +
                "localStorage.setItem('stark.web', JSON.stringify({ pending: { version: '1.0.9', path: '" + bundle + "' } }));")
            await page2.goto(f"http://127.0.0.1:{PORT}/")
            await page2.wait_for_function("window.__calls.builtIn === true", timeout=20000)
            st2 = json.loads(await page2.evaluate("localStorage.getItem('stark.web')"))
            check(st2.get("bad") == "1.0.9" and not st2.get("pending"), "a broken update is undone and never taken again")
            # an older downloaded copy is the spare: the next update is built on it and writes only what changed
            spare_dir = "NoCloud/ionic_built_snapshots/web-1.0.8"
            spare_rec = manifest_with({"app.js": "the 1.0.8 interface"})   # every other file is the same as now
            ctx4 = await b.new_context(viewport={"width": 412, "height": 900})
            await ctx4.route("https://api.github.com/**", github)
            await ctx4.route(raw + "**", raw_route)
            page4 = await ctx4.new_page()
            errors4 = []
            page4.on("pageerror", lambda e: errors4.append(str(e)))
            await page4.add_init_script(STAND_INS +
                "const fsx = window.Capacitor.Plugins.Filesystem;"
                "fsx.readdir = async () => ({ files: [{ name: 'web-1.0.8' }, { name: 'web-1.0.6' }] });"
                "fsx.readFile = async (o) => { if (o.path === '" + spare_dir + "/release.json') return { data: " + json.dumps(json.dumps(spare_rec)) + " }; throw new Error('missing'); };"
                "fsx.rename = async (o) => { __calls.renames.push([o.from, o.to]); };"
                "fsx.deleteFile = async (o) => { __calls.deleted.push(o.path); };")
            downloaded.clear()
            await page4.goto(f"http://127.0.0.1:{PORT}/")
            await page4.wait_for_function("window.__calls.useBundle.length > 0", timeout=30000)
            c4 = await page4.evaluate("window.__calls")
            check(c4["renames"] == [[spare_dir, dir_]], f"the spare copy becomes the new version {c4['renames']}")
            written = sorted(k[len(dir_) + 1:] for k in c4["writes"] if k.startswith(dir_ + "/"))
            check(written == ["app.js", "brand-new.txt", "release.json"], f"only the changed files are written {written}")
            check("NoCloud/ionic_built_snapshots/web-1.0.6" in c4["rmdir"], "copies older than the spare are deleted")
            check(spare_dir not in c4["rmdir"], "the spare itself is not deleted before it is used")
            check(not errors4, f"no page errors {errors4}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED: " + (", ".join(FAILS) if FAILS else "none"))
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
