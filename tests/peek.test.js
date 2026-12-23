// The little character over the typing box: what it does at each moment, and where it looks.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Peek = require("../www/peek.js");
const I18n = require("../www/i18n.js");

const LONG = 1e9;
const s = (over) => Object.assign({ off: false, busy: false, writing: false, typedAgo: LONG, focused: false, hasText: false, doneAgo: LONG, failed: false }, over);

test("it is away until someone comes to write", () => {
  assert.equal(Peek.moodFor(s()), "away");
  assert.equal(Peek.moodFor(s({ focused: true, typedAgo: 3000 })), "wait");
});

test("it watches the words while they are being typed, then looks at the person", () => {
  assert.equal(Peek.moodFor(s({ focused: true, hasText: true, typedAgo: 100 })), "watch");
  assert.equal(Peek.moodFor(s({ focused: true, hasText: true, typedAgo: 5000 })), "wait");
  assert.equal(Peek.moodFor(s({ focused: true, hasText: true, typedAgo: 60000 })), "doze");
});

test("it thinks while Stark thinks, and sinks to read while the answer is written", () => {
  assert.equal(Peek.moodFor(s({ busy: true })), "think");
  assert.equal(Peek.moodFor(s({ busy: true, writing: true })), "read");
});

test("it cheers for a moment after an answer, is sad after a failure, then leaves", () => {
  assert.equal(Peek.moodFor(s({ doneAgo: 300 })), "happy");
  assert.equal(Peek.moodFor(s({ doneAgo: 300, failed: true })), "sad");
  assert.equal(Peek.moodFor(s({ doneAgo: 10000 })), "away");
});

test("turned off, or in a voice chat, it never shows", () => {
  assert.equal(Peek.moodFor(s({ off: true, busy: true })), "away");
});

test("the eyes point from the character to the words and never too far", () => {
  assert.deepEqual(Peek.gaze({ x: 100, y: 100 }, { x: 175, y: 130 }), { x: .5, y: .5 });
  assert.deepEqual(Peek.gaze({ x: 0, y: 0 }, { x: -900, y: 900 }), { x: -1, y: 1 });
});

test("its head turns after the words one step at a time, and stops when it gets there", () => {
  let at = 5, seen = [];
  for (let i = 0; i < 9; i++) { const s = Peek.step("watch", at, i, 1); at = s.look; seen.push(at); if (!s.ms) break; }
  assert.deepEqual(seen, [3, 4]);
  assert.deepEqual(Peek.step("watch", 4, 0, -1), { look: 3, ms: 55 });
  assert.deepEqual(Peek.step("watch", 2, 0, 0), { look: 2, ms: 0 });
});

test("while waiting it blinks now and then; thinking, its head goes from side to side", () => {
  assert.equal(Peek.step("wait", 5, 0, 0).look, Peek.LOOKS.wait);
  assert.deepEqual(Peek.step("wait", 5, 1, 0), { look: Peek.LOOKS.blink, ms: 130 });
  const looks = new Set(Array.from({ length: 14 }, (_, n) => Peek.step("think", 9, n, 0).look));
  assert.deepEqual([...looks].sort((a, b) => a - b), Peek.LOOKS.think);
});

test("people who asked their phone for less motion get still pictures", () => {
  for (const m of ["watch", "wait", "think", "read", "happy", "sad", "doze"]) assert.equal(Peek.step(m, 5, 0, .5, true).ms, 0, m);
});

test("every character has its pictures, a small face for Settings and a name in both languages", () => {
  const dir = path.join(__dirname, "..", "www", "peek");
  assert.ok(Peek.KINDS.length >= 8);
  for (const k of Peek.KINDS) {
    const size = fs.statSync(path.join(dir, k + ".webp")).size;
    assert.ok(size > 15e3 && size < 500e3, `${k}: ${size}`);
    assert.ok(Peek.picture(k).includes("background-position"), k);
  }
  for (const f of ["hands.webp", "faces.webp"]) assert.ok(fs.existsSync(path.join(dir, f)), f);
  for (const k of Peek.KINDS.concat("off")) for (const lang of ["ar", "en"]) assert.ok(I18n.DICT[lang]["peek_" + k], `${lang} ${k}`);
  assert.equal(Peek.picture("nobody"), "");
});
