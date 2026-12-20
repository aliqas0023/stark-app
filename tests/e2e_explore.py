"""Explore: open it from the side menu, start a chat from an idea, and ask Stark to explain a headline.
Run: python3 tests/e2e_explore.py"""
import asyncio, json, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "www"
HERE = ROOT
PORT = 8801
FAILS = []
CORS = {"Access-Control-Allow-Origin": "*"}
RSS = """<?xml version="1.0"?><rss><channel><title>x</title>
<item><title>زلزال وان الأقوى هذا العام</title><link>https://news.google.com/rss/articles/A1</link><source url="https://t">TRT</source></item>
<item><title>افتتاح مطار جديد</title><link>https://news.google.com/rss/articles/B2</link><source url="https://d">Daily Sabah</source></item>
</channel></rss>"""

def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)

def sse(text):
    return "".join(f"data: {json.dumps({'choices': [{'delta': {'content': w + ' '}}]})}\n\n" for w in text.split()) + \
        f"data: {json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop'}]})}\n\ndata: [DONE]\n\n"

async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(WWW)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    asked = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 412, "height": 900})
            await ctx.add_init_script("""
              if (window === window.top && !localStorage.getItem('stark.settings'))
                localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: 'ar' }));""")

            async def groq(route):
                body = json.loads(route.request.post_data or "{}")
                asked.append(body["messages"][-1]["content"])
                await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", **CORS}, body=sse("تمام هاي الإجابة"))
            await ctx.route("https://api.groq.com/**", groq)
            await ctx.route("https://news.google.com/**", lambda r: r.fulfill(status=200, headers=CORS, body=RSS))
            await ctx.route("https://stark.idarb333.workers.dev/**", lambda r: r.fulfill(status=200, headers=CORS,
                body=json.dumps({"country": "TR", "city": "Istanbul", "lat": 41, "lon": 29}) if r.request.url.endswith("/where") else "{}"))
            await ctx.route("https://api.open-meteo.com/**", lambda r: r.fulfill(status=404, headers=CORS, body="{}"))
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(700)

            await page.click("#open-side")
            await page.wait_for_timeout(300)
            await page.click("#open-explore")
            await page.wait_for_timeout(500)
            check(await page.locator("#explore").is_visible(), "Explore opens from the side menu")
            check(await page.locator(".ex-q").count() == 4, "four quick actions")
            check(await page.locator(".ex-group h3").count() >= 7, "idea groups and the news")
            await page.wait_for_function("document.querySelectorAll('.ex-item').length === 2", timeout=8000)
            check("زلزال وان" in await page.locator(".ex-list").inner_text(), "today's news for the person's country")
            await page.screenshot(path=str(HERE / "tests" / "explore.png"))
            await page.locator(".ex-tab").nth(1).click()
            await page.wait_for_function("document.querySelectorAll('.ex-item').length === 2", timeout=8000)
            check(True, "another topic loads its news")

            # an idea that is sent at once
            await page.locator(".ex-idea").first.click()
            await page.wait_for_function("document.querySelectorAll('.msg.bot .body').length === 1 && "
                                         "document.querySelector('.msg.bot .body').innerText.includes('تمام')", timeout=8000)
            check(await page.locator("#explore").is_hidden(), "Explore closes when an idea is picked")
            check(asked and "التكامل بالتجزئة" in asked[-1], "the idea is sent to Stark in a new chat")

            # an idea that waits for the rest
            await page.click("#open-side")
            await page.wait_for_timeout(300)
            await page.click("#open-explore")
            await page.wait_for_timeout(400)
            await page.locator(".ex-q").nth(3).click()
            await page.wait_for_timeout(300)
            check((await page.input_value("#input")).startswith("حل هالمسألة"), "a quick action can wait for the rest")
            check(await page.locator(".msg").count() == 0, "nothing is sent before the person finishes it")

            # explain a headline
            await page.click("#open-side")
            await page.wait_for_timeout(300)
            await page.click("#open-explore")
            await page.locator(".ex-tab").first.click()
            await page.wait_for_function("document.querySelectorAll('.ex-ask').length === 2", timeout=8000)
            await page.locator(".ex-ask").first.click()
            await page.wait_for_function("document.querySelectorAll('.msg.bot .body').length === 1", timeout=8000)
            await page.wait_for_timeout(500)
            check(asked and "اشرحلي هالخبر" in asked[-1] and "زلزال وان" in asked[-1], "a headline becomes a question for Stark")

            await page.click("#open-side")
            await page.click("#open-explore")
            await page.keyboard.press("Escape")
            check(await page.locator("#explore").is_hidden(), "back closes Explore")
            check(not errors, f"no page errors {errors}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED:", FAILS or "none")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
