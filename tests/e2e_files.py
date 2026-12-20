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

            async def attach(page):
                await page.set_input_files("#file-doc", str(ROOT / "tests" / "fixtures" / "sample.pdf"))
                await page.wait_for_function("document.querySelector('#previews').innerText.includes('sample.pdf')"
                                             " || !document.querySelector('#toast').hidden && /تعذّرت|Couldn/.test(document.querySelector('#toast').innerText)",
                                             timeout=20000)
                return "sample.pdf" in await page.locator("#previews").inner_text(), await page.locator("#toast").inner_text()

            def body_of(url):
                name = url.split("/vendor/pdfjs/")[1].split("?")[0]
                return (WWW / "vendor" / "pdfjs" / name).read_bytes()

            # 1) the files come back, but not marked as JavaScript (a module script is refused)
            async def untyped(route):
                await route.fulfill(status=200, body=body_of(route.request.url), headers={"Content-Type": "application/octet-stream"})
            await ctx.route("**/vendor/pdfjs/*.js", untyped)
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(800)
            ok, toast = await attach(page)
            check(ok, f"untyped files: the PDF is read and attached ({toast})")
            check(not errors, f"no page errors {errors}")
            await page.close()
            await ctx.unroute("**/vendor/pdfjs/*.js")

            # 2) the phone won't load the file as a script tag, but it can still be read: it runs from what was read
            async def no_tags(route):
                if route.request.resource_type == "script":
                    await route.abort()
                else:
                    await route.fulfill(status=200, body=body_of(route.request.url), headers={"Content-Type": "text/javascript"})
            await ctx.route("**/127.0.0.1:*/vendor/pdfjs/*.js", no_tags)
            page = await ctx.new_page()
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(800)
            ok, toast = await attach(page)
            check(ok, f"no script tags: the PDF reader runs from the file's text ({toast})")
            await page.close()
            await ctx.unroute("**/127.0.0.1:*/vendor/pdfjs/*.js")

            # 3) the app's own copy is missing altogether: the same files come from the release on the CDN
            cdn_hits = []
            await ctx.route("**/127.0.0.1:*/vendor/pdfjs/*.js", lambda r: r.abort())
            async def cdn(route):
                cdn_hits.append(route.request.url)
                await route.fulfill(status=200, body=body_of(route.request.url),
                                    headers={"Content-Type": "application/javascript", "Access-Control-Allow-Origin": "*"})
            await ctx.route("https://cdn.jsdelivr.net/gh/aliqas0023/stark-app@*/www/vendor/pdfjs/*.js", cdn)
            page = await ctx.new_page()
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_timeout(800)
            ok, toast = await attach(page)
            check(ok, f"missing files: the PDF reader comes from the release instead ({toast})")
            check(cdn_hits and all("/www/vendor/pdfjs/" in u for u in cdn_hits), f"from this release's files {cdn_hits[:1]}")
            await page.close()
            await b.close()
    finally:
        srv.terminate()
    print("FAILED:", FAILS or "none")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
