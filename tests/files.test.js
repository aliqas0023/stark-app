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

test("when the PDF reader can't start its helper, it reads the file without it", async () => {
  const tries = [];
  const bytes = fs.readFileSync(path.join(FIX, "sample.pdf"));
  // a reader whose first attempt fails the way a blocked helper does, and works once the helper runs in the page
  let helperLoaded = false;
  const before = Files._deps();
  Files.setup({
    pdf: async () => {
      const lib = await before.pdf();
      return { ...lib, GlobalWorkerOptions: lib.GlobalWorkerOptions, getDocument: (o) => {
        tries.push(helperLoaded);
        if (!helperLoaded) return { promise: Promise.reject(new Error("Setting up fake worker failed")), destroy: async () => {} };
        return lib.getDocument(o);
      } };
    },
    pdfHelper: async () => { helperLoaded = true; },
  });
  try {
    const f = await Files.read(file("r.pdf", bytes, "application/pdf"));
    assert.match(f.text, /gold price report/);
    assert.deepEqual(tries, [false, true]);
  } finally { Files.setup(before); }
});

test("each reason a file can't be read is told apart, and anything else carries its reason", async () => {
  const before = Files._deps();
  try {
    Files.setup({ pdf: async () => ({ GlobalWorkerOptions: {}, getDocument: () => {
      const e = new Error("No password given"); e.name = "PasswordException";
      return { promise: Promise.reject(e), destroy: async () => {} };
    } }), pdfHelper: async () => {} });
    await assert.rejects(Files.read(file("x.pdf", "%PDF-1.7", "application/pdf")), /^Error: locked$/);
    const notHere = { name: "y.pdf", type: "application/pdf", size: 10, arrayBuffer: async () => { const e = new Error("The file could not be read"); e.name = "NotReadableError"; throw e; } };
    await assert.rejects(Files.read(notHere), /^Error: not_on_phone$/);
    Files.setup({ pdf: async () => ({ GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.reject(new Error("Invalid PDF structure")), destroy: async () => {} }) }) });
    await assert.rejects(Files.read(file("z.pdf", "%PDF-1.7", "application/pdf")), (e) => e.message === "failed" && /Invalid PDF structure/.test(e.reason));
  } finally { Files.setup(before); }
});

test("with a big brain (Gemini) much more of a long file goes with the message", async () => {
  const long = "سؤال ".repeat(6000);
  const small = await Files.read(file("a.txt", long));
  assert.ok(small.cut && small.text.length === Files.MAX_CHARS);
  const big = await Files.read(file("a.txt", long), { maxChars: 40000 });
  assert.equal(big.cut, false);
  assert.equal(big.text.length, long.trim().length);
});

test("the plain-script copies of pdf.js are up to date with pdf.js itself", () => {
  const { classic } = require("../scripts/pdfjs-classic.js");
  for (const [from, to, name] of [["pdf.min.js", "pdf.classic.js", "pdfjsLib"], ["pdf.worker.min.js", "pdf.worker.classic.js", "pdfjsWorker"]]) {
    const made = classic(fs.readFileSync(path.join(VENDOR, "pdfjs", from), "utf8"), name);
    assert.equal(fs.readFileSync(path.join(VENDOR, "pdfjs", to), "utf8"), made, `${to}: run node scripts/pdfjs-classic.js`);
    assert.ok(!/import\.meta/.test(made), "no module-only syntax");
  }
});
