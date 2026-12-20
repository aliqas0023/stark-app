// Stark runs what it builds: pages and designs open inside the app, JavaScript and Python run and show their output.
const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
const Runner = require("../www/runner.js");

test("pages, designs, JavaScript and Python can run; other code can only be copied", () => {
  assert.equal(Runner.kind("html"), "page");
  assert.equal(Runner.kind("HTML"), "page");
  assert.equal(Runner.kind("svg"), "page");
  assert.equal(Runner.kind("xml", "<svg viewBox='0 0 10 10'></svg>"), "page");
  assert.equal(Runner.kind("javascript"), "js");
  assert.equal(Runner.kind("js"), "js");
  assert.equal(Runner.kind("python"), "python");
  assert.equal(Runner.kind("py"), "python");
  assert.equal(Runner.kind("bash"), null);
  assert.equal(Runner.kind("xml", "<root/>"), null);
  assert.equal(Runner.kind(""), null);
});

test("a page runs as written, and fits a phone even if it forgot to say so", () => {
  const full = "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width\"></head><body>hi</body></html>";
  assert.equal(Runner.srcdoc("page", full), full);
  const bare = "<html><head><title>x</title></head><body><h1>مرحبا</h1></body></html>";
  const doc = Runner.srcdoc("page", bare);
  assert.match(doc, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(doc, /<h1>مرحبا<\/h1>/);
  assert.match(Runner.srcdoc("page", "<div>loose</div>"), /<meta name="viewport"[^>]*>[\s\S]*<div>loose<\/div>/);
});

test("a drawing on its own is centred on the screen", () => {
  const doc = Runner.srcdoc("page", "<svg viewBox='0 0 10 10'><circle r='4'/></svg>");
  assert.match(doc, /<body[^>]*>\s*<svg/);
  assert.match(doc, /place-items:\s*center/);
});

test("JavaScript runs with its printed lines shown, and code cannot break out of its box", () => {
  const doc = Runner.srcdoc("js", 'console.log(6 * 7); const s = "</script><b>x</b>";');
  assert.match(doc, /console\[k\]\s*=/);                     // console output is caught and shown
  assert.ok(!/<\/script><b>x<\/b>/i.test(doc), "a closing script tag inside the code is defused");
  assert.match(doc, /console\.log\(6 \* 7\)/);
});

test("Python runs on Pyodide (loaded the first time, then cached) with its printed lines shown", () => {
  const code = 'print("سلام")\nimport math\nprint(math.pi)  # </script>';
  const doc = Runner.srcdoc("python", code);
  assert.match(doc, /https:\/\/cdn\.jsdelivr\.net\/npm\/pyodide@\d+\.\d+\.\d+\/pyodide\.js/);
  assert.match(doc, /loadPackagesFromImports/);
  assert.match(doc, /setStdout/);
  assert.ok(!doc.includes("</script>\")"), "the code travels as data, not as markup");
  const embedded = JSON.parse(/const code = (".*?");\n/s.exec(doc)[1]);
  assert.equal(embedded, code);
});

test("the run box is cut off from the app: no access to its storage, keys or cookies", () => {
  assert.ok(!Runner.SANDBOX.split(" ").includes("allow-same-origin"));
  assert.ok(Runner.SANDBOX.split(" ").includes("allow-scripts"));
});
