"use strict";

/* The pages that open over the app: the skills and the work Stark does by himself. One page at a time, with the same
   bar on top as the settings; a page can open another (a form, a skill's words) and Back returns to it. */
const Over = (() => {
  let stack = [];
  const box = () => $("#over");
  function draw() {
    const page = stack[stack.length - 1];
    $("#over-title").textContent = page.title();
    const body = $("#over-body");
    body.replaceChildren();
    body.scrollTop = 0;
    page.draw(body);
  }
  function open(page) { closeSide(); els.toast.hidden = true; stack = [page]; box().hidden = false; draw(); }
  function push(page) { els.toast.hidden = true; stack.push(page); draw(); }
  function close() { stack = []; box().hidden = true; $("#over-body").replaceChildren(); }
  /** One step back. False when nothing was open. */
  function back() {
    if (!stack.length) return false;
    stack.pop();
    if (stack.length) draw(); else close();
    return true;
  }
  return { open, push, close, back, redraw: (name) => { if (stack.length && (!name || stack[stack.length - 1].name === name)) draw(); }, now: () => (stack.length ? stack[stack.length - 1].name : "") };
})();

function moreButton(cls, text, run) {
  const b = exEl("button", cls, text);
  b.type = "button";
  b.addEventListener("click", () => { tap(); run(b); });
  return b;
}
/** The same words for a problem everywhere: a key of i18n.js, or what the phone said. */
function problem(e) {
  if (e && e.key === "skRefused") return t("skRefused", { why: e.vars.why.map((w) => t("why_" + w)).join(I18n.lang === "ar" ? "، " : ", ") });
  return e && e.key ? t(e.key) : t("errorPrefix") + ((e && e.message) || e);
}
/** A small bin that asks "delete it?" before it does. */
function moreBin(label, run) {
  const b = moreButton("mini-btn bin", "", () => {
    if (b.classList.contains("sure")) { run(); return; }
    b.classList.add("sure");
    b.textContent = t("sureDelete");
    setTimeout(() => { if (b.isConnected) { b.classList.remove("sure"); b.innerHTML = icon("trash"); } }, 3000);
  });
  b.innerHTML = icon("trash");
  b.setAttribute("aria-label", label);
  return b;
}
/** One short answer of the online brain, outside any chat. */
async function thinkAside(rules, words) {
  if (settings.mode === "local") return "";   // "on the phone only": nothing leaves it
  let text = "";
  for await (const ev of Brain.answer({ settings, fit: (room) => [{ role: "system", content: rules }, { role: "user", content: words.slice(0, Math.max(1000, room - rules.length)) }] })) {
    if (ev.type === "text") text += ev.text;
    else if (ev.type === "reset") text = "";
    else if (ev.type === "error") return "";
  }
  return text;
}

/* ---------- skills ---------- */
const SkillsPage = (() => {
  const TABS = [["mine", "skMine"], ["add", "skAdd"], ["link", "skLink"], ["write", "skWrite"]];
  let tab = "mine", turn = 0;
  let look = { q: "", kind: "", items: [], total: 0 };

  function use(id) { Over.close(); showTab("chat"); if (!state.busy) { setSkill(id); els.input.focus(); } }
  function card(s, meta) {
    const c = exEl("article", "mo-card");
    const h = exEl("h4", "", s.title), p = exEl("p", "", s.about);
    h.dir = p.dir = "auto";
    const acts = exEl("div", "mo-acts");
    c.append(h, p);
    if (meta) c.append(exEl("small", "", meta));
    c.append(acts);
    return [c, acts];
  }
  function read(id) {
    const s = Skills.get(id);
    if (!s) return;
    Over.push({ name: "skill", title: () => s.title, draw: (body) => {
      const words = exEl("div", "body mo-words");
      words.dir = "auto";
      renderMarkdown(words, s.text);
      body.append(words, moreButton("primary wide", t("skUse"), () => use(id)));
      if (s.from) body.append(moreButton("link-btn", s.from.repo, () => openOutside(s.from.url)));
    } });
  }
  function drawMine(body) {
    const all = Skills.all(), own = all.filter((s) => !s.builtin);
    const list = (title, items) => {
      body.append(exEl("h3", "ex-h", title));
      for (const s of items) {
        const [c, acts] = card(s, s.builtin ? t("sk_" + s.kind) : s.written ? t("skByYou") : s.from ? s.from.repo : "");
        acts.append(moreButton("mini-btn", t("skUse"), () => use(s.id)), moreButton("mini-btn plain", t("skRead"), () => read(s.id)));
        if (!s.builtin) acts.append(moreBin(t("skDelete"), async () => { await Skills.remove(s.id); if (state.skill === s.id) setSkill(null); Over.redraw("skills"); }));
        body.append(c);
      }
    };
    if (own.length) list(t("skYours"), own);
    list(t("skReady"), all.filter((s) => s.builtin));
  }

  function drawAdd(body) {
    const bar = exEl("form", "mo-search"), input = exEl("input"), go = exEl("button", "primary", t("skSearch"));
    input.type = "search";
    input.dir = "auto";
    input.placeholder = t("skSearchPh");
    input.setAttribute("aria-label", t("skSearchPh"));
    input.setAttribute("enterkeyhint", "search");
    input.value = look.q;
    go.type = "submit";
    bar.append(input, go);
    const kinds = exEl("div", "ex-tabs mo-kinds"), note = exEl("p", "hint"), list = exEl("div", "mo-list");
    const more = moreButton("mini-btn mo-more", t("skMoreRows"), () => find(look.items.length));
    more.hidden = true;
    body.append(bar, kinds, note, list, more);

    function row(s) {
      const [c, acts] = card(s, [t("sk_" + s.kind), s.repo].join(" · "));
      c.dataset.name = s.name;
      const add = moreButton("mini-btn", s.added ? t("skAdded") : t("skAddIt"), async () => {
        add.disabled = true;
        add.textContent = t("skAdding");
        try {
          const got = await Skills.add(s.name);
          s.added = true;
          add.textContent = t("skAdded");
          toast(t("skNow", { name: got.title }), 6000, { label: t("skUse"), run: () => use(got.id) });
        } catch (e) { add.disabled = false; add.textContent = t("skAddIt"); toast(problem(e), 6000); }
      });
      add.disabled = s.added;
      acts.append(add, moreButton("mini-btn plain", t("skSource"), () => openOutside(s.url)));
      return c;
    }
    function inArabic(items) {
      const left = items.filter((s) => !s.arabic).map((s) => s.name);
      if (I18n.lang !== "ar" || !left.length || !hasKey()) return;
      const ask = async () => {
        const names = await Skills.inArabic(left).catch(() => ({}));
        for (const s of items) {
          const n = names[s.name], c = n && [...list.children].find((x) => x.dataset.name === s.name);
          if (!c) continue;
          Object.assign(s, { title: n.title, about: n.about || s.about, arabic: true });
          c.querySelector("h4").textContent = s.title;
          c.querySelector("p").textContent = s.about;
        }
      };
      if (ownKey()) ask();   // with his own key it costs nothing of the day's messages
      else list.append(moreButton("mini-btn mo-more", t("skTranslate"), (b) => { b.remove(); ask(); }));
    }
    async function find(start = 0) {
      const mine = ++turn;
      if (!start) list.replaceChildren(...[1, 2, 3].map(() => exEl("div", "mo-card ex-ghost")));
      more.hidden = true;
      let got;
      try { got = await Skills.find({ q: look.q, kind: look.kind, start }); } catch (e) { if (mine === turn) list.replaceChildren(exEl("p", "hint", problem(e))); return; }
      if (mine !== turn) return;
      if (!start) { list.replaceChildren(); look.items = []; }
      list.querySelectorAll(".mo-more").forEach((x) => x.remove());
      look.items.push(...got.items);
      list.append(...got.items.map(row));
      if (!look.items.length) list.append(exEl("p", "hint", t("skNone")));
      more.hidden = look.items.length >= got.total;
      note.textContent = t("skNote", { n: got.all.toLocaleString("en"), p: got.projects });
      kinds.replaceChildren(...["", ...Skills.KINDS].filter((k) => !k || got.kinds[k] || k === look.kind)
        .map((k) => moreButton("ex-tab" + (k === look.kind ? " on" : ""), k ? t("sk_" + k) : t("skAll"), () => { look.kind = k; find(); })));
      inArabic(got.items);
    }
    bar.addEventListener("submit", (e) => { e.preventDefault(); look.q = input.value.trim(); input.blur(); find(); });
    find();
  }

  function drawLink(body) {
    body.append(exEl("p", "hint", t("skLinkHint")));
    const bar = exEl("form", "mo-search"), input = exEl("input"), go = exEl("button", "primary", t("skLook")), out = exEl("div", "mo-list");
    input.type = "url";
    input.dir = "ltr";
    input.placeholder = "https://github.com/…";
    input.setAttribute("aria-label", t("skLink"));
    input.autocapitalize = "off";
    go.type = "submit";
    bar.append(input, go);
    body.append(bar, out);
    bar.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      input.blur();
      go.disabled = true;
      out.replaceChildren(exEl("p", "hint", t("skLooking")));
      try {
        const got = await Skills.look(input.value.trim());
        out.replaceChildren(exEl("p", "hint", t("skFound", { n: got.total })));
        const box = exEl("div", "list");
        for (const s of got.skills) {
          const r = exEl("div", "row mo-found"), name = exEl("span", "", s.name.replace(/-/g, " "));
          name.dir = "ltr";
          const add = moreButton("mini-btn", s.added ? t("skAdded") : t("skAddIt"), async () => {
            add.disabled = true;
            try { await Skills.addFrom({ repo: got.repo, commit: got.commit, path: s.path }); add.textContent = t("skAdded"); } catch (err) { add.disabled = false; toast(problem(err), 9000); }
          });
          add.disabled = s.added;
          r.append(name, add);
          box.append(r);
        }
        out.append(box);
      } catch (err) { out.replaceChildren(exEl("p", "hint", problem(err))); }
      go.disabled = false;
    });
  }

  function field(label, tag, props) {
    const l = exEl("label", "field"), i = exEl(tag);
    Object.assign(i, props);
    l.append(exEl("span", "", label), i);
    return [l, i];
  }
  function drawWrite(body) {
    const [a, title] = field(t("skNameQ"), "input", { maxLength: 60, dir: "auto", placeholder: t("skNamePh") });
    const [b, about] = field(t("skWhenQ"), "input", { maxLength: 240, dir: "auto", placeholder: t("skWhenPh") });
    const [c, steps] = field(t("skHowQ"), "textarea", { rows: 9, maxLength: 12000, dir: "auto", placeholder: t("skHowPh") });
    body.append(a, b, c, moreButton("primary wide", t("skSave"), async () => {
      try {
        const got = await Skills.write({ title: title.value, about: about.value, steps: steps.value });
        tab = "mine";
        Over.redraw("skills");
        toast(t("skNow", { name: got.title }), 6000, { label: t("skUse"), run: () => use(got.id) });
      } catch (e) { toast(problem(e)); }
    }));
  }

  const page = { name: "skills", title: () => t("skills"), draw: (body) => {
    const tabs = exEl("div", "ex-tabs mo-tabs");
    TABS.forEach(([id, label]) => tabs.append(moreButton("ex-tab" + (id === tab ? " on" : ""), t(label), () => { tab = id; Over.redraw("skills"); })));
    const inner = exEl("div");
    body.append(tabs, inner);
    ({ mine: drawMine, add: drawAdd, link: drawLink, write: drawWrite })[tab](inner);
  } };
  function open(at) {
    if (at) tab = at;
    Over.open(page);
    Skills.load().then(() => { if (tab === "mine") Over.redraw("skills"); }).catch(() => {});
  }
  /** The short list over the typing box: pick one for this message. */
  async function pick() {
    await Skills.load().catch(() => {});
    openSheet(t("skillPick"), Skills.all().map((s) => ({ choice: true, on: state.skill === s.id, icon: "spark", label: s.title, detail: s.about, run: () => { setSkill(s.id); els.input.focus(); } }))
      .concat({ icon: "plus", label: t("skillMore"), run: () => open("add") }));
  }
  return { open, pick };
})();

/* ---------- work by himself ---------- */
const TasksPage = (() => {
  const DAYS = [6, 0, 1, 2, 3, 4, 5];   // the week from Sunday; Monday is 0
  const dayName = (d) => new Date(2024, 0, 1 + d).toLocaleDateString(I18n.lang === "ar" ? "ar-IQ" : "en-GB", { weekday: "long" });
  const READY = [
    { icon: "☀️", title: "tkMorning", about: "tkMorningAbout", task: { kind: "morning", speak: true, when: { kind: "days", at: "08:00" } } },
    { icon: "⏰", title: "tkRemind", about: "tkRemindAbout", task: { kind: "remind", when: { kind: "days", at: "21:00" } } },
    { icon: "👀", title: "tkWatch", about: "tkWatchAbout", task: { kind: "ask", watch: true, when: { kind: "every", hours: 3 } } },
    { icon: "📚", title: "tkReport", about: "tkReportAbout", task: { kind: "research", when: { kind: "days", at: "18:00", days: [3] } } },
  ];
  function moment(iso) {
    if (!iso) return "";
    const d = new Date(iso), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5), loc = I18n.lang === "ar" ? "ar-IQ-u-nu-latn" : "en-GB";
    const clock = d.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" });
    return `${days === 0 ? t("today") : days === 1 ? t("tomorrow") : days === -1 ? t("yesterday") : d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })} ${clock}`;
  }
  const again = () => Over.redraw("tasks");
  function switchOf(label, on, change) {
    const l = exEl("label", "mo-switch"), i = exEl("input");
    i.type = "checkbox";
    i.checked = on;
    i.addEventListener("change", () => { tap(); if (change) change(i.checked); });
    l.append(i, exEl("i"), exEl("span", "", label));
    return [l, i];
  }
  function card(x) {
    const c = exEl("article", "mo-card task" + (x.on ? "" : " off"));
    const head = exEl("div", "mo-head"), h = exEl("h4", "", x.title);
    h.dir = "auto";
    const [sw, tick] = switchOf("", x.on, (on) => { try { Tasks.save({ id: x.id, on }); } catch (e) { toast(problem(e)); } again(); });
    tick.setAttribute("aria-label", t("tkOn"));
    head.append(h, sw);
    c.append(head, exEl("p", "mo-when", x.says), exEl("small", "", x.running ? t("tkWorking") : x.on ? t("tkNext", { when: moment(x.next) }) : t("tkStopped")));
    if (x.last) {
      const last = exEl("p", "mo-last", x.last.ok ? Tasks.spoken(x.last.text).slice(0, 220) : t("tkFailed"));
      last.dir = "auto";
      c.append(last, exEl("small", "", t(x.last.fresh === false ? "tkNoNews" : "tkLast", { when: moment(x.last.at) })));
    }
    const acts = exEl("div", "mo-acts"), now = moreButton("mini-btn", t("tkNow"), () => { doTask(x.id, { byHand: true }); again(); });
    now.disabled = x.running;
    acts.append(now, moreButton("mini-btn plain", t("tkChange"), () => edit(x)));
    if (x.chat && chats.some((k) => k.id === x.chat)) acts.append(moreButton("mini-btn plain", t("tkResults"), () => { Over.close(); showTab("chat"); openChat(x.chat); }));
    acts.append(moreBin(t("tkDelete"), () => { Tasks.remove(x.id); again(); }));
    c.append(acts);
    return c;
  }

  /** The form for a new one, or to change one. */
  function edit(x) {
    const w = x.when || {};
    Over.push({ name: "task", title: () => t(x.id ? "tkEdit" : "tkNew"), draw: (body) => {
      const make = (label, tag, props) => { const l = exEl("label", "field"), i = exEl(tag); Object.assign(i, props); l.append(exEl("span", "", label), i); return [l, i]; };
      const choose = (label, list, value) => { const [l, s] = make(label, "select", {}); list.forEach(([v, text]) => { const o = exEl("option", "", text); o.value = v; s.append(o); }); s.value = value; return [l, s]; };
      const [kindBox, kind] = choose(t("tkWhat"), [["ask", t("tkAskKind")], ["remind", t("tkRemindKind")], ["morning", t("tkMorningKind")], ["research", t("tkResearchKind")]], x.kind || "ask");
      const [promptBox, prompt] = make(t("tkDetails"), "textarea", { rows: 3, maxLength: 3000, dir: "auto", value: x.prompt || "" });
      const [titleBox, title] = make(t("tkName"), "input", { maxLength: 60, dir: "auto", value: x.id ? x.title : "" });
      const [howBox, how] = choose(t("tkWhen"), [["days", t("tkAtTime")], ["every", t("tkEvery")], ["once", t("tkOnce")]], w.kind || "days");
      const [atBox, at] = make(t("tkClock"), "input", { type: "time", value: w.at || "08:00" });
      const [hoursBox, hours] = make(t("tkEvery"), "input", { type: "number", min: 1, max: 168, inputMode: "numeric", value: w.hours || 3 });
      const soon = new Date(Date.now() + 36e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
      const [dateBox, date] = make(t("tkDate"), "input", { type: "datetime-local", value: w.date || soon });
      const on = new Set(w.days && w.days.length ? w.days : DAYS), days = exEl("div", "mo-days");
      DAYS.forEach((d) => {
        const b = moreButton("ex-tab" + (on.has(d) ? " on" : ""), dayName(d), () => { if (on.has(d)) on.delete(d); else on.add(d); b.classList.toggle("on", on.has(d)); b.setAttribute("aria-pressed", String(on.has(d))); });
        b.setAttribute("aria-pressed", String(on.has(d)));
        days.append(b);
      });
      const [speakBox, speak] = switchOf(t("tkSpeak"), !!x.speak), [watchBox, watch] = switchOf(t("tkOnlyNew"), !!x.watch);
      const note = exEl("p", "hint");
      const fit = () => {
        atBox.hidden = days.hidden = how.value !== "days";
        hoursBox.hidden = how.value !== "every";
        dateBox.hidden = how.value !== "once";
        prompt.placeholder = t({ ask: "tkAskPh", remind: "tkRemindPh", research: "tkResearchPh", morning: "tkMorningPh" }[kind.value]);
        watchBox.hidden = !["ask", "research"].includes(kind.value);
        note.textContent = kind.value === "remind" ? "" : t("tkReads") + (ownKey() ? "" : " " + t("tkCosts"));
      };
      kind.addEventListener("change", fit);
      how.addEventListener("change", fit);
      body.append(kindBox, promptBox, titleBox, howBox, atBox, days, hoursBox, dateBox, speakBox, watchBox, note, moreButton("primary wide", t("save"), async () => {
        if (how.value === "days" && !on.size) { toast(t("tkOneDay")); return; }
        const when = how.value === "days" ? { kind: "days", at: at.value, days: [...on] } : how.value === "every" ? { kind: "every", hours: Number(hours.value) } : { kind: "once", date: date.value };
        try { Tasks.save({ ...(x.id ? { id: x.id, on: true } : {}), kind: kind.value, prompt: prompt.value, title: title.value, speak: speak.checked, watch: watch.checked, when }); } catch (e) { toast(problem(e)); return; }
        Over.back();
        if (when.kind !== "every" && !(await mayNotify())) toast(t("tkNoNotices"), 9000);
      }));
      fit();
    } });
  }
  const page = { name: "tasks", title: () => t("tasks"), draw: (body) => {
    const list = Tasks.view();
    body.append(exEl("p", "hint mo-lead", t("tasksHint")), moreButton("primary wide", t("tkNew"), () => edit({})), ...list.map(card), exEl("h3", "ex-h", t(list.length ? "tkMore" : "tkStart")));
    const ready = exEl("div", "ex-quick");
    READY.forEach((r, i) => {
      const b = moreButton("ex-q hue-" + i, "", () => edit({ ...r.task, title: "" })), words = exEl("span");
      words.append(exEl("b", "", t(r.title)), exEl("small", "", t(r.about)));
      b.append(exEl("span", "ex-emoji", r.icon), words);
      ready.append(b);
    });
    body.append(ready);
  } };
  return { open: () => Over.open(page), again };
})();
