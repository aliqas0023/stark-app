// Math in answers is pulled out before the text is formatted, then drawn as real equations.
const test = require("node:test");
const assert = require("node:assert/strict");
const MathText = require("../www/math.js");

const texs = (r) => r.items.map((i) => [i.tex, i.display]);

test("$$…$$ and \\[…\\] are equations on their own line; $…$ and \\(…\\) sit inside the sentence", () => {
  const r = MathText.extract("الحل:\n$$x^2+1=0$$\nو \\(a+b\\) و $k=-5$ و \\[\\det A\\]");
  assert.deepEqual(texs(r), [["x^2+1=0", true], ["a+b", false], ["k=-5", false], ["\\det A", true]]);
  assert.doesNotMatch(r.text, /[$\\]/, "nothing of the math is left for the text formatter to mangle");
});

test("an equation can run over several lines", () => {
  const r = MathText.extract("$$\n\\begin{pmatrix}1 & 2\\\\\n3 & 4\\end{pmatrix}\n$$");
  assert.deepEqual(texs(r), [["\\begin{pmatrix}1 & 2\\\\\n3 & 4\\end{pmatrix}", true]]);
});

test("money is not math", () => {
  for (const t of ["السعر $5 والثاني $10", "costs $ 5", "pay $20.", "\\$5 and \\$6"]) {
    assert.equal(MathText.extract(t).items.length, 0, t);
  }
});

test("code is left alone: fenced, inline, and a fence still being written", () => {
  const t = "```python\nprint('$x$')\n```\nو `$y$` ثم $z$\n```js\nlet a = '$$b$$'";
  assert.deepEqual(texs(MathText.extract(t)), [["z", false]]);
});

test("an equation still being written stays text until it is closed", () => {
  assert.equal(MathText.extract("$$\\begin{pmatrix} 1").items.length, 0);
  assert.equal(MathText.extract("قيمة $x").items.length, 0);
});

test("pipes inside math do not break a table", () => {
  const r = MathText.extract("| a | b |\n|---|---|\n| $|x|$ | 2 |");
  assert.deepEqual(texs(r), [["|x|", false]]);
  assert.equal(r.text.split("\n")[2].split("|").length, 4);
});

test("has() spots math cheaply", () => {
  assert.ok(MathText.has("اذن $x=2$"));
  assert.ok(MathText.has("\\(x\\)"));
  assert.ok(!MathText.has("بدون رياضيات"));
});
