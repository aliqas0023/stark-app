"use strict";

/* Stark for iPhone and Android: chats, settings and both brains live in the app. */

const $ = (s) => document.querySelector(s);
const els = {
  app: $("#app"), sidebar: $("#sidebar"), scrim: $("#scrim"), sideList: $("#side-list"), search: $("#search"),
  log: $("#log"), welcome: $("#welcome"), greeting: $("#greeting"), setupCard: $("#setup-card"),
  input: $("#input"), send: $("#send"), mic: $("#mic"), previews: $("#previews"),
  title: $("#title"), brainLabel: $("#brain-label"), brainDot: $("#brain-dot"),
  settings: $("#settings"), pages: $("#pages"), pageTitle: $("#page-title"),
  sheet: $("#sheet"), sheetScrim: $("#sheet-scrim"), sheetTitle: $("#sheet-title"), sheetBody: $("#sheet-body"),
  voice: $("#voice"), voiceState: $("#voice-state"), voiceBrain: $("#voice-brain"),
  scanner: $("#scanner"), cam: $("#cam"), toast: $("#toast"),
};

const VERSION = "1.0.0";
const VOICES = { ar: ["abdullah", "fahad", "sultan", "lulwa", "noura", "aisha"], en: ["daniel", "austin", "troy", "autumn", "diana", "hannah"] };
const cap = window.Capacitor;
const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const plugin = (name) => (native && cap.Plugins && cap.Plugins[name]) || null;

/* ---------- storage ---------- */
const Store = {
  get(key, fallback) { try { const v = localStorage.getItem("stark." + key); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } },
  set(key, value) { try { localStorage.setItem("stark." + key, JSON.stringify(value)); return true; } catch (_) { return false; } },
};

let settings = Object.assign({ userName: "", mode: "auto" }, Brain.DEFAULTS, Store.get("settings", {}));
// a random id made on this phone, so Stark's server can slow down heavy use; it says nothing about who you are
if (!settings.deviceId) {
  settings.deviceId = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  Store.set("settings", settings);
}
let chats = Store.get("chats", []);
const state = { chat: null, busy: false, abort: null, images: [], voiceMode: false, listening: null, dictation: null,
  online: navigator.onLine, pages: [] };

const hasKey = () => Brain.hasBrain(settings);
const ownKey = () => !!((settings.groqKey || "").trim() || (settings.geminiKey || "").trim());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function saveChats() {
  const slim = chats.slice(0, 300).map((c) => Object.assign({}, c, {
    messages: c.messages.map((m) => (m.images ? { role: m.role, content: m.content, hadImage: true, via: m.via } : m)),
  }));
  if (!Store.set("chats", slim)) toast("الذاكرة مليانة: امسح محادثات قديمة.");
  if (wide.matches) renderSide();
}

/* On a tablet the list of chats stays open beside the conversation, like Claude's tablet app. */
const wide = matchMedia("(min-width: 840px)");

function saveSettings(patch) {
  settings = Object.assign({}, settings, patch);
  Store.set("settings", settings);
  applySettings();
}

/* ---------- small helpers ---------- */
let toastTimer = null;
function toast(text) {
  els.toast.textContent = text;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3800);
}
function icon(name) { return `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`; }
function tap() { const h = plugin("Haptics"); if (h) h.impact({ style: "LIGHT" }).catch(() => {}); }
function nearBottom() { return els.log.scrollHeight - els.log.scrollTop - els.log.clientHeight < 140; }
function scrollDown(force) { if (force || nearBottom()) els.log.scrollTop = els.log.scrollHeight; }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("انسخ."); } catch (_) { toast("ما كدرت أنسخ."); }
}
const initial = (name) => ((name || "").trim()[0] || "؟").toUpperCase();

function greeting() {
  const h = new Date().getHours();
  const part = h < 5 ? "سهرانين" : h < 12 ? "صباح الخير" : h < 17 ? "هلا" : "مساء الخير";
  const name = (settings.userName || "").trim();
  return name ? `${part} يا ${name}` : "هلا، شنو تحتاج؟";
}

/* ---------- which brain answers ---------- */
function brainNow() {
  if (settings.mode === "local") return "local";
  if (settings.mode === "online") return "online";
  return state.online && hasKey() ? "online" : Local.ready() ? "local" : "online";
}

function showBrain() {
  const now = brainNow();
  const labels = { auto: "تلقائي", online: "بالنت", local: "على التلفون" };
  let text = labels[settings.mode];
  if (settings.mode === "auto") text += now === "local" ? " · على التلفون" : state.online ? "" : " · ماكو نت";
  els.brainLabel.textContent = text;
  els.brainDot.className = "dot" + (now === "local" ? " local" : state.online ? "" : " off");
}

/* ---------- rendering ---------- */
marked.setOptions({ gfm: true, breaks: true });

function renderMarkdown(target, text) {
  target.innerHTML = DOMPurify.sanitize(marked.parse(text || ""));
  target.querySelectorAll("p, li, h1, h2, h3, blockquote, td, th").forEach((n) => n.setAttribute("dir", "auto"));
  target.querySelectorAll("pre > code").forEach((code) => {
    const pre = code.parentElement;
    const lang = ((code.className.match(/language-(\S+)/) || [])[1] || "").toLowerCase();
    try { if (window.hljs) hljs.highlightElement(code); } catch (_) {}
    const box = document.createElement("div");
    box.className = "code";
    const bar = document.createElement("div");
    bar.className = "code-bar";
    bar.innerHTML = `<span>${lang || "code"}</span>`;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "انسخ";
    copy.addEventListener("click", () => copyText(code.textContent));
    bar.appendChild(copy);
    pre.replaceWith(box);
    box.append(bar, pre);
  });
  target.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
}

function showWelcome(on) {
  els.welcome.hidden = !on;
  if (on) els.greeting.textContent = greeting();
}

function addUser(text, images) {
  showWelcome(false);
  const row = document.createElement("div");
  row.className = "msg user";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.dir = "auto";
  (images || []).forEach((b64) => {
    const img = document.createElement("img");
    img.src = "data:image/jpeg;base64," + b64;
    img.alt = "صورة";
    bubble.appendChild(img);
  });
  if (text) bubble.appendChild(document.createTextNode(text));
  row.appendChild(bubble);
  let press = null;
  bubble.addEventListener("touchstart", () => { press = setTimeout(() => { tap(); copyText(text); }, 550); }, { passive: true });
  ["touchend", "touchmove", "touchcancel"].forEach((ev) => bubble.addEventListener(ev, () => clearTimeout(press), { passive: true }));
  els.log.appendChild(row);
  return row;
}

function addBot(text, via) {
  showWelcome(false);
  const row = document.createElement("div");
  row.className = "msg bot";
  const notes = document.createElement("div");
  const body = document.createElement("div");
  body.className = "body";
  const acts = document.createElement("div");
  acts.className = "acts";
  row.append(notes, body, acts);
  els.log.appendChild(row);
  let current = text || "";
  let frame = 0;
  // smooth writing: the answer appears word by word at an even pace, new words fading in (see reveal.js)
  const pace = { shown: current.length, carry: 0, cps: 0 };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let marks = [], lastT = 0, finishing = null;
  const draw = (t) => {
    renderMarkdown(body, Reveal.closeOpen(current.slice(0, pace.shown)));
    if (!calm) {
      const len = body.textContent.length;
      if (!marks.length || marks[marks.length - 1].len !== len) marks.push({ len, t });
      marks = marks.filter((m, i) => i === marks.length - 1 || t - m.t < Reveal.FADE_MS * 2);
      Reveal.fadeTail(body, marks, t);
    }
    scrollDown();
  };
  const tick = (t) => {
    frame = 0;
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 1 / 60;
    lastT = t;
    const before = pace.shown;
    Reveal.advance(pace, current, dt, !!finishing);
    const fading = !calm && marks.length && t - marks[marks.length - 1].t < Reveal.FADE_MS;
    if (pace.shown !== before || fading) draw(t);
    if (pace.shown < current.length || fading) { frame = requestAnimationFrame(tick); return; }
    lastT = 0;
    if (finishing) { const done = finishing; finishing = null; done(); }
  };
  const wake = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const view = {
    get text() { return current; },
    thinking() { body.innerHTML = '<span class="thinking"><i></i><i></i><i></i></span>'; },
    set(t) {
      current = t;
      if (pace.shown > current.length) pace.shown = current.length;
      wake();
    },
    badge(textLabel) {
      const b = document.createElement("span");
      b.className = "badge";
      b.innerHTML = icon("chip") + textLabel;
      notes.appendChild(b);
    },
    note(message, error) {
      const p = document.createElement("p");
      p.className = "note" + (error ? " error" : "");
      p.textContent = message;
      notes.appendChild(p);
    },
    finish(isLast) {
      if (pace.shown < current.length && !calm) { finishing = () => view.finish(isLast); wake(); return; }
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      pace.shown = current.length;
      marks = [];
      if (current) renderMarkdown(body, current); else body.innerHTML = "";
      acts.innerHTML = "";
      if (!current.trim()) return;
      const button = (name, label, run) => {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = icon(name);
        b.setAttribute("aria-label", label);
        b.addEventListener("click", () => { tap(); run(b); });
        acts.appendChild(b);
      };
      button("copy", "انسخ", () => copyText(current));
      button("speak", "استمع", async (b) => {
        if (b.classList.contains("on")) { Voice.stop(); return; }
        Voice.unlock();
        document.querySelectorAll(".acts .on").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        await Voice.speak(current);
        b.classList.remove("on");
      });
      if (isLast) button("again", "جاوب مرة ثانية", () => regenerate());
    },
  };
  if (via === "local") view.badge("من العقل اللي على التلفون");
  if (text) view.finish(false);
  return view;
}

function renderChat() {
  [...els.log.querySelectorAll(".msg")].forEach((n) => n.remove());
  const msgs = state.chat ? state.chat.messages : [];
  showWelcome(!msgs.length);
  msgs.forEach((m, i) => {
    if (m.role === "user") addUser(m.content + (m.hadImage ? " (صورة)" : ""), m.images);
    else addBot(m.content, m.via).finish(i === msgs.length - 1);
  });
  scrollDown(true);
}

/* ---------- sidebar ---------- */
function dayGroup(ts) {
  const d = new Date(ts), now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= start) return "اليوم";
  if (ts >= start - 864e5) return "أمس";
  if (ts >= start - 7 * 864e5) return "آخر 7 أيام";
  if (ts >= start - 30 * 864e5) return "آخر 30 يوم";
  return d.toLocaleDateString("ar-IQ", { year: "numeric", month: "long" });
}

function renderSide() {
  const q = els.search.value.trim().toLowerCase();
  const list = chats.filter((c) => !q || (c.title || "").toLowerCase().includes(q)
    || c.messages.some((m) => (m.content || "").toLowerCase().includes(q)));
  els.sideList.innerHTML = "";
  if (!list.length) {
    els.sideList.innerHTML = `<p class="side-empty">${q ? "ما لگيت شي." : "محادثاتك تطلع هنا."}</p>`;
    return;
  }
  let group = "";
  list.forEach((c) => {
    const g = dayGroup(c.updated || c.created);
    if (g !== group) {
      group = g;
      const h = document.createElement("div");
      h.className = "side-group";
      h.textContent = g;
      els.sideList.appendChild(h);
    }
    const b = document.createElement("button");
    b.className = "side-item" + (state.chat && state.chat.id === c.id ? " current" : "");
    b.innerHTML = "<span></span>";
    b.firstChild.textContent = c.title || "محادثة";
    b.firstChild.dir = "auto";
    b.addEventListener("click", () => { openChat(c.id); closeSide(); });
    let press = null;
    b.addEventListener("touchstart", () => { press = setTimeout(() => { press = "done"; tap(); chatActions(c); }, 550); }, { passive: true });
    b.addEventListener("touchend", (e) => { if (press === "done") e.preventDefault(); clearTimeout(press); press = null; });
    ["touchmove", "touchcancel"].forEach((ev) => b.addEventListener(ev, () => { clearTimeout(press); press = null; }, { passive: true }));
    b.addEventListener("contextmenu", (e) => { e.preventDefault(); chatActions(c); });
    els.sideList.appendChild(b);
  });
}

function openSide() { renderSide(); els.app.classList.add("side-open"); els.scrim.hidden = false; }
function closeSide() { els.app.classList.remove("side-open"); els.scrim.hidden = true; els.search.blur(); }

function chatActions(c) {
  openSheet(c.title || "محادثة", [
    { icon: "edit", label: "غيّر الاسم", run: () => {
      const name = prompt("الاسم الجديد:", c.title || "");
      if (name && name.trim()) { c.title = name.trim().slice(0, 60); saveChats(); renderSide(); }
    } },
    { icon: "trash", label: "امسح المحادثة", danger: true, run: () => {
      if (!confirm(`أمسح "${c.title}"؟`)) return;
      chats = chats.filter((x) => x.id !== c.id);
      saveChats();
      if (state.chat && state.chat.id === c.id) newChat();
      renderSide();
    } },
  ]);
}

function openChat(id) {
  if (state.busy) return;
  state.chat = chats.find((c) => c.id === id) || null;
  Store.set("last", id);
  renderChat();
  if (wide.matches) renderSide();
}

function newChat() {
  if (state.busy) return;
  state.chat = null;
  Store.set("last", null);
  renderChat();
  if (wide.matches) renderSide();
}

/* ---------- bottom sheet ---------- */
function openSheet(title, rows) {
  els.sheetTitle.textContent = title;
  els.sheetBody.innerHTML = "";
  rows.forEach((r) => {
    const b = document.createElement("button");
    b.className = "row" + (r.danger ? " danger" : "") + (r.choice ? " choice" + (r.on ? " on" : "") : "");
    b.innerHTML = r.choice
      ? `${icon(r.icon)}<span><b></b><small></small></span>${'<svg class="tick"><use href="#i-check"/></svg>'}`
      : `${icon(r.icon)}<span></span>`;
    if (r.choice) { b.querySelector("b").textContent = r.label; b.querySelector("small").textContent = r.detail || ""; }
    else b.querySelector("span").textContent = r.label;
    b.addEventListener("click", () => { closeSheet(); tap(); r.run(); });
    els.sheetBody.appendChild(b);
  });
  els.sheet.hidden = false;
  els.sheetScrim.hidden = false;
}
function closeSheet() { els.sheet.hidden = true; els.sheetScrim.hidden = true; }

function brainSheet() {
  const localNote = Local.ready() ? Local.model(Local.installedId()).detail : "مو منزّل بعد";
  const pick = (mode) => {
    if (mode === "local" && !Local.ready()) { openSettings("local"); toast("نزّل العقل اللي على التلفون أول."); return; }
    saveSettings({ mode });
  };
  openSheet("منو يجاوبك؟", [
    { choice: true, on: settings.mode === "auto", icon: "auto", label: "تلقائي", detail: "بالنت القوي، وبدون نت اللي على التلفون.", run: () => pick("auto") },
    { choice: true, on: settings.mode === "online", icon: "cloud", label: "بالنت بس", detail: "Groq وGemini.", run: () => pick("online") },
    { choice: true, on: settings.mode === "local", icon: "chip", label: "على التلفون بس", detail: localNote, run: () => pick("local") },
  ]);
}

function attachSheet() {
  openSheet("أضف", [
    { icon: "camera", label: "صوّر", run: () => $("#file-camera").click() },
    { icon: "image", label: "صورة من الألبوم", run: () => $("#file-photo").click() },
  ]);
}

/* ---------- answering ---------- */
const CONTINUE = "Your previous reply was cut off by the length limit. Continue exactly from where it stopped: no introduction and no repetition. If it stopped inside a code block, keep writing that code without opening a new block.";

function setBusy(on) { state.busy = on; updateSend(); }

function updateSend() {
  const typed = els.input.value.trim() || state.images.length;
  els.send.innerHTML = icon(state.busy ? "stop" : typed ? "send" : "wave");
  els.send.setAttribute("aria-label", state.busy ? "وكّف" : typed ? "إرسال" : "محادثة صوتية");
}

async function* brainStream(messages, hasImages, signal, view) {
  const which = brainNow();
  if (which === "local") {
    if (hasImages) { yield { type: "error", message: "العقل اللي على التلفون ما يشوف صور. جرّب لما يرجع النت." }; return; }
    view.badge("من العقل اللي على التلفون");
    yield* Local.answer({ messages, signal, onLoad: (p) => view.set(`دا أشغّل العقل اللي على التلفون… ${Math.round(p * 100)}%`) });
    return;
  }
  let netFailed = false;
  for await (const ev of Brain.answer({ settings, messages, hasImages, signal })) {
    if (ev.type === "error" && ev.message === Brain.NOTICES.net) { netFailed = true; break; }
    yield ev;
  }
  if (netFailed) {
    state.online = false;
    showBrain();
    if (settings.mode === "auto" && Local.ready() && !hasImages) {
      view.badge("ماكو نت، فجاوبك العقل اللي على التلفون");
      yield* Local.answer({ messages, signal, onLoad: (p) => view.set(`دا أشغّل العقل اللي على التلفون… ${Math.round(p * 100)}%`) });
    } else {
      yield { type: "error", message: Local.ready() ? Brain.NOTICES.net : Brain.NOTICES.net + " ولو تنزّل العقل اللي على التلفون من الإعدادات، يجاوبك بدون نت." };
    }
  }
}

async function runAnswer(view) {
  const chat = state.chat;
  const history = chat.messages.slice();
  const last = history[history.length - 1];
  const hasImages = !!(last && last.images && last.images.length);
  let messages = Brain.toApi(settings, history, new Date());
  let full = "", via = "online", continues = 0;
  state.abort = new AbortController();
  view.thinking();
  try {
    for (;;) {
      let round = "", truncated = false, failed = null;
      for await (const ev of brainStream(messages, hasImages, state.abort.signal, view)) {
        if (ev.type === "source" && ev.provider === "local") via = "local";
        else if (ev.type === "text") { round += ev.text; view.set(full + round); }
        else if (ev.type === "reset") { round = ""; view.set(full); }
        else if (ev.type === "truncated") truncated = true;
        else if (ev.type === "error") failed = ev.message;
      }
      full += round;
      if (failed) { view.set(full); view.note(failed, true); break; }
      if (truncated && continues < 2 && round.trim() && via !== "local") {
        continues += 1;
        messages = messages.concat([{ role: "assistant", content: round }, { role: "user", content: CONTINUE }]);
        continue;
      }
      if (truncated) view.note('الجواب طويل وانقطع. اكتب "كمّل" حتى أكمله.');
      break;
    }
  } catch (e) {
    if (!(state.abort && state.abort.signal.aborted)) view.note("صار خطأ: " + (e.message || e), true);
  }
  state.abort = null;
  if (full.trim()) {
    chat.messages.push(via === "local" ? { role: "assistant", content: full, via } : { role: "assistant", content: full });
    chat.updated = Date.now();
    saveChats();
  }
  view.set(full);
  view.finish(true);
  return full;
}

async function send(textArg) {
  if (state.busy) return "";
  const text = (textArg === undefined ? els.input.value : textArg).trim();
  const images = state.images.slice();
  if (!text && !images.length) return "";
  if (!hasKey() && !Local.ready()) { toast(Brain.NOTICES.nokey); return ""; }
  if (!state.chat) {
    state.chat = { id: newId(), title: (text || "صورة").slice(0, 48), created: Date.now(), updated: Date.now(), messages: [] };
    chats.unshift(state.chat);
    Store.set("last", state.chat.id);
  } else {
    chats = [state.chat].concat(chats.filter((c) => c.id !== state.chat.id));
  }
  state.chat.messages.forEach((m) => { if (m.images) { delete m.images; m.hadImage = true; } });
  state.chat.messages.push(images.length ? { role: "user", content: text, images } : { role: "user", content: text });
  saveChats();
  els.log.querySelectorAll(".acts button[aria-label='جاوب مرة ثانية']").forEach((b) => b.remove());
  addUser(text, images);
  if (textArg === undefined) { els.input.value = ""; autosize(); }
  state.images = [];
  renderPreviews();
  scrollDown(true);
  setBusy(true);
  const reply = await runAnswer(addBot(""));
  setBusy(false);
  return reply;
}

async function regenerate() {
  if (state.busy || !state.chat) return;
  const msgs = state.chat.messages;
  if (msgs.length && msgs[msgs.length - 1].role === "assistant") msgs.pop();
  if (!msgs.length) return;
  renderChat();
  setBusy(true);
  await runAnswer(addBot(""));
  setBusy(false);
}

/* ---------- typing, pictures ---------- */
function autosize() {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(els.input.scrollHeight, 152) + "px";
  updateSend();
}

function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

function renderPreviews() {
  els.previews.innerHTML = "";
  els.previews.hidden = !state.images.length;
  state.images.forEach((b64, i) => {
    const t = document.createElement("div");
    t.className = "thumb";
    t.innerHTML = `<img alt="" src="data:image/jpeg;base64,${b64}"><button type="button" aria-label="شيل">${icon("close")}</button>`;
    t.querySelector("button").addEventListener("click", () => { state.images.splice(i, 1); renderPreviews(); updateSend(); });
    els.previews.appendChild(t);
  });
}

async function addPicture(input) {
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  try { state.images.push(await shrink(file)); renderPreviews(); updateSend(); } catch (_) { toast("ما كدرت أفتح الصورة."); }
}

/* ---------- voice ---------- */
async function toggleDictation() {
  if (state.dictation) { state.dictation.stop(); return; }
  if (state.busy || state.voiceMode) return;
  Voice.unlock();
  tap();
  const rec = Voice.record({ auto: false });
  state.dictation = rec;
  els.mic.classList.add("on");
  try {
    const blob = await rec.done;
    if (blob) {
      els.mic.disabled = true;
      const text = await Voice.transcribe(blob);
      if (text) { els.input.value = (els.input.value ? els.input.value + " " : "") + text; autosize(); }
    }
  } catch (e) {
    toast(e.message);
  } finally {
    state.dictation = null;
    els.mic.classList.remove("on");
    els.mic.disabled = false;
  }
}

const VOICE_STATES = { listening: "دا أسمعك… احجي", thinking: "دا يفكر…", speaking: "دا يحجي…" };
function setVoiceState(name) { els.voice.dataset.state = name; els.voiceState.textContent = VOICE_STATES[name]; }

async function voiceLoop() {
  let silent = 0;
  while (state.voiceMode) {
    setVoiceState("listening");
    let blob = null;
    try {
      state.listening = Voice.record({ auto: true });
      blob = await state.listening.done;
    } catch (e) { toast(e.message); break; } finally { state.listening = null; }
    if (!state.voiceMode) break;
    if (!blob) { silent += 1; if (silent >= 2) break; continue; }
    silent = 0;
    setVoiceState("thinking");
    let text = "";
    try { text = await Voice.transcribe(blob); } catch (e) { toast(e.message); break; }
    if (!state.voiceMode) break;
    if (!text) continue;
    const reply = await send(text);
    if (!state.voiceMode || !reply) continue;
    setVoiceState("speaking");
    await Voice.speak(reply);
  }
  stopVoiceMode();
}

function startVoiceMode() {
  if (state.voiceMode || state.busy) return;
  if (!Brain.groqAccess(settings)) { toast("المحادثة الصوتية تحتاج نت."); return; }
  Voice.unlock();
  Voice.stop();
  tap();
  state.voiceMode = true;
  els.voiceBrain.textContent = brainNow() === "local" ? "يجاوبك العقل اللي على التلفون" : "";
  els.voice.hidden = false;
  voiceLoop();
}

function stopVoiceMode() {
  state.voiceMode = false;
  if (state.listening) state.listening.stop();
  Voice.stop();
  if (state.abort) state.abort.abort();
  els.voice.hidden = true;
}

/* ---------- linking with the laptop (QR) ---------- */
let scanning = null;

async function startScan() {
  if (scanning) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch (_) {
    toast("اسمح لـ Stark بالكاميرة حتى يصوّر الرمز.");
    return;
  }
  els.scanner.hidden = false;
  els.cam.srcObject = stream;
  await els.cam.play().catch(() => {});
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  scanning = { stream, timer: setInterval(() => {
    const v = els.cam;
    if (!v.videoWidth) return;
    const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
    if (!found) return;
    const linked = Brain.decodeLink(found.data);
    if (!linked) { toast("هذا مو رمز Stark."); return; }
    stopScan();
    tap();
    saveSettings(linked);
    fillPages();
    toast("انربط وية اللابتوب. Stark جاهز.");
  }, 250) };
}

function stopScan() {
  if (!scanning) return;
  clearInterval(scanning.timer);
  scanning.stream.getTracks().forEach((t) => t.stop());
  scanning = null;
  els.cam.srcObject = null;
  els.scanner.hidden = true;
}

/* ---------- settings pages ---------- */
function showPage(name) {
  els.pages.querySelectorAll(".page").forEach((p) => { p.hidden = p.dataset.page !== name; });
  const page = els.pages.querySelector(`.page[data-page="${name}"]`);
  els.pageTitle.textContent = page.dataset.title;
  els.pages.scrollTop = 0;
}

function openSettings(page) {
  closeSide();
  fillPages();
  els.settings.hidden = false;
  state.pages = ["main"];
  showPage("main");
  if (page) goPage(page);
}

function goPage(name) { state.pages.push(name); showPage(name); }

function back() {
  if (!els.sheet.hidden) { closeSheet(); return true; }
  if (scanning) { stopScan(); return true; }
  if (state.voiceMode) { stopVoiceMode(); return true; }
  if (!els.settings.hidden) {
    state.pages.pop();
    if (state.pages.length) showPage(state.pages[state.pages.length - 1]);
    else { els.settings.hidden = true; applySettings(); }
    return true;
  }
  if (els.app.classList.contains("side-open")) { closeSide(); return true; }
  return false;
}

function fillSelect(select, values, current) {
  select.innerHTML = "";
  values.forEach((v) => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v[0].toUpperCase() + v.slice(1);
    o.selected = v === current;
    select.appendChild(o);
  });
}

function renderModels() {
  const list = $("#model-list");
  list.innerHTML = "";
  const installed = Local.installedId();
  Local.MODELS.forEach((m) => {
    const b = document.createElement("button");
    b.className = "choice" + (installed === m.id ? " on" : "");
    b.innerHTML = `${icon(installed === m.id ? "check" : "download")}<span><b></b><small></small><small class="size"></small></span><svg class="tick"><use href="#i-check"/></svg>`;
    b.querySelector("b").textContent = `${m.title} · ${m.detail}`;
    b.querySelectorAll("small")[0].textContent = m.note;
    b.querySelectorAll("small")[1].textContent = installed === m.id ? "منزّل وجاهز" : `ينزل ${m.sizeMB >= 1000 ? (m.sizeMB / 1000).toFixed(1) + " غيغا" : m.sizeMB + " ميغا"} مرة وحدة`;
    b.addEventListener("click", () => downloadModel(m));
    list.appendChild(b);
  });
  $("#local-remove").hidden = !installed;
}

async function downloadModel(m) {
  if (Local.isDownloading() || Local.installedId() === m.id) return;
  if (!state.online) { toast("التنزيل يحتاج نت."); return; }
  const size = m.sizeMB >= 1000 ? (m.sizeMB / 1000).toFixed(1) + " غيغا" : m.sizeMB + " ميغا";
  if (!confirm(`أنزّل "${m.title} · ${m.detail}"؟ حجمه ${size}. الأحسن على واي فاي.`)) return;
  const box = $("#local-status");
  box.hidden = false;
  $("#local-text").textContent = "دا ينزّل… خلي التطبيق مفتوح.";
  try {
    await Local.download(m.id, (p) => {
      $("#local-bar").style.width = Math.round(p * 100) + "%";
      $("#local-text").textContent = `دا ينزّل… ${Math.round(p * 100)}%`;
    });
    $("#local-text").textContent = "خلص. العقل اللي على التلفون جاهز.";
    toast("العقل اللي على التلفون جاهز.");
  } catch (e) {
    $("#local-text").textContent = "ما كمل التنزيل: " + (e.message || e);
  }
  renderModels();
  fillPages();
}

function fillPages() {
  $("#me-name").textContent = settings.userName || "إنت";
  $("#me-avatar").textContent = initial(settings.userName);
  $("#me-sub").textContent = settings.name || "Stark";
  const modes = { auto: "تلقائي", online: "بالنت بس", local: "على التلفون بس" };
  $("#row-brain").textContent = modes[settings.mode];
  $("#row-keys").textContent = ownKey() ? "مفاتيحك" : hasKey() ? "سيرفر Stark" : "مو مربوط";
  $("#row-local").textContent = Local.ready() ? Local.model(Local.installedId()).title : "مو منزّل";
  $("#row-voice").textContent = settings.voiceAr ? settings.voiceAr[0].toUpperCase() + settings.voiceAr.slice(1) : "";
  document.querySelectorAll("#mode-list .choice").forEach((c) => c.classList.toggle("on", c.dataset.mode === settings.mode));
  const g = $("#groq-key"), m = $("#gemini-key");
  g.value = ""; m.value = "";
  g.placeholder = settings.groqKey ? "محفوظ. الصق مفتاح جديد إذا تريد تبدّله" : "الصق مفتاح Groq هنا";
  m.placeholder = settings.geminiKey ? "محفوظ. الصق مفتاح جديد إذا تريد تبدّله" : "الصق مفتاح Gemini هنا";
  $("#user-name").value = settings.userName || "";
  $("#bot-name").value = settings.name || "Stark";
  $("#personality").value = settings.personality || "";
  fillSelect($("#voice-ar"), VOICES.ar, settings.voiceAr);
  fillSelect($("#voice-en"), VOICES.en, settings.voiceEn);
  $("#data-count").textContent = `عندك ${chats.length} محادثة محفوظة على هذا التلفون.`;
  $("#about-version").textContent = `الإصدار ${runningVersion()}` + (native ? "" : " (متصفح)");
  renderModels();
}

function applySettings() {
  const name = settings.name || "Stark";
  els.title.textContent = name;
  $("#side-name").textContent = name;
  document.title = name;
  els.input.placeholder = "اكتب رسالتك";
  $("#profile-name").textContent = settings.userName || "إنت";
  $("#avatar").textContent = initial(settings.userName);
  els.setupCard.hidden = hasKey() || Local.ready();
  if (!els.welcome.hidden) els.greeting.textContent = greeting();
  showBrain();
}

/* ---------- connection ---------- */
async function watchNetwork() {
  const net = plugin("Network");
  const set = (on) => { state.online = on; showBrain(); if (!on) warmLocal(); };
  if (net) {
    try { set((await net.getStatus()).connected); } catch (_) {}
    net.addListener("networkStatusChange", (s) => set(s.connected));
  }
  addEventListener("online", () => set(true));
  addEventListener("offline", () => set(false));
}

/* ---------- updates ---------- */
let appVersion = VERSION;
const platformName = () => (window.Capacitor && Capacitor.getPlatform ? Capacitor.getPlatform() : "web");

async function readVersion() {
  const app = plugin("App");
  if (app && app.getInfo) { try { const i = await app.getInfo(); if (i && i.version) appVersion = i.version; } catch (_) {} }
  return appVersion;
}

/* Web updates arrive inside the app; full updates (new native code) go through Android's installer or AltStore. */
const WEB_KEY = "stark.web";
const webState = () => { try { return JSON.parse(localStorage.getItem(WEB_KEY)) || {}; } catch (_) { return {}; } };
const saveWebState = (v) => localStorage.setItem(WEB_KEY, JSON.stringify(v));
let webUpdating = false;

/** Which copy of the interface is running: the one that came with the app, or a downloaded one. */
async function settleWebState() {
  const sw = plugin("StarkWeb");
  if (!sw) return;
  let info = {};
  try { info = await sw.info(); } catch (_) { return; }
  const st = webState();
  if (st.pending && Update.sameBundle(info.path, st.pending.path)) {
    st.active = st.pending;
    st.pending = null;
    toast(`تحدّث Stark إلى ${st.active.version} ✓`);
  }
  if (st.active && !Update.sameBundle(info.path, st.active.path)) st.active = null;
  saveWebState(st);
  cleanOldBundles(st).catch(() => {});
}

/** Nothing is going on, so the app can switch to the new copy without disturbing anyone. */
const idle = () => !state.busy && !state.voiceMode && !els.input.value.trim() && document.visibilityState === "visible";

async function cleanOldBundles(st) {
  const fsp = plugin("Filesystem");
  if (!fsp) return;
  let entries = [];
  try { entries = (await fsp.readdir({ path: Update.SNAPSHOTS, directory: "LIBRARY" })).files || []; } catch (_) { return; }
  const keep = [st.active, st.pending].filter(Boolean).map((b) => b.path.split("/").pop());
  for (const e of entries) {
    const name = typeof e === "string" ? e : e.name;
    if (name && name.startsWith("web-") && !keep.includes(name)) {
      await fsp.rmdir({ path: `${Update.SNAPSHOTS}/${name}`, directory: "LIBRARY", recursive: true }).catch(() => {});
    }
  }
}

function runningVersion() {
  const st = webState();
  return st.active && Update.newer(st.active.version, appVersion) ? st.active.version : appVersion;
}

function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function libraryFs() {
  const fsp = plugin("Filesystem");
  return {
    remove: (dir) => fsp.rmdir({ path: dir, directory: "LIBRARY", recursive: true }).catch(() => {}),
    read: async (p) => (await fsp.readFile({ path: p, directory: "LIBRARY", encoding: "utf8" })).data,
    write: (p, bytes) => fsp.writeFile({ path: p, data: toBase64(bytes), directory: "LIBRARY", recursive: true }),
    uri: async (p) => (await fsp.getUri({ path: p, directory: "LIBRARY" })).uri,
  };
}

/** Downloads only what changed and gets it ready for the next start. Returns true when it did. */
async function webUpdate(found) {
  const sw = plugin("StarkWeb");
  if (!sw || !plugin("Filesystem") || webUpdating) return false;
  const st = webState();
  if (st.bad === found.version) return false;
  if (st.pending && st.pending.version === found.version) return true;
  let nativeApi = 0, next = null, current = null;
  try { nativeApi = (await sw.info()).nativeApi || 0; } catch (_) {}
  try { next = await Update.fetchManifest(found.version); } catch (_) { return false; }
  if (!Update.webAllowed(next, nativeApi)) return false;
  try { current = await (await fetch("release.json", { cache: "no-store" })).json(); } catch (_) {}
  webUpdating = true;
  try {
    const path = await Update.prepareWeb({ version: found.version, current, next, fs: libraryFs(), origin: location.origin });
    await sw.useBundle({ path, now: false });
    saveWebState(Object.assign(webState(), { pending: { version: found.version, path } }));
    return true;
  } catch (_) {
    return false;
  } finally {
    webUpdating = false;
  }
}

async function restartIntoUpdate() {
  const st = webState();
  const sw = plugin("StarkWeb");
  if (!sw || !st.pending) return;
  // a copy that will not take after a few tries is given up on, so the app never keeps reloading
  st.pending.tries = (st.pending.tries || 0) + 1;
  if (st.pending.tries > 3) { st.bad = st.pending.version; st.pending = null; saveWebState(st); return; }
  saveWebState(st);
  try {
    await sw.useBundle({ path: st.pending.path, now: true });
  } catch (_) {
    st.pending = null;
    saveWebState(st);
  }
}

/** Full update: Android installs the APK the app downloads itself; iPhone hands the link to AltStore. */
async function fullUpdate(found) {
  if (platformName() === "ios") { window.open("altstore://install?url=" + encodeURIComponent(found.url), "_blank"); return; }
  const sw = plugin("StarkWeb"), fsp = plugin("Filesystem");
  if (!sw || !fsp || !sw.installApk) { window.open(found.url, "_blank"); return; }
  toast("دا أنزّل التحديث…");
  try {
    const r = await fsp.downloadFile({ url: found.url, path: "updates/Stark.apk", directory: "CACHE", recursive: true });
    const res = await sw.installApk({ path: r.path });
    if (res && res.needsPermission) toast("اسمح لـ Stark يثبّت تحديثاته، وبعدها اضغط نزّلها مرة ثانية.");
  } catch (_) {
    window.open(found.url, "_blank");
  }
}

function showUpdateNote(found) {
  const note = $("#update-note");
  if (!note) return;
  const st = webState();
  const ready = found && st.pending && st.pending.version === found.version;
  note.hidden = !found;
  if (found) note.textContent = ready ? `التحديث ${found.version} جاهز. يشتغل من تفتح التطبيق مرة ثانية.` : `في نسخة جديدة: ${found.version}.`;
  $("#check-update").textContent = ready ? "حدّث هسه" : found ? "نزّل النسخة الجديدة" : "تحقق من التحديثات";
}

async function checkUpdate(byHand) {
  if (platformName() === "web") { if (byHand) toast("التحديثات تشتغل بالتطبيق اللي على التلفون."); return; }
  await readVersion();
  const st = webState();
  if (byHand && st.pending) { await restartIntoUpdate(); return; }
  const found = await Update.check({ current: runningVersion(), platform: platformName(), force: byHand });
  showUpdateNote(found);
  if (!found) { if (byHand) toast(`عندك آخر نسخة (${runningVersion()}).`); return; }
  if (await webUpdate(found)) {
    showUpdateNote(found);
    // switch straight away when nothing is going on; otherwise it happens the next time Stark comes back on screen
    if (byHand || idle()) await restartIntoUpdate();
    return;
  }
  if (!byHand && !Update.shouldPrompt(found.version)) return;
  openSheet(`نسخة جديدة من Stark: ${found.version}`, [
    { icon: "download", label: platformName() === "ios" ? "نزّلها بـ AltStore" : "نزّلها ونصّبها", run: () => fullUpdate(found) },
    { icon: "close", label: "بعدين", run: () => Update.later(found.version) },
  ]);
}

/** Gets the offline brain ready in the background when it is about to be needed, so the first answer starts at once. */
function warmLocal() {
  if (!Local.ready() || !Local.native) return;
  if (!(settings.mode === "local" || (settings.mode === "auto" && !state.online))) return;
  setTimeout(() => { Local.ensureLoaded().catch(() => {}); }, 900);
}

/* ---------- wiring ---------- */
function wire() {
  $("#check-update").addEventListener("click", () => { tap(); checkUpdate(true).catch(() => toast("ما كدرت أتحقق هسه. جرّب بعدين.")); });
  $("#open-side").addEventListener("click", () => { tap(); openSide(); });
  els.scrim.addEventListener("click", closeSide);
  $("#side-new").addEventListener("click", () => { newChat(); closeSide(); els.input.focus(); });
  $("#new-chat").addEventListener("click", () => { tap(); newChat(); });
  els.search.addEventListener("input", renderSide);
  $("#open-settings").addEventListener("click", () => openSettings());
  $("#brain-btn").addEventListener("click", brainSheet);
  els.sheetScrim.addEventListener("click", closeSheet);
  $("#page-back").addEventListener("click", back);
  els.pages.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => goPage(b.dataset.go)));
  document.querySelectorAll("#mode-list .choice").forEach((c) => c.addEventListener("click", () => {
    if (c.dataset.mode === "local" && !Local.ready()) { goPage("local"); toast("نزّل العقل اللي على التلفون أول."); return; }
    saveSettings({ mode: c.dataset.mode });
    fillPages();
  }));
  $("#keys-scan").addEventListener("click", startScan);
  $("#setup-scan").addEventListener("click", startScan);
  $("#setup-manual").addEventListener("click", () => openSettings("keys"));
  $("#keys-save").addEventListener("click", () => {
    const patch = {};
    if ($("#groq-key").value.trim()) patch.groqKey = $("#groq-key").value.trim();
    if ($("#gemini-key").value.trim()) patch.geminiKey = $("#gemini-key").value.trim();
    if (!Object.keys(patch).length) { toast("ما كتبت مفتاح."); return; }
    saveSettings(patch);
    fillPages();
    toast("انحفظت المفاتيح.");
  });
  $("#profile-save").addEventListener("click", () => {
    saveSettings({ userName: $("#user-name").value.trim(), name: $("#bot-name").value.trim() || "Stark",
      personality: $("#personality").value.trim() || Brain.DEFAULTS.personality });
    fillPages();
    toast("انحفظ.");
  });
  $("#voice-ar").addEventListener("change", (e) => saveSettings({ voiceAr: e.target.value }));
  $("#voice-en").addEventListener("change", (e) => saveSettings({ voiceEn: e.target.value }));
  $("#local-remove").addEventListener("click", async () => {
    if (!confirm("أمسح العقل اللي على التلفون؟ تكدر تنزّله مرة ثانية.")) return;
    await Local.remove();
    if (settings.mode === "local") saveSettings({ mode: "auto" });
    $("#local-status").hidden = true;
    fillPages();
    toast("انمسح.");
  });
  $("#wipe").addEventListener("click", () => {
    if (!confirm("أمسح كل المحادثات من التلفون؟ ما ترجع.")) return;
    chats = [];
    saveChats();
    newChat();
    fillPages();
    toast("انمسحت المحادثات.");
  });
  $("#scan-close").addEventListener("click", stopScan);
  $("#voice-end").addEventListener("click", stopVoiceMode);
  $("#attach").addEventListener("click", () => { tap(); attachSheet(); });
  $("#file-photo").addEventListener("change", (e) => addPicture(e.target));
  $("#file-camera").addEventListener("change", (e) => addPicture(e.target));
  els.mic.addEventListener("click", toggleDictation);
  els.send.addEventListener("click", () => {
    Voice.unlock();
    if (state.busy) { if (state.abort) state.abort.abort(); return; }
    if (els.input.value.trim() || state.images.length) { tap(); send(); } else startVoiceMode();
  });
  els.input.addEventListener("input", autosize);
  els.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(hover: hover)").matches) { e.preventDefault(); send(); }
  });
  // swipe from the side edge opens the list, swipe back closes it
  let sx = null, sy = 0;
  document.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (sx === null || !els.settings.hidden) return;
    const dx = e.changedTouches[0].clientX - sx, dy = Math.abs(e.changedTouches[0].clientY - sy);
    const fromEdge = sx > innerWidth - 28;
    if (!els.app.classList.contains("side-open") && fromEdge && dx < -60 && dy < 50) openSide();
    else if (els.app.classList.contains("side-open") && dx > 60 && dy < 50) closeSide();
    sx = null;
  }, { passive: true });
  const app = plugin("App");
  if (app) app.addListener("backButton", () => { if (!back()) app.minimizeApp(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") back(); });
}

function linkFromAddress() {
  const linked = Brain.decodeLink(location.hash);
  if (!linked) return;
  saveSettings(linked);
  history.replaceState(null, "", location.pathname);
  toast("انربط وية اللابتوب. Stark جاهز.");
}

async function nativeLook() {
  const bar = plugin("StatusBar");
  if (bar) {
    bar.setStyle({ style: "DARK" }).catch(() => {});
    bar.setOverlaysWebView({ overlay: true }).catch(() => {});
  }
  const splash = plugin("SplashScreen");
  if (splash) splash.hide().catch(() => {});
}

function boot() {
  Voice.setup({ settings: () => settings, onNote: toast });
  wire();
  applySettings();
  watchNetwork();
  linkFromAddress();
  addEventListener("hashchange", linkFromAddress);
  // like Claude: every time the app opens, it starts on a new chat; earlier chats stay in the list
  renderChat();
  updateSend();
  nativeLook();
  warmLocal();
  if (wide.matches) renderSide();
  wide.addEventListener("change", (e) => { if (e.matches) { closeSide(); renderSide(); } });
  clearTimeout(window.__starkBoot);
  readVersion().then(settleWebState).then(() => {
    $("#about-version").textContent = `الإصدار ${runningVersion()}` + (native ? "" : " (متصفح)");
  }).catch(() => {});
  setTimeout(() => { checkUpdate(false).catch(() => {}); }, 2500);
  const app = plugin("App");
  let leftAt = 0;
  if (app) {
    app.addListener("pause", () => { leftAt = Date.now(); });
    app.addListener("resume", () => {
      // back after a long time away counts as opening the app again
      if (leftAt && Date.now() - leftAt > AWAY_NEW_CHAT && !state.busy && !state.voiceMode && state.chat) newChat();
      leftAt = 0;
      // an update that is already downloaded is switched to now, before anything else starts
      if (webState().pending && idle()) { restartIntoUpdate().catch(() => {}); return; }
      checkUpdate(false).catch(() => {});
    });
  }
}

const AWAY_NEW_CHAT = 30 * 60e3;   // half an hour

boot();
