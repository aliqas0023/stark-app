"""The phone pictures on Stark's website: the app itself, with made-up people and answers.
Arabic ones in the folder, English ones in its "en".
Run: python3 scripts/site-shots.py [folder]   (default: site/shots)"""
import asyncio
import json
import subprocess
import sys
import time
from datetime import datetime
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "site" / "shots"
PORT, W, H = 8811, 390, 800
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}

AR = dict(
    ui="ar", locale="ar-IQ", zone="Asia/Baghdad", off="+03:00", folder="", name="سارة", city="بغداد", country="IQ", at=(33.3, 44.4),
    news=[("افتتاح معرض الكتاب ببغداد بمشاركة 400 دار نشر", "وكالة الرافدين"), ("أمطار خفيفة متوقعة نهاية الأسبوع", "أخبار دجلة"),
          ("طلاب من البصرة يفوزون بمسابقة الروبوتات", "صحيفة النخيل")],
    events=(("محاضرة رياضيات", "10:00", "11:30"), ("موعد الأسنان", "16:30", "17:00")), tasks=("تسليم تقرير المختبر", "شراء هدية لماما"),
    ask="باچر امتحان فيزياء وما دارس شي، شسوي؟", last="أختبرك", title="قوانين الحركة",
    game=("سويلي لعبة ألگط بيها النجوم", "خلصت! اضغط «تشغيل»:", "حرّك السلة والگط النجوم"), job="رتبلي صور التنزيلات باللابتوب",
    study="""ولا يهمك، وقتك يكفي إذا مشيت بالترتيب 💪

1. **ساعة:** قوانين الحركة، لأن عليها أكثر الأسئلة.
2. **نص ساعة:** حل سؤالين من كل فصل.
3. **ربع ساعة:** راجع القوانين وانت ماشي.

> [!TIP]
> نام زين. النوم يثبّت اللي قريته.

تريد أسويلك أسئلة أختبرك بيها؟""",
    guide="""# قوانين الحركة

ملخص سريع قبل الامتحان، بيه القوانين ومثال محلول.

## 1. القوانين الأساسية

| القانون | شنو يعني |
|---|---|
| $v = v_0 + at$ | السرعة بعد زمن $t$ |
| $x = v_0 t + \\frac{1}{2}at^2$ | المسافة المقطوعة |
| $F = ma$ | القوة تساوي الكتلة في التعجيل |

## 2. مثال محلول

سيارة تبدي من السكون بتعجيل $a = 2$ م/ث². شكد تقطع بعد 5 ثواني؟

$$x = \\frac{1}{2}(2)(5)^2 = 25 \\text{ m}$$

> [!RESULT]
> المسافة 25 متر.

## 3. أخطاء تتكرر

- نسيان تحويل كم/ساعة إلى م/ث (اقسم على 3.6).
- استخدام الكتلة بالغرام بدل الكيلوغرام.
- نسيان الإشارة السالبة وقت التباطؤ.

> [!TIP]
> اكتب المعطيات أول شي، وبعدين اختار القانون.

## 4. مثال على القوة

صندوق كتلته 10 كغم، والقوة المحصلة عليه 30 نيوتن. شكد التعجيل؟

$$a = \\frac{F}{m} = \\frac{30}{10} = 3 \\text{ m/s}^2$$

> [!RESULT]
> التعجيل 3 م/ث².

## 5. أسئلة تدرّب عليها

1. سيارة سرعتها 20 م/ث وقفت بعد 4 ثواني. شكد التعجيل؟
2. حجر وقع من ارتفاع 45 متر. بعد شكد يوصل الأرض؟
""",
    laptop="""لگيت 214 صورة بالتنزيلات ورتبتهم بمجلدات حسب الشهر:

- **تشرين الثاني:** 96 صورة
- **كانون الأول:** 118 صورة

ما حذفت شي. تريد أشيل الصور المكررة؟""")

EN = dict(
    ui="en", locale="en-GB", zone="Europe/London", off="+00:00", folder="en", name="Sara", city="London", country="GB", at=(51.5, -0.1),
    news=[("New riverside library opens to the public", "Daily Harbour"), ("Light rain expected by the weekend", "Northside News"),
          ("Students win the national robotics cup", "City Herald")],
    events=(("Maths lecture", "10:00", "11:30"), ("Dentist", "16:30", "17:00")), tasks=("Hand in the lab report", "Buy a gift for Mum"),
    ask="Physics exam tomorrow and I haven't started. Help?", last="quiz you", title="Laws of motion",
    game=("Make me a game where I catch stars", "Done! Tap Run:", "Move the basket, catch the stars"), job="Sort the photos in Downloads on my laptop",
    study="""You still have time if you go in order 💪

1. **One hour:** the laws of motion. Most questions come from there.
2. **Half an hour:** two problems from each chapter.
3. **15 minutes:** go over the formulas while you walk.

> [!TIP]
> Sleep well. It fixes what you studied.

Want me to quiz you?""",
    guide="""# Laws of motion

A quick summary before the exam, with the formulas and a solved example.

## 1. The main formulas

| Formula | What it gives |
|---|---|
| $v = v_0 + at$ | Speed after time $t$ |
| $x = v_0 t + \\frac{1}{2}at^2$ | Distance covered |
| $F = ma$ | Force is mass times acceleration |

## 2. A solved example

A car starts from rest with $a = 2$ m/s². How far does it go in 5 seconds?

$$x = \\frac{1}{2}(2)(5)^2 = 25 \\text{ m}$$

> [!RESULT]
> The distance is 25 metres.

## 3. Common mistakes

- Forgetting to change km/h to m/s (divide by 3.6).
- Using grams instead of kilograms.
- Forgetting the minus sign when slowing down.

> [!TIP]
> Write what you are given first, then choose the formula.

## 4. An example with force

A 10 kg box is pushed with a net force of 30 N. What is its acceleration?

$$a = \\frac{F}{m} = \\frac{30}{10} = 3 \\text{ m/s}^2$$

> [!RESULT]
> The acceleration is 3 m/s².

## 5. Practice

1. A car at 20 m/s stops in 4 seconds. What is its acceleration?
2. A stone falls from 45 metres. How long until it lands?
""",
    laptop="""I found 214 photos in Downloads and sorted them into folders by month:

- **November:** 96 photos
- **December:** 118 photos

Nothing was deleted. Should I remove the duplicates?""")

GAME = """<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Stars</title><style>
body{margin:0;height:100vh;overflow:hidden;background:linear-gradient(#0d1140,#3a1c6b 60%,#8a3b7d);font-family:sans-serif}canvas{display:block}</style></head><body><canvas id="c"></canvas><script>
const c=document.getElementById('c'),x=c.getContext('2d'),W=c.width=innerWidth,H=c.height=innerHeight;
let s=7;const r=()=>(s=(s*16807)%2147483647)/2147483647;
for(let i=0;i<70;i++){x.fillStyle='rgba(255,255,255,'+(.2+r()*.6)+')';x.fillRect(r()*W,r()*H*.75,2,2)}
x.fillStyle='#ffe9a8';x.beginPath();x.arc(W*.8,120,38,0,7);x.fill();x.fillStyle='#191650';x.beginPath();x.arc(W*.8-15,110,33,0,7);x.fill();
const star=(a,b,q,f)=>{x.save();x.translate(a,b);x.rotate(f);x.shadowColor='#ffd34d';x.shadowBlur=22;x.fillStyle='#ffd34d';x.beginPath();for(let i=0;i<10;i++){const d=i%2?q*.46:q,k=i*Math.PI/5-Math.PI/2;x.lineTo(d*Math.cos(k),d*Math.sin(k))}x.closePath();x.fill();x.restore()};
[[70,210,20,.2],[190,150,15,.5],[285,290,24,-.2],[120,370,17,.1],[235,430,21,.4],[330,480,14,.2]].forEach(a=>star(...a));
x.fillStyle='#2a1450';x.beginPath();x.moveTo(0,H-70);for(let i=0;i<=8;i++)x.quadraticCurveTo(W/8*(i-.5),H-(i%2?120:80),W/8*i,H-80);x.lineTo(W,H);x.lineTo(0,H);x.fill();
const bx=W*.6,by=H-150;x.fillStyle='#4fe3f0';x.beginPath();x.moveTo(bx-52,by);x.lineTo(bx+52,by);x.lineTo(bx+36,by+50);x.lineTo(bx-36,by+50);x.closePath();x.fill();x.strokeStyle='#0b4a63';x.lineWidth=3;for(let i=-2;i<3;i++){x.beginPath();x.moveTo(bx+i*19,by+4);x.lineTo(bx+i*14,by+46);x.stroke()}
star(bx-18,by-8,15,.3);star(bx+16,by-6,13,-.3);
x.fillStyle='#fff';x.textAlign='center';x.font='700 30px sans-serif';x.fillText('24 ⭐',W/2,56);x.font='16px sans-serif';x.fillStyle='#d9ccf5';x.fillText('HINT',W/2,86);
</script></body></html>"""


async def pictures(p, L):
    out = OUT / L["folder"]
    out.mkdir(parents=True, exist_ok=True)
    day = datetime.now(ZoneInfo(L["zone"])).strftime("%Y-%m-%d")
    rss = "<rss><channel>" + "".join(f'<item><title>{t} - {s}</title><link>https://news.google.com/rss/articles/{i}</link><source url="x">{s}</source></item>'
                                     for i, (t, s) in enumerate(L["news"])) + "</channel></rss>"
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
    ctx = await b.new_context(viewport={"width": W, "height": H}, is_mobile=True, has_touch=True, device_scale_factor=2,
                              locale=L["locale"], timezone_id=L["zone"], permissions=["microphone"],
                              user_agent="Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140 Mobile")
    await ctx.add_init_script("""if (window === window.top && !localStorage.getItem('stark.settings')) {
        localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: '%s', userName: '%s', city: '%s', peek: 'fox',
          perms: { calendar: 'always', tasks: 'always', gmail: 'always', drive: 'always' }, deviceId: '0f8c2a5e-4b1d-4c7e-9a33-6d2f1b0e7c11' }));
        localStorage.setItem('stark.google', JSON.stringify({ refresh: '1//r', access: 'ya29.t', exp: Date.now() + 3600e3, email: 'sara@example.com' })); }""" % (L["ui"], L["name"], L["city"]))

    async def outside(route):
        url, body = route.request.url, "{}"
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers=CORS)
        if "geocoding" in url:
            body = json.dumps({"results": [{"name": L["city"], "country_code": L["country"], "latitude": L["at"][0], "longitude": L["at"][1]}]})
        elif "open-meteo" in url:
            body = json.dumps({"current": {"temperature_2m": 17.6, "weather_code": 2}, "daily": {"temperature_2m_max": [19.2], "temperature_2m_min": [8.7]}})
        elif "news.google" in url:
            body = rss
        elif "calendarList" in url:
            body = json.dumps({"items": [{"id": "me", "summary": "Me", "primary": True}]})
        elif "/events" in url:
            body = json.dumps({"items": [{"summary": s, "start": {"dateTime": f"{day}T{h}:00{L['off']}"}, "end": {"dateTime": f"{day}T{e}:00{L['off']}"}}
                                         for s, h, e in L["events"]]})
        elif "tasks.googleapis" in url:
            body = json.dumps({"items": [{"id": "L", "title": "My"}]} if url.split("?")[0].endswith("lists") else
                              {"items": [{"title": t, "status": "needsAction"} for t in L["tasks"]]})
        elif "gmail" in url:
            body = json.dumps({"messages": []})
        else:
            return await route.fulfill(status=404, headers=CORS, body="{}")
        await route.fulfill(status=200, headers=CORS, body=body)
    await ctx.route(lambda u: "127.0.0.1" not in u, outside)

    async def save(page, name):
        await page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        png = await page.screenshot(animations="disabled")
        Image.open(BytesIO(png)).convert("RGB").save(out / f"{name}.webp", quality=84, method=6)
        print(L["ui"], name, (out / f"{name}.webp").stat().st_size // 1024, "KB")

    async def fresh():
        page = await ctx.new_page()
        page.on("pageerror", lambda e: print("  page error:", e))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")
        return page

    page = await fresh()
    await page.wait_for_function("t => document.querySelector('#today').innerText.includes(t)", arg=L["events"][0][0])
    await page.wait_for_timeout(900)
    await save(page, "today")

    # a chat, with the character cheering over the box
    await page.evaluate("t => { Brain.answer = async function* () { yield { type: 'source', provider: 'groq' }; yield { type: 'text', text: t }; }; }", L["study"])
    await page.fill("#input", L["ask"])
    await page.locator("#send").tap()
    await page.wait_for_function("t => document.querySelector('.log').innerText.includes(t)", arg=L["last"], timeout=20000)
    await page.evaluate("document.querySelector('#input').focus()")
    await page.wait_for_function("document.querySelector('.peek').dataset.mood !== 'away'", timeout=6000)
    await page.wait_for_timeout(900)
    await save(page, "chat")
    await page.close()

    # the study guide as a PDF, open in the app
    page = await fresh()
    await page.evaluate("([title, md]) => showPdf({ title, markdown: md })", [L["title"], L["guide"]])
    await page.wait_for_selector("#runner:not([hidden])", timeout=30000)
    await page.wait_for_timeout(2500)
    await save(page, "pdf")
    await page.evaluate("back()")

    # a game it wrote, running inside the app
    await page.evaluate("([ask, done, code]) => { addUser(ask); addBot(done + '\\n\\n```html\\n' + code + '\\n```', 'groq'); }", [*L["game"][:2], GAME.replace("HINT", L["game"][2])])
    await page.locator(".code .run").last.click()
    await page.wait_for_selector("#runner:not([hidden])")
    await page.wait_for_timeout(900)
    await save(page, "game")
    await page.close()

    # the characters
    page = await fresh()
    await page.evaluate("openSettings(); goPage('profile')")
    await page.wait_for_selector("#peek-pick button")
    await page.evaluate("document.querySelector('[data-peek=hijab]').scrollIntoView({ block: 'start' }); [...document.querySelectorAll('*')].forEach((e) => { if (e.scrollTop > 200) e.scrollTop -= 16; })")
    await page.wait_for_timeout(1200)
    await save(page, "characters")
    await page.close()

    # talking
    page = await fresh()
    await page.evaluate("startVoiceMode()")
    await page.wait_for_selector("#voice:not([hidden])")
    await page.wait_for_timeout(900)
    await save(page, "voice")
    await page.close()

    # the laptop, asked from the phone
    page = await fresh()
    await page.evaluate("([ask, t]) => { addUser(ask); addBot(t, 'laptop'); }", [L["job"], L["laptop"]])
    await page.wait_for_timeout(900)
    await save(page, "laptop")
    await b.close()


async def main():
    async with async_playwright() as p:
        for words in (AR, EN):
            await pictures(p, words)


srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(.8)
try:
    asyncio.run(main())
finally:
    srv.kill()
