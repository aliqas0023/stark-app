"""Math in answers shows as real equations (fractions, matrices), left to right inside Arabic, with nothing raw left."""
import asyncio
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8798
failures = []

ANSWER = r"""## حل السؤال 3
نحسب المحدِّدة ونخليها صفر: $\det A = 0$ ونحصل على $k=-5$.

المصفوفة:
$$
A = \begin{pmatrix} 3 & -5 \\ 1 & 2 \end{pmatrix}
$$

وبالكسور: \(\displaystyle \frac{a+b}{2}\) و \[ \ker T = \text{span}\{(1,0,1)\} \]

| رقم | الجواب |
|---|---|
| 1 | $|x| = 2$ |

السعر $5 فقط. وهذا كود: `$x$`"""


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
        await page.evaluate(f"addBot({ANSWER!r}, 'groq')")
        await page.wait_for_function("document.querySelectorAll('.msg.bot .katex').length >= 6", timeout=15000)
        body = page.locator(".msg.bot").last.locator(".body")
        n = await body.locator(".katex").count()
        check(n == 6, f"every formula is drawn ({n} of 6)")
        check(await body.locator(".math-block").count() == 2, "$$...$$ and \\[...\\] stand on their own line")
        check(await body.locator(".katex .mfrac").count() >= 1, "a fraction is drawn as a fraction")
        text = await body.inner_text()
        for raw in ["\\begin", "\\frac", "\\displaystyle", "$$", "\\(", "\\["]:
            check(raw not in text, f"no raw {raw} left on screen")
        check("$5" in text, "money keeps its dollar sign")
        check(await body.locator("code").filter(has_text="$x$").count() == 1, "code is left as written")
        direction = await body.locator(".math").first.evaluate("e => getComputedStyle(e).direction")
        check(direction == "ltr", "equations read left to right inside Arabic")
        check(await body.locator("table .katex").count() == 1, "math inside a table cell does not break the table")
        await page.screenshot(path=str(HERE / "tests" / "math.png"), full_page=True)
        check(not errors, f"no errors {errors}")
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
