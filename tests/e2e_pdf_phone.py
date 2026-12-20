"""A PDF made on the iPhone looks the same as anywhere else, even when the page copy the drawer makes can't load the
app's stylesheet (the iPhone then drew pale text, in a narrow column, and repeated the first page).
Run: python3 tests/e2e_pdf_phone.py"""
import asyncio, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 8803
FAILS = []

def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        FAILS.append(what)

SECTION = "## {n}. السؤال {n}\nنحسب المحدِّدة للمصفوفة ونخليها تساوي صفر حتى نلكى قيمة المجهول، وبعدين نتأكد من الجواب خطوة بخطوة.\n\n" \
          "1. أولاً نرتب المعادلات بشكل واضح.\n2. ثانياً نحل ونعوّض.\n\n> [!RESULT]\n> الجواب النهائي هو 6.\n"
DOC = "# ميكانيكا الطيران\n\nشرح مبسط لمرحلة الطيران المستقيم.\n\n" + "\n".join(SECTION.format(n=i) for i in range(1, 12))

async def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(ROOT / "www")],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 430, "height": 932}, is_mobile=True, has_touch=True)
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/")
            await page.wait_for_selector("#input")
            # like the iPhone: the drawer's copy of the page gets none of the app's stylesheet
            await page.evaluate("""async () => {
              await Loader.script('vendor/html2canvas-pro.min.js', { ready: () => window.html2canvas });
              const real = window.html2canvas;
              window.html2canvas = (el, o) => real(el, { ...o, onclone: (copy) => {
                copy.querySelectorAll('link[rel=stylesheet]').forEach((l) => l.remove());
                return o.onclone && o.onclone(copy);
              } });
            }""")
            r = await page.evaluate("""async (md) => {
              const made = await Pdf.make({ title: 'ميكانيكا الطيران', markdown: md, render: (el, m) => renderMarkdown(el, m, { plain: true }) });
              const look = async (url) => {
                const img = new Image(); img.src = url; await img.decode();
                const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
                const x = c.getContext('2d'); x.drawImage(img, 0, 0);
                const d = x.getImageData(0, 0, c.width, c.height).data;
                let dark = 0, minX = c.width, maxX = 0;
                for (let i = 0; i < d.length; i += 4) {
                  const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                  if (lum < 90) { dark++; const px = (i / 4) % c.width; if (px < minX) minX = px; if (px > maxX) maxX = px; }
                }
                const band = x.getImageData(0, Math.round(c.height * 0.08), c.width, Math.round(c.height * 0.2)).data;
                return { dark, spread: (maxX - minX) / c.width, band: Array.from(band.filter((_, i) => i % 97 === 0)) };
              };
              const pages = [];
              for (const u of made.pages.slice(0, 2)) pages.push(await look(u));
              return { count: made.pages.length, pages };
            }""", DOC)
            p1, p2 = r["pages"][0], r["pages"][1]
            check(p1["dark"] > 20000, f"the writing is dark and easy to read ({p1['dark']} dark pixels)")
            check(p1["spread"] > 0.7, f"the text uses the page's full width ({p1['spread']:.2f})")
            diff = sum(abs(a - b) for a, b in zip(p1["band"], p2["band"])) / max(1, len(p1["band"]))
            check(diff > 8, f"page 2 carries on, it does not repeat page 1 (difference {diff:.1f})")
            check(not errors, f"no page errors {errors}")
            await b.close()
    finally:
        srv.terminate()
    print("FAILED:", FAILS or "none")
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
