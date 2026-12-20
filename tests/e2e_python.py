"""Stark's brain runs Python in a sealed box: it gets what was printed, errors come back as text, an endless loop is
stopped and the next run still works, and the box cannot read the app's storage.
Python is served from a local copy of the Pyodide core (npm) in place of the CDN."""
import asyncio
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8806
CORE_PORT = 8808
CORE = Path("/tmp/vend/pyodide/package")
failures = []


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def main():
    async with async_playwright() as p:
        # the sealed box runs in its own process; keep it in the page's so the stand-in for the CDN can serve it
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome",
                                    args=["--no-sandbox", "--disable-features=IsolateOrigins,site-per-process"])
        ctx = await b.new_context()

        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")
        await page.evaluate("localStorage.setItem('stark.secret-test', 'top secret')")
        await page.evaluate(f"PyRun.setBase('http://127.0.0.1:{CORE_PORT}/')")

        r = await page.evaluate("PyRun.run('x = 6 * 7\\nprint(\"الجواب\", x)\\nprint(sum(range(101)))')")
        check(r.get("output") == "الجواب 42\n5050", f"what Python printed comes back ({r})")
        r = await page.evaluate("PyRun.run('1/0')")
        check("ZeroDivisionError" in (r.get("error") or ""), f"an error comes back as text ({str(r)[:80]})")
        r = await page.evaluate("PyRun.run('from fractions import Fraction\\nFraction(1,3)+Fraction(1,6)')")
        check(r.get("output") == "1/2", f"the value of the last line is returned when nothing is printed ({r})")
        r = await page.evaluate("PyRun.run('import js\\ntry:\\n    print(js.localStorage.getItem(\"stark.secret-test\"))\\nexcept Exception as e:\\n    print(\"sealed\")')")
        check(r.get("output") == "sealed", f"the box cannot read the app's storage ({r})")
        started = time.time()
        r = await page.evaluate("PyRun.run('while True: pass', { limit: 4000 })")
        check("stopped" in (r.get("error") or "") and time.time() - started < 15, f"an endless loop is stopped ({r})")
        r = await page.evaluate("PyRun.run('print(2**10)')")
        check(r.get("output") == "1024", f"a fresh box works after that ({r})")
        check(not errors, f"no errors {errors}")
        await b.close()


if __name__ == "__main__":
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=HERE,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    # a local copy of Python's core, served the way the CDN serves it (open to any page)
    core = subprocess.Popen([sys.executable, "-c", (
        "import http.server, functools\n"
        "class H(http.server.SimpleHTTPRequestHandler):\n"
        "    def end_headers(self):\n"
        "        self.send_header('Access-Control-Allow-Origin', '*')\n"
        "        super().end_headers()\n"
        "H.extensions_map['.wasm'] = 'application/wasm'\n"
        f"http.server.ThreadingHTTPServer(('127.0.0.1', {CORE_PORT}), functools.partial(H, directory='{CORE}')).serve_forever()\n")],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    try:
        asyncio.run(main())
    finally:
        server.terminate()
        core.terminate()
    print("FAILED: " + (", ".join(failures) if failures else "none"))
    sys.exit(1 if failures else 0)
