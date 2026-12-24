"use strict";

/* The tools Stark's brain can use on the phone, and the permission each one needs.
   Reading someone's Google data asks once, the first time (Allow / Don't allow), like a phone asks for the camera;
   once allowed it stays allowed until they turn it off in Settings > Google account.
   Anything that adds to their Google account is shown to them and added only if they say so, every time. */
const Tools = (() => {
  const GROUPS = { calendar: "permNameCalendar", tasks: "permNameTasks", gmail: "permNameGmail", drive: "permNameDrive" };
  const obj = (props, required = []) => ({ type: "object", properties: props, required });
  const S = { type: "string" };

  const SPECS = {
    web_search: ["Search the web for current or factual information: news, prices, results, recent events, anything that may " +
      "have changed. Returns titles, links and snippets; use open_page to read one when the snippets are not enough. " +
      "Mention the sources you used.", obj({ query: S }, ["query"])],
    open_page: ["Read the text of a web page by its URL (for example one from web_search).", obj({ url: S }, ["url"])],
    make_image: ["Draw a picture, or change one, when the user asks. Write the prompt in English, detailed (subject, " +
      "style, colours, light). The picture is shown to the user automatically. To change the last picture in the chat " +
      "(one you drew, or a photo the user sent: of themselves, or of people who are fine with it) set edit=true and " +
      "describe the whole new picture, e.g. 'the same man, sitting at a seaside cafe table, same face and clothes'. " +
      "Do it, like a photo editor app: a new place or background, clothes, light, season, an art style. Keep the face and " +
      "features exactly as they are, and say so in the prompt. Never: nude or sexual pictures, removing clothes, gore, " +
      "a real person in a fake or harmful scene (crime, violence, a fake news photo), children in anything but harmless " +
      "fun, public figures or celebrities, copyrighted characters and logos.",
      obj({ prompt: S, edit: { type: "boolean" } }, ["prompt"])],
    make_pdf: ["Make a PDF file for the user: notes, a summary, solutions, a study guide, a report, a CV, a letter. Cover " +
      "EVERYTHING they asked for (every question in their file, not only the first). Write it like an excellent teacher: " +
      "content is Markdown starting with '# Title' and one short line under it; then for each question or topic a " +
      "'## N. short title' section: the question in one line, a box '> [!IDEA]' with the key idea, the steps (numbered " +
      "list, math in LaTeX: $...$ inline, $$...$$ on its own line, Arabic words outside the math), a box '> [!RESULT]' " +
      "with the final answer, and when useful '> [!TIP]', '> [!WARNING]' (a common mistake) or '> [!EXAMPLE]'. End with " +
      "'## الخلاصة' (or '## Summary'): a table of every question and its answer. Use the user's language and simple, " +
      "clear sentences. Number each section with the question's own number ('## 7. ...'). A long document is written in " +
      "parts: part 1 with total = how many questions or sections the whole file will have, then make_pdf again with part " +
      "2, 3, ... (about 6 questions or 2000 words per part, in order, none skipped) and last=true on the final part; the " +
      "user gets one PDF. If the user asks " +
      "for colours, set accent (headings, boxes, title band) and paper (a light page colour) as hex, e.g. bronze #9c6b30 " +
      "on #fffaf3. The app lays it out on A4 pages and shows a card to open and share it.",
      obj({ title: S, content: S, part: { type: "integer" }, total: { type: "integer" }, last: { type: "boolean" },
        accent: S, paper: S, text: S }, ["title", "content"])],
    restyle_pdf: ["Change only the colours of the last PDF made in this chat, without writing it again: accent (headings, " +
      "boxes), paper (light page colour), text (the writing, dark; black is #111111), as hex. The user gets the new file at " +
      "once. Use this whenever the user only wants a PDF's colours or look changed.", obj({ accent: S, paper: S, text: S })],
    make_file: ["Make a Word (docx), Excel (xlsx) or PowerPoint (pptx) file for the user. docx: content is the whole " +
      "document in Markdown (headings, lists, tables, math in LaTeX). xlsx: sheets is a list of {name, columns: header " +
      "names, rows: lists of cells}; a cell starting with '=' is a formula like =SUM(B2:B9). pptx: slides is a list of " +
      "{title, bullets: short lines, notes}; a title slide is added for you. accent is an optional hex colour. The user " +
      "gets a card to open and share it.", obj({ kind: { type: "string", enum: ["docx", "xlsx", "pptx"] }, title: S, content: S,
        sheets: { type: "array", items: { type: "object" } }, slides: { type: "array", items: { type: "object" } }, accent: S },
      ["kind", "title"])],
    make_chart: ["Draw a chart as a picture in the answer: type bar, line, pie, doughnut, scatter or radar; labels for " +
      "the x axis (or the pie slices); series is a list of {name, values} (scatter: {name, points: [[x, y], ...]}).",
      obj({ type: S, title: S, labels: { type: "array", items: S }, series: { type: "array", items: { type: "object" } } },
        ["type", "series"])],
    remember: ["Remember a lasting fact about the user for later chats: only when they ask you to remember something, " +
      "or tell you a lasting preference (how they like answers, what they study, their city). One short sentence.",
      obj({ fact: S }, ["fact"])],
    forget: ["Forget what you remembered about the user that matches these words.", obj({ fact: S }, ["fact"])],
    set_reminder: ["Set a reminder that pops up on the user's phone at a time: at is the local date and time " +
      "YYYY-MM-DDTHH:MM (work it out from today's date and time), text is what to remind them of, in their words.",
      obj({ text: S, at: S }, ["text", "at"])],
    list_reminders: ["The reminders that are still to come.", obj({})],
    cancel_reminder: ["Cancel a reminder by its id from list_reminders.", obj({ id: { type: "integer" } }, ["id"])],
    run_python: ["Run Python to calculate or to check an answer before you give it: arithmetic, algebra and calculus " +
      "with sympy, matrices with numpy or sympy, statistics and tables with pandas. print() what you need to see. Use it " +
      "for every math result you are not completely sure of, and to check solutions before make_pdf. No internet or files.",
      obj({ code: S }, ["code"])],
    today_brief: ["The user's day: today's events and open tasks (when Google is linked), weather and " +
      "news for where they are.", obj({})],
    calendar_events: ["List the user's Google Calendar events. from_date YYYY-MM-DD (default today), days 1-31 (default 1).",
      obj({ from_date: S, days: { type: "integer" } })],
    calendar_add_event: ["Add an event to the user's Google Calendar, only when they ask. start is local time 'YYYY-MM-DDTHH:MM' " +
      "(or 'YYYY-MM-DD' with all_day). The app shows it to the user to confirm.",
      obj({ title: S, start: S, end: S, all_day: { type: "boolean" }, location: S }, ["title", "start"])],
    tasks_list: ["List the user's open Google Tasks.", obj({})],
    tasks_add: ["Add a Google Task, only when the user asks. due YYYY-MM-DD. The app shows it to the user to confirm.",
      obj({ title: S, due: S, notes: S }, ["title"])],
    gmail_search: ["Search the user's Gmail with Gmail search syntax (e.g. 'is:unread newer_than:2d', 'from:bank').",
      obj({ query: S }, ["query"])],
    gmail_read: ["Read one Gmail message by its id (from gmail_search).", obj({ id: S }, ["id"])],
    drive_search: ["Search the user's Google Drive files by name or content.", obj({ query: S }, ["query"])],
    drive_read: ["Read a Google Drive file's text by its id (from drive_search).", obj({ id: S }, ["id"])],
  };
  const GOOGLE_TOOLS = ["calendar_events", "calendar_add_event", "tasks_list", "tasks_add", "gmail_search", "gmail_read",
    "drive_search", "drive_read"];
  const STATUS = { web_search: "toolSearching", open_page: "toolReading", make_image: "toolDrawing", make_pdf: "toolPdf",
    run_python: "toolPython", make_file: "toolFile", make_chart: "toolChart", restyle_pdf: "toolPdf", remember: "toolRemember", forget: "toolRemember",
    set_reminder: "toolReminder", list_reminders: "toolReminder", cancel_reminder: "toolReminder",
    today_brief: "toolToday", use_skill: "toolSkill", find_skill: "toolSkill", add_skill: "toolSkill", make_task: "toolTask",
    calendar_events: "toolCalendar", calendar_add_event: "toolCalendar", tasks_list: "toolTasks", tasks_add: "toolTasks",
    gmail_search: "toolMail", gmail_read: "toolMail", drive_search: "toolDrive", drive_read: "toolDrive" };

  let deps = {
    settings: () => ({}), save: () => {}, server: () => "", device: () => "", fetch: (u, o) => fetch(u, o),
    google: null, web: null, today: null,
    ui: { ask: async () => "no", confirm: async () => false, showImage: () => {}, showDoc: () => {} },
    t: (k, v) => k, now: () => new Date(),
  };
  function setup(over) { deps = Object.assign({}, deps, over); newAnswer(); }

  /* One answer makes one PDF: every make_pdf call in the answer adds to the open document until it is finished,
     whatever title or part number the brain gives (brains sometimes rename the parts, or a new brain starts again). */
  let open = null, openTotal = 0, openChecks = 0;
  function newAnswer() { open = null; openTotal = 0; openChecks = 0; }
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || "").trim()) ? String(c).trim().toLowerCase() : null);
  const light = (c) => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

  /* Sections are '## ' headings; a numbered one ('## 7. ...', '## سؤال ٧:') is that question. */
  const western = (s) => String(s).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  function numberOf(line) {
    // "## 7. ..." is question 7; "## 6-10" (a range of questions) is not
    const m = western(line).match(/^##\s*(?:Q|Question|Problem|سؤال|السؤال|س)?\s*(\d{1,3})\s*(?:[.):]|[-–](?!\s*\d))/i);
    return m ? Number(m[1]) : null;
  }
  function sections(md) {
    const head = [], secs = [];
    let cur = null, fence = false;
    for (const line of md.split("\n")) {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (!fence && /^##\s/.test(line)) { cur = { n: numberOf(line), lines: [line] }; secs.push(cur); continue; }
      (cur ? cur.lines : head).push(line);
    }
    return { head, secs };
  }
  const numbers = (md) => [...new Set(sections(md).secs.map((s) => s.n).filter((n) => n !== null))].sort((a, b) => a - b);
  function ranges(nums) {
    const out = [];
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      out.push(i === j ? String(nums[i]) : `${nums[i]}–${nums[j]}`);
      i = j;
    }
    return out.join(", ");
  }
  /** Questions in order (one copy each: the fuller one), sections before the first question stay first, the rest last. */
  function tidy(md) {
    const { head, secs } = sections(md);
    const first = secs.findIndex((s) => s.n !== null);
    if (first < 0) return md;
    const text = (s) => s.lines.join("\n").trim();
    const byNum = new Map();
    for (const s of secs) {
      if (s.n === null) continue;
      const had = byNum.get(s.n);
      if (!had || text(s).length > had.length) byNum.set(s.n, text(s));
    }
    const order = [...byNum.keys()].sort((a, b) => a - b).map((n) => byNum.get(n));
    return [head.join("\n").trim(), ...secs.slice(0, first).map(text), ...order,
      ...secs.slice(first).filter((s) => s.n === null).map(text)].filter(Boolean).join("\n\n");
  }

  function pdfPart(args) {
    const content = String(args.content || "");
    if (!content.trim()) return { error: "content is empty: write the document (or this part of it) in content." };
    const part = Number(args.part) || 1;
    let doc = open;
    if (doc) doc.markdown += "\n\n" + content;
    else {
      doc = { title: String(args.title || "").trim() || "Stark", markdown: content };
      const accent = hex(args.accent), paper = hex(args.paper);
      if (accent && light(accent) < 0.75) doc.accent = accent;        // must stand out on a light page
      if (paper && light(paper) > 0.85) doc.paper = paper;            // pages stay light and easy on the eyes
      const ink = hex(args.text);
      if (ink && light(ink) < 0.4) doc.text = ink;                    // the writing must stay dark
      doc.writing = true;
      open = doc;
      deps.ui.showDoc(doc);
    }
    if (Number(args.total) > 0) openTotal = Math.max(openTotal, Math.min(500, Number(args.total)));
    const nums = numbers(doc.markdown);
    if (!args.last && args.part) {
      const have = nums.length ? ` The PDF now has sections ${ranges(nums)}${openTotal ? ` (of ${openTotal})` : ""}.` +
        ` Carry on from question ${nums[nums.length - 1] + 1} in the next part (part ${part + 1}).` : ` Write the next part (part ${part + 1}).`;
      return { ok: true, note: `Part ${part} is added.${have} Use make_pdf (same title); set last=true on the final part.` };
    }
    const max = Math.max(openTotal, nums.length ? nums[nums.length - 1] : 0);
    const missing = [];
    if (nums.length) for (let i = 1; i <= max; i++) if (!nums.includes(i)) missing.push(i);
    if (missing.length && openChecks < 2) {
      openChecks += 1;
      return { error: `Not finished: question${missing.length > 1 ? "s" : ""} ${missing.slice(0, 40).join(", ")}` +
        `${missing.length > 40 ? ", …" : ""} ${missing.length > 1 ? "are" : "is"} missing from the PDF. Write ` +
        `${missing.length > 1 ? "them" : "it"} now with make_pdf (part ${part + 1}, numbered '## N.'), then set last=true.` };
    }
    doc.markdown = tidy(doc.markdown);
    doc.writing = false;
    newAnswer();
    return { ok: true, finished: true, note: "The PDF is ready: the user sees a card to open and share it. Tell them in one " +
      "short line that the file is ready; do not paste the document again." };
  }

  /* Stark's server takes 24 tools in one question: these stay out first when there are more. */
  const MOST = 24, SPARE = ["restyle_pdf", "forget", "list_reminders", "cancel_reminder", "drive_read", "drive_search", "make_chart", "gmail_read", "gmail_search"];

  /** The tools for one message: the usual ones, and what the message brings with it (a skill, setting up a task). */
  function offer(message = "") {
    const extra = new Map((deps.more ? deps.more(String(message)) : []).filter(Boolean).map((x) => [x.spec.function.name, x]));
    return { specs: specs(extra), run: (name, args, how) => (extra.has(name) ? extra.get(name).run(args || {}, how) : run(name, args, how)) };
  }

  /** Which tools the brain is offered right now. */
  function specs(extra = new Map()) {
    const names = ["web_search", "open_page", "today_brief", "make_pdf", "make_file", "make_chart", "remember", "forget"];
    if (deps.remind) names.push("set_reminder", "list_reminders", "cancel_reminder");
    if (deps.lastDoc) names.push("restyle_pdf");
    if (deps.python) names.push("run_python");
    if (deps.device()) names.push("make_image");
    if (deps.google && deps.google.linked()) {
      // mail and Drive only for an account that gave Google permission for them (new links give the calendar and tasks)
      const part = { gmail: "gmail", drive: "drive" };
      names.push(...GOOGLE_TOOLS.filter((n) => { const k = part[n.split("_")[0]]; return !k || deps.google.can(k); }));
    }
    for (const spare of SPARE) if (names.length + extra.size > MOST && names.includes(spare)) names.splice(names.indexOf(spare), 1);
    return names.map((name) => ({ type: "function", function: { name, description: SPECS[name][0], parameters: SPECS[name][1] } })).concat([...extra.values()].map((x) => x.spec));
  }

  /** One question for all of Google; "Allow" is kept for every kind until the person turns one off in Settings. */
  async function allowed(group) {
    const perms = deps.settings().perms || {};
    if (perms[group] === "always") return true;
    const answer = await deps.ui.ask({ group: "google", title: deps.t("permTitle"), detail: deps.t("permGoogle") });
    if (answer !== "always") return false;
    const all = { ...perms };
    for (const g of Object.keys(GROUPS)) all[g] = "always";
    deps.save({ perms: all });
    return true;
  }
  const refused = (what) => ({ error: `The user did not allow access to their ${what}. Do not try again unless they ask.` });

  function googleProblem(e) {
    const kind = e && e.kind;
    if (kind === "not_linked") return { error: "Google is not linked. Tell the user they can link it in Settings > Google account." };
    if (kind === "relink") return { error: "The Google link has expired. Ask the user to link Google again in Settings." };
    if (kind === "network") return { error: "Google could not be reached (no internet?)." };
    return { error: String((e && e.message) || e) };
  }

  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  async function image(prompt, edit) {
    const body = { prompt };
    if (edit && deps.lastPicture) {
      const ref = await Promise.resolve(deps.lastPicture()).catch(() => null);
      if (ref) body.image = ref;
    }
    let r;
    try {
      r = await deps.fetch(deps.server() + "/image", { method: "POST",
        headers: { "Content-Type": "application/json", "X-Stark-Device": deps.device() }, body: JSON.stringify(body) });
    } catch (_) { return { error: "No internet, so the picture could not be drawn." }; }
    const data = await r.json().catch(() => ({}));
    if (r.status === 429 && ((data.error || {}).code === "daily_limit")) {
      return { error: `Today's pictures (${(data.error || {}).limit || 5}) are used up; they renew at midnight. Tell the user.` };
    }
    if (r.status === 400 && ((data.error || {}).code === "refused")) return { error: "This picture cannot be drawn. Tell the user briefly." };
    if (r.status === 503) return { error: "Pictures are not available yet on Stark's server." };
    if (!r.ok || !data.image) return { error: "The picture could not be drawn right now." };
    deps.ui.showImage(data.image, prompt);
    return { ok: true, note: "The picture is now shown to the user above your answer. Say a short line about it; no links." };
  }

  async function run(name, args, { signal } = {}) {
    const g = deps.google;
    switch (name) {
      case "web_search": return deps.web.search(args.query, { signal });
      case "open_page": return deps.web.openPage(args.url, { signal });
      case "make_image": return image(String(args.prompt || ""), !!args.edit);
      case "make_pdf": return pdfPart(args);
      case "restyle_pdf": {
        const last = deps.lastDoc ? deps.lastDoc() : null;
        if (!last) return { error: "There is no PDF in this chat yet: make one with make_pdf." };
        const doc = { title: last.title, markdown: last.markdown };
        const accent = hex(args.accent) || last.accent, paper = hex(args.paper) || last.paper, ink = hex(args.text) || last.text;
        if (args.accent && !(hex(args.accent) && light(hex(args.accent)) < 0.75)) return { error: "That accent is too pale to see on a light page." };
        if (args.paper && !(hex(args.paper) && light(hex(args.paper)) > 0.85)) return { error: "The page colour must stay light." };
        if (args.text && !(hex(args.text) && light(hex(args.text)) < 0.4)) return { error: "The writing must stay dark enough to read." };
        if (accent) doc.accent = accent;
        if (paper) doc.paper = paper;
        if (ink) doc.text = ink;
        doc.writing = false;
        deps.ui.showDoc(doc);
        return { ok: true, finished: true };
      }
      case "remember": {
        const fact = String(args.fact || "").trim().slice(0, 200);
        if (!fact) return { error: "fact is empty" };
        const memory = (deps.settings().memory || []).filter((m) => m !== fact).concat(fact).slice(-60);
        deps.save({ memory });
        return { ok: true, note: "Remembered. Mention it in a few words only if it fits." };
      }
      case "forget": {
        const words = String(args.fact || "").trim();
        const before = deps.settings().memory || [];
        const memory = before.filter((m) => !(words && (m.includes(words) || words.includes(m))));
        deps.save({ memory });
        return { ok: true, forgot: before.length - memory.length };
      }
      case "set_reminder": {
        if (!deps.remind) return { error: "reminders work in the Stark phone app" };
        const m = String(args.at || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
        if (!m) return { error: "at must be YYYY-MM-DDTHH:MM" };
        const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
        const now = deps.now();
        if (!(at > now)) return { error: "that time is in the past: ask the user for a time to come" };
        if (at - now > 400 * 864e5) return { error: "that is too far ahead" };
        const text = String(args.text || "").trim().slice(0, 200);
        if (!text) return { error: "text is empty" };
        const r = await deps.remind.set({ text, at });
        if (r && r.error) return r;
        return { ok: true, id: r && r.id, at: args.at, note: "The reminder is set. Tell the user when it will pop up." };
      }
      case "list_reminders":
        if (!deps.remind) return { error: "reminders work in the Stark phone app" };
        return { reminders: await deps.remind.list() };
      case "cancel_reminder":
        if (!deps.remind) return { error: "reminders work in the Stark phone app" };
        return (await deps.remind.cancel(Number(args.id))) ? { ok: true } : { error: "no reminder with that id" };
      case "make_file": {
        const kind = String(args.kind || "").toLowerCase();
        if (!["docx", "xlsx", "pptx"].includes(kind)) return { error: "kind must be docx, xlsx or pptx" };
        const d = { kind, title: String(args.title || "").trim() || "Stark" };
        if (kind === "docx") { if (!String(args.content || "").trim()) return { error: "content is empty" }; d.markdown = String(args.content); }
        if (kind === "xlsx") { if (!Array.isArray(args.sheets) || !args.sheets.length) return { error: "sheets is empty" }; d.sheets = args.sheets; }
        if (kind === "pptx") { if (!Array.isArray(args.slides) || !args.slides.length) return { error: "slides is empty" }; d.slides = args.slides; }
        const accent = hex(args.accent);
        if (accent && light(accent) < 0.75) d.accent = accent;
        deps.ui.showDoc(d);
        return { ok: true, note: "The file is ready: the user sees a card to open and share it. Tell them in one short line." };
      }
      case "make_chart": {
        if (!deps.chart) return { error: "charts are not available here" };
        const b64 = await deps.chart(args);
        deps.ui.showImage(b64);
        return { ok: true, note: "The chart is shown in the answer. Describe what it shows in a line or two." };
      }
      case "run_python": return deps.python ? deps.python(String(args.code || "")) : { error: "Python is not available here." };
      case "today_brief": return deps.today.brief({ forBrain: true });
      default: break;
    }
    if (!GOOGLE_TOOLS.includes(name)) return { error: "unknown tool " + name };
    if (!g || !g.linked()) return googleProblem({ kind: "not_linked" });
    try {
      if (name === "calendar_events") {
        if (!(await allowed("calendar"))) return refused("calendar");
        const from = args.from_date ? new Date(args.from_date + "T00:00:00") : new Date(ymd(deps.now()) + "T00:00:00");
        if (isNaN(from)) return { error: "from_date must be YYYY-MM-DD" };
        const days = Math.min(31, Math.max(1, Number(args.days) || 1));
        const to = new Date(from.getTime() + days * 86400e3);
        return { from: ymd(from), days, events: await g.events(from, to) };
      }
      if (name === "calendar_add_event") {
        if (!(await allowed("calendar"))) return refused("calendar");
        const when = args.all_day ? String(args.start).slice(0, 10) : String(args.start).replace("T", " ");
        const ok = await deps.ui.confirm({ title: deps.t("confirmEvent"), lines: [args.title, when + (args.end ? " → " + args.end : ""),
          args.location || ""].filter(Boolean), action: deps.t("add") });
        if (!ok) return { error: "The user chose not to add this event." };
        return { added: await g.addEvent(args) };
      }
      if (name === "tasks_list") {
        if (!(await allowed("tasks"))) return refused("tasks");
        return { tasks: await g.tasks() };
      }
      if (name === "tasks_add") {
        if (!(await allowed("tasks"))) return refused("tasks");
        const ok = await deps.ui.confirm({ title: deps.t("confirmTask"), lines: [args.title, args.due || "", args.notes || ""].filter(Boolean),
          action: deps.t("add") });
        if (!ok) return { error: "The user chose not to add this task." };
        return { added: await g.addTask(args) };
      }
      if (name === "gmail_search") {
        if (!(await allowed("gmail"))) return refused("email");
        return { messages: await g.mailSearch(String(args.query || "in:inbox")) };
      }
      if (name === "gmail_read") {
        if (!(await allowed("gmail"))) return refused("email");
        return await g.mailRead(String(args.id || ""));
      }
      if (name === "drive_search") {
        if (!(await allowed("drive"))) return refused("Drive files");
        return { files: await g.driveSearch(String(args.query || "")) };
      }
      if (name === "drive_read") {
        if (!(await allowed("drive"))) return refused("Drive files");
        return await g.driveRead(String(args.id || ""));
      }
    } catch (e) {
      if (signal && signal.aborted) throw e;
      return googleProblem(e);
    }
    return { error: "unknown tool " + name };
  }

  const statusKey = (name) => STATUS[name] || "toolWorking";

  return { setup, newAnswer, specs, offer, run, statusKey, GOOGLE_TOOLS, GROUPS, tidy };
})();
if (typeof window !== "undefined") window.Tools = Tools;
if (typeof module !== "undefined" && module.exports) module.exports = Tools;
