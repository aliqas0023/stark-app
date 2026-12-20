#!/usr/bin/env node
// pdf.js ships as ES modules. The iPhone refuses a module script from an updated copy of the app (the file is not
// served as JavaScript), so the app loads plain-script copies made here: the module is wrapped in a function, its
// exports go on one global (pdfjsLib / pdfjsWorker), and import.meta.url becomes the script's own address.
// Run after updating pdf.js: node scripts/pdfjs-classic.js
"use strict";
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "www", "vendor", "pdfjs");

function classic(source, globalName) {
  const at = source.lastIndexOf("export{");
  if (at < 0) throw new Error("no export list found");
  const end = source.indexOf("}", at);
  const list = source.slice(at + "export{".length, end).split(",").map((x) => x.trim()).filter(Boolean);
  const props = list.map((item) => {
    const m = item.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);
    if (!m) throw new Error("can't read export: " + item);
    return `${m[2] || m[1]}:${m[1]}`;
  });
  const rest = source.slice(end + 1).replace(/^;/, "");
  const body = source.slice(0, at) + rest;
  if (/import\s*\{|^\s*import\s/m.test(body.slice(0, 2000))) throw new Error("static imports are not supported");
  return "/* plain-script copy of pdf.js made by scripts/pdfjs-classic.js (Apache-2.0, see LICENSE) */\n" +
    "(function(){\"use strict\";var __pdfjsSelf=(typeof document!==\"undefined\"&&document.currentScript&&document.currentScript.src)||\"\";\n" +
    body.replace(/import\.meta\.url/g, "__pdfjsSelf") +
    `\nglobalThis.${globalName}={${props.join(",")}};})();\n`;
}

function make(from, to, globalName) {
  const out = classic(fs.readFileSync(path.join(DIR, from), "utf8"), globalName);
  fs.writeFileSync(path.join(DIR, to), out);
  return out;
}

if (require.main === module) {
  make("pdf.min.js", "pdf.classic.js", "pdfjsLib");
  make("pdf.worker.min.js", "pdf.worker.classic.js", "pdfjsWorker");
  console.log("made pdf.classic.js and pdf.worker.classic.js");
}
module.exports = { classic };
