"""iPhone keyboard: the typing bar and Send stay just above the keyboard, and come back down when it closes.
iOS 27's keyboard floats over the page, so the app sizes itself from the keyboard's height."""
import asyncio
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8795
failures = []


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3,
                                  user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15",
                                  locale="ar-IQ")
        # no real GitHub: the update check finds nothing, so no update sheet covers the buttons being tested
        await ctx.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="[]",
                                                                       headers={"Access-Control-Allow-Origin": "*"}))
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")
        bar = page.locator(".composer")
        before = await bar.bounding_box()
        check(before["y"] + before["height"] <= 844 + 1, "[closed] the typing bar sits at the bottom")

        # the keyboard opens: 336 px tall (iPhone 12 Pro Max, iOS 27)
        await page.evaluate("keyboardInset(336)")
        await page.wait_for_timeout(250)
        box = await bar.bounding_box()
        send = await page.locator("#send").bounding_box()
        check(box["y"] + box["height"] <= 844 - 336 + 1, f"[open] the typing bar is above the keyboard ({box['y'] + box['height']:.0f})")
        check(box["y"] + box["height"] >= 844 - 336 - 40, "[open] and right on top of it, not floating in the middle")
        check(send["y"] + send["height"] <= 844 - 336 + 1, "[open] Send is visible too")
        check(await page.evaluate("document.body.classList.contains('kb-open')"), "[open] the page knows the keyboard is up")
        await page.screenshot(path=str(HERE / "tests" / "keyboard-open.png"))

        # what the keyboard covers is worked out from the visible part of the page when no height is given
        check(await page.evaluate("coveredBelow(844, 508, 0)") == 336, "[viewport] covered height from the visible area")
        check(await page.evaluate("coveredBelow(844, 844, 0)") == 0, "[viewport] nothing covered")
        check(await page.evaluate("coveredBelow(844, 900, 0)") == 0, "[viewport] never negative")

        # it closes
        await page.evaluate("keyboardInset(0)")
        await page.wait_for_timeout(250)
        box = await bar.bounding_box()
        check(abs((box["y"] + box["height"]) - (before["y"] + before["height"])) <= 1, "[closed again] the bar goes back down")
        check(not await page.evaluate("document.body.classList.contains('kb-open')"), "[closed again] keyboard state cleared")
        check(not errors, f"[page] no errors {errors}")

        # inside the iPhone app: a Keyboard plugin whose addListener gives back a plain handle (no promise)
        ip = await ctx.new_page()
        ip_errors = []
        ip.on("pageerror", lambda e: ip_errors.append(str(e)))
        await ip.add_init_script("""
          window.__kb = {};
          window.Capacitor = {
            isNativePlatform: () => true, getPlatform: () => "ios", isPluginAvailable: (n) => n === "Keyboard",
            convertFileSrc: (u) => u,
            Plugins: { Keyboard: { addListener: (ev, fn) => { window.__kb[ev] = fn; return { remove() {} }; } } },
          };""")
        await ip.goto(f"http://127.0.0.1:{PORT}/www/")
        await ip.wait_for_selector("#input")
        await ip.wait_for_timeout(500)
        check(not ip_errors, f"[iphone] the app starts without errors {ip_errors}")
        await ip.fill("#input", "هلا")
        await ip.dispatch_event("#input", "input")
        check(await ip.get_attribute("#send", "aria-label") == await ip.evaluate("I18n.t('send')"), "[iphone] typing turns the button into Send")
        await ip.evaluate("window.__kb.keyboardWillShow && window.__kb.keyboardWillShow({ keyboardHeight: 336 })")
        await ip.wait_for_timeout(300)
        box = await ip.locator(".composer").bounding_box()
        check(box["y"] + box["height"] <= 844 - 336 + 1, "[iphone] the keyboard plugin's height moves the bar up")
        await ip.click("#open-side")
        await ip.wait_for_timeout(300)
        check(await ip.evaluate("document.querySelector('.app').classList.contains('side-open')"), "[iphone] buttons work (the side menu opens)")

        # inside the Android app: Android resizes the page itself when the keyboard comes, so nothing may animate the
        # page's height or blur behind the tabs while it does (that made the keyboard stutter), and the tabs step aside
        an = await ctx.new_page()
        an_errors = []
        an.on("pageerror", lambda e: an_errors.append(str(e)))
        await an.add_init_script("""
          window.__kb = {};
          window.Capacitor = {
            isNativePlatform: () => true, getPlatform: () => "android", isPluginAvailable: (n) => n === "Keyboard",
            convertFileSrc: (u) => u,
            Plugins: { Keyboard: { addListener: (ev, fn) => { window.__kb[ev] = fn; return Promise.resolve({ remove() {} }); } } },
          };""")
        await an.goto(f"http://127.0.0.1:{PORT}/www/")
        await an.wait_for_selector("#input")
        await an.wait_for_timeout(500)
        check(await an.evaluate("document.documentElement.classList.contains('plat-android')"), "[android] the page knows it is on Android")
        check(await an.evaluate("getComputedStyle(document.querySelector('.app')).transitionDuration") in ("0s", "0s, 0s"),
              "[android] the page's height is never animated (Android resizes it at once)")
        blur = await an.evaluate("getComputedStyle(document.querySelector('.tabbar')).backdropFilter")
        check(blur in ("none", ""), f"[android] no blur behind the tabs to redraw while the keyboard moves ({blur})")
        await an.click("#input")
        await an.evaluate("window.__kb.keyboardWillShow && window.__kb.keyboardWillShow({ keyboardHeight: 300 })")
        await an.wait_for_timeout(100)
        check(await an.evaluate("document.body.classList.contains('kb-open')"), "[android] the keyboard is noticed as it starts to come up")
        check(await an.locator("#tabbar").is_hidden(), "[android] the tabs step aside so the typing box sits on the keyboard")
        check(await an.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--kb').trim() in {'': 1, '0px': 1}"),
              "[android] no extra room is cut out (Android already made the page smaller)")
        await an.evaluate("window.__kb.keyboardWillHide && window.__kb.keyboardWillHide()")
        await an.wait_for_timeout(100)
        check(not await an.evaluate("document.body.classList.contains('kb-open')") and await an.locator("#tabbar").is_visible(),
              "[android] the tabs come back when the keyboard goes")
        check(not an_errors, f"[android] no errors {an_errors}")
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
