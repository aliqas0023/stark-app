#!/usr/bin/env node
// Writes www/release.json: a fingerprint of every web file, so the app can fetch only what changed in an update.
// Run after changing anything in www/:  npm run manifest
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const WWW = path.join(__dirname, "..", "www");
const OUT = "release.json";
// Bump when a web update needs native code that older installs do not have.
const NATIVE_API = 5;   // 3: Google sign-in inside the app on Android (StarkGoogle); 4: share sheet for PDF files; 5: phone reminders (local notifications)

function walk(dir, base = "") {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = base ? base + "/" + e.name : e.name;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), rel));
    else if (rel !== OUT && !e.name.startsWith(".")) out.push(rel);
  }
  return out;
}

function build() {
  const files = {};
  for (const rel of walk(WWW)) {
    const buf = fs.readFileSync(path.join(WWW, rel));
    files[rel] = { sha256: crypto.createHash("sha256").update(buf).digest("hex"), size: buf.length };
  }
  return { native: NATIVE_API, files };
}

module.exports = { build, NATIVE_API };

if (require.main === module) {
  fs.writeFileSync(path.join(WWW, OUT), JSON.stringify(build(), null, 1) + "\n");
  console.log("wrote www/" + OUT);
}
