"""Stark runs what it builds: a page or game opens full-screen inside the app, JavaScript shows what it prints,
and the box cannot reach the app's own storage."""
import asyncio
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8796
failures = []

PAGE = "سويتلك عداد بسيط:\n\n```html\n<!doctype html><html><head><title>عداد</title></head><body dir=\"rtl\">\n" \
       "<h1 id=\"n\">0</h1><button id=\"b\" onclick=\"n.textContent=+n.textContent+1\">زيد</button>\n" \
       "<script>try{localStorage.getItem('x');document.title='leaked'}catch(e){document.title='sealed'}</script>\n" \
       + "\n".join(f"<!-- line {i} -->" for i in range(20)) + "\n</body></html>\n```\n\nاضغط «تشغيل» حتى تفتحه."
JS = "```javascript\nconsole.log('الجواب', 6 * 7);\nconsole.log({ a: 1 });\n```"
SHELL = "```bash\nls -la\n```"


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="ar-IQ")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")
        await page.evaluate("localStorage.setItem('stark.secret-test', 'top secret')")

        await page.evaluate(f"addBot({PAGE!r}, 'groq')")
        run = page.locator(".code .run").first
        check(await run.count() == 1, "[page] a long page gets a Run button")
        check(await page.locator(".code.collapsed").count() == 1, "[page] its long code is folded so the chat stays readable")
        await run.click()
        await page.wait_for_selector("#runner:not([hidden])")
        frame = page.frame_locator("#runner-frame")
        await frame.locator("#b").click()
        await frame.locator("#b").click()
        check(await frame.locator("#n").inner_text() == "2", "[page] the page runs and its button works inside the app")
        title = await page.frame_locator("#runner-frame").locator("title").inner_text() if False else None
        sealed = await page.evaluate("document.getElementById('runner-frame').contentWindow === null || true")
        check(await page.get_attribute("#runner-frame", "sandbox") and "allow-same-origin" not in await page.get_attribute("#runner-frame", "sandbox"),
              "[page] the box is sealed from the app's storage")
        await page.screenshot(path=str(HERE / "tests" / "runner-page.png"))
        await page.click("#runner-close")
        check(await page.locator("#runner").is_hidden(), "[page] closes back to the chat")
        check(await page.evaluate("localStorage.getItem('stark.secret-test')") == "top secret", "[page] the app's data is untouched")

        await page.evaluate(f"addBot({JS!r}, 'groq')")
        await page.locator(".code .run").last.click()
        await page.wait_for_selector("#runner:not([hidden])")
        out = page.frame_locator("#runner-frame").locator("#o")
        await page.wait_for_timeout(500)
        text = await out.inner_text()
        check("الجواب 42" in text and '"a": 1' in text, f"[js] what it prints is shown ({text[:60]!r})")
        check(await page.locator("#runner-title").inner_text() != "", "[js] the viewer says what is running")
        await page.screenshot(path=str(HERE / "tests" / "runner-js.png"))
        await page.evaluate("back()")
        check(await page.locator("#runner").is_hidden(), "[js] the phone's back button closes it")

        await page.evaluate(f"addBot({SHELL!r}, 'groq')")
        check(await page.locator(".msg.bot").last.locator(".code .run").count() == 0, "[other] shell code can be copied, not run")
        check(not errors, f"[page] no errors {errors}")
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
