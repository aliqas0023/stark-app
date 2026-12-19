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

test("even when the whole answer arrives at once, it is written at a calm, readable pace", () => {
  const answer = "كلمة ".repeat(80);            // 400 letters, as Groq sends it in a blink
  const { st } = run(answer, 1);
  assert.ok(st.shown < answer.length * 0.6, `not rushed: ${st.shown} of ${answer.length} after 1 s`);
  assert.ok(st.shown > answer.length * 0.2, `but not slow: ${st.shown} after 1 s`);
  const done = run(answer, 5);
  assert.equal(done.st.shown, answer.length, "a normal answer is fully written within a few seconds");
});

test("a very long answer speeds up a little so it never drags", () => {
  const long = "كلمة ".repeat(400);             // 2000 letters
  const { st } = run(long, 10);
  assert.equal(st.shown, long.length);
});

test("the end of the answer keeps the same calm pace", () => {
  const answer = "كلمة ".repeat(80);
  const a = run(answer, 0.5).st.shown;
  const b = run(answer, 0.5, { finishing: true }).st.shown;
  assert.ok(b <= a * 1.5, `finishing does not jump ahead (${a} vs ${b})`);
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
