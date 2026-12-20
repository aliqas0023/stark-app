"""Reminders on the phone, end to end in a browser that pretends to be the Android app.
The phone's notifications plugin is stood in for; the page's own reminder code runs for real.
Run: python3 tests/e2e_reminders.py"""
import asyncio, json, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "www"
PORT = 8797
FAILS = []

def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)

STAND_INS = """
window.__n = { asked: 0, scheduled: [], cancelled: [], allow: 'prompt' };
window.Capacitor = {
  getPlatform: () => 'android', isNativePlatform: () => true, isPluginAvailable: () => false,
  convertFileSrc: (u) => u,
  Plugins: {
    App: { getInfo: async () => ({ version: '1.0.40', build: '40' }), addListener: () => ({ remove() {} }) },
    StarkWeb: { info: async () => ({ nativeApi: 5, path: '' }), useBundle: async () => {}, useBuiltIn: async () => {} },
    LocalNotifications: {
      checkPermissions: async () => ({ display: __n.allow }),
      requestPermissions: async () => { __n.asked++; if (__n.allow === 'prompt') __n.allow = 'granted'; return { display: __n.allow }; },
      schedule: async ({ notifications }) => { __n.scheduled.push(...notifications.map((x) => ({ ...x, schedule: { ...x.schedule, at: x.schedule.at.toISOString() } }))); return { notifications }; },
      getPending: async () => ({ notifications: __n.scheduled.filter((x) => !__n.cancelled.includes(x.id)) }),
      cancel: async ({ notifications }) => { __n.cancelled.push(...notifications.map((x) => x.id)); },
    },
  },
};
"""

async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(WWW)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 412, "height": 900})
            await ctx.route("https://api.github.com/**", lambda r: r.fulfill(
                status=200, content_type="application/json", body="[]", headers={"Access-Control-Allow-Origin": "*"}))
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.add_init_script(STAND_INS)
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(800)

            check(await page.evaluate("Tools.specs().some((s) => s.function.name === 'set_reminder')"), "the brain is offered reminders in the phone app")
            r = await page.evaluate("""(async () => {
              const d = new Date(Date.now() + 2 * 3600e3);
              const p = (n) => String(n).padStart(2, '0');
              const at = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
              return await Tools.run('set_reminder', { text: 'اتصل بأمي', at });
            })()""")
            n = await page.evaluate("window.__n")
            check(r.get("ok") is True, f"a reminder is set ({r})")
            check(n["asked"] == 1, "Stark asks the phone for permission to show notifications first")
            check(len(n["scheduled"]) == 1 and n["scheduled"][0]["body"] == "اتصل بأمي", "the phone is told what to show")
            check(n["scheduled"][0]["schedule"].get("allowWhileIdle") is True, "it pops up even when the phone is idle")

            lst = await page.evaluate("Tools.run('list_reminders', {})")
            check(len(lst["reminders"]) == 1 and lst["reminders"][0]["text"] == "اتصل بأمي", "upcoming reminders can be listed")

            await page.evaluate("fillMemory()")
            await page.wait_for_timeout(200)
            check("اتصل بأمي" in await page.evaluate("document.querySelector('#reminder-list').textContent"), "settings list the upcoming reminder")
            await page.evaluate("document.querySelector('#reminder-list .row-x').click()")
            await page.wait_for_timeout(300)
            n = await page.evaluate("window.__n")
            check(len(n["cancelled"]) == 1, "a reminder can be cancelled from settings")
            check(await page.locator("#reminder-list .row-x").count() == 0, "the list is empty after cancelling")

            await page.evaluate("__n.allow = 'denied'")
            r = await page.evaluate("""(async () => {
              const d = new Date(Date.now() + 3 * 3600e3);
              const p = (n) => String(n).padStart(2, '0');
              return await Tools.run('set_reminder', { text: 'x', at: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` });
            })()""")
            check("allow" in (r.get("error") or ""), f"when notifications are refused, the brain is told so ({r})")
            check(not errors, f"no page errors {errors}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED:", FAILS or "none")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
