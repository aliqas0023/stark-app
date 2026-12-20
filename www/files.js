"use strict";

/* Reading a file the person attaches (PDF, Word, plain text) on the phone itself: nothing is uploaded anywhere
   except the extracted text, which goes to the brain with the message. pdf.js (Apache 2.0) and mammoth (BSD-2). */
const Files = (() => {
  const MAX_CHARS = 8000;             // what one file may add to a message; free brains have small limits
  const MAX_BYTES = 25 * 1024 * 1024;
  const MAX_PAGES = 60;
  const ACCEPT = ".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.tsv,.json,.xml,.html,.htm,.log,.js,.ts,.py,.java,.kt,.swift,.c,.cpp,.h,.cs,.go,.rs,.php,.rb,.sql,.yaml,.yml,.ini,.srt";
  const TEXT_EXT = /\.(txt|md|csv|tsv|json|xml|html?|log|js|ts|py|java|kt|swift|c|cpp|h|cs|go|rs|php|rb|sql|ya?ml|ini|srt)$/i;

  /* pdf.js is loaded as plain scripts (made by scripts/pdfjs-classic.js): the iPhone refuses module scripts from an
     updated copy of the app. Its helper runs inside the page, so no background worker is needed either. */
  const loaded = new Map();
  function script(src) {
    if (!loaded.has(src)) {
      loaded.set(src, new Promise((ok, fail) => {
        const s = document.createElement("script");
        s.src = src;
        s.onload = ok;
        s.onerror = () => { loaded.delete(src); fail(new Error("could not load " + src)); };
        document.head.appendChild(s);
      }));
    }
    return loaded.get(src);
  }
  const WORKER = "vendor/pdfjs/pdf.worker.classic.js";
  let deps = {
    pdf: async () => {
      await script(WORKER);
      await script("vendor/pdfjs/pdf.classic.js");
      const lib = globalThis.pdfjsLib;
      if (!lib || !lib.getDocument) throw new Error("pdf.js did not start");
      lib.GlobalWorkerOptions.workerSrc = new URL(WORKER, document.baseURI).toString();
      return lib;
    },
    mammoth: async () => {
      if (window.mammoth) return window.mammoth;
      await new Promise((ok, fail) => {
        const s = document.createElement("script");
        s.src = "vendor/mammoth/mammoth.browser.min.js";
        s.onload = ok; s.onerror = () => fail(new Error("mammoth"));
        document.head.appendChild(s);
      });
      return window.mammoth;
    },
    office: () => window.Office,
    // pdf.js's helper, run inside the page: used when the phone won't start it in the background
    pdfHelper: async () => { await script(WORKER); },
  };
  function setup(over) { deps = Object.assign({}, deps, over); }
  const fail = (code, reason) => Object.assign(new Error(code), reason ? { reason: String(reason).slice(0, 120) } : {});

  function kindOf(name, type) {
    if (/\.pdf$/i.test(name) || type === "application/pdf") return "pdf";
    if (/\.docx$/i.test(name) || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
    if (/\.xlsx$/i.test(name) || type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
    if (/\.pptx$/i.test(name) || type === "application/vnd.openxmlformats-officedocument.presentationml.presentation") return "pptx";
    if (TEXT_EXT.test(name) || /^text\//.test(type || "") || type === "application/json") return "text";
    return null;
  }

  /** UTF-8 first; old Arabic files are often Windows-1256. */
  function decodeText(bytes) {
    const utf8 = new TextDecoder("utf-8").decode(bytes);
    const bad = (utf8.match(/\uFFFD/g) || []).length;
    if (bad > 3 && bad > utf8.length / 200) {
      try { return new TextDecoder("windows-1256").decode(bytes); } catch (_) { /* not supported */ }
    }
    return utf8.replace(/^\uFEFF/, "");
  }

  const tidy = (s) => String(s).replace(/\r\n?/g, "\n").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();

  async function openPdf(lib, bytes) {
    // pdf.js may take over the bytes it is given: each attempt gets its own copy
    const task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    try { return { task, doc: await task.promise }; } catch (e) {
      await Promise.resolve(task.destroy && task.destroy()).catch(() => {});
      throw e;
    }
  }

  async function readPdf(bytes, maxChars) {
    let lib;
    try { lib = await deps.pdf(); } catch (e) { throw fail("failed", "pdf reader: " + (e && e.message)); }
    let opened;
    try { opened = await openPdf(lib, bytes); } catch (e) {
      if (e && e.name === "PasswordException") throw fail("locked");
      // the background helper may not start on this phone: run it inside the page and try once more
      try { await deps.pdfHelper(); opened = await openPdf(lib, bytes); } catch (e2) {
        if (e2 && e2.name === "PasswordException") throw fail("locked");
        throw fail("failed", (e2 && e2.message) || (e && e.message) || e2);
      }
    }
    const { task, doc } = opened;
    let text = "", read = 0;
    for (let i = 1; i <= Math.min(doc.numPages, MAX_PAGES); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join("") + "\n\n";
      read = i;
      if (text.length > maxChars * 1.5) break;
    }
    const pages = doc.numPages;
    await Promise.resolve(task.destroy()).catch(() => {});
    return { text, pages, pagesRead: read };
  }

  async function readDocx(bytes) {
    const m = await deps.mammoth();
    const r = await m.extractRawText({ arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    return { text: r.value || "" };
  }

  /** file: a File (or {name, type, arrayBuffer()}). Returns {name, kind, text, chars, cut, pages?} or throws Error(code). */
  async function read(file, { maxChars = MAX_CHARS } = {}) {
    const name = String(file.name || "file");
    const kind = kindOf(name, file.type);
    if (!kind) throw new Error("unsupported");
    if (file.size > MAX_BYTES) throw new Error("too_big");
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (e) {
      // the phone shows the file but hasn't got it (in iCloud or another app's storage, not downloaded)
      if (e && /NotReadable|NotFound|NotAllowed/.test(e.name || "")) throw fail("not_on_phone");
      throw fail("failed", e && e.message);
    }
    let out;
    if (kind === "pdf") out = await readPdf(bytes, maxChars);
    else if (kind === "docx") out = await readDocx(bytes);
    else if (kind === "xlsx") out = await deps.office().readXlsx(bytes);
    else if (kind === "pptx") out = await deps.office().readPptx(bytes);
    else out = { text: decodeText(bytes) };
    const text = tidy(out.text);
    if (!text) throw new Error(kind === "pdf" ? "no_text" : "empty");
    const result = { name, kind, text: text.slice(0, maxChars), chars: text.length, cut: text.length > maxChars };
    if (out.pages) { result.pages = out.pages; result.pagesRead = out.pagesRead; }
    return result;
  }

  /** How a read file rides along with the message to the brain. */
  function forBrain(f) {
    const about = [f.kind.toUpperCase()];
    if (f.pages) about.push(`${f.pages} pages`);
    if (f.cut) about.push(`only the first ${f.text.length} of ${f.chars} characters`);
    return `[Attached file: ${f.name} (${about.join(", ")})]\n<<<\n${f.text}\n>>>`;
  }

  return { setup, read, forBrain, kindOf, ACCEPT, MAX_CHARS, BIG_CHARS: 40000, _decodeText: decodeText, _deps: () => ({ ...deps }) };
})();
if (typeof window !== "undefined") window.Files = Files;
if (typeof module !== "undefined" && module.exports) module.exports = Files;
