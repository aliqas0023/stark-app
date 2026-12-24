"""Explore: the second tab at the bottom (and in the side menu), news with pictures, start a chat from an idea,
and ask Stark to explain a headline.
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
BING = """<?xml version="1.0" encoding="utf-8"?><rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss" version="2.0"><channel><title>x</title>
<item><title>زلزال وان الأقوى هذا العام</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fwww.trt.example%2fvan</link><description>ضرب زلزال قوي مدينة وان صباح اليوم.</description><pubDate>{d1}</pubDate><News:Source>TRT</News:Source><News:Image>http://www.bing.com/th?id=ONUT.one&amp;pid=News</News:Image></item>
<item><title>افتتاح مطار جديد</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fwww.sabah.example%2fairport</link><pubDate>{d2}</pubDate><News:Source>Daily Sabah</News:Source><News:Image>http://www.bing.com/th?id=ONUT.two&amp;pid=News</News:Image></item>
<item><title>خبر ثالث بلا صورة</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fx.example%2f3</link><pubDate>{d2}</pubDate><News:Source>AA</News:Source></item>
</channel></rss>"""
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
            from email.utils import formatdate
            feed = BING.replace("{d1}", formatdate(time.time() - 2 * 3600, usegmt=True)).replace("{d2}", formatdate(time.time() - 40 * 60, usegmt=True))
            bing_asked = []
            async def bing(route):
                url = route.request.url
                if "/th?" in url:   # a picture: a small coloured square
                    png = __import__("base64").b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC")
                    await route.fulfill(status=200, headers={"Content-Type": "image/png", **CORS}, body=png)
                else:
                    bing_asked.append(url)
                    await route.fulfill(status=200, headers={"Content-Type": "application/rss+xml", **CORS}, body=feed)
            await ctx.route("https://www.bing.com/**", bing)
            await ctx.route("https://stark.idarb333.workers.dev/**", lambda r: r.fulfill(status=200, headers=CORS,
                body=json.dumps({"country": "TR", "city": "Istanbul", "lat": 41, "lon": 29}) if r.request.url.endswith("/where") else "{}"))
            await ctx.route("https://api.open-meteo.com/**", lambda r: r.fulfill(status=404, headers=CORS, body="{}"))
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(700)

            # the two tabs at the bottom: the chat and Explore
            check(await page.locator("#tabbar .tab").count() == 2, "two tabs at the bottom: chat and Explore")
            check(await page.locator("#tab-chat").get_attribute("aria-current") == "page", "the chat tab is on at the start")
            bar = await page.locator("#tabbar").bounding_box()
            comp = await page.locator(".composer").bounding_box()
            check(bar["y"] + bar["height"] >= 899 and comp["y"] + comp["height"] <= bar["y"] + 1,
                  f"the tabs sit at the very bottom, under the typing box {bar} {comp}")
            await page.click("#tab-explore")
            await page.wait_for_timeout(400)
            check(await page.locator("#explore").is_visible(), "the Explore tab opens Explore")
            check(await page.locator("#tab-explore").get_attribute("aria-current") == "page", "and shows that it is on")
            check(await page.locator("#tabbar").is_visible(), "the tabs stay on screen in Explore")
            check(await page.locator(".ex-q").count() == 7, "seven quick actions")
            check(await page.locator(".ex-group h4").count() >= 6, "the idea groups")
            await page.wait_for_function("document.querySelectorAll('.ex-item').length === 3", timeout=8000)
            await page.wait_for_function("[...document.querySelectorAll('.ex-item img')].every((i) => i.complete && i.naturalWidth > 0)", timeout=8000)
            check("زلزال وان" in await page.locator(".ex-hero").inner_text(), "the top story of the person's country is shown big")
            check(await page.locator(".ex-hero img").count() == 1, "with its picture")
            check(await page.locator(".ex-card").count() == 2 and await page.locator(".ex-card img").count() == 1,
                  "the other stories are cards with pictures, and one without a picture gets a soft panel")
            check("ضرب زلزال" in await page.locator(".ex-hero").inner_text(), "the top story has a short summary")
            meta = await page.locator(".ex-hero .ex-meta").inner_text()
            check("TRT" in meta and "2" in meta, f"source and how long ago [{meta}]")
            check(bing_asked and "format=rss" in bing_asked[0] and "%D8%AA%D8%B1%D9%83%D9%8A%D8%A7" in bing_asked[0],
                  f"the news come from Bing for the person's country {bing_asked[:1]}")
            await page.screenshot(path=str(HERE / "tests" / "explore.png"))
            await page.click("#tab-chat")
            await page.wait_for_timeout(400)
            check(await page.locator("#explore").is_hidden(), "the chat tab goes back to the chat")
            n_before = len(bing_asked)
            await page.click("#tab-explore")
            await page.wait_for_timeout(400)
            check(len(bing_asked) == n_before and await page.locator(".ex-item").count() == 3,
                  "coming back to Explore shows the news at once, without fetching them again")
            await page.locator(".ex-tab").nth(1).click()
            await page.wait_for_function("document.querySelectorAll('.ex-item').length === 3", timeout=8000)
            check(len(bing_asked) == n_before + 1, "another topic loads its news")
            # the keyboard hides the tabs so the typing box sits right on it
            await page.click("#tab-chat")
            await page.wait_for_timeout(300)
            await page.evaluate("keyboardInset(300)")
            await page.wait_for_timeout(300)
            check(await page.locator("#tabbar").is_hidden(), "the tabs hide while the keyboard is up")
            await page.evaluate("keyboardInset(0)")
            await page.wait_for_timeout(300)
            check(await page.locator("#tabbar").is_visible(), "and come back when it goes down")
            await page.click("#open-side")
            await page.wait_for_timeout(300)
            await page.click("#open-explore")
            await page.wait_for_timeout(500)
            check(await page.locator("#explore").is_visible(), "Explore also opens from the side menu")
            await page.locator(".ex-tab").first.click()
            await page.wait_for_function("document.querySelectorAll('.ex-item').length === 3", timeout=8000)

            # an idea that is sent at once
            await page.locator(".ex-idea").first.click()
            await page.wait_for_function("document.querySelectorAll('.msg.bot .body').length === 1 && "
                                         "document.querySelector('.msg.bot .body').innerText.includes('تمام')", timeout=8000)
            await page.wait_for_timeout(400)
            check(await page.locator("#explore").is_hidden(), "Explore closes when an idea is picked")
            check(asked and "التكامل بالتجزئة" in asked[-1], "the idea is sent to Stark in a new chat")

            # an idea that waits for the rest
            await page.click("#tab-explore")
            await page.wait_for_timeout(400)
            await page.locator(".ex-q").nth(3).click()
            await page.wait_for_timeout(300)
            check((await page.input_value("#input")).startswith("حل هالمسألة"), "a quick action can wait for the rest")
            check(await page.locator(".msg").count() == 0, "nothing is sent before the person finishes it")

            # explain a headline
            await page.click("#tab-explore")
            await page.wait_for_timeout(400)
            await page.wait_for_function("document.querySelectorAll('.ex-ask').length === 3", timeout=8000)
            await page.locator(".ex-ask").first.click()
            await page.wait_for_function("document.querySelectorAll('.msg.bot .body').length === 1", timeout=8000)
            await page.wait_for_timeout(500)
            check(asked and "اشرحلي هالخبر" in asked[-1] and "زلزال وان" in asked[-1], "a headline becomes a question for Stark")

            await page.click("#tab-explore")
            await page.wait_for_timeout(400)
            await page.keyboard.press("Escape")
            await page.wait_for_timeout(400)
            check(await page.locator("#explore").is_hidden(), "back goes from Explore to the chat")
            check(not errors, f"no page errors {errors}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED:", FAILS or "none")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
