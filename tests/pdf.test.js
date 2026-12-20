// Stark's PDF files: where pages break, the file itself, and its name.
const test = require("node:test");
const assert = require("node:assert/strict");
const Pdf = require("../www/pdf.js");

const line = (top, h = 20) => ({ top, bottom: top + h });

test("pages break between lines, never through one", () => {
  const rects = [];
  for (let y = 0; y < 1000; y += 30) rects.push(line(y));     // lines at 0-20, 30-50, ... 990-1010
  const cuts = Pdf.cuts(rects, 1010, 100);
  assert.equal(cuts[0][0], 0);
  assert.equal(cuts.at(-1)[1], 1010);
  for (const [a, b] of cuts) {
    assert.ok(b - a <= 100, `page ${a}-${b} fits`);
    for (const r of rects) assert.ok(!(r.top < b - 0.5 && r.bottom > b + 0.5) || b === 1010, `line ${r.top}-${r.bottom} is not cut at ${b}`);
  }
  for (let i = 1; i < cuts.length; i++) assert.equal(cuts[i][0], cuts[i - 1][1], "nothing is lost between pages");
});

test("two columns (a table) break only where both have a gap", () => {
  const rects = [line(0, 40), line(50, 40), line(100, 40), line(0, 25), line(30, 25), line(60, 25), line(95, 50)];
  const [[, first]] = Pdf.cuts(rects, 145, 95);
  assert.ok(first === 92 || (first >= 90 && first <= 95), `breaks in the shared gap (${first})`);
});

test("something taller than a page is cut where it must be", () => {
  const cuts = Pdf.cuts([line(0, 250)], 250, 100);
  assert.deepEqual(cuts.map(([a, b]) => b - a), [100, 100, 50]);
});

test("a short document is one page", () => {
  assert.deepEqual(Pdf.cuts([line(0), line(30)], 50, 100), [[0, 50]]);
  assert.deepEqual(Pdf.cuts([], 0, 100), [[0, 0]]);
});

test("the file is a real PDF: one A4 page per picture, a title, and a table of where each part starts", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const bytes = Pdf.build([{ jpeg, w: 1588, h: 2246 }, { jpeg, w: 1588, h: 2246 }], { title: "ملخص MAT104" });
  const s = Buffer.from(bytes).toString("latin1");
  assert.ok(s.startsWith("%PDF-1.4"));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  assert.match(s, /\/Count 2/);
  assert.equal((s.match(/\/Type \/Page\b/g) || []).length, 2);
  assert.match(s, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.match(s, /\/Width 1588 \/Height 2246/);
  assert.match(s, /\/Filter \/DCTDecode/);
  assert.match(s, /\/Title <FEFF/i, "the title is kept in any language");
  // every entry of the cross-reference table points at its object
  const start = Number(s.match(/startxref\s+(\d+)/)[1]);
  assert.ok(s.startsWith("xref", start));
  const rows = s.slice(start).split("\n").slice(2).filter((r) => / n\s*$/.test(r));
  rows.forEach((r, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, Number(r.slice(0, 10))), `object ${i + 1}`));
  // the picture goes in untouched
  assert.ok(Buffer.from(bytes).includes(Buffer.from(jpeg)));
});

test("file names are safe on every phone and keep Arabic", () => {
  assert.equal(Pdf.fileName("حلول MAT104: الفصل #3 & 4"), "حلول MAT104 الفصل 3 4.pdf");
  assert.equal(Pdf.fileName(""), "Stark.pdf");
  assert.equal(Pdf.fileName("a/b\\c?.pdf"), "a b c.pdf");
  assert.ok(Pdf.fileName("x".repeat(200)).length <= 64);
});
