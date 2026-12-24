"""Deep research, skills and the work Stark does by himself, on a phone's screen: Android in Arabic, iPhone in English.
The brain, the web and the phone's notifications are stood in for; everything else is the app itself.
Run: python3 tests/e2e_more.py <folder for pictures> <a skill's words as {"url", "text"}>"""
import asyncio, json, re, subprocess, sys, time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
SKILL = json.loads(Path(sys.argv[2]).read_text())
PORT = 8798
FAILS = []
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "X-Stark-Left"}


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)


STAND_INS = """
window.__n = { scheduled: [], cancelled: [], on: {} };
window.Capacitor = { getPlatform: () => '%s', isNativePlatform: () => true, isPluginAvailable: () => false, convertFileSrc: (u) => u, Plugins: {
  App: { getInfo: async () => ({ version: '1.0.40', build: '40' }), addListener: () => ({ remove() {} }) },
  StarkWeb: { info: async () => ({ nativeApi: 5, path: '' }), useBundle: async () => {}, useBuiltIn: async () => {} },
  LocalNotifications: {
    checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }),
    schedule: async ({ notifications }) => { __n.scheduled.push(...notifications); return { notifications }; },
    getPending: async () => ({ notifications: __n.scheduled.slice() }),
    cancel: async ({ notifications }) => { const ids = notifications.map((x) => x.id); __n.scheduled = __n.scheduled.filter((x) => !ids.includes(x.id)); },
    addListener: (name, fn) => { __n.on[name] = fn; return { remove() {} }; } } } };
"""
ARABIC_LEFT = """() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const e = w.currentNode.parentElement; if (/[\\u0600-\\u06ff]/.test(w.currentNode.textContent) && e.checkVisibility() && !e.closest('.msg, .side-list')) out.push(w.currentNode.textContent.trim().slice(0, 60)); } return out; }"""
WIDE = """() => [...document.querySelectorAll('#over *, .composer *')].filter((e) => e.checkVisibility() && !e.closest('.ex-tabs, .extras, .previews') && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)).map((e) => e.className || e.tagName).slice(0, 5)"""


def sse(text):
    parts = [text[i:i + 14] for i in range(0, len(text), 14)]
    return "".join(f"data: {json.dumps({'choices': [{'delta': {'content': c}}]})}\n\n" for c in parts) + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'


async def phone(p, name, lang, size, platform):
    ar = lang == "ar"
    say = lambda a, e: a if ar else e   # noqa: E731
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = await b.new_context(viewport=size, is_mobile=True, has_touch=True, device_scale_factor=2, locale="ar-IQ" if ar else "en-GB", timezone_id="Europe/Istanbul")
    asked = []

    async def brain(route):
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers=CORS)
        body = json.loads(route.request.post_data)
        asked.append(body)
        rules = body["messages"][0]["content"]
        if rules.startswith("You plan research"):
            text = '{"questions": ["Where does it start?"], "searches": ["tigris length", "tigris source"]}'
        elif "writing a research report" in rules:
            text = say("طول نهر دجلة تقريباً **1,900 كم** [1]، وبعض المصادر الأحدث تكتب 1,750 كم [2]. ينبع من بحيرة هزار شرق تركيا [2].\n\n## الأرقام المهمة\n\n| الشي | الرقم |\n|---|---|\n| الطول | 1,900 كم [1] |\n| داخل العراق | 1,400 كم [3] |\n\n## شنو مو أكيد\n\nالفرق بالطول يجي من طريقة القياس [2].",
                       "The Tigris is about **1,900 km** long [1], and newer sources write 1,750 km [2]. It rises at Lake Hazar in eastern Turkey [2].\n\n## The numbers that matter\n\n| What | Number |\n|---|---|\n| Length | 1,900 km [1] |\n| Inside Iraq | 1,400 km [3] |\n\n## What is not certain\n\nThe difference comes from how it is measured [2].")
        elif "at the start of the day" in rules:
            text = say("صباح الخير علي. اليوم الجو بارد شوية، 12 درجة، فالبس شي دافي. ما عندك مواعيد، وأهم خبر افتتاح جسر جديد.", "Good morning, Ali. It is a cool 12 degrees, so take a jacket. You have no appointments, and the main news is a new bridge.")
        elif "short, clear Arabic name" in rules:
            names = list(json.loads(body["messages"][1]["content"]))
            text = json.dumps({n: {"title": "مهارة " + str(i + 1), "about": "تساعدك بشغلة وحدة وتسويها زين"} for i, n in enumerate(names)}, ensure_ascii=False)
        elif "swot-analysis" in rules:
            text = say("**نقاط القوة**: قريب من الطلاب.\n\n**نقاط الضعف**: المكان صغير.", "**Strengths**: close to students.\n\n**Weaknesses**: a small place.")
        else:
            text = say("هلا بيك.", "Hello there.")
        await route.fulfill(status=200, headers={**CORS, "Content-Type": "text/event-stream", "X-Stark-Left": "30"}, body=sse(text))

    async def web(route):
        u = urlsplit(route.request.url)
        if u.hostname == "api.you.com":
            q = parse_qs(u.query)["query"][0]
            n = {"tigris length": [1, 2], "tigris source": [2, 3]}.get(q, [4])
            rows = [{"title": {1: "Tigris River, Britannica", 2: "Tigris - Wikipedia", 3: "Rivers of Iraq"}.get(i, "News"), "url": f"https://site{i}.example/tigris", "snippets": [f"The Tigris river, source {i}"], "page_age": "2026-10-20"} for i in n]
            return await route.fulfill(status=200, headers=CORS, json={"results": {"web": rows}})
        await route.fulfill(status=200, headers=CORS, content_type="text/html", body="<article>" + "<p>The Tigris river is long and rises in Turkey, then flows through Iraq.</p>" * 12 + "</article>")

    await ctx.route("https://stark.idarb333.workers.dev/v1/chat/completions", brain)
    await ctx.route(re.compile(r"https://stark\.idarb333\.workers\.dev/(?!v1/chat).*"), lambda r: r.fulfill(status=200, headers=CORS, json={"plan": "free", "used": 3, "limit": 40, "city": "Istanbul", "country": "TR", "lat": 41, "lon": 29}))
    await ctx.route(re.compile(r"https://(api\.you\.com|site\d\.example)/.*"), web)
    await ctx.route("https://www.stark-ali.eu.cc/skills.json", lambda r: r.fulfill(status=200, headers=CORS, content_type="application/json", body=(ROOT / "site/skills.json").read_bytes()))
    await ctx.route("https://raw.githubusercontent.com/**", lambda r: r.fulfill(status=200, headers=CORS, body=SKILL["text"].encode()) if r.request.url == SKILL["url"] else r.fulfill(status=404, headers=CORS))
    await ctx.route("https://api.github.com/**", lambda r: r.fulfill(status=200, headers=CORS, json=[]))
    await ctx.route("https://api.open-meteo.com/**", lambda r: r.fulfill(status=200, headers=CORS, json={"current": {"temperature_2m": 12, "weather_code": 3}, "daily": {"temperature_2m_max": [14], "temperature_2m_min": [8]}}))
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.add_init_script(STAND_INS % platform)
    await page.add_init_script(f"if (window === top && !localStorage.getItem('stark.settings')) localStorage.setItem('stark.settings', JSON.stringify({{uiLang: '{lang}', userName: '{'علي' if ar else 'Ali'}', city: 'Istanbul', voiceV2: true}}))")
    await page.goto(f"http://127.0.0.1:{PORT}/")
    await page.wait_for_timeout(900)
    shot = lambda n: page.screenshot(path=OUT / f"{name}-{n}.png")   # noqa: E731

    async def settled():
        await page.wait_for_function("!state.busy", timeout=30000)
        await page.wait_for_function("document.querySelectorAll('.msg.bot .acts button').length > 0", timeout=20000)
        await page.wait_for_timeout(500)

    # ---- deep research
    await page.tap("#attach")
    await page.wait_for_timeout(350)
    await shot("1-plus")
    await page.tap(f"#sheet .choice:has-text('{say('بحث عميق', 'Deep research')}')")
    check(await page.locator("#extras .extra").count() == 1, f"{name}: a deep research waits as a chip over the words")
    await page.fill("#input", say("شكد طول نهر دجلة ومنين ينبع؟", "How long is the Tigris and where does it rise?"))
    await shot("2-deep-chip")
    await page.tap("#send")
    await settled()
    links = await page.eval_on_selector_all(".msg.bot .body a", "as => as.map(a => [a.textContent, a.href])")
    check(["1", "https://site1.example/tigris"] in [[t.strip("[]"), h] for t, h in links], f"{name}: a report with numbered links to its sources {links[:2]}")
    check(await page.locator(".msg.bot h2").count() == 3 and "\\[" not in await page.inner_text(".msg.bot .body"), f"{name}: its parts and the list of sources are drawn")
    check(len(asked) == 2 and await page.locator("#extras .extra").count() == 0, f"{name}: two messages of the day, and the chip is gone")
    await shot("3-report")
    await page.evaluate("document.querySelector('#log').scrollTop = 0")
    await page.wait_for_timeout(200)
    await shot("3b-report-top")

    # ---- skills
    await page.evaluate("newChat()")
    await page.tap("#open-side")
    await page.wait_for_timeout(400)
    await shot("4-side")
    await page.tap("#open-skills")
    await page.wait_for_selector("#over .mo-card")
    await page.wait_for_timeout(400)
    check(await page.locator("#over .mo-card").count() == 15, f"{name}: fifteen skills are ready")
    await shot("5-skills")
    await page.tap("#over .mo-tabs .ex-tab:nth-child(2)")
    await page.wait_for_selector("#over .mo-card[data-name]", timeout=20000)
    await page.wait_for_timeout(500)
    await shot("6-add")
    check(await page.evaluate(WIDE) == [], f"{name}: nothing leaves the screen {await page.evaluate(WIDE)}")
    if ar:
        await page.tap("#over .mo-more:has-text('المزيد')")   # the first ones have their Arabic names already
        await page.wait_for_selector(".mo-more:has-text('ترجم')", timeout=10000)
        await page.tap(".mo-more:has-text('ترجم')")
        await page.wait_for_function("document.querySelector('#over .mo-list').innerText.includes('مهارة 1')", timeout=10000)
        check(True, f"{name}: names turned into Arabic on request")
    await page.fill("#over .mo-search input", "swot analysis")
    await page.press("#over .mo-search input", "Enter")
    await page.wait_for_selector("[data-name='swot-analysis']")
    await page.tap("[data-name='swot-analysis'] .mini-btn")
    await page.wait_for_selector(".toast.acting button", timeout=10000)
    await shot("7-added")
    await page.tap(".toast.acting button")
    await page.wait_for_timeout(400)
    check(await page.evaluate("state.skill") == "swot-analysis" and await page.evaluate("Over.now()") == "", f"{name}: a skill from the list is added and ready for the message")
    await page.fill("#input", say("محل شاي صغير يم الجامعة", "a small tea shop near a university"))
    await page.tap("#send")
    await settled()
    last = asked[-1]["messages"]
    check('<skill name="swot-analysis">' in last[0]["content"] and "I picked the skill" in last[-1]["content"], f"{name}: the brain gets the skill, and is told he picked it")
    check(say("المهارة", "Skill") in await page.inner_text(".msg.user .with"), f"{name}: the message shows its skill")
    await shot("8-with-skill")
    await page.evaluate("newChat()")
    await page.fill("#input", "/")
    await page.wait_for_selector("#sheet:not([hidden]) .choice")
    await page.wait_for_timeout(300)
    await shot("9-slash")
    check(await page.locator("#sheet .choice").count() == 16, f"{name}: / opens the list of his skills")
    await page.evaluate("closeSheet()")
    # his own
    await page.evaluate("SkillsPage.open('write')")
    await page.fill("#over input >> nth=0", say("رد على زباين المحل", "Answer customers"))
    await page.fill("#over textarea", say("1. سلّم عليه باسمه", "1. Greet them"))
    await shot("a-write")
    await page.tap("#over .primary.wide")
    await page.wait_for_timeout(400)
    check(await page.locator("#over .mo-card").count() == 17, f"{name}: his own skill is kept")
    await page.tap("#over .mo-card:first-of-type .bin")
    await page.wait_for_timeout(150)
    await page.tap("#over .mo-card:first-of-type .bin")
    await page.wait_for_timeout(400)
    check(await page.locator("#over .mo-card").count() == 16, f"{name}: and deleted after asking")

    # ---- work by himself
    await page.evaluate("Over.close(); TasksPage.open()")
    await page.wait_for_timeout(400)
    await shot("b-tasks-empty")
    await page.tap("#over .ex-q.hue-0")
    await page.wait_for_timeout(400)
    await shot("c-form")
    check(await page.evaluate(WIDE) == [], f"{name}: the form fits the screen {await page.evaluate(WIDE)}")
    await page.tap("#over .primary.wide")
    await page.wait_for_selector("#over .mo-card.task")
    await page.tap("#over .ex-q.hue-1")
    await page.fill("#over textarea", say("خذ الدوا", "Take the medicine"))
    await page.select_option("#over select >> nth=1", "days")
    await page.tap("#over .mo-days .ex-tab:nth-child(6)")
    await page.tap("#over .primary.wide")
    await page.wait_for_timeout(500)
    got = await page.evaluate("__n.scheduled.map((x) => ({ body: x.body, on: x.schedule.on, task: !!x.extra.task }))")
    check(len(got) == 7 and got[0]["on"] == {"hour": 8, "minute": 0} and all(g["task"] for g in got) and "weekday" in got[1]["on"], f"{name}: the phone will show them at their time ({len(got)})")
    check(await page.evaluate("Reminders.list().then((l) => l.length)") == 0, f"{name}: they don't mix with the reminders")
    # a tap on the notification, with the app on another page
    await page.evaluate("Over.close(); showTab('explore')")
    before = len(asked)
    await page.evaluate("__n.on.localNotificationActionPerformed({ notification: __n.scheduled[0] })")
    await page.wait_for_function("state.chat && state.chat.title.startsWith('⏰')", timeout=20000)
    await page.wait_for_timeout(500)
    check(len(asked) == before + 1 and say("صباح الخير علي", "Good morning, Ali") in await page.inner_text("#log"), f"{name}: a tap on the notification brings the morning at once")
    await shot("d-morning")
    await page.evaluate("TasksPage.open()")
    await page.wait_for_timeout(400)
    await shot("e-tasks")
    check(await page.evaluate("Tasks.view().find((x) => x.kind === 'morning').last.ok"), f"{name}: the page shows what it said")
    # due while closed: done after opening
    await page.evaluate("""() => { const l = JSON.parse(localStorage.getItem('stark.tasks')); const m = l.find((x) => x.kind === 'morning'); const d = new Date(Date.now() - 3600e3); const p = (n) => String(n).padStart(2, '0');
        m.next = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; localStorage.setItem('stark.tasks', JSON.stringify(l)); }""")
    before = len(asked)
    await page.reload()
    await page.wait_for_selector(".toast.acting", timeout=20000)
    await shot("f-came-due")
    check(len(asked) == before + 1, f"{name}: what came due while he was closed is done when he opens, once")
    await page.evaluate("__n.scheduled = []; Tasks.view().forEach((x) => Tasks.save({ id: x.id, on: false }))")
    await page.wait_for_timeout(300)
    check(await page.evaluate("__n.scheduled.length") == 0, f"{name}: turned off, no notification stays")
    await page.evaluate("showTab('explore')")
    await page.wait_for_timeout(500)
    await page.evaluate("document.querySelector('.ex-quick').scrollIntoView({block: 'center'})")
    await page.wait_for_timeout(200)
    await shot("g-explore")
    if not ar:
        for go in ("SkillsPage.open('mine')", "SkillsPage.open('add')", "SkillsPage.open('link')", "SkillsPage.open('write')", "TasksPage.open()", "Over.close(); showTab('chat'); attachSheet()"):
            await page.evaluate(go)
            await page.wait_for_timeout(700)
            check(await page.evaluate(ARABIC_LEFT) == [], f"{name}: no Arabic left ({go}) {await page.evaluate(ARABIC_LEFT)}")
    check(errors == [], f"{name}: no errors in the page {errors[:3]}")
    await b.close()


async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(ROOT / "www")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            await phone(p, "android-ar", "ar", {"width": 412, "height": 892}, "android")
            await phone(p, "iphone-en", "en", {"width": 390, "height": 800}, "ios")
    finally:
        srv.terminate()
    print("ALL GOOD" if not FAILS else f"FAILED: {FAILS}")
    sys.exit(bool(FAILS))

asyncio.run(main())
