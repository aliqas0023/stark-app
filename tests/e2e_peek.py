"""The little character over the typing box: it comes when someone writes, watches the words, thinks, reads, cheers and leaves;
it never covers the answer's last words or the buttons, never takes the keyboard away, and can be changed or turned off."""
import asyncio
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8797
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
failures = []
LONG = "هذا جواب طويل حتى نشوف آخر الكلام وين يوصل. " * 60


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def mood(page, want, ms=3000):
    try:
        await page.wait_for_function("w => document.querySelector('.peek').dataset.mood === w", arg=want, timeout=ms)
        return True
    except Exception:
        print("   mood is", await page.evaluate("document.querySelector('.peek').dataset.mood"))
        return False


async def phone(p, name, w, h, scale, agent, lang):
    b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = await b.new_context(viewport={"width": w, "height": h}, is_mobile=True, has_touch=True, device_scale_factor=scale,
                              user_agent=agent, locale=lang)
    await ctx.route(lambda u: "127.0.0.1" not in u, lambda r: r.fulfill(status=404, headers={"Access-Control-Allow-Origin": "*"}, body="[]"))
    await ctx.add_init_script("if (window === window.top && !localStorage.getItem('stark.settings')) localStorage.setItem('stark.settings', "
                              "JSON.stringify({ groqKey: 'gsk_test', uiLang: '%s' }))" % lang[:2])
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(f"http://127.0.0.1:{PORT}/www/")
    await page.wait_for_selector(".peek[data-kind=inventor]", state="attached")
    # a brain the test holds: it says what it is told, when it is told
    await page.evaluate("""() => { const q = []; let wake = null;
        window.say = (ev) => { q.push(ev); if (wake) wake(); };
        Brain.answer = async function* ({ signal }) { signal.addEventListener('abort', () => wake && wake());
          for (;;) { while (!q.length) { if (signal.aborted) return; await new Promise((r) => { wake = r; }); }
            const ev = q.shift(); if (ev.type === 'end') return; yield ev; } }; }""")
    shot = lambda n: page.screenshot(path=str(SHOTS / f"peek-{name}-{n}.png")) if SHOTS else asyncio.sleep(0)
    inp = page.locator("#input")

    check(await mood(page, "away"), f"[{name}] nobody is writing: it is away")
    top = await page.evaluate("document.querySelector('.pk-body').getBoundingClientRect().top - document.querySelector('.box').getBoundingClientRect().top")
    check(top >= -1, f"[{name}] away means fully behind the box")
    await inp.tap()
    check(await mood(page, "wait"), f"[{name}] the box is touched: it peeks out")
    await page.wait_for_timeout(500); await shot("1-wait")
    await inp.press_sequentially("شلونك ستارك؟" if lang == "ar-IQ" else "How are you", delay=20)
    check(await mood(page, "watch"), f"[{name}] it watches the words")
    look = lambda: page.evaluate("+document.querySelector('.peek').dataset.look")
    await page.wait_for_timeout(350)
    a = await look()
    check(a in range(5), f"[{name}] its head is turned to the words (look {a})")
    await inp.press_sequentially(" احجيلي عن القمر وليش يتغير" if lang == "ar-IQ" else " tell me about the moon now", delay=10)
    await page.wait_for_timeout(350)
    c = await look()
    check(c != a and c in range(5), f"[{name}] and it follows the writing (look {a} -> {c})")
    await page.wait_for_timeout(400); await shot("2-watch")
    # a tap on it: it laughs, and the box keeps the keyboard
    face = await page.evaluate("(() => { const r = document.querySelector('.pk-body').getBoundingClientRect(); return [r.x + r.width / 2, r.y + 34]; })()")
    await page.touchscreen.tap(*face)
    check(await mood(page, "happy", 800), f"[{name}] a tap makes it happy")
    check(await page.evaluate("document.activeElement.id") == "input", f"[{name}] the keyboard stays")
    await page.locator("#send").tap()
    check(await mood(page, "think"), f"[{name}] sent: it thinks with Stark")
    looks = set()
    for _ in range(18):
        looks.add(await look()); await page.wait_for_timeout(100)
    check(looks >= {7, 11}, f"[{name}] thinking, its head goes from side to side ({sorted(looks)})")
    await shot("3-think")
    await page.evaluate("t => say({ type: 'text', text: t })", LONG)
    check(await mood(page, "read"), f"[{name}] the answer comes: it sinks and reads")
    await page.wait_for_timeout(6500); await shot("4-read")
    gap = await page.evaluate("""() => { const log = document.querySelector('.log'); log.scrollTop = log.scrollHeight;
        const body = [...document.querySelectorAll('.msg.bot .body')].pop().getBoundingClientRect();
        return document.querySelector('.pk-body').getBoundingClientRect().top - body.bottom; }""")
    check(gap >= -2, f"[{name}] it never covers the last words ({gap:.0f}px free)")
    await page.evaluate("say({ type: 'end' })")
    check(await mood(page, "happy", 9000), f"[{name}] done: it cheers")
    await page.wait_for_timeout(250); await shot("5-happy")
    await page.evaluate("document.activeElement.blur()")
    check(await mood(page, "away", 5000), f"[{name}] then it leaves")
    # a failure, and a stop
    await inp.fill("مرة ثانية"); await page.locator("#send").tap()
    await page.evaluate("say({ type: 'error', message: 'ما وصلت' }); say({ type: 'end' })")
    check(await mood(page, "sad"), f"[{name}] it is sad when the answer fails")
    await page.wait_for_timeout(300); await shot("6-sad")
    await page.evaluate("document.activeElement.blur()")
    await mood(page, "away", 5000)
    await inp.fill("وقفها"); await page.locator("#send").tap()
    await mood(page, "think")
    await page.locator("#send").tap()
    await page.evaluate("document.activeElement.blur()")
    check(await mood(page, "away", 1500), f"[{name}] stopped by the person: no cheering")
    # choosing another one
    await page.evaluate("openSettings(); goPage('profile')")
    await page.wait_for_selector("#peek-pick button")
    count = await page.locator("#peek-pick button").count()
    check(count == 34, f"[{name}] thirty-three characters and none to choose from ({count})")
    await page.locator("#peek-pick").scroll_into_view_if_needed()
    await page.wait_for_timeout(300); await shot("7-settings")
    await page.locator("[data-peek=goth]").tap()
    kept = await page.evaluate("JSON.parse(localStorage.getItem('stark.settings')).peek")
    check(kept == "goth" and await page.locator("[data-peek=goth].on").count() == 1, f"[{name}] a tap chooses it and it is kept")
    await page.locator("[data-peek=off]").tap()
    await page.evaluate("back(); back()")
    await inp.tap()
    await page.wait_for_timeout(700)
    check(await page.evaluate("document.querySelector('.peek').dataset.mood") == "away" and
          not await page.evaluate("document.body.classList.contains('chat-has-peek')"), f"[{name}] turned off: it never comes")
    check(not errors, f"[{name}] no errors {errors[:2]}")
    await b.close()


async def main():
    async with async_playwright() as p:
        await phone(p, "iphone", 428, 926, 3, "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15", "ar-IQ")
        await phone(p, "android", 360, 740, 2, "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140 Mobile", "en-US")


srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(HERE)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(.8)
try:
    asyncio.run(main())
finally:
    srv.kill()
print("FAILED: " + ", ".join(failures) if failures else "all good")
sys.exit(1 if failures else 0)
