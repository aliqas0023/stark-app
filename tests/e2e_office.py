"""Word, Excel and PowerPoint files made on the phone open in the real programs' readers (python-docx, openpyxl,
python-pptx): Arabic right to left, headings, tables, formulas, slides. Charts come out as pictures. Excel and PowerPoint
files people attach are read."""
import asyncio
import base64
import io
import subprocess
import sys
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
PORT = 8809
failures = []


def check(cond, what):
    print(("PASS " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


async def made(page, d):
    b64 = await page.evaluate("""async (d) => { const r = await Office.make(d);
      const buf = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; for (const x of buf) s += String.fromCharCode(x);
      return [r.name, btoa(s)]; }""", d)
    return b64[0], base64.b64decode(b64[1])


async def main():
    import docx
    import openpyxl
    import pptx
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        page = await (await b.new_context()).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/www/")
        await page.wait_for_selector("#input")

        name, data = await made(page, {"kind": "docx", "title": "ملخص الفصل", "accent": "#9c6b30", "markdown":
            "# ملخص الفصل\n\nمقدمة **مهمة** عن المصفوفات.\n\n## 1. المحددة\n- أولاً\n- ثانياً\n\n> [!RESULT]\n> $k = 6$\n\n| أ | ب |\n|---|---|\n| 1 | 2 |"})
        d = docx.Document(io.BytesIO(data))
        texts = [p.text for p in d.paragraphs]
        check(name == "ملخص الفصل.docx", f"[word] named after the title ({name})")
        check("ملخص الفصل" in texts and any("المحددة" in t for t in texts), "[word] headings are there")
        check(any("k = 6" in t for t in texts) and not any("[!" in t or "$" in t for t in texts), "[word] math as text, box marks gone")
        check(len(d.tables) == 1 and d.tables[0].cell(1, 1).text == "2", "[word] the table is a real table")
        bidi = d.paragraphs[0]._p.pPr is not None and d.paragraphs[0]._p.pPr.find(
            "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}bidi") is not None
        check(bidi, "[word] Arabic paragraphs are right to left")
        (HERE / "tests" / "office-sample.docx").write_bytes(data)

        name, data = await made(page, {"kind": "xlsx", "title": "ميزانية", "sheets": [
            {"name": "الشهر", "columns": ["البند", "المبلغ"], "rows": [["إيجار", 300], ["أكل", "150"], ["المجموع", "=SUM(B2:B3)"]]}]})
        wb = openpyxl.load_workbook(io.BytesIO(data))
        ws = wb["الشهر"]
        check(ws["A1"].value == "البند" and ws["A1"].font.bold, "[excel] a bold header row")
        check(ws["B3"].value == 150, "[excel] numbers stay numbers")
        check(ws["B4"].value == "=SUM(B2:B3)", f"[excel] formulas stay formulas ({ws['B4'].value})")
        check(ws.sheet_view.rightToLeft, "[excel] an Arabic sheet reads right to left")

        name, data = await made(page, {"kind": "pptx", "title": "عرض المصفوفات", "accent": "#2f6fb0", "slides": [
            {"title": "ما هي المصفوفة؟", "bullets": ["جدول أرقام", "لها صفوف وأعمدة"], "notes": "ابدأ بمثال"},
            {"title": "المحددة", "bullets": ["ad - bc"]}]})
        deck = pptx.Presentation(io.BytesIO(data))
        all_text = [[sh.text_frame.text for sh in s.shapes if sh.has_text_frame] for s in deck.slides]
        check(len(deck.slides) == 3, f"[powerpoint] a title slide plus the two ({len(deck.slides)})")
        check("عرض المصفوفات" in all_text[0], "[powerpoint] the title slide has the title")
        check(any("جدول أرقام" in t for t in all_text[1]), "[powerpoint] bullets are on their slide")
        check(deck.slides[1].notes_slide.notes_text_frame.text == "ابدأ بمثال", "[powerpoint] speaker notes kept")
        (HERE / "tests" / "office-sample.pptx").write_bytes(data)

        pic = await page.evaluate("Office.chart({ type: 'bar', title: 'المبيعات', labels: ['كانون', 'شباط', 'آذار'], series: [{ name: '2026', values: [5, 9, 7] }] })")
        img = base64.b64decode(pic)
        check(img[:3] == b"\xff\xd8\xff" and len(img) > 10000, "[chart] a picture of the chart")
        (HERE / "tests" / "chart.jpg").write_bytes(img)

        # reading what people attach
        xbuf = io.BytesIO(); wb2 = openpyxl.Workbook(); wb2.active.title = "درجات"; wb2.active.append(["الاسم", "الدرجة"]); wb2.active.append(["علي", 95]); wb2.save(xbuf)
        r = await page.evaluate("""async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            return (await Files.read({ name: 'marks.xlsx', type: '', size: u.length, arrayBuffer: async () => u.buffer })).text; }""", base64.b64encode(xbuf.getvalue()).decode())
        check("درجات" in r and "علي" in r and "95" in r, f"[read] an Excel file is read ({r[:40]!r})")
        r = await page.evaluate("""async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            return (await Files.read({ name: 'deck.pptx', type: '', size: u.length, arrayBuffer: async () => u.buffer })).text; }""", base64.b64encode(data).decode())
        check("ما هي المصفوفة؟" in r and "جدول أرقام" in r, f"[read] a PowerPoint file is read ({r[:50]!r})")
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
