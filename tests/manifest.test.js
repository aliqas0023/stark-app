// www/release.json must match the files, or updates would fetch the wrong things.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { build } = require("../scripts/web-manifest.js");

test("the web fingerprint is up to date (run: npm run manifest)", () => {
  const saved = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "www", "release.json"), "utf8"));
  assert.deepEqual(saved, build());
});
