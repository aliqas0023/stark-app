"""Both offline brains on the phone: the page shows each as downloaded, a tap switches at once (no download question),
and removing one hands over to the other."""
import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8797
failures = []


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


PHONE = """
  window.__deleted = [];
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => "%s", isPluginAvailable: () => false,
    convertFileSrc: (u) => u,
    Plugins: { Filesystem: {
      stat: async () => ({ size: 1 }), deleteFile: async ({ path }) => { window.__deleted.push(path); },
      getUri: async ({ path }) => ({ uri: "file:///data/" + path }), mkdir: async () => {},
    } },
  };
  if (window === window.top && !localStorage.getItem('stark.local')) {
    localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: 'ar' }));
    localStorage.setItem('stark.local', JSON.stringify({ installed: 'qwen3-1.7b', have: ['gemma4-e2b', 'qwen3-1.7b'] }));
  }
"""


async def phone(b, platform, file):
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="ar-IQ")
    await ctx.add_init_script(PHONE % platform)
    # no real GitHub: the update check finds nothing new
    await ctx.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="[]"))
    page = await ctx.new_page()
    errors, dialogs, downloads = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def on_dialog(d):
        dialogs.append(d.message)
        await d.accept()
    page.on("dialog", lambda d: asyncio.ensure_future(on_dialog(d)))
    page.on("request", lambda r: downloads.append(r.url) if "huggingface" in r.url else None)
    await page.goto(f"http://127.0.0.1:{PORT}/www/")
    await page.wait_for_selector("#input")
    await page.evaluate("openSettings('local')")
    await page.wait_for_timeout(300)

    tag = f"[{platform}]"
    rows = page.locator("#model-list .choice")
    check(await rows.count() == 2, f"{tag} two brains are listed")
    gemma, light = rows.nth(0), rows.nth(1)
    gtext = await gemma.inner_text()
    check("الأقوى" in gtext and "Gemma 4" in gtext, f"{tag} Gemma 4 is the strongest brain ({gtext!r})")
    check("0.6" not in await page.locator("#model-list").inner_text(), f"{tag} the 0.6B brain is gone")
    check(await page.evaluate("Local.MODELS[0].file") == file, f"{tag} the Gemma file made for this phone ({file})")
    check("on" in (await light.get_attribute("class")), f"{tag} the light brain is the one in use")
    check("منزَّل" in gtext, f"{tag} Gemma shows as downloaded")
    await page.screenshot(path=str(HERE / "tests" / f"models-{platform}.png"))

    await gemma.click()
    await page.wait_for_timeout(400)
    check(not dialogs and not downloads, f"{tag} switching asks nothing and downloads nothing ({dialogs})")
    state = await page.evaluate("JSON.parse(localStorage.getItem('stark.local'))")
    check(state.get("installed") == "gemma4-e2b" and sorted(state.get("have", [])) == ["gemma4-e2b", "qwen3-1.7b"],
          f"{tag} both stay on the phone ({state})")

    label = await page.locator("#local-remove").inner_text()
    check("الأقوى" in label, f"{tag} the remove button names the brain it removes ({label!r})")
    await page.click("#local-remove")
    await page.wait_for_timeout(400)
    state = await page.evaluate("JSON.parse(localStorage.getItem('stark.local'))")
    check(state.get("installed") == "qwen3-1.7b" and state.get("have") == ["qwen3-1.7b"], f"{tag} removing one hands over to the other ({state})")
    check(await page.evaluate("window.__deleted") == [f"models/{file}"], f"{tag} its file is removed from the phone")
    check(not errors, f"{tag} no errors {errors}")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        await phone(b, "android", "gemma-4-E2B-it-Q4_0.gguf")
        await phone(b, "ios", "gemma-4-E2B-it-Q4_K_M.gguf")
        await b.close()


if __name__ == "__main__":
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=HERE,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        asyncio.run(main())
    finally:
        server.terminate()
    print("FAILED: " + (", ".join(failures) if failures else "none"))
    sys.exit(1 if failures else 0)
