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
    make_image: ["Draw a picture, only when the user asks for an image or drawing. Write the prompt in English, detailed " +
      "(subject, style, colours, light). The picture is shown to the user automatically. Never draw sexual content, real " +
      "people, or copyrighted characters and logos.", obj({ prompt: S }, ["prompt"])],
    make_pdf: ["Make a PDF file for the user: notes, a summary, solutions, a report, a CV, a letter. Cover EVERYTHING they " +
      "asked for (every question in their file, not only the first). content is Markdown (headings, lists, tables) with " +
      "math in LaTeX ($...$ inline, $$...$$ on its own line; Arabic words go outside the math). A long document is written " +
      "in parts: call make_pdf again with the same title and part 2, 3, ... (about 5 questions or 1500 words per part) and " +
      "last=true on the final part; the user gets one PDF. If the user asks for colours, set accent (headings and lines) " +
      "and paper (a light page colour) as hex, e.g. bronze #9c6b30 on #fffaf3. The app lays it out on A4 pages and shows a " +
      "card to open and share it.", obj({ title: S, content: S, part: { type: "integer" }, last: { type: "boolean" },
        accent: S, paper: S }, ["title", "content"])],
    today_brief: ["The user's day: today's events, open tasks and important unread mail (when Google is linked), weather and " +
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
    today_brief: "toolToday",
    calendar_events: "toolCalendar", calendar_add_event: "toolCalendar", tasks_list: "toolTasks", tasks_add: "toolTasks",
    gmail_search: "toolMail", gmail_read: "toolMail", drive_search: "toolDrive", drive_read: "toolDrive" };

  let deps = {
    settings: () => ({}), save: () => {}, server: () => "", device: () => "", fetch: (u, o) => fetch(u, o),
    google: null, web: null, today: null,
    ui: { ask: async () => "no", confirm: async () => false, showImage: () => {}, showDoc: () => {} },
    t: (k, v) => k, now: () => new Date(),
  };
  function setup(over) { deps = Object.assign({}, deps, over); drafts.clear(); }

  /* PDFs being written in parts, by title: each part is added to the same document (and its card). */
  const drafts = new Map();
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || "").trim()) ? String(c).trim().toLowerCase() : null);
  const light = (c) => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  function pdfPart(args) {
    const content = String(args.content || "");
    if (!content.trim()) return { error: "content is empty: write the document (or this part of it) in content." };
    const title = String(args.title || "").trim() || "Stark";
    const part = Number(args.part) || 1;
    let doc = part > 1 ? drafts.get(title) : null;
    if (doc) doc.markdown += "\n\n" + content;
    else {
      doc = { title, markdown: content };
      const accent = hex(args.accent), paper = hex(args.paper);
      if (accent && light(accent) < 0.75) doc.accent = accent;        // must stand out on a light page
      if (paper && light(paper) > 0.85) doc.paper = paper;            // pages stay light and easy on the eyes
      drafts.set(title, doc);
      deps.ui.showDoc(doc);
    }
    if (args.last || !args.part) {
      drafts.delete(title);
      return { ok: true, note: "The PDF is ready: the user sees a card to open and share it. Tell them in one short line " +
        "that the file is ready; do not paste the document again." };
    }
    return { ok: true, note: `Part ${part} is added. Write the next part now with make_pdf (same title, part ${part + 1}); ` +
      "set last=true on the final part." };
  }

  /** Which tools the brain is offered right now. */
  function specs() {
    const names = ["web_search", "open_page", "today_brief", "make_pdf"];
    if (deps.device()) names.push("make_image");
    if (deps.google && deps.google.linked()) names.push(...GOOGLE_TOOLS);
    return names.map((name) => ({ type: "function", function: { name, description: SPECS[name][0], parameters: SPECS[name][1] } }));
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

  async function image(prompt) {
    let r;
    try {
      r = await deps.fetch(deps.server() + "/image", { method: "POST",
        headers: { "Content-Type": "application/json", "X-Stark-Device": deps.device() }, body: JSON.stringify({ prompt }) });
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
      case "make_image": return image(String(args.prompt || ""));
      case "make_pdf": return pdfPart(args);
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

  return { setup, specs, run, statusKey, GOOGLE_TOOLS, GROUPS };
})();
if (typeof window !== "undefined") window.Tools = Tools;
if (typeof module !== "undefined" && module.exports) module.exports = Tools;
