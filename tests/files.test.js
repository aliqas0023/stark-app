// Files the person attaches are read on the phone, with the same pdf.js and mammoth the app ships.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const Files = require("../www/files.js");

const VENDOR = path.join(__dirname, "..", "www", "vendor");
const FIX = path.join(__dirname, "fixtures");

test.before(async () => {
  // the app ships pdf.js as .js files (for the phone's web view); Node needs .mjs to load them as modules
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdfjs-"));
  fs.copyFileSync(path.join(VENDOR, "pdfjs", "pdf.min.js"), path.join(dir, "pdf.min.mjs"));
  fs.copyFileSync(path.join(VENDOR, "pdfjs", "pdf.worker.min.js"), path.join(dir, "pdf.worker.min.mjs"));
  const lib = await import(pathToFileURL(path.join(dir, "pdf.min.mjs")).href);
  lib.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(dir, "pdf.worker.min.mjs")).href;
  const mammoth = require(path.join(VENDOR, "mammoth", "mammoth.browser.min.js"));
  Files.setup({ pdf: async () => lib, mammoth: async () => mammoth });
});

function file(name, bytes, type = "") {
  const buf = Buffer.from(bytes);
  return { name, type, size: buf.length, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
}

test("a PDF is read page by page", async () => {
  const f = await Files.read(file("report.pdf", fs.readFileSync(path.join(FIX, "sample.pdf")), "application/pdf"));
  assert.equal(f.kind, "pdf");
  assert.equal(f.pages, 2);
  assert.match(f.text, /Stark page one: gold price report/);
  assert.match(f.text, /Page two: the end/);
  assert.ok(f.text.indexOf("one") < f.text.indexOf("two"));
});

test("a Word file is read, Arabic included", async () => {
  const f = await Files.read(file("تقرير.docx", fs.readFileSync(path.join(FIX, "sample.docx"))));
  assert.equal(f.kind, "docx");
  assert.match(f.text, /تقرير المبيعات/);
  assert.match(f.text, /ارتفعت المبيعات في بغداد بنسبة 12 بالمئة\./);
});

test("plain text in old Arabic Windows encoding is still read correctly", async () => {
  const cp1256 = Buffer.from([0xE3, 0xD1, 0xCD, 0xC8, 0xC7, 0x20, 0xC8, 0xDF, 0x20, 0xDD, 0xED, 0x20, 0x53, 0x74, 0x61, 0x72, 0x6B]);
  const f = await Files.read(file("notes.txt", cp1256));
  assert.equal(f.text, "مرحبا بك في Stark");
  const utf8 = await Files.read(file("a.md", Buffer.from("\uFEFF# عنوان\n\n\n\nنص", "utf8")));
  assert.equal(utf8.text, "# عنوان\n\nنص");
});

test("a long file is cut to what one message can carry, and says so", async () => {
  const f = await Files.read(file("big.txt", Buffer.from("سطر طويل جداً ".repeat(2000), "utf8")));
  assert.equal(f.text.length, Files.MAX_CHARS);
  assert.equal(f.cut, true);
  assert.ok(f.chars > Files.MAX_CHARS);
  assert.match(Files.forBrain(f), /only the first 8000 of \d+ characters/);
});

test("unknown and empty files are refused with a reason", async () => {
  await assert.rejects(Files.read(file("photo.heic", Buffer.from([1, 2, 3]))), /unsupported/);
  await assert.rejects(Files.read(file("empty.txt", Buffer.from("  \n "))), /empty/);
});

test("what the brain receives names the file and fences its text", () => {
  const text = Files.forBrain({ name: "r.pdf", kind: "pdf", text: "abc", chars: 3, cut: false, pages: 2 });
  assert.equal(text, "[Attached file: r.pdf (PDF, 2 pages)]\n<<<\nabc\n>>>");
});
