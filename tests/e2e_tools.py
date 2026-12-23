"""The new abilities in headless Chrome as a phone: Today summary, files, web search, pictures, Google with permission."""
import asyncio
import base64
import io
import json
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8793
failures = []
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "X-Stark-Left"}


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def sse_text(text):
    chunks = [text[i:i + 8] for i in range(0, len(text), 8)]
    body = "".join(f"data: {json.dumps({'choices': [{'delta': {'content': c}}]})}\n\n" for c in chunks)
    return body + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'


def sse_tool(name, args, call_id="call_1"):
    first = {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": call_id, "type": "function",
                                                    "function": {"name": name, "arguments": ""}}]}}]}
    arg = json.dumps(args, ensure_ascii=False)
    rest = [{"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": arg[:6]}}]}}]},
            {"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": arg[6:]}}]}}]},
            {"choices": [{"delta": {}, "finish_reason": "tool_calls"}]}]
    return "".join(f"data: {json.dumps(c, ensure_ascii=False)}\n\n" for c in [first] + rest) + "data: [DONE]\n\n"


def tiny_jpeg():
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 30, 30)).save(buf, "JPEG")
    return base64.b64encode(buf.getvalue()).decode()


DDG = """<div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnews.example.com%2Fgold">سعر الذهب اليوم</a>
<a class="result__snippet" href="x">الذهب عند 2650 دولار</a></div>"""
RSS = """<rss><channel><item><title>افتتاح جسر جديد - الشرق</title><link>https://news.google.com/rss/articles/A</link><source url="x">الشرق</source></item>
<item><title>ارتفاع أسعار النفط - رويترز</title><link>https://news.google.com/rss/articles/B</link><source url="y">رويترز</source></item></channel></rss>"""


async def main_flow(p):
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = await b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, device_scale_factor=3,
                              locale="ar-IQ", timezone_id="Europe/Istanbul")
    seen = {"groq": [], "image": 0, "drive": 0, "events_post": [], "google": []}
    await ctx.add_init_script("""
      // only the app's own page: the box that runs what Stark builds has no storage of its own
      if (window === window.top && !localStorage.getItem('stark.settings')) {
        localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: 'ar', deviceId: '0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11' }));
        localStorage.setItem('stark.google', JSON.stringify({ refresh: '1//r', access: 'ya29.t', exp: Date.now() + 3600e3, email: 'ali@example.com' }));
      }""")

    async def groq(route):
        body = json.loads(route.request.post_data or "{}")
        seen["groq"].append(body)
        last = body["messages"][-1]
        if last["role"] == "tool" and "Part 1 is added" in last["content"]:
            # a brain that renames the second part and skips question 2
            await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", **CORS}, body=sse_tool(
                "make_pdf", {"title": "حلول - الجزء الثاني", "content": "## 3. ثالث\nج\n\n## الخلاصة\n| س | ج |", "part": 2, "last": True}))
            return
        if last["role"] == "tool" and "Not finished" in last["content"]:
            await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", **CORS}, body=sse_tool(
                "make_pdf", {"title": "حلول", "content": "## 2. ثاني\nب", "part": 3, "last": True}))
            return
        if last["role"] == "tool":
            text = "النتيجة: " + last["content"][:80]
        else:
            u = last["content"] if isinstance(last["content"], str) else last["content"][0]["text"]
            tools = {"ابحث": ("web_search", {"query": "سعر الذهب"}), "ارسم": ("make_image", {"prompt": "a red apple"}),
                     "عدّل الصورة": ("make_image", {"prompt": "the same apple, now green", "edit": True}),
                     "مواعيدي": ("calendar_events", {}), "ملفاتي": ("drive_search", {"query": "report"}),
                     "ضيف موعد": ("calendar_add_event", {"title": "Dentist", "start": "2026-12-22T15:00"}),
                     "ملف pdf": ("make_pdf", {"title": "ملخص المصفوفات", "content": "# ملخص\n\nالمحددة $\\det A = 0$"}),
                     "كل الأسئلة": ("make_pdf", {"title": "حلول - الجزء الأول", "content": "# حلول\n\n## 1. أول\nأ", "part": 1, "total": 3})}
            hit = next((v for k, v in tools.items() if k in u), None)
            if hit:
                await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", **CORS}, body=sse_tool(*hit))
                return
            text = "قرأت الملف" if "Attached file" in u else "هلا"
        await route.fulfill(status=200, headers={"Content-Type": "text/event-stream", **CORS}, body=sse_text(text))
    await ctx.route("https://api.groq.com/**", groq)

    async def server(route):
        url = route.request.url
        if url.endswith("/v1/where"):
            await route.fulfill(status=200, headers=CORS, body=json.dumps({"country": "TR", "city": "Ankara", "lat": 39.93, "lon": 32.86}))
        elif url.endswith("/v1/image"):
            seen["image"] += 1
            seen.setdefault("image_bodies", []).append(json.loads(route.request.post_data or "{}"))
            await route.fulfill(status=200, headers={**CORS, "X-Stark-Left": "4"}, body=json.dumps({"image": tiny_jpeg()}))
        else:
            await route.fulfill(status=404, headers=CORS, body="{}")
    await ctx.route("https://stark.idarb333.workers.dev/**", server)
    await ctx.route("https://api.open-meteo.com/**", lambda r: r.fulfill(status=200, headers=CORS, body=json.dumps(
        {"current": {"temperature_2m": 17.6, "weather_code": 2}, "daily": {"temperature_2m_max": [21.2], "temperature_2m_min": [8.7]}})))
    await ctx.route("https://news.google.com/**", lambda r: r.fulfill(status=200, headers=CORS, body=RSS))
    await ctx.route("https://html.duckduckgo.com/**", lambda r: r.fulfill(status=200, headers=CORS, body=DDG))

    async def google_api(route):
        url = route.request.url
        seen["google"].append(url)
        if route.request.method == "OPTIONS":
            await route.fulfill(status=204, headers=CORS)
            return
        if "calendarList" in url:
            data = {"items": [{"id": "primary@x", "summary": "Me", "primary": True}]}
        elif "/events" in url and route.request.method == "POST":
            seen["events_post"].append(json.loads(route.request.post_data))
            data = {"summary": "Dentist", "htmlLink": "https://calendar/x"}
        elif "/events" in url:
            data = {"items": [{"summary": "اجتماع العمل", "start": {"dateTime": "2026-12-20T15:00:00+03:00"}, "end": {"dateTime": "2026-12-20T16:00:00+03:00"}}]}
        elif "tasks" in url and "/lists" in url and "/tasks" not in url.split("/lists")[-1]:
            data = {"items": [{"id": "L1", "title": "My"}]}
        elif "tasks" in url:
            data = {"items": [{"title": "شراء خبز", "status": "needsAction"}]}
        elif "drive" in url:
            seen["drive"] += 1
            data = {"files": []}
        elif "/messages/" in url:
            data = {"id": "m1", "payload": {"headers": [{"name": "Subject", "value": "فاتورة البنك"}, {"name": "From", "value": "Bank <b@x>"}]}, "labelIds": ["UNREAD"]}
        else:
            data = {"messages": [{"id": "m1"}]}
        await route.fulfill(status=200, headers=CORS, body=json.dumps(data, ensure_ascii=False))
    for host in ["https://www.googleapis.com/**", "https://tasks.googleapis.com/**", "https://gmail.googleapis.com/**"]:
        await ctx.route(host, google_api)

    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(f"http://127.0.0.1:{PORT}/")
    await page.wait_for_selector("#today .today-weather", timeout=8000)
    today = await page.locator("#today").inner_text()
    check("18°" in today and "غائم جزئياً" in today and "Ankara" in today, "[today] weather for where the phone is")
    check("افتتاح جسر جديد" in today and "أخبار تركيا" in today, "[today] news for the person's country")
    check("اعرض مواعيدي" in today, "[today] Google parts wait for permission")
    check(not any("calendar" in u for u in seen["google"]), "[today] nothing read from Google before asking")
    await page.screenshot(path=str(HERE / "tests" / "tools-today-before.png"))
    await page.locator("#today .cta").click()
    await page.wait_for_selector("#sheet:not([hidden])")
    sheet = await page.locator("#sheet").inner_text()
    check("التقويم" in sheet and "المهام" in sheet and "Drive" not in sheet and "مرة واحدة" in sheet, "[today] one question for all of Google")
    check("هذه المرة" not in sheet, "[today] no 'this time only' choice")
    await page.screenshot(path=str(HERE / "tests" / "tools-permission.png"))
    await page.locator("#sheet-body button", has_text="اسمح").first.click()
    await page.wait_for_function("document.querySelector('#today').innerText.includes('اجتماع العمل')", timeout=8000)
    today = await page.locator("#today").inner_text()
    check("15:00" in today and "شراء خبز" in today and "فاتورة البنك" in today, "[today] events, tasks and important mail after allowing")
    kept = await page.evaluate("JSON.parse(localStorage.getItem('stark.settings')).perms")
    check(kept == {"calendar": "always", "tasks": "always", "gmail": "always", "drive": "always"}, f"[today] allowed for good, all four ({kept})")
    await page.screenshot(path=str(HERE / "tests" / "tools-today-after.png"))

    # a photo can be attached (and removed)
    png = HERE / "tests" / "fixtures" / "photo.png"
    Image.new("RGB", (40, 30), (10, 120, 200)).save(png)
    await page.set_input_files("#file-photo", str(png))
    await page.wait_for_selector("#previews .thumb", timeout=5000)
    check(True, "[files] a photo shows as a preview")
    await page.locator("#previews .thumb button").click()

    # a PDF is read on the phone and goes with the message
    await page.set_input_files("#file-doc", str(HERE / "tests" / "fixtures" / "sample.pdf"))
    await page.wait_for_selector("#previews .file-chip", timeout=10000)
    check("sample.pdf" in await page.locator("#previews").inner_text(), "[files] the PDF shows as a chip")
    await page.fill("#input", "لخّص هذا")
    await page.click("#send")
    await page.wait_for_function("document.querySelectorAll('.msg.bot .acts button').length >= 2", timeout=10000)
    sent = seen["groq"][-1]["messages"][-1]["content"]
    check("[Attached file: sample.pdf (PDF, 2 pages)]" in sent and "gold price report" in sent, "[files] the brain receives the file's text")
    check(await page.locator(".msg.user .file-chip").count() == 1, "[files] the message shows the file")
    check(await page.locator(".msg.bot .body").last.inner_text() == "قرأت الملف", "[files] answered about the file")

    async def ask(text, wait_for=None):
        await page.fill("#input", text)
        await page.click("#send")
        await page.wait_for_function("!document.querySelector('.send').getAttribute('aria-label').includes(I18n.t('stop'))"
                                     " && document.querySelectorAll('.msg.bot').length > 0", timeout=10000)
        await page.wait_for_timeout(700)
        return await page.locator(".msg.bot .body").last.inner_text()

    await page.click("#new-chat")
    answer = await ask("ابحث عن سعر الذهب")
    tool_msg = seen["groq"][-1]["messages"][-1]
    check(tool_msg["role"] == "tool" and "news.example.com/gold" in tool_msg["content"], "[search] results go back to the brain")
    check(answer.startswith("النتيجة:") and "سعر الذهب" in answer, f"[search] then it answers ({answer[:60]})")
    check("web_search" in [t["function"]["name"] for t in seen["groq"][-2]["tools"]], "[search] the brain was offered web search")

    answer = await ask("ارسم تفاحة حمرة")
    check(seen["image"] == 1, "[picture] drawn by Stark's server")
    check(await page.locator(".msg.bot .made img").count() == 1, "[picture] shown in the chat")
    check(await page.locator(".msg.bot .pic-save").count() == 1 and await page.locator(".msg.bot .pic-edit").count() == 1,
          "[picture] it has Save and Change buttons")
    await page.locator(".msg.bot .pic-edit").last.click()
    check((await page.input_value("#input")).startswith("عدّل الصورة"), "[picture] Change starts a message to change it")
    stored = await page.evaluate("JSON.parse(localStorage.getItem('stark.chats'))[0].messages.at(-1).pictures.length")
    check(stored == 1, "[picture] kept with the chat")
    await page.screenshot(path=str(HERE / "tests" / "tools-picture.png"))
    await ask("عدّل الصورة: خليها خضرة")
    bodies = seen.get("image_bodies", [])
    check(len(bodies) == 2 and bodies[1].get("image") and not bodies[0].get("image"),
          "[picture] a change sends the earlier picture to be changed")

    answer = await ask("سويلي ملف pdf ملخص")
    check(await page.locator(".msg.bot .doc-card").count() == 1, "[pdf] the brain's PDF shows as a card in the answer")
    check("ملخص المصفوفات" in await page.locator(".msg.bot .doc-card").last.inner_text(), "[pdf] the card has the file's name")
    stored = await page.evaluate("JSON.parse(localStorage.getItem('stark.chats'))[0].messages.at(-1).docs")
    check(stored and stored[0]["title"] == "ملخص المصفوفات", "[pdf] kept with the chat")
    check("make_pdf" in [t["function"]["name"] for t in seen["groq"][-1]["tools"]], "[pdf] the brain was offered PDF making")
    check("جهّزتلك الملف" in answer, f"[pdf] a finished file ends the answer with one short line ({answer[:60]})")

    answer = await ask("حل كل الأسئلة بملف")
    cards = page.locator(".msg.bot").last.locator(".doc-card")
    check(await cards.count() == 1, "[pdf parts] renamed parts still make one file")
    check("يكتب" not in await cards.last.inner_text(), "[pdf parts] the card no longer says it is writing")
    md = await page.evaluate("JSON.parse(localStorage.getItem('stark.chats'))[0].messages.at(-1).docs[0].markdown")
    heads = [l for l in md.split("\n") if l.startswith("#")]
    check(heads == ["# حلول", "## 1. أول", "## 2. ثاني", "## 3. ثالث", "## الخلاصة"], f"[pdf parts] the skipped question was written and put in order {heads}")

    answer = await ask("شنو مواعيدي اليوم")
    check(await page.locator("#sheet").is_hidden(), "[google] calendar already allowed: no question")
    check("اجتماع العمل" in answer, "[google] answers from the calendar")

    await ask("دور بملفاتي")
    check(await page.locator("#sheet").is_hidden(), "[google] allowed once for all: Drive doesn't ask either")
    check(seen["drive"] >= 1, "[google] Drive was searched")

    # settings: the Google page shows the account and what was allowed; one tap turns a kind off
    await page.click("#open-side")
    await page.wait_for_timeout(300)
    await page.click("#open-settings")
    check("ali@example.com" in await page.locator("#row-google").inner_text(), "[settings] the linked account is shown")
    await page.click('[data-go="google"]')
    perms = await page.locator("#perm-list").inner_text()
    check(perms.count("مسموح دائماً") == 4, "[settings] all four allowed after the one answer")
    await page.screenshot(path=str(HERE / "tests" / "tools-google-page.png"))
    await page.locator("#perm-list .row", has_text="ملفات Drive").click()
    check(await page.evaluate("JSON.parse(localStorage.getItem('stark.settings')).perms.drive") is None, "[settings] tap turns a kind off")
    check("غير مسموح" in await page.locator("#perm-list").inner_text(), "[settings] and shows it off")
    await page.keyboard.press("Escape")
    await page.click('[data-go="today"]')
    await page.wait_for_timeout(500)
    check("Ankara" in await page.locator("#today-where").inner_text(), "[settings] the Today page shows the place")
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")

    # a kind turned off asks again; "Don't allow" leaves Google untouched
    drive_before = seen["drive"]
    page_asks = page.locator("#sheet:not([hidden])")
    await page.fill("#input", "دور بملفاتي")
    await page.click("#send")
    await page_asks.wait_for(timeout=8000)
    check("مرة واحدة" in await page.locator("#sheet").inner_text(), "[google] a kind turned off asks again, once")
    await page.locator("#sheet-body button", has_text="لا تسمح").click()
    await page.wait_for_timeout(1200)
    check(seen["drive"] == drive_before, "[google] 'Don't allow' means Drive is not touched")
    check("did not allow" in seen["groq"][-1]["messages"][-1]["content"], "[google] and the brain is told")

    # adding an event: the calendar is still allowed, so no question; but what will be added is always shown first
    await page.fill("#input", "ضيف موعد طبيب الأسنان")
    await page.click("#send")
    await page.wait_for_function("document.querySelector('#sheet').innerText.includes('Dentist')", timeout=8000)
    check("2026-12-22 15:00" in await page.locator("#sheet").inner_text(), "[google] the event is shown before adding")
    await page.screenshot(path=str(HERE / "tests" / "tools-confirm.png"))
    await page.locator("#sheet-body button", has_text="أضف").click()
    await page.wait_for_timeout(1200)
    check(len(seen["events_post"]) == 1 and seen["events_post"][0]["summary"] == "Dentist", "[google] added only after 'Add'")
    check(not errors, f"[tools] no page errors {errors}")
    await b.close()


async def main():
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                              cwd=HERE / "www", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        async with async_playwright() as p:
            await main_flow(p)
    finally:
        server.terminate()
    print("FAILED:", failures if failures else "none")
    sys.exit(1 if failures else 0)


asyncio.run(main())
