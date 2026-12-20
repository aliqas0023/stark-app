"""PDF files: any answer can be saved as a PDF; it opens inside the app page by page, and can be downloaded or shared.
The file is a real PDF (several A4 pages, Arabic, tables and equations as they look in the app)."""
import asyncio
import base64
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8799
failures = []

SECTION = r"""## السؤال {n}
نحسب المحدِّدة للمصفوفة ونخليها تساوي صفر حتى نلكى قيمة $k$:
$$
\det\begin{{pmatrix}} 2 & k \\ 1 & 3 \end{{pmatrix}} = 6 - k = 0 \quad\Rightarrow\quad k = 6
$$
- الخطوة الأولى: نكتب النظام $Ax = b$ بصيغة المصفوفة.
- الخطوة الثانية: نستخدم \(\displaystyle \frac{{a+b}}{{2}}\) ونعوّض.

1. أولاً نرتب المعادلات.
2. ثانياً نحل.

| الرمز | المعنى |
|---|---|
| $\ker T$ | النواة |
| $\operatorname{{Im}} T$ | الصورة |
"""
DOC = "# حلول MAT104\n\n" + "\n".join(SECTION.format(n=i) for i in range(1, 8))


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="ar-IQ",
                                  accept_downloads=True)
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")

        # any answer: the PDF button under it
        await page.evaluate(f"addBot({DOC!r}, 'groq').finish(true)")
        btn = page.locator(".msg.bot").last.locator('.acts button[data-act="doc"]')
        check(await btn.count() == 1, "every answer has a Save as PDF button")
        started = time.time()
        await btn.click()
        await page.wait_for_selector("#runner:not([hidden])", timeout=60000)
        frame = page.frame_locator("#runner-frame")
        await frame.locator("img").first.wait_for(timeout=60000)
        took = time.time() - started
        n = await frame.locator("img").count()
        check(n >= 2, f"the long answer becomes several A4 pages ({n}) in {took:.1f}s")
        title = await page.locator("#runner-title").inner_text()
        check(title == "حلول MAT104.pdf", f"the file is named after the document ({title!r})")
        check(await page.locator("#runner-share").is_visible(), "a share/save button is there")
        check(not await page.locator("#runner-again").is_visible(), "no 'run again' for a file")

        # look at the pages the way they are in the file
        for i in range(min(n, 2)):
            src = await frame.locator("img").nth(i).get_attribute("src")
            (HERE / "tests" / f"pdf-page{i + 1}.jpg").write_bytes(base64.b64decode(src.split(",", 1)[1]))
        await page.screenshot(path=str(HERE / "tests" / "pdf-viewer.png"))

        async with page.expect_download() as d:
            await page.click("#runner-share")
        dl = await d.value
        data = Path(await dl.path()).read_bytes()
        check(dl.suggested_filename == "حلول MAT104.pdf", f"downloads with its name ({dl.suggested_filename})")
        check(data.startswith(b"%PDF-1.4") and data.rstrip().endswith(b"%%EOF"), "it is a PDF file")
        pages = len(re.findall(rb"/Type /Page\b", data))
        check(pages == n, f"the file has the same {n} pages ({pages})")
        try:
            from pypdf import PdfReader
            import io
            r = PdfReader(io.BytesIO(data))
            check(len(r.pages) == n and abs(float(r.pages[0].mediabox.width) - 595.28) < 1, "a PDF reader opens it: A4 pages")
            check((r.metadata or {}).get("/Title") == "حلول MAT104", "the title is kept in Arabic")
        except ImportError:
            print("(pypdf not installed: skipped the reader check)")
        await page.click("#runner-close")

        # callouts: idea, steps, result boxes like a study guide, in the chat too
        await page.evaluate("""addBot('## 1. المحددة\\n> [!IDEA]\\n> نخلي المحددة صفر.\\n\\n> [!RESULT]\\n> $k=6$\\n\\n> **انتبه:** لا تنسى الإشارة.\\n\\n**النتيجة:** $x=2$', 'groq').finish(true)""")
        body = page.locator(".msg.bot").last.locator(".body")
        check(await body.locator(".call.call-idea").count() == 1, "an idea box")
        check(await body.locator(".call.call-result").count() == 2, "result boxes (marked and by its label)")
        check(await body.locator(".call.call-warn").count() == 1, "a warning box from its Arabic label")
        check("[!" not in await body.inner_text(), "the box markers are not shown")
        await page.screenshot(path=str(HERE / "tests" / "callouts.png"))

        # a PDF the brain made: a card in the answer
        await page.evaluate("addBot('الملف جاهز', 'groq', [], [{ title: 'ملخص قصير', markdown: '# ملخص\\n\\nسطر واحد $x^2$' }]).finish(true)")
        card = page.locator(".msg.bot").last.locator(".doc-card")
        check(await card.count() == 1, "a PDF the brain made shows as a card")
        await card.locator(".doc-open").click()
        await page.wait_for_selector("#runner:not([hidden])", timeout=60000)
        await page.frame_locator("#runner-frame").locator("img").first.wait_for(timeout=60000)
        check(await page.frame_locator("#runner-frame").locator("img").count() == 1, "a short document is one page")
        await page.evaluate("back()")
        check(await page.locator("#runner").is_hidden(), "the phone's back button closes the file")

        # the colours the user asked for: bronze on a warm white page
        await page.evaluate("addBot('جاهز', 'groq', [], [{ title: 'برونزي', accent: '#9c6b30', paper: '#fffaf3', markdown: '# برونزي\\n\\n## قسم\\n\\n| أ | ب |\\n|---|---|\\n| 1 | 2 |' }]).finish(true)")
        await page.locator(".msg.bot").last.locator(".doc-open").click()
        await page.frame_locator("#runner-frame").locator("img").first.wait_for(timeout=60000)
        src = await page.frame_locator("#runner-frame").locator("img").first.get_attribute("src")
        (HERE / "tests" / "pdf-bronze.jpg").write_bytes(base64.b64decode(src.split(",", 1)[1]))
        from PIL import Image
        im = Image.open(HERE / "tests" / "pdf-bronze.jpg").convert("RGB")
        corner = im.getpixel((20, 20))
        check(all(abs(a - b) < 6 for a, b in zip(corner, (0xff, 0xfa, 0xf3))), f"the page is the warm white asked for {corner}")
        colours = im.resize((200, 280)).getcolors(200 * 280)
        bronze = sum(n for n, (r, g, b) in colours if r > g > b and r - b > 60 and r < 200)
        check(bronze > 30, f"headings and lines are bronze ({bronze} px)")
        await page.evaluate("back()")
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
