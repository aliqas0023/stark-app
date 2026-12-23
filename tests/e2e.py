"""The app in headless Chrome, as a phone: linking, chatting, sidebar, settings pages, the offline brain."""
import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
TINY = Path(sys.argv[1]) if len(sys.argv) > 1 else None   # a tiny GGUF stands in for the real model
PORT = 8792
failures = []


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def sse(text):
    chunks = [text[i:i + 6] for i in range(0, len(text), 6)]
    body = "".join(f"data: {json.dumps({'choices': [{'delta': {'content': c}}]})}\n\n" for c in chunks)
    return body + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'


async def run(p, name, viewport, ua):
    seen = []
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = await b.new_context(viewport=viewport, user_agent=ua, is_mobile=True, has_touch=True, device_scale_factor=3,
                              locale="ar-IQ")

    async def groq(route):
        seen.append(json.loads(route.request.post_data or "{}"))
        await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*"},
                            body=sse("هلا بيك. شلون أكدر أساعدك؟"))
    await ctx.route("https://api.groq.com/**", groq)
    # the person's own Gemini key now answers first (Gemini's newest free brain)
    await ctx.route("https://generativelanguage.googleapis.com/**", groq)
    server_seen = []

    async def server(route):
        if not route.request.url.endswith("/v1/chat/completions"):
            await route.fulfill(status=404, headers={"Access-Control-Allow-Origin": "*"}, body="{}")
            return
        server_seen.append({"device": route.request.headers.get("x-stark-device"), "auth": route.request.headers.get("authorization")})
        await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*"},
                            body=sse("أهلين من السيرفر."))
    await ctx.route("https://stark.idarb333.workers.dev/**", server)
    if TINY:
        data = TINY.read_bytes()

        async def hf(route):
            await route.fulfill(status=200, body=data, headers={"Content-Type": "application/octet-stream",
                                                                "Content-Length": str(len(data)), "Access-Control-Allow-Origin": "*"})
        await ctx.route("https://huggingface.co/**", hf)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    base = f"http://127.0.0.1:{PORT}/"
    await page.goto(base)
    await page.wait_for_timeout(500)
    check(not await page.locator("#setup-card").is_visible(), f"[{name}] works straight away, no linking needed")
    await page.fill("#input", "مرحبا")
    await page.click("#send")
    await page.wait_for_function("document.querySelectorAll('.msg.bot .acts button').length === 4", timeout=6000)
    check("أهلين من السيرفر" in await page.locator(".msg.bot .body").last.inner_text(), f"[{name}] answered through Stark's server")
    check(server_seen and server_seen[0]["device"] and len(server_seen[0]["device"]) >= 16 and not server_seen[0]["auth"],
          f"[{name}] the server gets only the phone's random id, no key")
    await page.goto(base)
    await page.wait_for_timeout(400)
    code = await page.evaluate("Brain.encodeLink({v:1, groq:'gsk_t', gemini:'AIza_t', name:'Stark'})")
    await page.goto(base + "#stark=" + code)
    await page.wait_for_timeout(400)
    check(not await page.locator("#setup-card").is_visible(), f"[{name}] linked")

    # watch how the answer is drawn: it should grow over several frames with new words fading in
    await page.evaluate("""() => {
      window.__seen = { lengths: [], fresh: false };
      new MutationObserver(() => {
        const b = document.querySelector('.msg.bot .body');
        if (!b) return;
        if (b.querySelector('.fresh')) window.__seen.fresh = true;
        const n = b.textContent.length;
        if (window.__seen.lengths.at(-1) !== n) window.__seen.lengths.push(n);
      }).observe(document.getElementById('log'), { subtree: true, childList: true, characterData: true });
    }""")
    await page.fill("#input", "هلو")
    await page.click("#send")
    await page.wait_for_function("document.querySelectorAll('.msg.bot .acts button').length === 4", timeout=6000)
    answer = await page.locator(".msg.bot .body").inner_text()
    check(answer.strip() == "هلا بيك. شلون أكدر أساعدك؟", f"[{name}] online answer, complete")
    seen_draw = await page.evaluate("window.__seen")
    steps = [n for n in seen_draw["lengths"] if 0 < n < len("هلا بيك. شلون أكدر أساعدك؟")]
    check(len(steps) >= 2, f"[{name}] the answer is written smoothly, word by word {seen_draw['lengths']}")
    check(seen_draw["fresh"], f"[{name}] new words fade in")
    check(await page.locator(".msg.bot .body .fresh").count() == 0, f"[{name}] nothing is left half-faded")
    # a short hello goes to the quickest brain first (Groq's fast one); real work goes to Gemini first (unit tests)
    check(seen and seen[0]["model"] == "qwen/qwen3.8-27b", f"[{name}] small talk goes to the quickest brain first, even with a Gemini key")
    await page.screenshot(path=str(HERE / "tests" / f"{name}-chat.png"))

    # opening the app again starts a new chat, like Claude; the old one stays in the list
    await page.goto(base)
    await page.wait_for_timeout(500)
    check(await page.locator(".msg").count() == 0, f"[{name}] opens on a new chat")

    await page.click("#open-side")
    await page.wait_for_timeout(350)
    check(await page.locator(".side-group").first.inner_text() == "اليوم", f"[{name}] sidebar groups by day")
    check(await page.locator(".side-item").count() == 2, f"[{name}] sidebar lists both chats")
    check(await page.locator(".side-del").count() == 2, f"[{name}] every chat has its own delete button")
    await page.locator(".side-del").last.click()
    check(await page.locator(".side-item").count() == 2 and await page.locator(".side-del.sure").count() == 1,
          f"[{name}] the first tap asks to be sure, nothing is deleted yet")
    await page.locator(".side-del.sure").click()
    await page.wait_for_timeout(200)
    check(await page.locator(".side-item").count() == 1, f"[{name}] the second tap deletes that chat")
    await page.screenshot(path=str(HERE / "tests" / f"{name}-side.png"))
    await page.click("#open-settings")
    await page.wait_for_timeout(300)
    check(await page.locator("#settings").is_visible(), f"[{name}] settings open from the profile row")
    await page.click('[data-go="profile"]')
    await page.wait_for_timeout(200)
    check("تذكّر" in await page.locator("#memory-list").inner_text(), f"[{name}] memory list says how to ask Stark to remember")
    await page.evaluate("saveSettings({ memory: ['يدرس هندسة', 'يحب الشرح المختصر'] }); fillMemory()")
    await page.wait_for_timeout(200)
    check(await page.locator("#memory-list li").count() == 2, f"[{name}] what Stark remembers is listed in settings")
    await page.locator("#memory-list .row-x").first.click()
    await page.wait_for_timeout(200)
    check(await page.locator("#memory-list li").count() == 1 and "المختصر" in await page.locator("#memory-list").inner_text(),
          f"[{name}] a memory can be removed from settings")
    check("بتطبيق Stark" in await page.locator("#reminder-list").inner_text(), f"[{name}] reminders say they work in the phone app")
    await page.fill("#user-name", "علي")
    await page.click("#profile-save")
    await page.keyboard.press("Escape")
    check(await page.locator("#page-title").inner_text() == "الإعدادات", f"[{name}] back goes up one page")
    await page.screenshot(path=str(HERE / "tests" / f"{name}-settings.png"))
    await page.keyboard.press("Escape")
    check(await page.locator("#settings").is_hidden(), f"[{name}] back closes settings")

    await page.click("#new-chat")
    check("يا علي" in await page.locator("#greeting").inner_text(), f"[{name}] greets by name")

    await page.click("#brain-btn")
    check(await page.locator("#sheet .choice").count() == 3, f"[{name}] brain sheet has 3 choices")
    await page.locator("#sheet .choice").nth(2).click()
    await page.wait_for_timeout(300)
    check(await page.locator('.page[data-page="local"]').is_visible(), f"[{name}] choosing the phone brain first asks to download it")

    if TINY:
        await page.locator("#model-list .choice").first.click()
        await page.wait_for_function("document.querySelector('#local-text').textContent.includes('جاهز')", timeout=60000)
        check(True, f"[{name}] offline brain downloaded and loaded")
        await page.keyboard.press("Escape")
        await page.keyboard.press("Escape")
        await ctx.set_offline(True)
        await page.wait_for_timeout(300)
        label = await page.locator("#brain-label").inner_text()
        check("على الهاتف" in label, f"[{name}] no internet: switches to the phone brain ({label})")
        await page.fill("#input", "hello")
        await page.click("#send")
        await page.wait_for_function("document.querySelectorAll('.msg.bot').length >= 1 && !document.querySelector('.thinking') && document.querySelector('.send').getAttribute('aria-label') !== I18n.t('stop')", timeout=60000)
        bot = page.locator(".msg.bot").last
        check(await bot.locator(".badge").count() >= 1, f"[{name}] the answer says it came from the phone")
        text = await bot.locator(".body").inner_text()
        notes = await bot.locator(".note").all_inner_texts()
        check(len(text) > 0 and not notes, f"[{name}] the phone brain wrote something ({len(text)} chars) {notes}")
        await page.screenshot(path=str(HERE / "tests" / f"{name}-offline.png"))
        await ctx.set_offline(False)
    check(not errors, f"[{name}] no page errors {errors}")
    await b.close()


async def run_english(p):
    """A phone set to English gets the app in English, mirrored left to right, and can switch to Arabic."""
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True,
                              device_scale_factor=3, locale="en-US")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(f"http://127.0.0.1:{PORT}/")
    await page.wait_for_timeout(600)
    arabic = "[\u0600-\u06FF]"
    check(await page.evaluate("document.documentElement.dir") == "ltr", "[english] the screen runs left to right")
    check(await page.get_attribute("#input", "placeholder") == "Message Stark", "[english] the message box is in English")
    greet = await page.locator("#greeting").inner_text()
    check(greet == "Hi, how can I help?", f"[english] greeting in English ({greet})")
    await page.click("#open-side")
    await page.wait_for_timeout(400)
    box = await page.locator("#sidebar").bounding_box()
    check(box and box["x"] < 5, f"[english] the menu opens from the left ({box and box['x']})")
    await page.screenshot(path=str(HERE / "tests" / "english-side.png"))
    await page.click("#open-settings")
    await page.wait_for_timeout(300)
    check(await page.locator("#page-title").inner_text() == "Settings", "[english] settings title in English")
    main_text = await page.locator('.page[data-page="main"]').inner_text()
    import re
    check(not re.search(arabic, main_text), f"[english] no Arabic left on the settings page ({re.findall(arabic + '+', main_text)})")
    await page.screenshot(path=str(HERE / "tests" / "english-settings.png"))
    await page.click('[data-go="lang"]')
    await page.wait_for_timeout(300)
    check(await page.locator("#page-title").inner_text() == "Language", "[english] language page")
    await page.click('#lang-list [data-lang="ar"]')
    await page.wait_for_timeout(300)
    check(await page.evaluate("document.documentElement.dir") == "rtl", "[english] switching to Arabic turns the screen right to left")
    check(await page.locator("#page-title").inner_text() == "اللغة", "[english] the open page relabels at once")
    await page.screenshot(path=str(HERE / "tests" / "english-to-arabic.png"))
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    check(await page.get_attribute("#input", "placeholder") == "اكتب رسالتك", "[english] message box now in Arabic")
    await page.reload()
    await page.wait_for_timeout(500)
    check(await page.evaluate("document.documentElement.dir") == "rtl", "[english] the choice is kept after reopening")
    check(not errors, f"[english] no page errors {errors}")
    await b.close()


async def run_subscription(p):
    """The 40 run out, the app offers a subscription, a code turns the phone into a subscriber, and the owner makes codes."""
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True,
                              device_scale_factor=3, locale="ar-IQ")
    state = {"plan": "free", "owner_auth": None, "redeemed": None}
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-Stark-Plan, X-Stark-Left",
            "Content-Type": "application/json"}

    async def server(route):
        url = route.request.url
        if url.endswith("/v1/chat/completions"):
            await route.fulfill(status=429, headers=cors, body=json.dumps(
                {"error": {"message": "daily limit reached", "code": "daily_limit", "plan": "free", "limit": 40}}))
        elif url.endswith("/v1/plan"):
            pro = state["plan"] == "pro"
            await route.fulfill(status=200, headers=cors, body=json.dumps({
                "plan": state["plan"], "used": 40 if not pro else 0, "limit": 200 if pro else 40,
                "until": 1800000000000 if pro else 0, "free": 40, "pro": 200, "price": "5$ شهرياً",
                "contact": "https://t.me/example"}))
        elif url.endswith("/v1/redeem"):
            state["redeemed"] = json.loads(route.request.post_data or "{}").get("code")
            state["plan"] = "pro"
            await route.fulfill(status=200, headers=cors, body=json.dumps({
                "plan": "pro", "used": 0, "limit": 200, "until": 1800000000000, "free": 40, "pro": 200}))
        elif url.endswith("/v1/owner/codes"):
            state["owner_auth"] = route.request.headers.get("authorization")
            await route.fulfill(status=200, headers=cors, body=json.dumps({"codes": ["STARK-ABCD-EFGH-JKMN"]}))
        else:
            await route.fulfill(status=404, headers=cors, body="{}")
    await ctx.route("https://stark.idarb333.workers.dev/**", server)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await page.goto(f"http://127.0.0.1:{PORT}/")
    await page.wait_for_timeout(500)
    await page.fill("#input", "مرحبا")
    await page.click("#send")
    await page.wait_for_selector(".msg.bot .note.error", timeout=10000)
    note = await page.locator(".msg.bot .note.error").last.inner_text()
    check("40" in note and "Premium" in note, f"[subscribe] the limit is explained ({note})")
    btn = page.locator(".msg.bot .note-action")
    check(await btn.count() == 1, "[subscribe] a Subscribe button sits under it")
    await page.screenshot(path=str(HERE / "tests" / "sub-limit.png"))
    await btn.click()
    await page.wait_for_timeout(500)
    check(await page.locator("#premium").is_visible(), "[subscribe] it opens the Premium offer at once")
    check("Unlimited" in await page.locator("#premium").inner_text(), "[subscribe] Premium is unlimited")
    check("40" in await page.locator("#pm-used").inner_text(), "[subscribe] shows today's use")
    check(await page.locator("#pm-contact").is_visible(), "[subscribe] shows how to reach the owner")
    check("5$" in await page.locator("#pm-price").inner_text(), "[subscribe] shows the price")
    await page.screenshot(path=str(HERE / "tests" / "sub-page.png"))
    await page.fill("#pm-code", "stark-abcd-efgh-jkmn")
    await page.click("#pm-redeem")
    await page.wait_for_timeout(500)
    check(state["redeemed"] == "stark-abcd-efgh-jkmn", "[subscribe] the code goes to the server")
    check(await page.locator("#pm-active").is_visible(), "[subscribe] the offer now shows a subscriber")
    await page.keyboard.press("Escape")
    await page.wait_for_timeout(400)
    await page.evaluate("openSettings('sub')")
    await page.wait_for_timeout(500)
    check(await page.locator("#plan-card.pro").count() == 1, "[subscribe] the subscription page shows a subscriber too")
    check("بلا حد" in await page.locator("#plan-detail").inner_text(), "[subscribe] with unlimited messages")
    await page.screenshot(path=str(HERE / "tests" / "sub-pro.png"))

    await page.click("#owner-open")
    await page.wait_for_timeout(300)
    check(await page.locator("#owner-new").is_visible(), "[owner] starts by making an owner key")
    await page.click("#owner-new")
    key = await page.evaluate("JSON.parse(localStorage.getItem('stark.settings')).ownerKey")
    check(key.startswith("stark-owner-") and len(key) > 40, "[owner] a long random owner key is made on the phone")
    check(await page.locator("#owner-copy").is_visible(), "[owner] the key can be copied for GitHub")
    await page.click("#owner-make")
    await page.wait_for_timeout(500)
    check(state["owner_auth"] == "Bearer " + key, "[owner] the key goes only to the code-making request")
    check(await page.locator("#owner-codes .code-row").count() == 1, "[owner] the new code is listed")
    check("STARK-ABCD-EFGH-JKMN" in await page.locator("#owner-codes").inner_text(), "[owner] with its text")
    await page.screenshot(path=str(HERE / "tests" / "sub-owner.png"))
    check(not errors, f"[subscribe] no page errors {errors}")
    await b.close()


async def main():
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                              cwd=HERE / "www", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            await run(p, "iphone", {"width": 428, "height": 926},
                      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")
            await run(p, "android", {"width": 412, "height": 915},
                      "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36")
            await run_english(p)
            await run_subscription(p)
    finally:
        server.terminate()
    print("FAILED:", failures if failures else "none")
    sys.exit(1 if failures else 0)


asyncio.run(main())
