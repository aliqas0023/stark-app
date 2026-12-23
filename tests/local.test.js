const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
global.localStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
const Local = require("../www/local.js");

test("thinking blocks never reach the screen, even split across pieces", () => {
  const clean = Local.thinkFilter();
  const out = ["<thi", "nk>\nhmm let me", " think</th", "ink>\n\nهلا", " بيك <b", "r>ok"].map((x) => clean(x)).join("");
  assert.equal(out + clean("", true), "هلا بيك <br>ok");
});

test("text without thinking passes untouched", () => {
  const clean = Local.thinkFilter();
  assert.equal(["a < b", " and c <th"].map((x) => clean(x)).join("") + clean("", true), "a < b and c <th");
});

test("the small brain gets text only and the newest messages", () => {
  const msgs = [{ role: "system", content: "sys" }];
  for (let i = 0; i < 30; i++) msgs.push({ role: i % 2 ? "assistant" : "user", content: "x".repeat(500) });
  msgs.push({ role: "user", content: [{ type: "text", text: "شوف" }, { type: "image_url", image_url: { url: "data:," } }] });
  const out = Local.fit(msgs);
  assert.equal(out[0].content, "sys");
  assert.equal(out.at(-1).content, "شوف");
  assert.ok(out.length < msgs.length);
  assert.ok(out.every((m) => typeof m.content === "string"));
});

test("models are listed with sizes and download addresses", () => {
  assert.ok(Local.MODELS.length >= 1, "in a browser only the light brain (the page engine can hold it)");
  for (const m of Local.MODELS) assert.match(m.url, /^https:\/\/huggingface\.co\/.+\.gguf$/);
  assert.equal(Local.ready(), false);
});
