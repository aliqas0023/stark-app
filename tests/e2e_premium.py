"""Premium: a pill in the top bar opens the subscription offer at once (not through Settings), a code opens it there.
Run: python3 tests/e2e_premium.py"""
import asyncio, json, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "www"
PORT = 8814
FAILS = []
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(WWW)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    plan = {"plan": "free", "used": 12, "limit": 40, "until": 0, "free": 40, "pro": 1000, "price": "5$ بالشهر",
            "contact": "https://wa.me/000", "images": {"free": 5, "pro": 20}, "voice": {"free": 60, "pro": 400}}
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 390, "height": 844}, locale="ar-IQ")
            await ctx.add_init_script("""if (window === window.top && !localStorage.getItem('stark.settings'))
              localStorage.setItem('stark.settings', JSON.stringify({ uiLang: 'ar', deviceId: '0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11' }));""")

            async def server(route):
                url = route.request.url
                if url.endswith("/v1/plan"):
                    await route.fulfill(status=200, headers={"Content-Type": "application/json", **CORS}, body=json.dumps(plan))
                elif url.endswith("/v1/redeem"):
                    if route.request.method == "OPTIONS":
                        await route.fulfill(status=204, headers=CORS, body="")
                        return
                    until = int(time.time() * 1000) + 30 * 86400e3
                    await route.fulfill(status=200, headers={"Content-Type": "application/json", **CORS},
                                        body=json.dumps({**plan, "plan": "pro", "limit": 200, "until": until}))
                else:
                    await route.fulfill(status=200, headers={"Content-Type": "application/json", **CORS}, body="{}")
            await ctx.route("https://stark.idarb333.workers.dev/**", server)
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_selector("#input")
            await page.wait_for_timeout(800)
            pill = page.locator("#premium-open")
            check(await pill.is_visible(), "a Premium pill sits in the top bar")
            box = await pill.bounding_box()
            check(box["y"] < 80, f"at the top, in the corner {box}")
            await pill.click()
            await page.wait_for_timeout(500)
            check(await page.locator("#premium").is_visible(), "one tap opens the offer, not Settings")
            check(await page.locator("#settings").is_hidden(), "Settings stay closed")
            offer = await page.locator("#premium").inner_text()
            check("Unlimited" in offer and "40" in offer, "it compares the free day with unlimited Premium")
            rows = await page.locator(".pm-table .pm-row").count()
            check(rows >= 8, f"feature by feature, Free beside Premium ({rows} rows)")
            pics = await page.locator(".pm-row").nth(2).inner_text()
            check("5" in pics and "20" in pics, f"with the real picture allowance of each [{pics!r}]")
            check(await page.locator(".pm-row i.yes.pro").count() >= 5, "and ticks for what both have")
            check("5$" in offer, "and shows the price")
            check(await page.locator("#pm-contact").is_visible(), "with a button to reach the owner")
            check("12" in await page.locator("#pm-used").inner_text(), "and how much of today is used")
            await page.screenshot(path=str(ROOT / "tests" / "premium.png"))
            await page.fill("#pm-code", "STARK-AAAA-BBBB-CCCC")
            await page.click("#pm-redeem")
            await page.wait_for_timeout(600)
            check(await page.locator("#pm-active").is_visible(), "a code opens Premium right there")
            check("✓" in await pill.inner_text(), "and the pill says so")
            await page.keyboard.press("Escape")
            await page.wait_for_timeout(400)
            check(await page.locator("#premium").is_hidden(), "back closes the offer")
            # with the person's own key the pill stays, and the offer says they already have no daily limit
            await page.evaluate("saveSettings({ groqKey: 'gsk_own' }); state.planInfo = null; renderPremium()")
            check(await pill.is_visible(), "the pill stays for someone using their own key")
            await pill.click()
            await page.wait_for_timeout(400)
            note = await page.locator("#pm-active").inner_text()
            check(await page.locator("#pm-active").is_visible() and note.strip(), f"the offer says their own key has no limit [{note}]")
            check(not errors, f"no page errors {errors}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED: " + (", ".join(FAILS) if FAILS else "none"))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
