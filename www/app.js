"use strict";

/* Stark for iPhone and Android: chats, settings and both brains live in the app. */

const $ = (s) => document.querySelector(s);
const els = {
  app: $("#app"), sidebar: $("#sidebar"), scrim: $("#scrim"), sideList: $("#side-list"), search: $("#search"),
  log: $("#log"), welcome: $("#welcome"), greeting: $("#greeting"), setupCard: $("#setup-card"),
  input: $("#input"), send: $("#send"), mic: $("#mic"), previews: $("#previews"), extras: $("#extras"),
  title: $("#title"), brainLabel: $("#brain-label"), brainDot: $("#brain-dot"),
  settings: $("#settings"), pages: $("#pages"), pageTitle: $("#page-title"),
  sheet: $("#sheet"), sheetScrim: $("#sheet-scrim"), sheetTitle: $("#sheet-title"), sheetBody: $("#sheet-body"),
  voice: $("#voice"), voiceState: $("#voice-state"), voiceBrain: $("#voice-brain"),
  scanner: $("#scanner"), cam: $("#cam"), toast: $("#toast"),
};

const VERSION = "1.0.0";
// "stark": Stark's own voice (a deep voice, made deeper and calmer with a light digital touch)
const VOICES = { ar: ["abdullah", "fahad", "sultan", "lulwa", "noura", "aisha", "stark"],
  en: ["daniel", "austin", "troy", "autumn", "diana", "hannah", "stark"] };
const cap = window.Capacitor;
const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const plugin = (name) => (native && cap.Plugins && cap.Plugins[name]) || null;

/* ---------- storage ---------- */
const Store = {
  get(key, fallback) { try { const v = localStorage.getItem("stark." + key); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } },
  set(key, value) { try { localStorage.setItem("stark." + key, JSON.stringify(value)); return true; } catch (_) { return false; } },
};

const hadSettings = !!Store.get("settings", null);
let settings = Object.assign({ userName: "", mode: "auto", peek: "inventor" }, Brain.DEFAULTS, Store.get("settings", {}));
// Stark's voice used to be a switch over the chosen voice; now it is one of the voices (the default)
if (!settings.voiceV2) {
  if (settings.voiceStyle !== "plain") {
    if (!settings.voiceAr || settings.voiceAr === "abdullah") settings.voiceAr = "stark";
    if (!settings.voiceEn || settings.voiceEn === "daniel") settings.voiceEn = "stark";
  }
  settings.voiceV2 = true;
  Store.set("settings", settings);
}
// an old default manner saved from an earlier version becomes the new, warmer one; their own words stay
if (settings.personality !== Brain.upgradePersonality(settings.personality)) {
  settings.personality = Brain.upgradePersonality(settings.personality);
  Store.set("settings", settings);
}
// the app's own words: people who already used Stark keep Arabic; a new install follows the phone's language
if (!settings.uiLang) { settings.uiLang = hadSettings ? "ar" : "auto"; Store.set("settings", settings); }
I18n.setLang(settings.uiLang, navigator.language);
// a random id made on this phone, so Stark's server can slow down heavy use; it says nothing about who you are
if (!settings.deviceId) {
  settings.deviceId = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  Store.set("settings", settings);
}
let chats = Store.get("chats", []);
const state = { chat: null, busy: false, abort: null, images: [], files: [], voiceMode: false, listening: null, dictation: null,
  online: navigator.onLine, pages: [],
  skill: null, deep: false,      // what goes with the next message: a skill (its id), or a deep research
  working: 0 };                  // tasks he is doing by himself right now

const t = (key, vars) => I18n.t(key, vars);
const sizeText = (mb) => (mb >= 1000 ? t("sizeGB", { n: (mb / 1000).toFixed(1) }) : t("sizeMB", { n: mb }));
const hasKey = () => Brain.hasBrain(settings);
const ownKey = () => !!((settings.groqKey || "").trim() || (settings.geminiKey || "").trim());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function saveChats(fromLaptop) {
  const slim = chats.slice(0, 300).map((c) => Object.assign({}, c, {
    messages: c.messages.map((m) => (m.images ? { role: m.role, content: m.content, hadImage: true, via: m.via } : m)),
  }));
  if (!Store.set("chats", slim)) toast(t("memoryFull"));
  if (wide.matches) renderSide();
  if (!fromLaptop && window.Sync) Sync.changed();   // the laptop gets the change in a moment
}

/* On a tablet the list of chats stays open beside the conversation, like Claude's tablet app. */
const wide = matchMedia("(min-width: 840px)");

function saveSettings(patch) {
  const langChanged = patch.uiLang && patch.uiLang !== settings.uiLang;
  settings = Object.assign({}, settings, patch);
  Store.set("settings", settings);
  if (settings.remote) Remote.start(settings.remote).catch(() => {});   // linked: chats stay the same on both
  if (langChanged) relabel();
  applySettings();
}

/* Rewrites every word on screen after the person picks another language. */
function relabel() {
  I18n.setLang(settings.uiLang, navigator.language);
  updateSend();
  if (!els.settings.hidden) {
    fillPages();
    const page = state.pages[state.pages.length - 1];
    if (page) els.pageTitle.textContent = els.pages.querySelector(`.page[data-page="${page}"]`).dataset.title;
    if (page === "sub") renderPlan();
    if (page === "owner") renderOwner();
    if (page === "google") renderGoogle();
    if (page === "today") renderTodayPage();
  }
  renderSide();
  renderExtras();
  Over.redraw();
  if (!state.busy) renderChat();
}

/* ---------- small helpers ---------- */
let toastTimer = null;
function toast(text, ms = 3800, action = null) {
  els.toast.textContent = text;
  els.toast.classList.toggle("acting", !!action);
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    b.addEventListener("click", () => { tap(); els.toast.hidden = true; action.run(); });
    els.toast.appendChild(b);
  }
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
}
function icon(name) { return `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`; }
function tap() { const h = plugin("Haptics"); if (h) h.impact({ style: "LIGHT" }).catch(() => {}); }
function nearBottom() { return els.log.scrollHeight - els.log.scrollTop - els.log.clientHeight < 140; }
function scrollDown(force) { if (force || nearBottom()) els.log.scrollTop = els.log.scrollHeight; }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch (_) { toast(t("copyFailed")); }
}
const initial = (name) => ((name || "").trim()[0] || (I18n.lang === "ar" ? "؟" : "?")).toUpperCase();

function greeting() {
  const h = new Date().getHours();
  const part = t(h < 5 ? "greetNight" : h < 12 ? "greetMorning" : h < 17 ? "greetDay" : "greetEvening");
  const name = (settings.userName || "").trim();
  return name ? t("greetName", { part, name }) : t("greeting");
}

/* ---------- which brain answers ---------- */
function brainNow() {
  if (settings.mode === "local") return "local";
  if (settings.mode === "online") return "online";
  return state.online && hasKey() ? "online" : Local.ready() ? "local" : "online";
}

function showBrain() {
  const now = brainNow();
  const labels = { auto: t("chipAuto"), online: t("chipOnline"), local: t("chipLocal"), laptop: t("chipLaptop") };
  let text = labels[settings.mode] || labels.auto;
  if (settings.mode === "laptop") {
    els.brainLabel.textContent = text;
    els.brainDot.className = "dot" + (Remote.isLaptopHere() ? " laptop" : " off");
    return;
  }
  if (settings.mode === "auto") text += now === "local" ? t("chipOnPhone") : state.online ? "" : t("chipOffline");
  els.brainLabel.textContent = text;
  els.brainDot.className = "dot" + (now === "local" ? " local" : state.online ? "" : " off");
}

/* ---------- rendering ---------- */
marked.setOptions({ gfm: true, breaks: true });

/* Study-guide boxes: "> [!IDEA]", "> [!RESULT]", "> [!TIP]", "> [!NOTE]", "> [!WARNING]", "> [!EXAMPLE]", or a quote or
   line that starts with a bold label such as **الفكرة:** or **النتيجة:**, become coloured boxes. */
const CALLOUT_MARKS = { NOTE: "note", INFO: "note", TIP: "tip", IMPORTANT: "result", RESULT: "result", ANSWER: "result",
  WARNING: "warn", CAUTION: "warn", IDEA: "idea", EXAMPLE: "example", SUMMARY: "result" };
const CALLOUT_WORDS = [
  [/^(الفكرة|فكرة الحل|المبدأ|idea|key idea)\s*[:：]?$/i, "idea"],
  [/^(النتيجة|الجواب|الناتج|الإجابة|الاجابة|الحل النهائي|result|answer|final answer)\s*[:：]?$/i, "result"],
  [/^(ملاحظة|معلومة|note)\s*[:：]?$/i, "note"],
  [/^(نصيحة|تلميح|tip)\s*[:：]?$/i, "tip"],
  [/^(انتبه|تنبيه|تحذير|خطأ شائع|أخطاء شائعة|warning|common mistake)\s*[:：]?$/i, "warn"],
  [/^(مثال|example)\s*[:：]?$/i, "example"],
];
const CALLOUT_LABELS = { ar: { note: "ملاحظة", tip: "نصيحة", result: "النتيجة", warn: "انتبه", idea: "الفكرة", example: "مثال" },
  en: { note: "Note", tip: "Tip", result: "Result", warn: "Watch out", idea: "Key idea", example: "Example" } };
function callouts(root) {
  // labels follow the language of the whole answer, not of the box (a box may hold only "$k = 6$")
  const all = root.textContent;
  const arabic = (all.match(/[\u0600-\u06FF]/g) || []).length >= (all.match(/[A-Za-z]/g) || []).length * 0.3;
  const kindOfLabel = (el) => {
    const first = el && el.firstElementChild;
    if (!first || first.tagName !== "STRONG" || el.firstChild !== first) return null;
    const hit = CALLOUT_WORDS.find(([re]) => re.test(first.textContent.trim()));
    return hit ? hit[1] : null;
  };
  root.querySelectorAll("blockquote").forEach((q) => {
    const p = q.querySelector("p");
    let kind = null;
    if (p && p.firstChild && p.firstChild.nodeType === 3) {
      const m = p.firstChild.nodeValue.match(/^\s*\[!([A-Za-z]+)\]\s*/);
      if (m && CALLOUT_MARKS[m[1].toUpperCase()]) {
        kind = CALLOUT_MARKS[m[1].toUpperCase()];
        p.firstChild.nodeValue = p.firstChild.nodeValue.slice(m[0].length);
        if (p.firstChild.nodeValue === "" && p.childNodes.length > 1 && p.childNodes[1].nodeName === "BR") p.childNodes[1].remove();
        if (!p.textContent.trim() && !p.querySelector(".math")) p.remove();
        const label = document.createElement("div");
        label.className = "call-label";
        label.textContent = CALLOUT_LABELS[arabic ? "ar" : "en"][kind];
        label.dir = "auto";
        q.prepend(label);
      }
    }
    kind = kind || kindOfLabel(q.querySelector("p"));
    if (kind) q.classList.add("call", "call-" + kind);
  });
  root.querySelectorAll(":scope > p").forEach((p) => {
    const kind = kindOfLabel(p);
    if (kind === "result" || kind === "warn") p.classList.add("call", "call-" + kind);
  });
}

/* Answers that wait for the equation drawer: drawn again once it has loaded. */
const waitingForMath = new Set();
function renderMarkdown(target, text, opts = {}) {
  const math = MathText.extract(text || "");
  target.innerHTML = DOMPurify.sanitize(marked.parse(math.text));
  target.querySelectorAll("p, li, h1, h2, h3, blockquote, td, th").forEach((n) => n.setAttribute("dir", "auto"));
  // an English line in an Arabic list has its number on the other side: it needs room there
  target.querySelectorAll("ol, ul").forEach((l) => l.classList.toggle("both", new Set([...l.children].map((li) => /^[^A-Za-z\u0600-\u06ff]*[A-Za-z]/.test(li.textContent))).has(document.documentElement.dir === "rtl")));
  MathText.fill(target, math.items);
  if (math.items.length && !MathText.ready()) {
    target._md = text;
    waitingForMath.add(target);
    MathText.load().then((ok) => {
      if (!ok) return;
      for (const el of waitingForMath) if (el.isConnected && el._md != null) renderMarkdown(el, el._md);
      waitingForMath.clear();
    });
  }
  callouts(target);
  if (opts.plain) { target.querySelectorAll("a").forEach((a) => a.removeAttribute("target")); return; }
  target.querySelectorAll("pre > code").forEach((code) => {
    const pre = code.parentElement;
    const lang = ((code.className.match(/language-(\S+)/) || [])[1] || "").toLowerCase();
    try { if (window.hljs) hljs.highlightElement(code); } catch (_) {}
    const box = document.createElement("div");
    box.className = "code";
    const bar = document.createElement("div");
    bar.className = "code-bar";
    bar.innerHTML = `<span>${lang || "code"}</span>`;
    const tools = document.createElement("span");
    const runs = window.Runner && Runner.kind(lang, code.textContent);
    if (runs) {
      const run = document.createElement("button");
      run.type = "button";
      run.className = "run";
      run.textContent = "▶ " + t("run");
      run.addEventListener("click", () => { tap(); openRunner(runs, code.textContent); });
      tools.appendChild(run);
    }
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = t("copy");
    copy.addEventListener("click", () => copyText(code.textContent));
    tools.appendChild(copy);
    bar.appendChild(tools);
    pre.replaceWith(box);
    box.append(bar, pre);
    // a whole page or game is folded, so the chat stays readable; Run is what matters
    if (runs === "page" && code.textContent.split("\n").length > 14) {
      box.classList.add("collapsed");
      const more = document.createElement("button");
      more.type = "button";
      more.className = "code-more";
      more.textContent = t("showCode");
      more.addEventListener("click", () => {
        const open = box.classList.toggle("collapsed") === false;
        more.textContent = open ? t("hideCode") : t("showCode");
      });
      box.appendChild(more);
    }
  });
  target.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
}

function showWelcome(on) {
  els.welcome.hidden = !on;
  if (on) { els.greeting.textContent = greeting(); refreshToday(false); }
}

function fileChip(f, onRemove) {
  const chip = document.createElement("span");
  chip.className = "file-chip";
  chip.innerHTML = `${icon("doc")}<b></b><small></small>`;
  chip.querySelector("b").textContent = f.name;
  chip.querySelector("small").textContent = f.pages ? t("filePages", { n: f.pages }) : f.kind.toUpperCase();
  if (onRemove) {
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", t("remove"));
    x.innerHTML = icon("close");
    x.addEventListener("click", onRemove);
    chip.appendChild(x);
  }
  return chip;
}

function addUser(text, images, files, how = {}) {
  showWelcome(false);
  const row = document.createElement("div");
  row.className = "msg user";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.dir = "auto";
  (images || []).forEach((b64) => {
    const img = document.createElement("img");
    img.src = "data:image/jpeg;base64," + b64;
    img.alt = t("image");
    bubble.appendChild(img);
  });
  (files || []).forEach((f) => bubble.appendChild(fileChip(f)));
  if (text) bubble.appendChild(document.createTextNode(text));
  const skill = how.skill && Skills.get(how.skill);
  if (how.research || skill) bubble.appendChild(exEl("small", "with", how.research ? t("deepResearch") : t("skillUsed", { name: skill.title })));
  row.appendChild(bubble);
  let press = null;
  bubble.addEventListener("touchstart", () => { press = setTimeout(() => { tap(); copyText(text); }, 550); }, { passive: true });
  ["touchend", "touchmove", "touchcancel"].forEach((ev) => bubble.addEventListener(ev, () => clearTimeout(press), { passive: true }));
  els.log.appendChild(row);
  return row;
}

function addBot(text, via, pictures, docs) {
  showWelcome(false);
  const row = document.createElement("div");
  row.className = "msg bot";
  const notes = document.createElement("div");
  const gallery = document.createElement("div");
  gallery.className = "made";
  const status = document.createElement("p");
  status.className = "tool-status";
  status.hidden = true;
  const body = document.createElement("div");
  body.className = "body";
  const acts = document.createElement("div");
  acts.className = "acts";
  row.append(notes, gallery, status, body, acts);
  const picture = (b64) => {
    // a drawn picture, with Save (share sheet: Photos, Files…) and Change (ask Stark to change it)
    const fig = document.createElement("figure");
    fig.className = "pic";
    const img = document.createElement("img");
    img.src = "data:image/jpeg;base64," + b64;
    img.alt = t("image");
    img.addEventListener("click", () => fig.classList.toggle("big"));
    const bar = document.createElement("div");
    bar.className = "pic-acts";
    bar.innerHTML = `<button type="button" class="pic-save">${icon("download")}<span></span></button>` +
      `<button type="button" class="pic-edit">${icon("edit")}<span></span></button>`;
    bar.querySelector(".pic-save span").textContent = t("picSave");
    bar.querySelector(".pic-edit span").textContent = t("picEdit");
    bar.querySelector(".pic-save").addEventListener("click", () => { tap(); savePicture(b64); });
    bar.querySelector(".pic-edit").addEventListener("click", () => { tap(); askToChange(); });
    fig.append(img, bar);
    gallery.appendChild(fig);
  };
  (pictures || []).forEach(picture);
  const cards = [];
  const kindLabel = (d) => ({ docx: "Word", xlsx: "Excel", pptx: "PowerPoint" }[d.kind] || "PDF");
  const docCard = (d) => {
    const card = document.createElement("div");
    card.className = "doc-card";
    card.innerHTML = `${icon("doc")}<span><b></b><small>PDF</small></span>` +
      `<button type="button" class="doc-open"></button><button type="button" class="doc-share"></button>`;
    const office = d.kind && d.kind !== "pdf";
    card.querySelector("b").textContent = office ? Office.fileName(d.title, d.kind) : Pdf.fileName(d.title);
    const small = card.querySelector("small");
    small.textContent = d.writing ? `${kindLabel(d)} · ${t("pdfWriting")}` : kindLabel(d);
    card.classList.toggle("writing", !!d.writing);
    cards.push({ d, small, card });
    card.querySelector(".doc-open").textContent = office ? t("fileOpen") : t("pdfOpen");
    card.querySelector(".doc-share").textContent = t("pdfShare");
    if (office) card.querySelector(".doc-open").hidden = !native;   // in a browser the one button downloads it
    const shareIt = async () => { tap(); const r = office ? await officeOf(d) : await pdfOf(d); if (r) sharePdf(r); };
    card.querySelector(".doc-open").addEventListener("click", office ? shareIt : () => { tap(); showPdf(d); });
    card.querySelector(".doc-share").addEventListener("click", shareIt);
    gallery.appendChild(card);
  };
  (docs || []).forEach(docCard);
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
    status(textLabel) {
      status.hidden = !textLabel;
      status.textContent = textLabel || "";
      if (textLabel) scrollDown();
    },
    picture(b64) { picture(b64); scrollDown(); },
    doc(d) { docCard(d); scrollDown(); },
    docsChanged() {
      for (const c of cards) {
        c.small.textContent = c.d.writing ? `${kindLabel(c.d)} · ${t("pdfWriting")}` : kindLabel(c.d);
        c.card.classList.toggle("writing", !!c.d.writing);
      }
    },
    badge(textLabel, iconName = "chip") {
      const b = document.createElement("span");
      b.className = "badge";
      b.innerHTML = icon(iconName) + textLabel;
      notes.appendChild(b);
    },
    note(message, error) {
      const p = document.createElement("p");
      p.className = "note" + (error ? " error" : "");
      p.textContent = message;
      notes.appendChild(p);
      if (error) Peek.answer({ failed: true });
    },
    action(label, run) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "primary note-action";
      b.textContent = label;
      b.addEventListener("click", () => { tap(); run(); });
      notes.appendChild(b);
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
        b.dataset.act = name;
        b.setAttribute("aria-label", label);
        b.addEventListener("click", () => { tap(); run(b); });
        acts.appendChild(b);
      };
      button("copy", t("copy"), () => copyText(current));
      button("doc", t("savePdf"), () => showPdf({ title: Pdf.titleOf(current), markdown: current }));
      button("speak", t("listen"), async (b) => {
        if (b.classList.contains("on")) { Voice.stop(); return; }
        Voice.unlock();
        document.querySelectorAll(".acts .on").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        await Voice.speak(current);
        b.classList.remove("on");
      });
      if (isLast) button("again", t("retry"), () => regenerate());
    },
  };
  if (via === "local") view.badge(t("badgeLocal"));
  if (via === "laptop") view.badge(t("badgeLaptop"), "laptop");
  if (text || (pictures && pictures.length) || (docs && docs.length)) view.finish(false);
  return view;
}

function renderChat() {
  [...els.log.querySelectorAll(".msg")].forEach((n) => n.remove());
  const msgs = state.chat ? state.chat.messages : [];
  showWelcome(!msgs.length);
  msgs.forEach((m, i) => {
    if (m.role === "user") addUser(m.content + (m.hadImage ? t("imageSuffix") : ""), m.images, m.files, m);
    else addBot(m.content, m.via, m.pictures, m.docs).finish(i === msgs.length - 1);
  });
  scrollDown(true);
}

/* ---------- sidebar ---------- */
function dayGroup(ts) {
  const d = new Date(ts), now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= start) return t("today");
  if (ts >= start - 864e5) return t("yesterday");
  if (ts >= start - 7 * 864e5) return t("last7");
  if (ts >= start - 30 * 864e5) return t("last30");
  return d.toLocaleDateString(I18n.lang === "ar" ? "ar-IQ" : "en-GB", { year: "numeric", month: "long" });
}

function renderSide() {
  const q = els.search.value.trim().toLowerCase();
  const list = chats.filter((c) => !q || (c.title || "").toLowerCase().includes(q)
    || c.messages.some((m) => (m.content || "").toLowerCase().includes(q)));
  els.sideList.innerHTML = "";
  if (!list.length) {
    els.sideList.innerHTML = `<p class="side-empty">${q ? t("noResults") : t("chatsHere")}</p>`;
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
    b.firstChild.textContent = c.title || t("chatDefault");
    b.firstChild.dir = "auto";
    b.addEventListener("click", () => { openChat(c.id); closeSide(); });
    let press = null;
    b.addEventListener("touchstart", () => { press = setTimeout(() => { press = "done"; tap(); chatActions(c); }, 550); }, { passive: true });
    b.addEventListener("touchend", (e) => { if (press === "done") e.preventDefault(); clearTimeout(press); press = null; });
    ["touchmove", "touchcancel"].forEach((ev) => b.addEventListener(ev, () => { clearTimeout(press); press = null; }, { passive: true }));
    b.addEventListener("contextmenu", (e) => { e.preventDefault(); chatActions(c); });
    // a delete button on every chat: the first tap asks to be sure (it turns red), the second deletes
    const row = document.createElement("div");
    row.className = "side-row";
    const del = document.createElement("button");
    del.type = "button";
    del.className = "side-del";
    del.setAttribute("aria-label", t("deleteChat"));
    del.innerHTML = icon("trash");
    let sure = null;
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      tap();
      if (!sure) {
        del.classList.add("sure");
        del.innerHTML = `<span>${t("deleteSure")}</span>`;
        sure = setTimeout(() => { sure = null; del.classList.remove("sure"); del.innerHTML = icon("trash"); }, 3000);
        return;
      }
      clearTimeout(sure);
      deleteChat(c);
    });
    row.append(b, del);
    els.sideList.appendChild(row);
  });
}

function deleteChat(c) {
  chats = chats.filter((x) => x.id !== c.id);
  Sync.deleted(c);   // gone from the laptop too
  saveChats();
  if (state.chat && state.chat.id === c.id) newChat();
  renderSide();
}

function openSide() { renderSide(); els.app.classList.add("side-open"); els.scrim.hidden = false; }
function closeSide() { els.app.classList.remove("side-open"); els.scrim.hidden = true; els.search.blur(); }

function chatActions(c) {
  openSheet(c.title || t("chatDefault"), [
    { icon: "edit", label: t("rename"), run: () => {
      const name = prompt(t("newNamePrompt"), c.title || "");
      if (name && name.trim()) { c.title = name.trim().slice(0, 60); saveChats(); renderSide(); }
    } },
    { icon: "trash", label: t("deleteChat"), danger: true, run: () => {
      if (!confirm(t("confirmDelete", { title: c.title }))) return;
      deleteChat(c);
    } },
  ]);
}

function openChat(id) {
  if (state.busy) return;
  state.chat = chats.find((c) => c.id === id) || null;
  setSkill(null);
  Store.set("last", id);
  renderChat();
  if (wide.matches) renderSide();
}

function newChat() {
  if (state.busy) return;
  state.chat = null;
  setSkill(null);
  Store.set("last", null);
  renderChat();
  if (wide.matches) renderSide();
}

/* ---------- bottom sheet ---------- */
let sheetClosed = null;   // what to do if the sheet is closed without choosing (a question answered "no")
function openSheet(title, rows, { note, onClose } = {}) {
  if (sheetClosed) { const was = sheetClosed; sheetClosed = null; was(); }
  sheetClosed = onClose || null;
  els.sheetTitle.textContent = title;
  els.sheetBody.innerHTML = "";
  if (note) {
    const p = document.createElement("div");
    p.className = "sheet-note";
    [].concat(note).forEach((line) => { const l = document.createElement("p"); l.textContent = line; l.dir = "auto"; p.appendChild(l); });
    els.sheetBody.appendChild(p);
  }
  rows.forEach((r) => {
    const b = document.createElement("button");
    b.className = "row" + (r.danger ? " danger" : "") + (r.choice ? " choice" + (r.on ? " on" : "") : "");
    b.innerHTML = r.choice
      ? `${icon(r.icon)}<span><b></b><small></small></span>${'<svg class="tick"><use href="#i-check"/></svg>'}`
      : `${icon(r.icon)}<span></span>`;
    if (r.choice) { b.querySelector("b").textContent = r.label; b.querySelector("small").textContent = r.detail || ""; }
    else b.querySelector("span").textContent = r.label;
    b.addEventListener("click", () => { sheetClosed = null; closeSheet(); tap(); r.run(); });
    els.sheetBody.appendChild(b);
  });
  els.sheet.hidden = false;
  els.sheetScrim.hidden = false;
}
function closeSheet() {
  els.sheet.hidden = true;
  els.sheetScrim.hidden = true;
  if (sheetClosed) { const was = sheetClosed; sheetClosed = null; was(); }
}

/** Stark asks once before reading someone's Google data, like a phone asks for the camera. */
function askPermission({ detail }) {
  return new Promise((resolve) => {
    openSheet(t("permTitle"), [
      { icon: "check", label: t("allow"), run: () => resolve("always") },
      { icon: "close", label: t("dontAllow"), danger: true, run: () => resolve("no") },
    ], { note: [detail, t("permNote")], onClose: () => resolve("no") });
  });
}

/** The one question for all of Google; skipped when everything is already allowed. Allowing keeps it allowed. */
async function askGoogleAccess() {
  const perms = settings.perms || {};
  if (Object.keys(PERM_NAMES).every((g) => perms[g] === "always")) return true;
  if ((await askPermission({ detail: t("permGoogle") })) !== "always") return false;
  const all = Object.assign({}, perms);
  Object.keys(PERM_NAMES).forEach((g) => { all[g] = "always"; });
  saveSettings({ perms: all });
  return true;
}

/** Anything Stark would add to someone's account is shown to them first, every time. */
function askConfirm({ title, lines, action }) {
  return new Promise((resolve) => {
    openSheet(title, [
      { icon: "check", label: action, run: () => resolve(true) },
      { icon: "close", label: t("cancel"), run: () => resolve(false) },
    ], { note: lines, onClose: () => resolve(false) });
  });
}

function brainSheet() {
  const localNote = Local.ready() ? Local.model(Local.installedId()).detail : t("notDownloaded");
  const pick = (mode) => {
    if (mode === "local" && !Local.ready()) { openSettings("local"); toast(t("downloadLocalFirst")); return; }
    saveSettings({ mode });
  };
  openSheet(t("whoAnswers"), [
    { choice: true, on: settings.mode === "auto", icon: "auto", label: t("modeAuto"), detail: t("sheetAutoHint"), run: () => pick("auto") },
    { choice: true, on: settings.mode === "online", icon: "cloud", label: t("modeOnline"), detail: t("modeOnlineHint"), run: () => pick("online") },
    { choice: true, on: settings.mode === "local", icon: "chip", label: t("modeLocal"), detail: localNote, run: () => pick("local") },
  ].concat(settings.remote ? [{ choice: true, on: settings.mode === "laptop", icon: "laptop", label: t("modeLaptop"),
    detail: Remote.isLaptopHere() ? t("laptopHere") : t("modeLaptopHint"), run: () => pick("laptop") }] : []));
}

function attachSheet() {
  openSheet(t("add"), [
    { icon: "camera", label: t("takePhoto"), run: () => $("#file-camera").click() },
    { icon: "image", label: t("fromAlbum"), run: () => $("#file-photo").click() },
    { icon: "doc", label: t("attachFile"), run: () => $("#file-doc").click() },
    { choice: true, on: state.deep, icon: "search", label: t("deepResearch"), detail: t("deepHint"), run: () => { setDeep(!state.deep); els.input.focus(); } },
    { choice: true, on: !!state.skill, icon: "spark", label: t("skill"), detail: t("skillHint"), run: () => SkillsPage.pick() },
  ]);
}

/* What goes with the next message, shown as chips over the words: a deep research (for one message) or a skill (it stays
   until it is taken off, or another chat is opened). */
function setSkill(id) { state.skill = id && Skills.get(id) ? id : null; if (state.skill) state.deep = false; renderExtras(); }
function setDeep(on) { state.deep = !!on; if (on) state.skill = null; renderExtras(); }
function renderExtras() {
  const chip = (name, label, off) => {
    const c = exEl("span", "file-chip extra");
    c.innerHTML = icon(name);
    const b = exEl("b", "", label), x = exEl("button");
    b.dir = "auto";
    x.type = "button";
    x.innerHTML = icon("close");
    x.setAttribute("aria-label", t("remove"));
    x.addEventListener("click", () => { tap(); off(); });
    c.append(b, x);
    return c;
  };
  const skill = state.skill && Skills.get(state.skill);
  els.extras.replaceChildren(...[state.deep && chip("search", t("deepResearch"), () => setDeep(false)), skill && chip("spark", skill.title, () => setSkill(null))].filter(Boolean));
  els.extras.hidden = !els.extras.children.length;
  els.input.placeholder = t(state.deep ? "deepPh" : skill ? "skillPh" : "typeMessage");
  updateSend();
}

/* ---------- answering ---------- */
const CONTINUE = "Your previous reply was cut off by the length limit. Continue exactly from where it stopped: no introduction and no repetition. If it stopped inside a code block, keep writing that code without opening a new block.";

function setBusy(on) { state.busy = on; updateSend(); Peek.answer({ busy: on }); }

function updateSend() {
  const typed = els.input.value.trim() || state.images.length || state.files.length || state.skill;
  els.send.innerHTML = icon(state.busy ? "stop" : typed ? "send" : "wave");
  els.send.setAttribute("aria-label", state.busy ? t("stop") : typed ? t("send") : t("voiceChat"));
}

/** The person's own words in the last message, without what was added for the brain. */
function lastWords(messages) {
  const last = [...messages].reverse().find((m) => m.role === "user"), c = last && last.content;
  return (typeof c === "string" ? c : Array.isArray(c) ? c.filter((p) => p.type === "text").map((p) => p.text).join(" ") : "").split("\n\n(I picked the skill")[0].slice(0, 1500);
}
const skillRoom = () => (brainNow() === "local" ? 1500 : (settings.geminiKey || "").trim() ? 24000 : ownKey() ? 7000 : 4500);

async function* brainStream(messages, hasImages, signal, view) {
  const which = brainNow();
  if (which === "local") {
    if (hasImages) { yield { type: "error", message: t("localNoImages") }; return; }
    view.badge(t("badgeLocal"));
    yield* Local.answer({ messages, signal, onLoad: (p) => view.set(t("loadingLocal", { p: Math.round(p * 100) })) });
    return;
  }
  let netFailed = false, limited = false;
  const tools = Tools.offer(lastWords(messages));
  for await (const ev of Brain.answer({ settings, messages, hasImages, signal, tools })) {
    if (ev.type === "error" && ev.message === Brain.NOTICES.net) { netFailed = true; break; }
    if (ev.type === "error" && ev.limit && settings.mode === "auto" && Local.ready() && !hasImages) { limited = true; break; }
    yield ev;
  }
  if (limited) {
    // the day's messages on Stark's server are used up: the brain on the phone carries on
    view.badge(t("limitLocal"));
    yield { type: "limited" };
    yield* Local.answer({ messages, signal, onLoad: (p) => view.set(t("loadingLocal", { p: Math.round(p * 100) })) });
    return;
  }
  if (netFailed) {
    state.online = false;
    showBrain();
    if (settings.mode === "auto" && Local.ready() && !hasImages) {
      view.badge(t("offlineAnswered"));
      yield* Local.answer({ messages, signal, onLoad: (p) => view.set(t("loadingLocal", { p: Math.round(p * 100) })) });
    } else {
      yield { type: "error", message: Local.ready() ? Brain.NOTICES.net : Brain.NOTICES.net + t("offlineHint") };
    }
  }
}

/** Deep research: its steps show as it goes, then the report, every fact with the number of its source. */
async function runResearch(view) {
  const chat = state.chat, last = chat.messages[chat.messages.length - 1];
  let full = "", fresh = false, offerSubscribe = false;
  state.abort = new AbortController();
  view.thinking();
  try {
    if (brainNow() === "local") view.note(t("deepNeedsNet"), true);
    else {
      const before = chat.messages.slice(-5, -1).map((m) => `${m.role}: ${String(m.content || "").slice(0, 700)}`).join("\n").slice(-2500);
      for await (const ev of Research.run({ question: last.content, before, web: Web, name: settings.name, quick: !ownKey(), signal: state.abort.signal,
        files: (last.files || []).map((f) => ({ name: f.name, text: f.block || "" })), ask: (fit, signal) => Brain.answer({ settings, fit, signal }) })) {
        if (ev.type === "step") { view.status(t("deep_" + ev.key, { n: ev.n, what: ev.what })); Peek.answer({ writing: false }); }
        else if (ev.type === "text") { view.status(null); full = fresh ? ev.text : full + ev.text; fresh = false; view.set(full); Peek.answer({ writing: true }); }
        else if (ev.type === "reset") fresh = true;
        else if (ev.type === "left") state.left = ev;
        else if (ev.type === "truncated") view.note(t("truncated"));
        else if (ev.type === "error") { view.note(ev.key ? t(ev.key) : ev.message, true); offerSubscribe = !!ev.limit; }
      }
    }
  } catch (e) {
    if (!state.abort.signal.aborted) view.note(t("errorPrefix") + (e.message || e), true);
  }
  if (offerSubscribe && !ownKey()) view.action(t("subscribe"), () => openPremium());
  state.abort = null;
  view.status(null);
  if (full.trim()) {
    chat.messages.push({ role: "assistant", content: full });
    chat.updated = Date.now();
    saveChats();
  }
  view.set(full);
  view.finish(true);
  return full;
}

async function runAnswer(view) {
  const asked = state.chat.messages[state.chat.messages.length - 1] || {};
  if (asked.research) return runResearch(view);
  const skill = asked.skill && Skills.get(asked.skill);
  if (settings.mode === "laptop" && !skill) return runOnLaptop(view);
  // Auto: something to do on the laptop goes to the laptop by itself, when it is linked and there
  if (settings.mode === "auto" && !skill && settings.remote && await laptopFor(state.chat)) return runOnLaptop(view);
  const chat = state.chat;
  const history = chat.messages.slice();
  const last = history[history.length - 1];
  const hasImages = !!(last && last.images && last.images.length);
  let messages = Brain.toApi(settings, history, new Date(), { tools: brainNow() !== "local", local: brainNow() === "local",
    skill: skill ? { id: skill.id, text: Skills.block(skill.id, skillRoom()) } : null });
  let full = "", via = "online", continues = 0, offerSubscribe = false;
  state.left = null;
  const made = [];
  state.showPicture = (b64) => { made.push(b64); view.picture(b64); };
  state.madeNow = made;
  const docsMade = [];
  state.showDoc = (d) => { docsMade.push(d); view.doc(d); };
  Tools.newAnswer();      // one answer, one PDF: parts join the file this answer is writing
  state.abort = new AbortController();
  // while a brain works on something long, the status counts the seconds, so it never looks stuck
  let askedAt = 0, askedName = "";
  const clock = setInterval(() => {
    const s = Math.round((Date.now() - askedAt) / 1000);
    if (askedAt && s >= 5) view.status(`${t("askingBrain", { name: askedName })} · ${t("secs", { n: s })}`);
  }, 1000);
  view.thinking();
  try {
    for (;;) {
      let round = "", truncated = false, failed = null, asking = false;
      for await (const ev of brainStream(messages, hasImages, state.abort.signal, view)) {
        if (ev.type === "source" && ev.provider === "local") via = "local";
        else if (ev.type === "text") { if (asking) { view.status(null); asking = false; askedAt = 0; } round += ev.text; view.set(full + round); Peek.answer({ writing: true }); }
        else if (ev.type === "reset") { round = ""; view.set(full); }
        else if (ev.type === "truncated") truncated = true;
        else if (ev.type === "left") state.left = ev;
        else if (ev.type === "trying") {
          askedName = brainName(ev.model);
          askedAt = Date.now();
          view.status(t("askingBrain", { name: askedName }));
          asking = true;
          Peek.answer({ writing: false });
        }
        else if (ev.type === "tool") { askedAt = 0; view.status(t(Tools.statusKey(ev.name))); Peek.answer({ writing: false }); }
        else if (ev.type === "tool_done") { view.status(null); view.docsChanged(); }
        else if (ev.type === "limited") offerSubscribe = true;
        else if (ev.type === "error") { failed = ev.message; if (ev.limit) offerSubscribe = true; }
      }
      full += round;
      if (failed) { view.set(full); view.note(failed, true); break; }
      if (truncated && continues < 2 && round.trim() && via !== "local") {
        continues += 1;
        messages = messages.concat([{ role: "assistant", content: round }, { role: "user", content: CONTINUE }]);
        continue;
      }
      if (truncated) view.note(t("truncated"));
      const left = state.left;
      if (left && left.plan === "free" && left.left > 0 && left.left <= 3) view.note(t("leftFew", { n: left.left }));
      break;
    }
    if (offerSubscribe && !ownKey()) view.action(t("subscribe"), () => openPremium());
  } catch (e) {
    if (!(state.abort && state.abort.signal.aborted)) view.note(t("errorPrefix") + (e.message || e), true);
  }
  clearInterval(clock);
  // a file the brain didn't finish keeps what it wrote, in order
  for (const d of docsMade) if (d.writing) { d.markdown = Tools.tidy(d.markdown); d.writing = false; }
  Tools.newAnswer();
  view.docsChanged();
  state.abort = null;
  state.showPicture = null;
  state.madeNow = null;
  state.showDoc = null;
  view.status(null);
  if (full.trim() || made.length || docsMade.length) {
    const msg = via === "local" ? { role: "assistant", content: full, via } : { role: "assistant", content: full };
    if (made.length) msg.pictures = await Promise.all(made.map((b64) => smaller(b64, 768).catch(() => b64)));
    if (docsMade.length) msg.docs = docsMade;
    chat.messages.push(msg);
    chat.updated = Date.now();
    saveChats();
  }
  view.set(full);
  view.finish(true);
  return full;
}

/** In Auto, should this message be done by the laptop? Only when it asks for something there and the laptop answers now. */
async function laptopFor(chat) {
  const last = chat && chat.messages[chat.messages.length - 1];
  if (!last || last.role !== "user" || !Remote.wantsLaptop(last.content)) return false;
  if (Remote.isLaptopHere()) return true;
  try { return await Remote.ready(settings.remote, 2500); } catch (_) { return false; }
}

/* ---------- the laptop answers: the message goes to Stark on the laptop and its answer comes back as it is written ---------- */
const LAPTOP_QUIET = 4 * 60e3;   // nothing at all from the laptop for this long: say so and stop waiting
async function runOnLaptop(view) {
  const chat = state.chat;
  const last = chat.messages[chat.messages.length - 1] || {};
  view.thinking();
  view.status(t("laptopConnecting"));
  if (last.files && last.files.length) view.note(t("laptopNoFiles"));
  let here = false;
  try { here = await Remote.ready(settings.remote, 7000); } catch (_) { here = false; }
  showBrain();
  if (!here) {
    view.status(null);
    view.note(t("laptopAway"), true);
    view.set("");
    view.finish(true);
    return "";
  }
  view.badge(t("badgeLaptop"), "laptop");
  view.status(t("laptopWorking"));
  state.abort = new AbortController();
  let full = "", rid = null, quiet = 0, ended = false;
  const docs = new Map();
  const result = await new Promise((resolve) => {
    const end = (note, error) => {
      if (ended) return;
      ended = true;
      off();
      clearTimeout(quiet);
      if (note) view.note(note, error);
      resolve(full);
    };
    const awake = () => { clearTimeout(quiet); quiet = setTimeout(() => end(t("laptopSilent"), true), LAPTOP_QUIET); };
    const off = Remote.on(async (ev) => {
      if (ev.type === "status") { showBrain(); if (!ev.laptop && rid) end(t("laptopAway"), true); return; }
      if (!rid || ev.rid !== rid) return;
      awake();
      if (ev.type === "chat") { chat.laptopChat = ev.chat_id; saveChats(); }
      else if (ev.type === "text") { full += ev.text || ""; view.status(null); view.set(full); Peek.answer({ writing: true }); }
      else if (ev.type === "reset") { full = ev.text || ""; view.set(full); }
      else if (ev.type === "tool") { view.status(Remote.label(ev.name, I18n.lang)); Peek.answer({ writing: false }); }
      else if (ev.type === "step") view.status(ev.text || t("laptopWorking"));
      else if (ev.type === "notice") view.note(ev.message || "");
      else if (ev.type === "confirm") {
        view.status(null);
        const yes = await askConfirm({ title: t("laptopAsks"), lines: ev.text || "", action: t("allow") });
        Remote.send({ type: "confirm-answer", cid: ev.cid, allow: yes }).catch(() => {});
        view.status(t("laptopWorking"));
      } else if (ev.type === "doc") {
        // a PDF the laptop wrote: made here too, so it can be opened and shared from the phone
        let d = docs.get(ev.id);
        if (!d) { d = { title: ev.title || "Stark", markdown: "", writing: true }; docs.set(ev.id, d); view.doc(d); }
        Object.assign(d, { title: ev.title || d.title, markdown: ev.markdown || d.markdown, accent: ev.accent, paper: ev.paper,
          text: ev.text, writing: ev.final === false });
        view.docsChanged();
      } else if (ev.type === "error") end(ev.message || t("laptopAway"), true);
      else if (ev.type === "done") { if (ev.text && !full) full = ev.text; end(); }
    });
    state.abort.signal.addEventListener("abort", () => {
      if (rid) Remote.send({ type: "stop", rid }).catch(() => {});
      end();
    });
    awake();
    Remote.send({ type: "chat", chat_id: chat.laptopChat || null, sid: chat.id, text: last.content || "", images: (last.images || []).slice(0, 2) })
      .then((id) => { rid = id; })
      .catch(() => end(t("laptopAway"), true));
  });
  state.abort = null;
  view.status(null);
  const made = [...docs.values()];
  if (result.trim() || made.length) {
    const msg = { role: "assistant", content: result, via: "laptop" };
    if (made.length) { made.forEach((d) => { d.writing = false; }); msg.docs = made; }
    chat.messages.push(msg);
    chat.updated = Date.now();
    saveChats();
  }
  view.docsChanged();
  view.set(result);
  view.finish(true);
  return result;
}

async function send(textArg) {
  if (state.busy) return "";
  const skill = state.skill;
  const text = (textArg === undefined ? els.input.value : textArg).trim() || (skill && !state.images.length && !state.files.length ? t("skillGo") : "");
  const images = state.images.slice();
  const files = state.files.slice();
  if (!text && !images.length && !files.length) return "";
  const research = !!text && !images.length && (state.deep || Research.ASKED.test(text));
  if (settings.mode === "laptop" && !settings.remote && !research && !skill) { toast(t("laptopNotLinked")); return ""; }
  if (settings.mode !== "laptop" && !hasKey() && !Local.ready()) { toast(Brain.NOTICES.nokey); return ""; }
  if (!state.chat) {
    state.chat = { id: newId(), title: (text || (files[0] && files[0].name) || t("image")).slice(0, 48), created: Date.now(),
      updated: Date.now(), messages: [] };
    chats.unshift(state.chat);
    Store.set("last", state.chat.id);
  } else {
    chats = [state.chat].concat(chats.filter((c) => c.id !== state.chat.id));
  }
  state.chat.messages.forEach((m) => { if (m.images) { delete m.images; m.hadImage = true; } });
  const message = { role: "user", content: text };
  if (images.length) message.images = images;
  if (files.length) message.files = files;
  if (research) message.research = true;
  else if (skill) message.skill = skill;
  state.chat.messages.push(message);
  saveChats();
  els.log.querySelectorAll(".acts button[data-act='again']").forEach((b) => b.remove());
  addUser(text, images, files, message);
  if (state.deep) setDeep(false);
  if (textArg === undefined) { els.input.value = ""; autosize(); }
  Peek.update();
  state.images = [];
  state.files = [];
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
  els.previews.hidden = !state.images.length && !state.files.length;
  state.images.forEach((b64, i) => {
    const box = document.createElement("div");
    box.className = "thumb";
    box.innerHTML = `<img alt="" src="data:image/jpeg;base64,${b64}"><button type="button" aria-label="${t("remove")}">${icon("close")}</button>`;
    box.querySelector("button").addEventListener("click", () => { state.images.splice(i, 1); renderPreviews(); updateSend(); });
    els.previews.appendChild(box);
  });
  state.files.forEach((f, i) => {
    els.previews.appendChild(fileChip(f, () => { state.files.splice(i, 1); renderPreviews(); updateSend(); }));
  });
}

/** A smaller copy of a picture, so stored chats stay light. */
function smaller(b64, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.82).split(",")[1]);
    };
    img.onerror = reject;
    img.src = "data:image/jpeg;base64," + b64;
  });
}

const FILE_PROBLEMS = { unsupported: "fileUnsupported", too_big: "fileTooBig", no_text: "fileNoText", empty: "fileEmpty",
  locked: "fileLocked", not_on_phone: "fileNotOnPhone" };
async function addFile(input) {
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  toast(t("fileReading"));
  try {
    // Gemini reads a million tokens: with it, a long file goes in whole (other brains get the first part)
    const big = settings.geminiKey && brainNow() !== "local";
    const f = await Files.read(file, big ? { maxChars: Files.BIG_CHARS } : {});
    state.files.push({ name: f.name, kind: f.kind, pages: f.pages || 0, chars: f.chars, cut: f.cut, block: Files.forBrain(f) });
    renderPreviews();
    updateSend();
    toast(f.cut ? t("fileCut", { n: f.text.length }) : t("fileReady"));
  } catch (e) {
    const known = FILE_PROBLEMS[e && e.message];
    toast(known ? t(known) : t("fileFailed") + (e && e.reason ? ` (${e.reason})` : ""), known ? undefined : 6000);
  }
}

async function addPicture(input) {
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  try { state.images.push(await shrink(file)); renderPreviews(); updateSend(); } catch (_) { toast(t("imageOpenFailed")); }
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

function setVoiceState(name) { els.voice.dataset.state = name; els.voiceState.textContent = t(name); }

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
  if (!Brain.groqAccess(settings)) { toast(t("voiceNeedsNet")); return; }
  Voice.unlock();
  Voice.stop();
  tap();
  state.voiceMode = true;
  Peek.hide(true);
  els.voiceBrain.textContent = brainNow() === "local" ? t("voiceLocal") : "";
  els.voice.hidden = false;
  voiceLoop();
}

function stopVoiceMode() {
  state.voiceMode = false;
  if (state.listening) state.listening.stop();
  Voice.stop();
  if (state.abort) state.abort.abort();
  Peek.hide(false);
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
    toast(t("cameraPermission"));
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
    if (!linked) { toast(t("notStarkCode")); return; }
    stopScan();
    tap();
    saveSettings(linked);
    fillPages();
    toast(t("linked"));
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
  if (name === "sub") { renderPlan(); refreshPlan(); }
  if (name === "owner") renderOwner();
  if (name === "google") renderGoogle();
  if (name === "today") renderTodayPage();
}

/* ---------- subscription ---------- */
const fmtDate = (ms) => new Date(ms).toLocaleDateString(I18n.lang === "ar" ? "ar-IQ-u-nu-latn" : "en-GB",
  { day: "numeric", month: "long", year: "numeric" });
const SAFE_LINK = /^(https:|tg:|whatsapp:|mailto:|tel:)/i;

async function refreshPlan() {
  if (ownKey()) { renderPlan(); return; }
  const p = await Brain.getPlan(settings);
  state.planInfo = p;
  renderPlan();
  renderPremium();
  const row = $("#row-sub");
  if (row) row.textContent = planRowText();
}

function planRowText() {
  const p = state.planInfo;
  if (ownKey() || !p) return "";
  return p.plan === "pro" ? t("rowSubPro") : t("rowSubFree", { used: p.used, limit: p.limit });
}

function renderPlan() {
  const p = state.planInfo, own = !!ownKey();
  $("#sub-own").hidden = !own;
  $("#plan-card").hidden = own;
  $("#sub-buy").hidden = own;
  if (own) return;
  const card = $("#plan-card");
  card.classList.toggle("pro", !!(p && p.plan === "pro"));
  if (!p) {
    $("#plan-name").textContent = t("subFree");
    $("#plan-detail").textContent = t("subOffline");
    $("#plan-used").textContent = "";
    $("#plan-bar").style.width = "0";
  } else {
    $("#plan-name").textContent = p.plan === "pro" ? t("subPro") : t("subFree");
    $("#plan-detail").textContent = p.plan === "pro" ? t("subProDetail", { n: p.limit, date: fmtDate(p.until) })
      : t("subFreeDetail", { n: p.limit });
    // Premium has no daily count to show (it is unlimited for normal use)
    $("#plan-used").textContent = p.plan === "pro" ? "" : t("subUsed", { used: p.used, limit: p.limit });
    $("#plan-bar").style.width = p.plan === "pro" ? "100%" : Math.min(100, Math.round((p.used / Math.max(1, p.limit)) * 100)) + "%";
  }
  $("#sub-pitch").textContent = t("subPitch", { n: (p && p.pro) || 200 });
  const price = $("#sub-price");
  price.hidden = !(p && p.price);
  if (p && p.price) price.textContent = t("subPrice", { price: p.price });
  const contact = $("#sub-contact");
  const link = p && SAFE_LINK.test(p.contact || "") ? p.contact : "";
  contact.hidden = !link;
  contact.dataset.href = link;
}

/* ---------- Premium: the offer, one tap from the top bar ---------- */
function renderPremium() {
  const p = state.planInfo, own = !!ownKey();
  const pro = !!(p && p.plan === "pro");
  const pill = $("#premium-open");
  pill.hidden = false;   // always there; with your own key the offer says you already have everything
  pill.classList.toggle("on", pro);
  $("#premium-pill-text").textContent = pro ? "Premium ✓" : "Premium";
  if ($("#premium").hidden) return;
  $("#pm-free-msgs").textContent = (p && p.free) || 40;
  $("#pm-free-img").textContent = (p && p.images && p.images.free) || 5;
  $("#pm-pro-img").textContent = (p && p.images && p.images.pro) || 20;
  $("#pm-free-voice").textContent = (p && p.voice && p.voice.free) || 60;
  $("#pm-pro-voice").textContent = (p && p.voice && p.voice.pro) || 400;
  $("#pm-active").hidden = !pro && !own;
  $("#pm-active").textContent = own ? t("pmOwnKey") : pro ? t("pmActive", { date: fmtDate(p.until) }) : "";
  $("#pm-buy").hidden = pro || own;
  $("#pm-now").hidden = !p || own || pro;
  if (p) {
    $("#pm-used").textContent = t("pmUsed", { used: p.used, limit: p.limit });
    $("#pm-bar").style.width = Math.min(100, Math.round((p.used / Math.max(1, p.limit)) * 100)) + "%";
  }
  const price = $("#pm-price");
  price.hidden = !(p && p.price) || pro;
  if (p && p.price) price.textContent = t("subPrice", { price: p.price });
  const link = p && SAFE_LINK.test(p.contact || "") ? p.contact : "";
  $("#pm-contact").hidden = !link;
  $("#pm-contact").dataset.href = link;
  $("#pm-how").textContent = t("pmHow");
}
function openPremium() {
  closeSide();
  $("#premium").hidden = false;
  requestAnimationFrame(() => $("#premium").classList.add("on"));
  renderPremium();
  refreshPlan().then(renderPremium).catch(() => {});
}
function closePremium() {
  const el = $("#premium");
  el.classList.remove("on");
  setTimeout(() => { if (!el.classList.contains("on")) el.hidden = true; }, 260);
}
const premiumOpen = () => $("#premium").classList.contains("on");

async function redeemCode(input, btn) {
  if (!input.value.trim()) { toast(t("codeBad")); return; }
  btn.disabled = true;
  const r = await Brain.redeem(settings, input.value);
  btn.disabled = false;
  if (!r.ok) { toast(r.message); return; }
  tap();
  input.value = "";
  state.planInfo = r.plan;
  renderPlan();
  renderPremium();
  $("#row-sub").textContent = planRowText();
  toast(t("subActivated", { date: fmtDate(r.plan.until) }));
}

function renderOwner() {
  const has = !!settings.ownerKey;
  $("#owner-setup").hidden = has;
  $("#owner-ready").hidden = !has;
  const codes = settings.ownerCodes || [];
  const list = $("#owner-codes");
  list.innerHTML = "";
  list.hidden = !codes.length;
  $("#owner-made-title").hidden = !codes.length;
  codes.forEach((code) => {
    const row = document.createElement("div");
    row.className = "code-row";
    row.innerHTML = `<span></span><button type="button" aria-label="${t("copy")}">${icon("copy")}</button>`;
    row.firstChild.textContent = code;
    row.querySelector("button").addEventListener("click", () => { tap(); copyText(code); });
    list.appendChild(row);
  });
}

function newOwnerKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return "stark-owner-" + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* ---------- the person's own Google account ---------- */
async function openOutside(url) {
  const b = plugin("Browser");
  if (b) { try { await b.open({ url }); return; } catch (_) { /* fall back */ } }
  window.open(url, "_blank");
}

const PERM_NAMES = { calendar: "permNameCalendar", tasks: "permNameTasks", gmail: "permNameGmail", drive: "permNameDrive" };

function renderGoogle() {
  const on = Google.linked();
  $("#google-email").textContent = on ? (Google.email() || t("googleLinked")) : t("googleNotLinked");
  $("#google-state").textContent = on ? t("googleLinkedNote") : t("googleNotLinkedNote");
  $("#google-link").hidden = on;
  $("#google-unlink").hidden = !on;
  $("#perm-title").hidden = !on;
  const list = $("#perm-list");
  list.hidden = !on;
  list.innerHTML = "";
  const perms = settings.perms || {};
  Object.keys(PERM_NAMES).filter((group) => Google.can(group)).forEach((group) => {   // only what this account gave
    const always = perms[group] === "always";
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row";
    row.innerHTML = `${icon(always ? "check" : "info")}<span></span><em></em>`;
    row.querySelector("span").textContent = t(PERM_NAMES[group]);
    row.querySelector("em").textContent = always ? t("permAlways") : t("permOff");
    row.addEventListener("click", () => {             // a tap turns that kind off, or back on
      tap();
      const next = Object.assign({}, perms);
      if (always) delete next[group]; else next[group] = "always";
      saveSettings({ perms: next });
      renderGoogle();
      refreshToday(true);
    });
    list.appendChild(row);
  });
}

async function linkGoogle() {
  if (!state.online) { toast(t("googleNeedsNet")); return; }
  try {
    const r = await Google.link();
    if (r && r.done) {                       // Android: Google's window inside the app already finished
      toast(t("googleDone", { email: r.email || "Google" }));
      await askGoogleAccess();             // the one question, right away, so Stark never has to stop and ask later
      renderGoogle();
      fillPages();
      refreshToday(true);
    }
  } catch (e) {
    toast(t(e && e.kind === "denied" ? "googleDenied" : "googleFailed"));
  }
}

async function googleCameBack(url) {
  const b = plugin("Browser");
  if (b) b.close().catch(() => {});
  try {
    const email = await Google.finish(url);
    toast(t("googleDone", { email: email || "Google" }));
    await askGoogleAccess();
  } catch (e) {
    toast(t(e && e.kind === "denied" ? "googleDenied" : "googleFailed"));
  }
  renderGoogle();
  fillPages();
  refreshToday(true);
}

/* ---------- the Today summary on the welcome screen ---------- */

function todaySection(box, title) {
  const sec = document.createElement("section");
  sec.className = "today-part";
  if (title) { const h = document.createElement("h3"); h.textContent = title; sec.appendChild(h); }
  box.appendChild(sec);
  return sec;
}
function todayLine(sec, main, side, onClick) {
  const el = document.createElement(onClick ? "button" : "div");
  el.className = "today-line";
  if (onClick) { el.type = "button"; el.addEventListener("click", () => { tap(); onClick(); }); }
  const a = document.createElement("span"); a.textContent = main; a.dir = "auto";
  el.appendChild(a);
  if (side) { const b = document.createElement("small"); b.textContent = side; b.dir = "auto"; el.appendChild(b); }
  sec.appendChild(el);
  return el;
}

function renderToday(b) {
  const box = $("#today");
  box.innerHTML = "";
  if (!b || (!b.weather && !b.news && !(b.google && b.google.linked))) { box.hidden = true; return; }
  box.hidden = false;
  if (b.weather) {
    const w = document.createElement("div");
    w.className = "today-weather";
    w.innerHTML = "<b></b><span><span></span><small></small></span>";
    w.querySelector("b").textContent = b.weather.temp + "°";
    w.querySelector("span > span").textContent = t("sky_" + b.weather.sky);
    w.querySelector("small").textContent = [b.place && b.place.city, `↑${b.weather.max}° ↓${b.weather.min}°`].filter(Boolean).join(" · ");
    box.appendChild(w);
  }
  const g = b.google || {};
  if (!g.linked) {
    const sec = todaySection(box);
    todayLine(sec, t("todayLinkGoogle"), "", () => openSettings("google")).classList.add("cta");
  } else if (!g.asked) {
    const sec = todaySection(box);
    todayLine(sec, t("todayShowGoogle"), "", showGoogleOnToday).classList.add("cta");
  } else {
    if (g.events) {
      const sec = todaySection(box, t("todayEvents"));
      if (!g.events.length) todayLine(sec, t("todayNoEvents"));
      g.events.slice(0, 4).forEach((e) => todayLine(sec, e.title, e.all_day ? t("allDay") : Today.clockOf(e.start)));
    }
    if (g.tasks && g.tasks.length) {
      const sec = todaySection(box, t("todayTasks"));
      g.tasks.slice(0, 3).forEach((x) => todayLine(sec, x.title, x.due || ""));
    }
    if (g.mail && g.mail.length) {
      const sec = todaySection(box, t("todayMail", { n: g.mail.length }));
      g.mail.slice(0, 2).forEach((m) => todayLine(sec, m.subject || "—", (m.from || "").replace(/<.*>/, "").trim()));
    }
  }
  if (b.news && b.news.length) {
    const sec = todaySection(box, t("newsOf", { country: b.country || "" }));
    b.news.slice(0, 4).forEach((n) => todayLine(sec, n.title, n.source, () => openOutside(n.link)));
  }
}

async function refreshToday(force) {
  if (els.welcome.hidden) return;
  try { renderToday(await Today.brief({ refresh: !!force })); } catch (_) { /* the summary is a bonus */ }
}

async function showGoogleOnToday() {
  if (await askGoogleAccess()) await refreshToday(true);
}

function gpsPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("no gps")); return; }
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }), reject,
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 30 * 60e3 });
  });
}

function renderTodayPage() {
  $("#today-city").value = settings.city || "";
  $("#today-gps-label").textContent = settings.gps ? t("todayGpsOff") : t("todayGpsOn");
  $("#today-where").textContent = "";
  Today.place().then((p) => {
    if (p) $("#today-where").textContent = t("todayNow", { place: [p.city, Today.countryName(p.country, I18n.lang)].filter(Boolean).join("، ") });
  }).catch(() => {});
}

function setupHelpers() {
  const server = () => Brain.SERVER_URL || "";
  Google.setup({ server, device: () => settings.deviceId || "", open: openOutside });
  Tools.setup({
    settings: () => settings, save: (patch) => saveSettings(patch), server, device: () => settings.deviceId || "",
    google: Google, web: Web, today: Today, t, now: () => new Date(), python: (code) => PyRun.run(code),
    chart: (spec) => Office.chart(spec),
    remind: Reminders.ok() ? Reminders : null, more: extraTools,
    lastPicture: latestPicture,
    lastDoc: latestPdf,
    ui: { ask: askPermission, confirm: askConfirm, showImage: (b64) => { if (state.showPicture) state.showPicture(b64); },
      showDoc: (d) => { if (state.showDoc) state.showDoc(d); } },
  });
  Today.setup({
    settings: () => settings, lang: () => I18n.lang, server, get: (u) => Web.get(u), gps: gpsPosition, google: Google,
    allowed: (group) => (settings.perms || {})[group] === "always",
  });
  $("#file-doc").setAttribute("accept", Files.ACCEPT);
  Skills.setup({ lang: () => I18n.lang, get: (u) => Web.get(u), think: thinkAside });
  Skills.load().then(() => { if (state.chat && !state.busy) renderChat(); }).catch(() => {});
  Tasks.setup({
    store: { get: () => Store.get("tasks", []), set: (v) => Store.set("tasks", v) }, lang: () => I18n.lang, settings: () => settings, title: () => t("tkMorning"),
    think: thinkAside, answer: taskAnswer, research: taskResearch, keep: keepResult, tell: tellResult, alarms: setAlarms,
    day: async () => { const { at, lang, ...day } = await Today.brief({ refresh: true, forBrain: true }); if (day.google) delete day.google.note; return day; },
    search: async (q) => (await Web.search(q, { limit: 5 })).results.map((r) => `- ${r.title}: ${(r.snippet || "").slice(0, 300)}`).join("\n"),
  });
}

/* ---------- skills and tasks in a chat ---------- */
const ABOUT_SKILLS = /مهار[ةه]|مهارات|\bskills?\b/i;
function extraTools(message) {
  const S = { type: "string" }, spec = (name, description, props, required) => ({ type: "function", function: { name, description, parameters: { type: "object", properties: props, required } } });
  const out = [Skills.tool(message, skillRoom()), Tasks.tool(message, (lines) => askConfirm({ title: t("tkConfirm"), lines, action: t("tkMake") }))];
  if (ABOUT_SKILLS.test(message)) out.push(
    { spec: spec("find_skill", "Look for a skill to add among thousands from open projects (English keywords).", { words: S }, ["words"]),
      run: async ({ words }) => { try { return (await Skills.find({ q: String(words || ""), most: 8 })).items.map((i) => ({ name: i.name, about: i.about, from: i.repo })); } catch (e) { return { error: problem(e) }; } } },
    { spec: spec("add_skill", "Add a skill found with find_skill, when the user wants it. The app shows it to him to confirm.", { name: S }, ["name"]),
      run: async ({ name }) => {
        if (!(await askConfirm({ title: t("skAdd"), lines: [String(name || "")], action: t("skAddIt") }))) return { error: "The user chose not to add it." };
        try { return { ok: true, note: `Added: ${(await Skills.add(String(name))).title}. He can pick it with + in the message box.` }; } catch (e) { return { error: problem(e) }; }
      } });
  return out;
}

/** What a task asks the brain: only tools that read, and of Google's only what is already allowed. */
async function taskAnswer(prompt, rules, allowed) {
  if (settings.mode === "local") throw new Error("local only");
  const offered = Tools.offer(prompt), perms = settings.perms || {};
  const group = { calendar_events: "calendar", tasks_list: "tasks", gmail_search: "gmail", gmail_read: "gmail", drive_search: "drive", drive_read: "drive" };
  const may = (name) => allowed.has(name) && (!group[name] || perms[group[name]] === "always");
  const tools = { specs: offered.specs.filter((s) => may(s.function.name)), run: async (name, args, how) => (may(name) ? offered.run(name, args, how) : { error: "this can't be used in a task done alone" }) };
  let text = "", failed = "";
  for await (const ev of Brain.answer({ settings, tools, messages: [{ role: "system", content: Brain.systemPrompt(settings, new Date(), { tools: true }) + "\n" + rules }, { role: "user", content: prompt }] })) {
    if (ev.type === "text") text += ev.text;
    else if (ev.type === "reset") text = "";
    else if (ev.type === "error") failed = ev.message;
  }
  if (!text.trim()) throw new Error(failed || "no answer");
  return text;
}
async function taskResearch(question) {
  if (settings.mode === "local") throw new Error("local only");
  let text = "";
  for await (const ev of Research.run({ question, web: Web, name: settings.name, quick: !ownKey(), ask: (fit, signal) => Brain.answer({ settings, fit, signal }) })) if (ev.type === "done") text = ev.text;
  return text;
}
/** Each task has one chat, with what it said every time. */
function keepResult(task, text) {
  let c = chats.find((x) => x.id === task.chat);
  if (!c) c = { id: newId(), title: `⏰ ${task.title}`.slice(0, 48), created: Date.now(), updated: 0, messages: [] };
  c.messages = c.messages.slice(-60).concat([{ role: "user", content: `⏰ ${task.prompt || task.title}`.slice(0, 600) }, { role: "assistant", content: text }]);
  c.updated = Date.now();
  chats = [c].concat(chats.filter((x) => x !== c));
  saveChats();
  if (state.chat && state.chat.id === c.id && !state.busy) { state.chat = c; renderChat(); }
  return c.id;
}
function tellResult(e) {
  TasksPage.again();
  if (e.quiet) { toast(t("tkNoNews", { when: t("today") })); return; }
  if (state.openResult === e.id && e.chat && !state.busy) { els.toast.hidden = true; Over.close(); showTab("chat"); openChat(e.chat); }
  else toast(e.ok ? `${e.title}: ${e.text.slice(0, 180)}` : `${e.title}: ${t("tkFailed")}`, e.kind === "remind" ? 30000 : 12000,
    e.chat ? { label: t("tkOpen"), run: () => { if (state.busy) return; Over.close(); showTab("chat"); openChat(e.chat); } } : null);
  if (e.speak && !state.voiceMode && !state.dictation) Voice.speak(e.text).catch(() => {});
}
async function doTask(id, how = {}) {
  const task = Tasks.get(id);
  if (!task) return;
  state.working += 1;
  if (how.open) state.openResult = id;
  if (task.kind !== "remind") toast(t("tkDoing", { name: task.title }), 20000);
  try { await Tasks.run(id, how); } finally { state.working -= 1; state.openResult = null; }
}
/** What came due while Stark was closed (or just now) is done, while he is on the screen and there is internet. */
async function doDueTasks() {
  if (document.visibilityState !== "visible" || state.voiceMode || !state.online) return;
  state.working += 1;
  try { await Tasks.catchUp(); } finally { state.working -= 1; }
}

/* The phone's own notifications for them: they come at the time even with Stark closed, and a tap does the work. */
const NOTICE_ID = 2000000001;   // the reminders' own numbers are smaller
let alarmTurn = Promise.resolve();
async function mayNotify() {
  const ln = Reminders.ok() && plugin("LocalNotifications");
  if (!ln) return true;
  let perm = await ln.checkPermissions().catch(() => ({ display: "prompt" }));
  if (perm.display !== "granted") perm = await ln.requestPermissions().catch(() => ({ display: "denied" }));
  return perm.display === "granted";
}
function setAlarms(list) {
  alarmTurn = alarmTurn.then(async () => {
    const ln = Reminders.ok() && plugin("LocalNotifications");
    if (!ln) return;
    const old = ((await ln.getPending()).notifications || []).filter((n) => n.extra && n.extra.task).map((n) => ({ id: n.id }));
    if (old.length) await ln.cancel({ notifications: old });
    const notices = Tasks.notices(list, (x) => [x.title, x.kind === "remind" ? x.prompt : t(x.kind === "morning" ? "tkTapMorning" : "tkTapWork")]);
    if (!notices.length || !(await mayNotify())) return;
    await ln.schedule({ notifications: notices.map((n, i) => ({ id: NOTICE_ID + i, title: n.title, body: n.body, schedule: n.schedule, extra: { task: n.task } })) });
  }).catch(() => {});
  return alarmTurn;
}

function openSettings(page) {
  closeSide();
  fillPages();
  refreshPlan();
  els.settings.hidden = false;
  state.pages = ["main"];
  showPage("main");
  if (page) goPage(page);
}

/* What Stark remembers about the person, and the reminders still to come: each can be removed here. */
function listRow(list, text, sub, onRemove) {
  const li = document.createElement("li");
  li.innerHTML = '<span></span><small></small><button type="button" class="row-x"></button>';
  li.querySelector("span").textContent = text;
  li.querySelector("small").textContent = sub || "";
  li.querySelector("button").textContent = "✕";
  li.querySelector("button").setAttribute("aria-label", t("remove"));
  li.querySelector("button").addEventListener("click", () => { tap(); onRemove(); });
  list.appendChild(li);
}
async function fillMemory() {
  const list = $("#memory-list");
  list.innerHTML = "";
  const memory = settings.memory || [];
  if (!memory.length) { const li = document.createElement("li"); li.className = "muted"; li.textContent = t("memoryEmpty"); list.appendChild(li); }
  memory.forEach((m) => listRow(list, m, "", () => { saveSettings({ memory: (settings.memory || []).filter((x) => x !== m) }); fillMemory(); }));
  const rl = $("#reminder-list");
  rl.innerHTML = "";
  const items = Reminders.ok() ? await Reminders.list().catch(() => []) : [];
  if (!items.length) { const li = document.createElement("li"); li.className = "muted"; li.textContent = Reminders.ok() ? t("remindersEmpty") : t("remindersApp"); rl.appendChild(li); }
  items.forEach((r) => listRow(rl, r.text, new Date(r.at).toLocaleString(settings.uiLang === "en" ? "en-GB" : "ar-IQ",
    { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), async () => { await Reminders.cancel(r.id); fillMemory(); }));
}

/* Reminders that pop up on the phone at their time, even with Stark closed (the phone's own notifications). */
const Reminders = {
  ok: () => native && !!plugin("LocalNotifications"),
  async set({ text, at }) {
    const ln = plugin("LocalNotifications");
    let perm = await ln.checkPermissions().catch(() => ({ display: "prompt" }));
    if (perm.display !== "granted") perm = await ln.requestPermissions().catch(() => ({ display: "denied" }));
    if (perm.display !== "granted") return { error: "the user did not allow notifications for Stark (they can allow it in the phone's settings)" };
    const id = Math.floor(Date.now() % 2e9);
    await ln.schedule({ notifications: [{ id, title: settings.name || "Stark", body: text, schedule: { at, allowWhileIdle: true },
      extra: { text, at: at.toISOString() } }] });
    return { id };
  },
  async list() {
    const ln = plugin("LocalNotifications");
    const { notifications } = await ln.getPending();
    return (notifications || []).filter((n) => !(n.extra && n.extra.task)).map((n) => ({ id: n.id, text: (n.extra && n.extra.text) || n.body,
      at: (n.extra && n.extra.at) || (n.schedule && n.schedule.at) })).sort((a, b) => new Date(a.at) - new Date(b.at));
  },
  async cancel(id) {
    const ln = plugin("LocalNotifications");
    const pending = await this.list();
    if (!pending.some((r) => r.id === id)) return false;
    await ln.cancel({ notifications: [{ id }] });
    return true;
  },
};

function goPage(name) {
  state.pages.push(name);
  if (name === "keys") fillBrainLog();
  showPage(name);
}

/* Which brains were asked lately, how long each took and what happened: so a slow answer can be explained. */
function brainName(model) {
  const names = { "gemini-4-hydrogen": "Gemini 4", "gemini-3.8-flash": "Gemini 3.8 Flash", "gemini-3.5-flash-lite": "Gemini Flash-Lite",
    "qwen/qwen3.8-27b": "Qwen 3.8", "openai/gpt-oss-120b": "GPT-OSS 120B", "openai/gpt-oss-20b": "GPT-OSS 20B", "stark/coder": "Kimi (Stark)" };
  return names[model] || model;
}
function fillBrainLog() {
  const list = $("#brain-log");
  list.innerHTML = "";
  const rows = Brain.recent().slice(-15).reverse();
  if (!rows.length) { const li = document.createElement("li"); li.className = "muted"; li.textContent = t("brainLogEmpty"); list.appendChild(li); return; }
  for (const r of rows) {
    const li = document.createElement("li");
    const time = new Date(r.at).toLocaleTimeString(settings.uiLang === "en" ? "en-GB" : "ar-IQ", { hour: "2-digit", minute: "2-digit" });
    li.innerHTML = "<b></b><span></span><small></small>";
    li.querySelector("b").textContent = brainName(r.model);
    li.querySelector("span").textContent = t("brainResult_" + r.result) + " · " + (r.ms / 1000).toFixed(1) + "s";
    li.querySelector("small").textContent = time;
    li.className = r.result === "ok" ? "ok" : "bad";
    list.appendChild(li);
  }
}

/* ---------- running what Stark builds ---------- */
let runnerShown = null;   // {kind, code}
function openRunner(kind, code) {
  runnerShown = { kind, code };
  $("#runner-again").hidden = false;
  $("#runner-share").hidden = true;
  const frame = $("#runner-frame");
  frame.setAttribute("sandbox", Runner.SANDBOX);
  frame.classList.toggle("dark", kind !== "page");
  $("#runner-title").textContent = kind === "page" ? t("runPage") : kind === "python" ? "Python" : "JavaScript";
  frame.srcdoc = Runner.srcdoc(kind, code, { loading: t("pyLoading") });
  $("#runner").hidden = false;
}
/* ---------- PDF files ---------- */
const pdfMade = new Map();   // the same document is made once per run
async function pdfOf(d) {
  const key = [d.title, d.accent, d.paper, d.text, d.markdown].join("\n");
  if (pdfMade.has(key)) return pdfMade.get(key);
  toast(t("pdfMaking"));
  try {
    const r = await Pdf.make({ title: d.title, markdown: d.markdown, accent: d.accent, paper: d.paper, text: d.text,
      render: (el, md) => renderMarkdown(el, md, { plain: true }) });
    pdfMade.set(key, r);
    return r;
  } catch (e) {
    toast(t("pdfFailed") + ((e && e.message) || e));
    return null;
  }
}

/* Word, Excel and PowerPoint files: made when first opened, then shared to the app that opens them. */
const officeMade = new Map();
async function officeOf(d) {
  const key = JSON.stringify(d);
  if (officeMade.has(key)) return officeMade.get(key);
  toast(t("fileMaking"));
  try {
    const r = await Office.make(d);
    officeMade.set(key, r);
    return r;
  } catch (e) {
    toast(t("pdfFailed") + ((e && e.message) || e));
    return null;
  }
}

async function showPdf(d) {
  const r = await pdfOf(d);
  if (!r) return;
  runnerShown = { kind: "pdf", pdf: r };
  const frame = $("#runner-frame");
  frame.setAttribute("sandbox", Runner.SANDBOX);
  frame.classList.add("dark");
  $("#runner-title").textContent = r.name;
  $("#runner-again").hidden = true;
  $("#runner-share").hidden = false;
  frame.srcdoc = '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<body style="margin:0;background:#2b3640"><div style="display:grid;gap:12px;padding:12px">' +
    r.pages.map((u) => `<img src="${u}" alt="" style="width:100%;display:block;border-radius:2px;box-shadow:0 2px 10px rgba(0,0,0,.45)">`).join("") +
    "</div></body>";
  $("#runner").hidden = false;
}

function blobBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(",")[1]);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** Opens the phone's share sheet (save to Files, Drive, WhatsApp...); in a browser it downloads the file. */
/** Save a drawn picture: the share sheet on the phone (Save Image, Files…), a download in a browser. */
function savePicture(b64) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-` +
    `${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`;
  return sharePdf({ blob: new Blob([bytes], { type: "image/jpeg" }), name: `Stark-${stamp}.jpg` });
}
/** Start a message asking Stark to change the latest picture; the person writes what to change. */
function askToChange() {
  els.input.value = t("picEditStart");
  els.input.dispatchEvent(new Event("input"));
  els.input.focus();
  try { els.input.setSelectionRange(els.input.value.length, els.input.value.length); } catch (_) {}
}
/** The latest PDF in this chat (for changing only its colours). */
function latestPdf() {
  const msgs = (state.chat && state.chat.messages) || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const list = (msgs[i].docs || []).filter((d) => !d.kind || d.kind === "pdf");
    if (list.length) return list[list.length - 1];
  }
  return null;
}
/** The latest picture in this chat (drawn by Stark or sent by the person), small enough to send for a change. */
async function latestPicture() {
  let b64 = state.madeNow && state.madeNow.length ? state.madeNow[state.madeNow.length - 1] : null;
  const msgs = (state.chat && state.chat.messages) || [];
  for (let i = msgs.length - 1; !b64 && i >= 0; i--) {
    const list = msgs[i].pictures || msgs[i].images;
    if (list && list.length) b64 = list[list.length - 1];
  }
  return b64 ? smaller(b64, 512) : null;
}

async function sharePdf(r) {
  const fsp = plugin("Filesystem"), share = plugin("Share");
  if (!native || !fsp) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(r.blob);
    a.download = r.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    return;
  }
  try {
    const data = await blobBase64(r.blob);
    if (share) {
      const path = "pdf/" + r.name;
      await fsp.writeFile({ path, data, directory: "CACHE", recursive: true });
      const { uri } = await fsp.getUri({ path, directory: "CACHE" });
      try { await share.share({ title: r.name, files: [uri], dialogTitle: t("pdfShare") }); }
      catch (e) { if (!/cancel/i.test(String((e && e.message) || e))) throw e; }
      return;
    }
    // an older install without the share sheet: keep the file in Documents
    await fsp.writeFile({ path: "Stark/" + r.name, data, directory: "DOCUMENTS", recursive: true });
    toast(t("pdfSaved", { where: "Documents/Stark" }));
  } catch (e) {
    toast(t("pdfFailed") + ((e && e.message) || e));
  }
}

function closeRunner() {
  $("#runner").hidden = true;
  $("#runner-frame").srcdoc = "";   // stop whatever was running
  runnerShown = null;
}

function back() {
  if (!$("#runner").hidden) { closeRunner(); return true; }
  if (!els.sheet.hidden) { closeSheet(); return true; }
  if (scanning) { stopScan(); return true; }
  if (state.voiceMode) { stopVoiceMode(); return true; }
  if (premiumOpen()) { closePremium(); return true; }
  if (Over.back()) return true;
  if (exploreOpen()) { closeExplore(); return true; }
  if (!els.settings.hidden) {
    state.pages.pop();
    if (state.pages.length) showPage(state.pages[state.pages.length - 1]);
    else { els.settings.hidden = true; applySettings(); }
    return true;
  }
  if (els.app.classList.contains("side-open")) { closeSide(); return true; }
  return false;
}

/* ---------- Explore: the second tab at the bottom, next to the chat ---------- */
let exploreTopic = 0;
let exploreLang = null;          // the language Explore was drawn in (drawn again when it changes)
const newsCache = {};            // topic -> { at, items }: switching tabs does not fetch the news again
const NEWS_FRESH = 10 * 60e3;
let tabTimer = 0;

/** Switches between the chat and Explore, with a soft fade; the chat keeps its place underneath. */
function showTab(name) {
  const ex = $("#explore");
  const bar = $("#tabbar");
  const toExplore = name === "explore";
  bar.dataset.on = toExplore ? "explore" : "chat";
  bar.querySelectorAll(".tab").forEach((b) => {
    const on = b.dataset.tab === bar.dataset.on;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  clearTimeout(tabTimer);
  if (toExplore) {
    if (exploreLang !== I18n.lang) renderExplore();
    else refreshNewsIfOld();
    ex.hidden = false;
    requestAnimationFrame(() => ex.classList.add("on"));
  } else {
    ex.classList.remove("on");
    tabTimer = setTimeout(() => { if (!ex.classList.contains("on")) ex.hidden = true; }, 230);
  }
}
const exploreOpen = () => $("#explore").classList.contains("on");
function openExplore() { closeSide(); showTab("explore"); }
function closeExplore() { showTab("chat"); }

/** An idea from Explore: a new chat that sends it, or waits for the rest (or a file) first. */
function useIdea(it) {
  tap();
  if (it.how === "skills") { SkillsPage.open(); return; }
  if (it.how === "tasks") { TasksPage.open(); return; }
  closeExplore();
  newChat();
  if (it.how === "deep") { setDeep(true); els.input.focus(); return; }
  if (it.how === "send") { send(it.text); return; }
  els.input.value = it.text;
  els.input.dispatchEvent(new Event("input"));
  if (it.how === "file") $("#file-doc").click();
  else { els.input.focus(); try { els.input.setSelectionRange(it.text.length, it.text.length); } catch (_) {} }
}
function exEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
/** "2h ago" from a feed's date. */
function agoText(when) {
  const t0 = Date.parse(when || "");
  if (!t0) return "";
  const m = Math.max(1, Math.round((Date.now() - t0) / 60e3));
  if (m < 60) return t("exMin", { n: m });
  const h = Math.round(m / 60);
  return h < 24 ? t("exHour", { n: h }) : t("exDay", { n: Math.round(h / 24) });
}
/** A story's picture, or a soft coloured panel with the source's first letter when there is none (or it fails). */
function newsPicture(n, cls) {
  const box = exEl("div", cls);
  const fallback = () => {
    box.innerHTML = "";
    box.classList.add("no-pic");
    box.appendChild(exEl("span", "", (n.source || "📰").trim().charAt(0) || "📰"));
  };
  if (n.image) {
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.onerror = fallback;
    img.src = n.image;
    box.appendChild(img);
  } else fallback();
  return box;
}
function newsMeta(n) {
  const meta = exEl("small", "ex-meta");
  meta.textContent = [n.source, agoText(n.time)].filter(Boolean).join(" · ");
  return meta;
}
function askButton(n, lang, cls = "ex-ask") {
  const ask = exEl("button", cls, t("exExplain"));
  ask.type = "button";
  ask.addEventListener("click", (e) => { e.stopPropagation(); useIdea({ text: Explore.explainNews(n, lang), how: "send" }); });
  return ask;
}

function renderExplore() {
  exploreLang = I18n.lang;
  const box = $("#explore-body");
  const lang = I18n.lang;
  const { quick, groups, topics } = Explore.ideas(lang);
  box.innerHTML = "";
  try {
    $("#explore-date").textContent = new Date().toLocaleDateString(lang === "en" ? "en-GB" : "ar-IQ", { weekday: "long", day: "numeric", month: "long" });
  } catch (_) {}

  // the day's news, with pictures: chips for the topic, a big top story, then a row of cards
  const news = exEl("section", "ex-news");
  const tabs = exEl("div", "ex-tabs");
  topics.forEach((tp, i) => {
    const b = exEl("button", "ex-tab" + (i === exploreTopic ? " on" : ""), tp.label);
    b.type = "button";
    b.addEventListener("click", () => {
      tap();
      exploreTopic = i;
      tabs.querySelectorAll(".ex-tab").forEach((x, j) => x.classList.toggle("on", j === i));
      loadNews();
    });
    tabs.appendChild(b);
  });
  const list = exEl("div", "ex-list");
  news.append(tabs, list);
  box.appendChild(news);

  // things to try: four bright tiles
  box.appendChild(exEl("h3", "ex-h", t("exTry")));
  const row = exEl("div", "ex-quick");
  quick.forEach((q, i) => {
    const b = exEl("button", "ex-q hue-" + i);
    b.type = "button";
    b.append(exEl("span", "ex-emoji", q.icon), exEl("span", "ex-q-label", q.label));
    b.addEventListener("click", () => useIdea(q));
    row.appendChild(b);
  });
  box.appendChild(row);

  // ideas, each kind in its own sideways row of cards
  box.appendChild(exEl("h3", "ex-h", t("exIdeas")));
  groups.forEach((g, gi) => {
    const sec = exEl("section", "ex-group hue-" + (gi % 6));
    sec.appendChild(exEl("h4", "", `${g.icon}  ${g.title}`));
    const strip = exEl("div", "ex-strip");
    for (const it of g.items) {
      const b = exEl("button", "ex-idea");
      b.type = "button";
      b.append(exEl("span", "", it.how === "fill" ? it.text.trim().replace(/[:：]$/, "") + "…" : it.text.trim()),
        exEl("small", "", t(it.how === "send" ? "exSend" : it.how === "file" ? "exFile" : "exFill")));
      b.addEventListener("click", () => useIdea(it));
      strip.appendChild(b);
    }
    sec.appendChild(strip);
    box.appendChild(sec);
  });

  function draw(items) {
    list.innerHTML = "";
    if (!items || !items.length) { list.appendChild(exEl("p", "muted ex-empty", t(items ? "exNoNews" : "exNewsFailed"))); return; }
    const [top, ...rest] = items;
    // the top story: big picture, the headline over it
    const hero = exEl("article", "ex-hero ex-item");
    hero.appendChild(newsPicture(top, "ex-hero-pic"));
    const cap = exEl("div", "ex-hero-text");
    cap.append(exEl("span", "ex-kicker", t("exTop")), exEl("h3", "ex-headline", top.title), newsMeta(top));
    if (top.summary) cap.appendChild(exEl("p", "ex-summary", top.summary));
    cap.appendChild(askButton(top, lang, "ex-ask ex-ask-hero"));
    hero.appendChild(cap);
    hero.addEventListener("click", () => openOutside(top.link));
    list.appendChild(hero);
    // the rest: a row of cards to swipe through
    if (rest.length) {
      const strip = exEl("div", "ex-cards");
      for (const n of rest) {
        const card = exEl("article", "ex-card ex-item");
        card.appendChild(newsPicture(n, "ex-card-pic"));
        const body = exEl("div", "ex-card-text");
        body.append(exEl("h4", "ex-headline", n.title), newsMeta(n), askButton(n, lang));
        card.appendChild(body);
        card.addEventListener("click", () => openOutside(n.link));
        strip.appendChild(card);
      }
      list.appendChild(strip);
    }
  }
  function skeleton() {
    list.innerHTML = "";
    const hero = exEl("div", "ex-hero ex-ghost");
    hero.appendChild(exEl("div", "ex-hero-pic"));
    list.appendChild(hero);
    list.appendChild(exEl("p", "muted ex-loading", t("exLoading")));
  }
  async function loadNews(force) {
    const i = exploreTopic;
    const tp = topics[i];
    const cached = newsCache[lang + i];
    if (cached && !force && Date.now() - cached.at < NEWS_FRESH) { draw(cached.items); return; }
    skeleton();
    let items = [];
    try {
      if (tp.country) {
        const p = await Today.place();
        items = p ? await Today.visual(Today.countryName(p.country, lang), 8) : [];
      } else items = await Today.visual(tp.query, 8);
    } catch (_) { items = null; }
    if (exploreTopic !== i || exploreLang !== lang) return;
    if (items && items.length) newsCache[lang + i] = { at: Date.now(), items };
    draw(items);
  }
  refreshNewsIfOld = () => {
    const c = newsCache[lang + exploreTopic];
    if (!c || Date.now() - c.at >= NEWS_FRESH) loadNews(true);
  };
  loadNews();
}
let refreshNewsIfOld = () => {};

function fillSelect(select, values, current) {
  select.innerHTML = "";
  values.forEach((v) => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v === "stark" ? "Stark" : v[0].toUpperCase() + v.slice(1);
    o.selected = v === current;
    select.appendChild(o);
  });
}

function renderModels() {
  const list = $("#model-list");
  list.innerHTML = "";
  const installed = Local.installedId();
  Local.MODELS.forEach((m) => {
    const inUse = installed === m.id, onPhone = Local.has(m.id);
    const b = document.createElement("button");
    b.className = "choice" + (inUse ? " on" : "");
    b.innerHTML = `${icon(onPhone ? "check" : "download")}<span><b></b><small></small><small class="size"></small></span><svg class="tick"><use href="#i-check"/></svg>`;
    b.querySelector("b").textContent = `${m.title} · ${m.detail}`;
    b.querySelectorAll("small")[0].textContent = m.note;
    b.querySelectorAll("small")[1].textContent = inUse ? t("localInUse") : onPhone ? t("localSwitch") : t("localSize", { size: sizeText(m.sizeMB) });
    b.addEventListener("click", () => pickModel(m));
    list.appendChild(b);
  });
  $("#local-remove").hidden = !installed;
  if (installed) $("#local-remove").textContent = t("localRemoveOne", { title: Local.model(installed).title });
  const st = installed && Local.stats();
  const info = $("#local-info");
  info.hidden = !st;
  if (st) {
    const where = st.engine === "web" ? t("engineWeb") : /metal|gpu|vulkan|opencl/i.test(st.backend) ? t("engineGpu") : t("engineCpu");
    info.textContent = t("localOn", { engine: where }) + (st.speed ? " · " + t("localSpeed", { n: st.speed }) : "");
  }
}

/** A brain already on the phone is switched to at once; only a new one is downloaded. */
async function pickModel(m) {
  if (Local.isDownloading() || Local.installedId() === m.id) return;
  if (Local.has(m.id) && await Local.use(m.id)) {
    tap();
    toast(t("localSwitched", { title: m.title }));
    renderModels();
    fillPages();
    warmLocal();
    return;
  }
  downloadModel(m);
}

async function downloadModel(m) {
  if (Local.isDownloading() || Local.installedId() === m.id) return;
  if (!state.online) { toast(t("downloadNeedsNet")); return; }
  if (!confirm(t("confirmDownload", { title: m.title, detail: m.detail, size: sizeText(m.sizeMB) }))) return;
  const box = $("#local-status");
  box.hidden = false;
  $("#local-text").textContent = t("downloading");
  try {
    await Local.download(m.id, (p) => {
      $("#local-bar").style.width = Math.round(p * 100) + "%";
      $("#local-text").textContent = t("downloadingP", { p: Math.round(p * 100) });
    });
    $("#local-text").textContent = t("downloadDone");
    toast(t("localReadyShort"));
  } catch (e) {
    $("#local-text").textContent = t("downloadFailed") + (e.message || e);
  }
  renderModels();
  fillPages();
}

function fillPages() {
  $("#me-name").textContent = settings.userName || t("you");
  $("#me-avatar").textContent = initial(settings.userName);
  $("#me-sub").textContent = settings.name || "Stark";
  const modes = { auto: t("modeAuto"), online: t("modeOnline"), local: t("modeLocal"), laptop: t("modeLaptop") };
  $("#mode-laptop").hidden = !settings.remote;
  $("#row-brain").textContent = modes[settings.mode];
  $("#row-keys").textContent = ownKey() ? t("keysOwn") : hasKey() ? t("keysServer") : t("keysNone");
  $("#row-local").textContent = Local.ready() ? Local.model(Local.installedId()).title : t("notDownloaded");
  $("#row-voice").textContent = settings.voiceAr ? settings.voiceAr[0].toUpperCase() + settings.voiceAr.slice(1) : "";
  document.querySelectorAll("#mode-list .choice").forEach((c) => c.classList.toggle("on", c.dataset.mode === settings.mode));
  document.querySelectorAll("#lang-list .choice").forEach((c) => c.classList.toggle("on", c.dataset.lang === settings.uiLang));
  $("#row-sub").textContent = planRowText();
  $("#row-google").textContent = Google.linked() ? (Google.email() || t("googleLinked")) : t("googleNotLinked");
  $("#row-today").textContent = settings.city || (settings.gps ? t("todayGpsShort") : t("todayAuto"));
  $("#row-lang").textContent = settings.uiLang === "auto" ? t("langAuto") : settings.uiLang === "en" ? "English" : "العربية";
  const g = $("#groq-key"), m = $("#gemini-key");
  g.value = ""; m.value = "";
  g.placeholder = settings.groqKey ? t("keySavedPh") : t("groqPh");
  m.placeholder = settings.geminiKey ? t("keySavedPh") : t("geminiPh");
  $("#user-name").value = settings.userName || "";
  $("#bot-name").value = settings.name || "Stark";
  $("#personality").value = settings.personality || "";
  fillPeek();
  fillMemory();
  fillSelect($("#voice-ar"), VOICES.ar, settings.voiceAr);
  fillSelect($("#voice-en"), VOICES.en, settings.voiceEn);
  $("#data-count").textContent = t("dataCount", { n: chats.length });
  $("#about-version").textContent = t("version", { v: runningVersion() }) + (native ? "" : t("browserSuffix"));
  renderModels();
}

/* The characters that can peek over the typing box: tap one and it is chosen at once. */
function fillPeek() {
  const box = $("#peek-pick");
  const one = (k) => `<button type="button" role="radio" data-peek="${k}" aria-checked="${k === settings.peek}"` +
    ` class="${k === settings.peek ? "on" : ""}">${Peek.picture(k) || `<span class="none">${icon("close")}</span>`}<span>${t("peek_" + k)}</span></button>`;
  box.innerHTML = `<h5>${t("peekPeople")}</h5>` + Peek.PEOPLE.map(one).join("") + `<h5>${t("peekPets")}</h5>` + Peek.PETS.concat("off").map(one).join("");
}

function applySettings() {
  Peek.choose(settings.peek);
  document.body.classList.toggle("chat-has-peek", settings.peek !== "off");
  const name = settings.name || "Stark";
  els.title.textContent = name;
  $("#side-name").textContent = name;
  document.title = name;
  els.input.placeholder = t("typeMessage");
  $("#profile-name").textContent = settings.userName || t("you");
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
    listen(net, "networkStatusChange", (s) => set(s.connected));
  }
  addEventListener("online", () => set(true));
  addEventListener("offline", () => set(false));
}

/* ---------- updates ---------- */
let appVersion = VERSION;
const platformName = () => (window.Capacitor && Capacitor.getPlatform ? Capacitor.getPlatform() : "web");

/* iPhone: iOS 27's keyboard floats over the page instead of making it smaller, so the app makes itself fit the space
   above the keyboard. The height comes from the Keyboard plugin, or from the visible part of the page. */
function coveredBelow(layoutHeight, visibleHeight, visibleTop) {
  return Math.max(0, Math.round(layoutHeight - visibleHeight - visibleTop));
}
function keyboardInset(px) {
  const h = Math.max(0, Math.round(px || 0));
  const wasAtBottom = nearBottom();
  document.documentElement.style.setProperty("--kb", h + "px");
  document.body.classList.toggle("kb-open", h > 0);
  if (h > 0) window.scrollTo(0, 0);   // the page itself never moves; only the chat inside it scrolls
  if (wasAtBottom) setTimeout(() => scrollDown(true), 260);   // after the resize settles
}
/** Listens to a native plugin's event. Plugins answer with a promise or a plain handle, so never chain on the answer. */
function listen(p, event, fn) {
  try {
    const r = p.addListener(event, fn);
    if (r && typeof r.catch === "function") r.catch(() => {});
  } catch (_) { /* a missing event must never stop the app */ }
}
function watchKeyboard() {
  if (platformName() === "android") return watchAndroidKeyboard();
  if (platformName() !== "ios") return;
  const kb = plugin("Keyboard");
  let told = false;   // the plugin gave a height, so the visible-area fallback stays quiet
  if (kb) {
    listen(kb, "keyboardWillShow", (i) => { told = true; keyboardInset(i && i.keyboardHeight); });
    listen(kb, "keyboardWillHide", () => { told = false; keyboardInset(0); });
  }
  const vv = window.visualViewport;
  if (vv) vv.addEventListener("resize", () => { if (!told) keyboardInset(coveredBelow(window.innerHeight, vv.height, vv.offsetTop)); });
}

/* Android makes the page smaller by itself when the keyboard comes. The app only notices it as it starts (so the
   tabs step aside at once and the typing box sits right on the keyboard) and keeps the chat at its end. */
function watchAndroidKeyboard() {
  const open = (on) => {
    if (document.body.classList.contains("kb-open") === on) return;
    const wasAtBottom = nearBottom();
    document.body.classList.toggle("kb-open", on);
    if (on && wasAtBottom) setTimeout(() => scrollDown(true), 120);
  };
  const kb = plugin("Keyboard");
  let told = false;
  if (kb) {
    listen(kb, "keyboardWillShow", () => { told = true; open(true); });
    listen(kb, "keyboardDidShow", () => { told = true; open(true); });
    listen(kb, "keyboardWillHide", () => open(false));
    listen(kb, "keyboardDidHide", () => open(false));
  }
  // without the plugin: the page shrinking by more than a keyboard's height while typing means it is up
  let tall = window.innerHeight;
  window.addEventListener("resize", () => {
    if (told) return;
    tall = Math.max(tall, window.innerHeight);
    open(tall - window.innerHeight > 150 && document.activeElement === els.input);
  });
}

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
    toast(t("updated", { v: st.active.version }));
  }
  if (st.active && !Update.sameBundle(info.path, st.active.path)) st.active = null;
  saveWebState(st);
  await cleanOldBundles(st, info.path).catch(() => {});
}

/** Nothing is going on, so the app can switch to the new copy without disturbing anyone. */
const idle = () => !state.busy && !state.working && !Over.now() && !state.voiceMode && !els.input.value.trim() && document.visibilityState === "visible";

/** Removes old downloaded copies, but keeps the newest unused one as the spare the next update is built from
    (only the files that changed are then written, so an update takes a moment instead of seconds). */
async function cleanOldBundles(st, runningPath) {
  const fsp = plugin("Filesystem");
  if (!fsp) return;
  let entries = [];
  try { entries = (await fsp.readdir({ path: Update.SNAPSHOTS, directory: "LIBRARY" })).files || []; } catch (_) { return; }
  const inUse = [st.active && st.active.path, st.pending && st.pending.path, runningPath].filter(Boolean).map(Update.bundleName);
  const others = entries.map((e) => (typeof e === "string" ? e : e.name))
    .filter((n) => n && n.startsWith("web-") && !inUse.includes(n))
    .sort((a, b) => (Update.newer(a.slice(4), b.slice(4)) ? -1 : Update.newer(b.slice(4), a.slice(4)) ? 1 : 0));
  const spare = others[0] || null;
  for (const name of others.slice(1)) {
    await fsp.rmdir({ path: `${Update.SNAPSHOTS}/${name}`, directory: "LIBRARY", recursive: true }).catch(() => {});
  }
  saveWebState(Object.assign(webState(), { spare }));
}

function runningVersion() {
  const st = webState();
  return st.active && Update.newer(st.active.version, appVersion) ? st.active.version : appVersion;
}

/** Bytes as base64 for the file plugin, done by the browser itself (much faster than in script for big files). */
function toBase64(bytes) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const u = String(r.result); resolve(u.slice(u.indexOf(",") + 1)); };
    r.onerror = () => reject(r.error || new Error("could not read the file"));
    r.readAsDataURL(new Blob([bytes]));
  });
}

function libraryFs() {
  const fsp = plugin("Filesystem");
  return {
    remove: (dir) => fsp.rmdir({ path: dir, directory: "LIBRARY", recursive: true }).catch(() => {}),
    read: async (p) => (await fsp.readFile({ path: p, directory: "LIBRARY", encoding: "utf8" })).data,
    write: async (p, bytes) => fsp.writeFile({ path: p, data: await toBase64(bytes), directory: "LIBRARY", recursive: true }),
    uri: async (p) => (await fsp.getUri({ path: p, directory: "LIBRARY" })).uri,
    rename: (from, to) => fsp.rename({ from, to, directory: "LIBRARY", toDirectory: "LIBRARY" }),
    removeFile: (p) => fsp.deleteFile({ path: p, directory: "LIBRARY" }),
  };
}

/** Downloads only what changed and gets it ready for the next start. Returns true when it did.
    how.onStart runs once it is sure to be a web update and the work begins; how.onProgress(done, total) after each file. */
async function webUpdate(found, how = {}) {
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
  // the spare copy (an older download nobody uses now) becomes the new one, so only changed files are written
  let running = "";
  try { running = Update.bundleName((await sw.info()).path); } catch (_) {}
  const inUse = [st.active && st.active.path, st.pending && st.pending.path].filter(Boolean).map(Update.bundleName).concat(running);
  const spare = st.spare && !inUse.includes(st.spare) ? `${Update.SNAPSHOTS}/${st.spare}` : null;
  webUpdating = true;
  try {
    if (how.onStart) how.onStart();
    const path = await Update.prepareWeb({ version: found.version, current, next, fs: libraryFs(), origin: location.origin,
      spare, onProgress: how.onProgress });
    if (spare) saveWebState(Object.assign(webState(), { spare: null }));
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
  toast(t("updateDownloading"));
  try {
    const r = await fsp.downloadFile({ url: found.url, path: "updates/Stark.apk", directory: "CACHE", recursive: true });
    const res = await sw.installApk({ path: r.path });
    if (res && res.needsPermission) toast(t("allowInstall"));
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
  if (found) note.textContent = ready ? t("updateReady", { v: found.version }) : t("updateAvailable", { v: found.version });
  $("#check-update").textContent = ready ? t("updateNow") : found ? t("downloadNew") : t("checkUpdate");
}

/* Right after Stark opens, a new version is put in place behind a short "updating" screen with a progress bar,
   so the owner goes straight into the new one instead of working in the old one for a few seconds. */
let launchedAt = Date.now();
const LAUNCH_WINDOW = 15e3;
const launching = () => Date.now() - launchedAt < LAUNCH_WINDOW;
function updateCover(version) {
  let el = $("#update-cover");
  if (!el) {
    el = document.createElement("div");
    el.id = "update-cover";
    el.setAttribute("role", "status");
    el.innerHTML = '<div class="uc-box"><svg class="welcome-mark" aria-hidden="true"><use href="#s-logo"/></svg>' +
      '<p class="uc-title"></p><div class="uc-bar"><i></i></div><p class="uc-sub"></p></div>';
    document.body.appendChild(el);
  }
  el.querySelector(".uc-title").textContent = t("updatingTo", { v: version });
  el.querySelector(".uc-sub").textContent = t("updatingWait");
  el.querySelector(".uc-bar i").style.width = "4%";
  el.hidden = false;
  const giveUp = setTimeout(() => { el.hidden = true; }, 30e3);   // a slow line never keeps the owner out
  return {
    progress(done, total) { el.querySelector(".uc-bar i").style.width = Math.max(4, Math.round(100 * done / Math.max(1, total))) + "%"; },
    hide() { clearTimeout(giveUp); el.hidden = true; },
  };
}

async function checkUpdate(byHand) {
  if (platformName() === "web") { if (byHand) toast(t("updatesPhoneOnly")); return; }
  await readVersion();
  const st = webState();
  if (byHand && st.pending) { await restartIntoUpdate(); return; }
  const found = await Update.check({ current: runningVersion(), platform: platformName(), force: byHand });
  showUpdateNote(found);
  if (!found) { if (byHand) toast(t("upToDate", { v: runningVersion() })); return; }
  let cover = null;
  const how = !byHand && launching() && idle() && !(st.pending && st.pending.version === found.version)
    ? { onStart: () => { cover = updateCover(found.version); }, onProgress: (d, n) => { if (cover) cover.progress(d, n); } }
    : {};
  if (await webUpdate(found, how)) {
    showUpdateNote(found);
    // switch straight away when nothing is going on; otherwise it happens the next time Stark comes back on screen
    if (byHand || idle()) await restartIntoUpdate();
    if (cover) cover.hide();
    return;
  }
  if (cover) cover.hide();
  if (!byHand && !Update.shouldPrompt(found.version)) return;
  openSheet(t("newVersionTitle", { v: found.version }), [
    { icon: "download", label: platformName() === "ios" ? t("installAltStore") : t("installApk"), run: () => fullUpdate(found) },
    { icon: "close", label: t("later"), run: () => Update.later(found.version) },
  ]);
}

/** Gets the offline brain ready in the background when it is about to be needed, so the first answer starts at once. */
function warmLocal() {
  if (!Local.ready() || !Local.native) return;
  if (!(settings.mode === "local" || (settings.mode === "auto" && !state.online))) return;
  setTimeout(() => {
    Local.ensureLoaded()
      .then(() => Local.prime(Brain.systemPrompt(settings, new Date(), { local: true })))
      .catch(() => {});
  }, 900);
}

/* ---------- wiring ---------- */
function wire() {
  try { Peek.setup({ box: els.input.closest(".box"), input: els.input, kind: settings.peek, onTap: tap }); } catch (_) { /* only for fun */ }
  $("#runner-close").addEventListener("click", () => { tap(); closeRunner(); });
  $("#runner-again").addEventListener("click", () => { tap(); if (runnerShown && runnerShown.code != null) openRunner(runnerShown.kind, runnerShown.code); });
  $("#runner-share").addEventListener("click", () => { tap(); if (runnerShown && runnerShown.pdf) sharePdf(runnerShown.pdf); });
  try { watchKeyboard(); } catch (_) { /* the keyboard is a nicety; the buttons below must always be wired */ }
  $("#check-update").addEventListener("click", () => { tap(); checkUpdate(true).catch(() => toast(t("updateCheckFailed"))); });
  $("#open-side").addEventListener("click", () => { tap(); openSide(); });
  els.scrim.addEventListener("click", closeSide);
  $("#side-new").addEventListener("click", () => { newChat(); closeSide(); els.input.focus(); });
  $("#open-explore").addEventListener("click", () => { tap(); openExplore(); });
  $("#open-skills").addEventListener("click", () => { tap(); SkillsPage.open(); });
  $("#open-tasks").addEventListener("click", () => { tap(); TasksPage.open(); });
  $("#over-back").addEventListener("click", () => { tap(); back(); });
  document.querySelectorAll("#tabbar .tab").forEach((b) => b.addEventListener("click", () => {
    if ($("#tabbar").dataset.on === b.dataset.tab) return;
    tap();
    showTab(b.dataset.tab);
  }));
  $("#new-chat").addEventListener("click", () => { tap(); newChat(); });
  els.search.addEventListener("input", renderSide);
  $("#open-settings").addEventListener("click", () => openSettings());
  $("#brain-btn").addEventListener("click", brainSheet);
  els.sheetScrim.addEventListener("click", closeSheet);
  $("#page-back").addEventListener("click", back);
  els.pages.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => goPage(b.dataset.go)));
  document.querySelectorAll("#lang-list .choice").forEach((c) => c.addEventListener("click", () => {
    tap();
    saveSettings({ uiLang: c.dataset.lang });
    fillPages();
  }));
  document.querySelectorAll("#mode-list .choice").forEach((c) => c.addEventListener("click", () => {
    if (c.dataset.mode === "local" && !Local.ready()) { goPage("local"); toast(t("downloadLocalFirst")); return; }
    saveSettings({ mode: c.dataset.mode });
    fillPages();
  }));
  $("#keys-scan").addEventListener("click", startScan);
  $("#setup-scan").addEventListener("click", startScan);
  $("#setup-manual").addEventListener("click", () => openSettings("keys"));
  $("#sub-contact").addEventListener("click", (e) => {
    e.preventDefault();
    const link = e.currentTarget.dataset.href;
    if (link) window.open(link, "_blank");
  });
  $("#sub-redeem").addEventListener("click", () => redeemCode($("#sub-code"), $("#sub-redeem")));
  $("#pm-redeem").addEventListener("click", () => redeemCode($("#pm-code"), $("#pm-redeem")));
  $("#premium-open").addEventListener("click", () => { tap(); openPremium(); });
  $("#premium-close").addEventListener("click", () => { tap(); closePremium(); });
  $("#premium").addEventListener("click", (e) => { if (e.target.id === "premium") closePremium(); });
  $("#pm-contact").addEventListener("click", (e) => {
    e.preventDefault();
    const link = e.currentTarget.dataset.href;
    if (link) window.open(link, "_blank");
  });
  $("#owner-open").addEventListener("click", () => { tap(); goPage("owner"); });
  $("#google-link").addEventListener("click", () => { tap(); linkGoogle(); });
  $("#google-unlink").addEventListener("click", async () => {
    if (!confirm(t("confirmUnlink"))) return;
    await Google.unlink();
    renderGoogle();
    fillPages();
    refreshToday(true);
  });
  $("#today-save").addEventListener("click", () => {
    tap();
    saveSettings({ city: $("#today-city").value.trim() });
    toast(t("saved"));
    renderTodayPage();
    refreshToday(true);
  });
  $("#today-gps").addEventListener("click", async () => {
    tap();
    if (settings.gps) { saveSettings({ gps: false }); renderTodayPage(); refreshToday(true); return; }
    try {
      await gpsPosition();
      saveSettings({ gps: true });
      renderTodayPage();
      refreshToday(true);
    } catch (_) { toast(t("gpsDenied")); }
  });
  $("#owner-new").addEventListener("click", () => {
    tap();
    saveSettings({ ownerKey: newOwnerKey() });
    renderOwner();
  });
  $("#owner-save").addEventListener("click", () => {
    const key = $("#owner-key").value.trim();
    if (key.length < 16) { toast(t("noKeyTyped")); return; }
    $("#owner-key").value = "";
    saveSettings({ ownerKey: key });
    renderOwner();
    toast(t("saved"));
  });
  $("#owner-copy").addEventListener("click", () => { tap(); copyText(settings.ownerKey); });
  $("#owner-make").addEventListener("click", async () => {
    const btn = $("#owner-make");
    btn.disabled = true;
    const r = await Brain.makeCodes(settings.ownerKey, 1);
    btn.disabled = false;
    if (!r.ok) { toast(r.message); return; }
    tap();
    saveSettings({ ownerCodes: r.codes.concat(settings.ownerCodes || []).slice(0, 50) });
    renderOwner();
    try { await navigator.clipboard.writeText(r.codes[0]); toast(t("ownerMadeToast")); } catch (_) { /* the list has it */ }
  });
  $("#owner-forget").addEventListener("click", () => {
    if (!confirm(t("confirmOwnerForget"))) return;
    saveSettings({ ownerKey: "" });
    renderOwner();
  });

  $("#keys-save").addEventListener("click", () => {
    const patch = {};
    if ($("#groq-key").value.trim()) patch.groqKey = $("#groq-key").value.trim();
    if ($("#gemini-key").value.trim()) patch.geminiKey = $("#gemini-key").value.trim();
    if (!Object.keys(patch).length) { toast(t("noKeyTyped")); return; }
    saveSettings(patch);
    fillPages();
    toast(t("keysSaved"));
  });
  $("#profile-save").addEventListener("click", () => {
    saveSettings({ userName: $("#user-name").value.trim(), name: $("#bot-name").value.trim() || "Stark",
      personality: $("#personality").value.trim() || Brain.DEFAULTS.personality });
    fillPages();
    toast(t("saved"));
  });
  $("#voice-ar").addEventListener("change", (e) => saveSettings({ voiceAr: e.target.value }));
  $("#voice-en").addEventListener("change", (e) => saveSettings({ voiceEn: e.target.value }));
  // hear a voice as soon as it is chosen
  const sample = (lang) => { Voice.unlock(); Voice.speak(t(lang === "ar" ? "voiceSampleAr" : "voiceSampleEn")); };
  $("#voice-ar").addEventListener("change", () => sample("ar"));
  $("#voice-en").addEventListener("change", () => sample("en"));
  $("#local-remove").addEventListener("click", async () => {
    const gone = Local.model(Local.installedId());
    if (!gone || !confirm(t("confirmRemoveLocal", { title: gone.title }))) return;
    await Local.remove();
    if (settings.mode === "local" && !Local.ready()) saveSettings({ mode: "auto" });
    $("#local-status").hidden = true;
    renderModels();
    fillPages();
    warmLocal();
    toast(t("removed"));
  });
  $("#wipe").addEventListener("click", () => {
    if (!confirm(t("confirmWipe"))) return;
    chats = [];
    saveChats();
    newChat();
    fillPages();
    toast(t("wiped"));
  });
  $("#scan-close").addEventListener("click", stopScan);
  $("#voice-end").addEventListener("click", stopVoiceMode);
  $("#attach").addEventListener("click", () => { tap(); attachSheet(); });
  $("#file-photo").addEventListener("change", (e) => addPicture(e.target));
  $("#file-camera").addEventListener("change", (e) => addPicture(e.target));
  $("#file-doc").addEventListener("change", (e) => addFile(e.target));
  els.mic.addEventListener("click", toggleDictation);
  els.send.addEventListener("click", () => {
    Voice.unlock();
    if (state.busy) { Peek.answer({ stopped: true }); if (state.abort) state.abort.abort(); return; }
    if (els.input.value.trim() || state.images.length) { tap(); send(); } else startVoiceMode();
  });
  els.input.addEventListener("input", autosize);
  els.input.addEventListener("input", () => { if (els.input.value === "/") { els.input.value = ""; autosize(); els.input.blur(); SkillsPage.pick(); } });
  $("#peek-pick").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-peek]");
    if (!b) return;
    tap();
    saveSettings({ peek: b.dataset.peek });
    fillPeek();
  });
  els.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(hover: hover)").matches) { e.preventDefault(); send(); }
  });
  // swipe from the side edge opens the list, swipe back closes it
  let sx = null, sy = 0;
  document.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (sx === null || !els.settings.hidden || Over.now()) return;
    const dx = e.changedTouches[0].clientX - sx, dy = Math.abs(e.changedTouches[0].clientY - sy);
    // the menu sits on the right in Arabic and on the left in English
    const rtl = document.documentElement.dir !== "ltr";
    const fromEdge = rtl ? sx > innerWidth - 28 : sx < 28;
    const inward = rtl ? dx < -60 : dx > 60, outward = rtl ? dx > 60 : dx < -60;
    if (!els.app.classList.contains("side-open") && fromEdge && inward && dy < 50) openSide();
    else if (els.app.classList.contains("side-open") && outward && dy < 50) closeSide();
    sx = null;
  }, { passive: true });
  const app = plugin("App");
  if (app) listen(app, "backButton", () => { if (!back()) app.minimizeApp(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") back(); });
}

function linkFromAddress() {
  const linked = Brain.decodeLink(location.hash);
  if (!linked) return;
  saveSettings(linked);
  history.replaceState(null, "", location.pathname);
  toast(t("linked"));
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
  try { document.documentElement.classList.add("plat-" + platformName()); } catch (_) {}
  // updates come first: a fault in any step below must never keep a fix from reaching the phone. The check starts as
  // soon as the app knows which copy is running (below); this timer only makes sure it happens even if that fails.
  let checked = false;
  const firstCheck = () => { if (checked) return; checked = true; checkUpdate(false).catch(() => {}); };
  setTimeout(firstCheck, 2500);
  // while Stark stays open, a new version is noticed within a quarter of an hour
  setInterval(() => { if (document.visibilityState === "visible") checkUpdate(false).catch(() => {}); }, 15 * 60e3);
  const step = (fn) => { try { fn(); } catch (e) { console.error(e); } };   // one broken part never stops the rest
  step(() => Voice.setup({ settings: () => settings, onNote: toast }));
  step(setupHelpers);
  step(wire);
  step(applySettings);
  step(watchNetwork);
  step(linkFromAddress);
  addEventListener("hashchange", linkFromAddress);
  // like Claude: every time the app opens, it starts on a new chat; earlier chats stay in the list
  step(renderChat);
  step(updateSend);
  step(nativeLook);
  step(warmLocal);
  step(renderPremium);
  step(() => { if (!ownKey()) refreshPlan().catch(() => {}); });   // the Premium pill shows the plan from the start
  step(() => {   // linked to the laptop: its line opens at once (the first message goes straight through, chats sync)
    Sync.init({
      chats: () => chats,
      replace: (list) => { chats = list; },
      save: () => saveChats(true),
      busy: (id) => !!(state.busy && state.chat && state.chat.id === id),
      changed: (id, removed) => {
        renderSide();
        if (!state.chat || state.chat.id !== id) return;
        if (removed) newChat();
        else if (!state.busy) { state.chat = chats.find((c) => c.id === id) || state.chat; renderChat(); }
      },
    }, Remote);
    if (settings.remote) Remote.start(settings.remote).catch(() => {});
    Remote.on((ev) => { if (ev.type === "status") showBrain(); });
  });
  step(() => { if (wide.matches) renderSide(); });
  wide.addEventListener("change", (e) => { if (e.matches) { closeSide(); renderSide(); } });
  clearTimeout(window.__starkBoot);
  // if a library can't be loaded from the app's own files, the same files of this release come from the CDN
  const cdnFor = () => [`https://cdn.jsdelivr.net/gh/aliqas0023/stark-app@v${runningVersion()}/www/`,
    "https://cdn.jsdelivr.net/gh/aliqas0023/stark-app@main/www/"];
  Loader.setCdn(cdnFor());
  readVersion().then(settleWebState).catch(() => {}).then(() => {
    firstCheck();
    Loader.setCdn(cdnFor());
    $("#about-version").textContent = t("version", { v: runningVersion() }) + (native ? "" : t("browserSuffix"));
  }).catch(() => {});
  // work he does by himself: what came due while he was closed, then every half minute while he is on the screen
  const due = () => doDueTasks().catch(() => {});
  setTimeout(due, 5000);
  setInterval(due, 30e3);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(due, 2500); });
  const notices = Reminders.ok() && plugin("LocalNotifications");
  if (notices) listen(notices, "localNotificationActionPerformed", (e) => {
    const id = e && e.notification && e.notification.extra && e.notification.extra.task;
    if (id) { closeSide(); doTask(id, { open: true, speak: (Tasks.get(id) || {}).speak }).catch(() => {}); }
  });
  const app = plugin("App");
  let leftAt = 0;
  if (app) {
    // Google sends the person back to the app with app.stark.assistant://google?…
    const isGoogle = (u) => Google.isLinkBack(u);
    listen(app, "appUrlOpen", (e) => { if (e && isGoogle(e.url)) googleCameBack(e.url); });
    if (app.getLaunchUrl) app.getLaunchUrl().then((r) => { if (r && isGoogle(r.url)) googleCameBack(r.url); }).catch(() => {});
    listen(app, "pause", () => {
      leftAt = Date.now();
      // look for a new version on the way out, so it is ready the next time Stark is opened
      checkUpdate(false).catch(() => {});
    });
    listen(app, "resume", () => {
      if (settings.remote) Remote.start(settings.remote).catch(() => {});
      // back after a long time away counts as opening the app again
      if (leftAt && Date.now() - leftAt > AWAY_NEW_CHAT && !state.busy && !state.voiceMode && state.chat) newChat();
      if (leftAt && Date.now() - leftAt > 60e3) launchedAt = Date.now();
      leftAt = 0;
      // an update that is already downloaded is switched to now, before anything else starts
      if (webState().pending && idle()) { restartIntoUpdate().catch(() => {}); return; }
      checkUpdate(false).catch(() => {});
    });
  }
}

const AWAY_NEW_CHAT = 30 * 60e3;   // half an hour

boot();
