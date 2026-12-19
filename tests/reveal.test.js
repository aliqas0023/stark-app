// Answers appear at an even, natural pace: whole words, quicker when far behind, never all at once.
const test = require("node:test");
const assert = require("node:assert/strict");
const Reveal = require("../www/reveal.js");

const fresh = () => ({ shown: 0, carry: 0, cps: 0 });
function run(text, seconds, { finishing = false, st = fresh(), fps = 60 } = {}) {
  const frames = [];
  for (let i = 0; i < Math.round(seconds * fps); i++) frames.push(Reveal.advance(st, text, 1 / fps, finishing));
  return { st, frames };
}

const sentence = "أفضل وقت للرياضة هو الوكت اللي تكدر تلتزم بي كل يوم، والصبح يساعد على النشاط.";

test("text does not appear all at once", () => {
  const { frames } = run(sentence, 1 / 60);
  assert.ok(frames[0] < sentence.length);
});

test("words appear whole, never cut in the middle", () => {
  const st = fresh();
  for (let i = 0; i < 200 && st.shown < sentence.length; i++) {
    const before = st.shown;
    const pos = Reveal.advance(st, sentence, 1 / 60, false);
    if (pos !== before && pos < sentence.length) assert.match(sentence[pos], /\s/, `stopped inside a word at ${pos}`);
  }
});

test("a big burst from a fast model is mostly shown within the first second", () => {
  const long = "كلمة ".repeat(300);
  const { st } = run(long, 0.8);
  assert.ok(st.shown > long.length * 0.8, `${st.shown} of ${long.length}`);
});

test("a short answer flows at a calm pace instead of jumping", () => {
  const { frames } = run(sentence, 0.15);
  const moves = frames.filter((v, i) => i && v !== frames[i - 1]).length;
  assert.ok(moves >= 3, "it moves in several small steps");
  assert.ok(frames.at(-1) < sentence.length, "but is not finished after 150 ms");
});

test("at the end, what is left is shown quickly", () => {
  const long = "كلمة ".repeat(200);
  const { st } = run(long, 0.32, { finishing: true });
  assert.equal(st.shown, long.length);
});

test("nothing is shown past the text, and a shorter text pulls it back", () => {
  const st = fresh();
  run("كلمتين بس", 2, { st });
  assert.equal(st.shown, "كلمتين بس".length);
  assert.equal(Reveal.advance(st, "كلمة", 1 / 60, false), 4);
});

test("a half-written bold or code is shown finished, not as raw symbols", () => {
  assert.equal(Reveal.closeOpen("هذا **مهم"), "هذا **مهم**");
  assert.equal(Reveal.closeOpen("هذا **مهم** جداً"), "هذا **مهم** جداً");
  assert.equal(Reveal.closeOpen("شغّل `npm"), "شغّل `npm`");
  assert.equal(Reveal.closeOpen("```js\nlet a = 1"), "```js\nlet a = 1\n```");
  assert.equal(Reveal.closeOpen("```js\nlet a = '**'\n```\nتم"), "```js\nlet a = '**'\n```\nتم");
});
