"use strict";

/* The little character that peeks over the typing box. It pops up when someone types and follows the words with its
   eyes, thinks while Stark thinks, watches the answer being written, and is happy when it is done.
   It moves with transforms and by changing its picture only, so the keyboard stays smooth. */
const Peek = (() => {
  const PEOPLE = ["queen", "king", "goth", "soft", "oldmoney", "gothboy", "anime", "princess", "witch", "gamer", "cool", "curly", "girl", "boy", "hijab", "noir", "shemagh", "inventor", "astro"];
  const PETS = ["blackcat", "bunny", "cat", "fox", "bear", "panda", "koala", "penguin", "frog", "axolotl", "unicorn", "dino", "ghost", "robot"];
  const KINDS = PEOPLE.concat(PETS);   // the order of the hands and faces in their pictures
  const WATCH = 2600, WAIT = 14000, CHEER = 1900;   // how long it looks at the words, at the person, and stays happy

  /** What it should be doing now. `s`: off, busy, writing, typedAgo, focused, hasText, doneAgo, failed. */
  function moodFor(s) {
    if (s.off) return "away";
    if (s.busy) return s.writing ? "read" : "think";
    if (s.doneAgo < CHEER) return s.failed ? "sad" : "happy";
    if (s.hasText && s.typedAgo < WATCH) return "watch";
    if (s.hasText || s.focused) return s.typedAgo < WAIT ? "wait" : "doze";
    return "away";
  }

  /** Where the eyes point, from -1 to 1 each way, to look from one place on the screen at another. */
  function gaze(from, to) {
    const x = Math.max(-1, Math.min(1, (to.x - from.x) / 150));
    const y = Math.max(-1, Math.min(1, (to.y - from.y) / 60));
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }

  // ---------- the pictures ----------
  // Every character is drawn in 16 looks (4 x 4 in one picture): turning its head after the words, looking at the person,
  // eyes closed, thinking, reading, laughing, sad. The drawings are in stark-app/tools/peek.
  const LOOKS = { watch: [0, 1, 2, 3, 4], wait: 5, blink: 6, think: [7, 8, 9, 10, 11], read: 12, happy: [13, 14], sad: 15 };
  const PONDER = [9, 10, 11, 11, 11, 11, 10, 9, 8, 7, 7, 7, 7, 8];   // the head goes slowly from side to side

  /** The next picture for a mood, and how long it stays (0: until something changes).
      `at` is the one shown now, `n` counts the steps since the mood began, `x` (-1 to 1) is where the words are. */
  function step(mood, at, n, x, calm) {
    if (mood === "watch") {
      const want = Math.round((Math.max(-1, Math.min(1, x || 0)) + 1) * 2);
      const from = at > 4 || calm ? (calm ? want : 2) : at;
      const next = from + Math.sign(want - from);
      return { look: next, ms: next === want ? 0 : 55 };
    }
    if (mood === "wait") return calm || n % 2 === 0 ? { look: LOOKS.wait, ms: calm ? 0 : n === 0 ? 1300 : 3300 } : { look: LOOKS.blink, ms: 130 };
    if (mood === "doze") return { look: LOOKS.blink, ms: 0 };
    if (mood === "think") return { look: calm ? 9 : PONDER[n % PONDER.length], ms: calm ? 0 : 120 };
    if (mood === "read") return { look: LOOKS.read, ms: 0 };
    if (mood === "happy") return { look: LOOKS.happy[n % 2], ms: calm ? 0 : 210 };
    if (mood === "sad") return { look: LOOKS.sad, ms: 0 };
    return { look: at, ms: 0 };
  }
  const place = (i, cols, rows) => `${cols > 1 ? (i % cols) / (cols - 1) * 100 : 0}% ${rows > 1 ? Math.floor(i / cols) / (rows - 1) * 100 : 0}%`;

  // ---------- on the page ----------
  let el = null, input = null, kind = "off", timer = 0, ruler = null, onTap = null;
  const now = { busy: false, writing: false, focused: false, typed: 0, done: 0, failed: false, stopped: false, hidden: false, wink: 0 };
  let mood = "away", shown = 5, steps = 0, play = 0, aim = 0, pic = null;
  const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function setup(opts) {
    input = opts.input;
    onTap = opts.onTap;
    el = document.createElement("div");
    el.className = "peek";
    el.dataset.mood = "away";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `<div class="pk-clip"><div class="pk-body"><div class="pk-pic"></div><div class="pk-tap"></div></div></div>` +
      `<span class="pk-dots"><i></i><i></i><i></i></span><span class="pk-hand pk-hand-a"></span><span class="pk-hand pk-hand-b"></span>`;
    opts.box.appendChild(el);
    pic = el.querySelector(".pk-pic");
    const body = el.querySelector(".pk-tap");
    body.addEventListener("click", poke);
    body.addEventListener("mousedown", (e) => e.preventDefault());   // a tap on it doesn't take the keyboard away
    choose(opts.kind);
    input.addEventListener("input", () => { now.typed = Date.now(); update(); look(); });
    // the keyboard is on its way up at this moment: come out right after it
    input.addEventListener("focus", () => { setTimeout(() => { now.focused = document.activeElement === input; now.typed = Math.max(now.typed, Date.now() - WATCH); update(); }, 380); });
    input.addEventListener("blur", () => { now.focused = false; update(); });
  }
  function choose(k) {
    kind = KINDS.includes(k) ? k : "off";
    if (!el) return;
    el.classList.toggle("off", kind === "off");
    if (kind !== "off" && el.dataset.kind !== kind) {
      // its pictures are read before it comes out, so it never comes out empty
      const src = `peek/${kind}.webp`, img = new Image(), k = kind;
      el.dataset.kind = "";
      img.onload = () => {
        if (kind !== k) return;
        el.dataset.kind = k;
        pic.style.backgroundImage = `url(${src})`;
        el.querySelectorAll(".pk-hand").forEach((h) => { h.style.backgroundPosition = place(KINDS.indexOf(k), KINDS.length, 1); });
        show(LOOKS.wait);
        update();
      };
      img.src = src;
    }
    update();
  }
  /** What Stark is doing: { busy: true }, then { writing } while the words come, { failed } or { stopped } if it goes wrong
      or the person stops it, and { busy: false } at the end. */
  function answer(s) {
    if (s.busy && !now.busy) Object.assign(now, { writing: false, failed: false, stopped: false, typed: 0 });
    if (now.busy && s.busy === false) now.done = now.stopped ? 0 : Date.now();
    const same = Object.keys(s).every((k) => now[k] === s[k]);
    Object.assign(now, s);
    if (!same) update();
  }
  function hide(on) { now.hidden = on; update(); }
  function poke() {
    if (onTap) onTap();
    now.wink = Date.now();
    update();
  }

  function update() {
    if (!el) return;
    clearTimeout(timer);
    const t = Date.now();
    let m = moodFor({ off: kind === "off" || el.dataset.kind !== kind || now.hidden, busy: now.busy, writing: now.writing, typedAgo: t - now.typed, focused: now.focused,
      hasText: !!input.value.trim(), doneAgo: t - now.done, failed: now.failed });
    if (m !== "away" && t - now.wink < 1100) m = "happy";
    if (m !== mood) {
      mood = m;
      el.dataset.mood = m;
      steps = 0;
      clearTimeout(play);
      if (m !== "away") animate();
    }
    // the next change that comes by itself (not one from typing or an answer)
    const waits = [now.wink + 1100 - t, now.done + CHEER - t, now.typed + WATCH - t, now.typed + WAIT - t].filter((w) => w > 0);
    if (m !== "away" && waits.length) timer = setTimeout(update, Math.min(...waits) + 20);
  }

  function show(look) {
    shown = look;
    el.dataset.look = look;
    pic.style.backgroundPosition = place(look, 4, 4);
  }
  /** Plays the mood: picture after picture, for as long as it lasts. */
  function animate() {
    clearTimeout(play);
    const s = step(mood, shown, steps, aim, calm());
    steps += 1;
    if (s.look !== shown) show(s.look);
    if (s.ms) play = setTimeout(animate, s.ms);
  }

  /** The head turns to the place in the box where the words are being written. */
  function look() {
    if (mood !== "watch") return;
    const at = caret(), me = el.querySelector(".pk-clip").getBoundingClientRect();
    aim = gaze({ x: me.left + me.width / 2, y: me.bottom - 20 }, at).x;
    animate();
  }
  function caret() {
    const box = input.getBoundingClientRect();
    if (!ruler) {
      ruler = document.createElement("div");
      ruler.className = "pk-ruler";
      document.body.appendChild(ruler);
      const cs = getComputedStyle(input);
      ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].forEach((k) => { ruler.style[k] = cs[k]; });
    }
    const end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    ruler.style.width = box.width + "px";
    ruler.style.direction = getComputedStyle(input).direction;
    ruler.dir = /^[^A-Za-z\u0600-\u06FF]*[A-Za-z]/.test(input.value) ? "ltr" : "rtl";
    ruler.textContent = input.value.slice(Math.max(0, end - 400), end) || " ";
    const mark = document.createElement("span");
    mark.textContent = "\u200b";
    ruler.appendChild(mark);
    return { x: box.left + mark.offsetLeft, y: Math.min(box.bottom, box.top + mark.offsetTop - input.scrollTop + 12) };
  }

  /** A small face of one of them, for the choice in Settings. */
  const picture = (k) => (KINDS.includes(k) ? `<span class="pk-face" style="background-position:${place(KINDS.indexOf(k), KINDS.length, 1)}"></span>` : "");
  return { KINDS, PEOPLE, PETS, LOOKS, setup, choose, answer, hide, update, picture, moodFor, gaze, step, get mood() { return mood; } };
})();
if (typeof window !== "undefined") window.Peek = Peek;
if (typeof module !== "undefined" && module.exports) module.exports = Peek;
