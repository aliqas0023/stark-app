"""Attaching a PDF works even when the phone serves the app's files without a JavaScript type, as the iPhone does
for an updated copy of the app (a module script is then refused: "Importing a module script failed").
Run: python3 tests/e2e_files.py"""
import asyncio, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "www"
PORT = 8799
FAILS = []

def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)

async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(WWW)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 412, "height": 900})
            await ctx.add_init_script("""
              if (window === window.top && !localStorage.getItem('stark.settings'))
                localStorage.setItem('stark.settings', JSON.stringify({ groqKey: 'gsk_test', uiLang: 'ar' }));""")

            async def untyped(route):
                # like the iPhone's updated copy: the file comes back, but not marked as JavaScript
                name = route.request.url.split("/vendor/pdfjs/")[1].split("?")[0]
                await route.fulfill(status=200, body=(WWW / "vendor" / "pdfjs" / name).read_bytes(),
                                    headers={"Content-Type": "application/octet-stream"})
            await ctx.route("**/vendor/pdfjs/*.js", untyped)
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(800)
            await page.set_input_files("#file-doc", str(ROOT / "tests" / "fixtures" / "sample.pdf"))
            await page.wait_for_function("document.querySelector('#previews') && document.querySelector('#previews').innerText.includes('sample.pdf')"
                                         " || !document.querySelector('#toast').hidden && /تعذّرت|Couldn/.test(document.querySelector('#toast').innerText)",
                                         timeout=20000)
            toast = await page.locator("#toast").inner_text()
            check("sample.pdf" in await page.locator("#previews").inner_text(), f"the PDF is read and attached ({toast})")
            check(not errors, f"no page errors {errors}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED:", FAILS or "none")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
