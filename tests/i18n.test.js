// The app's words exist in both languages, and every word the app asks for is in the dictionary.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const I18n = require("../www/i18n.js");

const WWW = path.join(__dirname, "..", "www");
const read = (f) => fs.readFileSync(path.join(WWW, f), "utf8");

test("Arabic and English have the same words", () => {
  assert.deepEqual(Object.keys(I18n.DICT.en).sort(), Object.keys(I18n.DICT.ar).sort());
});

test("the phone's language decides when set to automatic", () => {
  assert.equal(I18n.resolve("auto", "ar-IQ"), "ar");
  assert.equal(I18n.resolve("auto", "en-US"), "en");
  assert.equal(I18n.resolve("auto", "tr-TR"), "en");
  assert.equal(I18n.resolve("ar", "en-US"), "ar");
  assert.equal(I18n.resolve("en", "ar-IQ"), "en");
});

test("words are filled in", () => {
  I18n.setLang("en");
  assert.equal(I18n.t("version", { v: "1.0.14" }), "Version 1.0.14");
  I18n.setLang("ar");
  assert.equal(I18n.t("version", { v: "1.0.14" }), "الإصدار 1.0.14");
});

test("every word the page and the code ask for is in the dictionary", () => {
  const keys = new Set(Object.keys(I18n.DICT.ar));
  const html = read("index.html");
  const used = new Set();
  for (const m of html.matchAll(/data-i18n(?:-ph|-aria|-title)?="([^"]+)"/g)) used.add(m[1]);
  for (const f of ["app.js", "brain.js", "voice.js", "local.js", "tools.js", "more.js"]) {
    for (const m of read(f).matchAll(/\bt\("([A-Za-z0-9]+)"/g)) used.add(m[1]);
  }
  const missing = [...used].filter((k) => !keys.has(k));
  assert.deepEqual(missing, []);
  assert.ok(used.size > 100, `the app uses the dictionary (${used.size} words)`);
});

test("no Arabic words are left written straight into the page or the app's messages", () => {
  const html = read("index.html")
    .replace(/<script>[\s\S]*?<\/script>/g, "")
    .replace(/data-i18n[^>]*>[^<]*</g, ">x<")      // text that the dictionary replaces
    .replace(/ id="[^"]*"[^>]*>[^<]*</g, ">x<")     // text the app fills in itself
    .replace(/<b>العربية<\/b>/g, "");               // a language is always shown by its own name
  const leftovers = [...html.matchAll(/>([^<>]*[\u0600-\u06FF][^<>]*)</g)].map((m) => m[1].trim());
  assert.deepEqual(leftovers, []);
});

test("words picked at run time exist too: the steps of a research, kinds of skills, reasons and problems", () => {
  const Skills = require("../www/skills.js");
  const keys = new Set(Object.keys(I18n.DICT.ar)), needed = [];
  for (const m of read("research.js").matchAll(/key: "(\w+)"/g)) needed.push(/^deep/.test(m[1]) ? m[1] : "deep_" + m[1]);
  for (const m of (read("skills.js") + read("tasks.js")).matchAll(/new (?:Skill|Task)Error\("(\w+)"/g)) needed.push(m[1]);
  for (const m of read("skillcheck.js").matchAll(/^    \["(\w+)", \//gm)) needed.push("why_" + m[1]);
  for (const m of read("more.js").matchAll(/"((?:sk|tk)[A-Z]\w+)"/g)) needed.push(m[1]);
  needed.push("why_hidden", ...Skills.KINDS.map((k) => "sk_" + k));
  assert.ok(needed.length > 90, String(needed.length));
  assert.deepEqual(needed.filter((k) => !keys.has(k)), []);
});

test("words picked at run time exist too: permissions, tool statuses, weather", () => {
  const Tools = require("../www/tools.js");
  const Today = require("../www/today.js");
  const keys = new Set(Object.keys(I18n.DICT.ar));
  const needed = Object.values(Tools.GROUPS).concat(["permGoogle", "permTitle", "permAlways", "permOff", "allow", "dontAllow"])
    .concat(["web_search", "open_page", "make_image", "today_brief", "use_skill", "find_skill", "make_task", ...Tools.GOOGLE_TOOLS, "nope"].map(Tools.statusKey))
    .concat([0, 1, 2, 3, 45, 51, 61, 71, 80, 85, 95].map((c) => "sky_" + Today.sky(c)));
  assert.deepEqual(needed.filter((k) => !keys.has(k)), []);
});
