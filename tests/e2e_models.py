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


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="ar-IQ")
        await ctx.add_init_script("""
          if (window === window.top && !localStorage.getItem('stark.local')) {
            localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: 'ar' }));
            localStorage.setItem('stark.local', JSON.stringify({ installed: 'qwen3-1.7b', have: ['qwen3-0.6b', 'qwen3-1.7b'] }));
          }
        """)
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

        rows = page.locator("#model-list .choice")
        check(await rows.count() == 2, "two brains are listed")
        fast, smart = rows.nth(0), rows.nth(1)
        check("on" in (await smart.get_attribute("class")), "the smart brain is the one in use")
        check("منزَّل" in await fast.inner_text(), f"the fast brain shows as downloaded ({await fast.inner_text()!r})")
        await page.screenshot(path=str(HERE / "tests" / "models-both.png"))

        await fast.click()
        await page.wait_for_timeout(400)
        check(not dialogs, f"switching asks nothing ({dialogs})")
        check(not downloads, "switching downloads nothing")
        check("on" in (await page.locator("#model-list .choice").nth(0).get_attribute("class")), "the fast brain is now in use")
        state = await page.evaluate("JSON.parse(localStorage.getItem('stark.local'))")
        check(state.get("installed") == "qwen3-0.6b" and sorted(state.get("have", [])) == ["qwen3-0.6b", "qwen3-1.7b"],
              f"both stay on the phone ({state})")
        check(await page.locator("#row-local").inner_text() != "", "Settings shows the brain in use")

        label = await page.locator("#local-remove").inner_text()
        check("سريع" in label or "Fast" in label, f"the remove button names the brain it removes ({label!r})")
        await page.click("#local-remove")
        await page.wait_for_timeout(400)
        state = await page.evaluate("JSON.parse(localStorage.getItem('stark.local'))")
        check(state.get("installed") == "qwen3-1.7b" and state.get("have") == ["qwen3-1.7b"], f"removing one hands over to the other ({state})")
        check("on" in (await page.locator("#model-list .choice").nth(1).get_attribute("class")), "the smart brain is in use again")
        check("download" in (await page.locator("#model-list .choice").nth(0).inner_html()), "the removed one can be downloaded again")
        check(not errors, f"no errors {errors}")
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
