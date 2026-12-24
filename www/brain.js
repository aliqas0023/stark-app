/* Stark on the phone: the brain. Talks straight to Groq and Gemini (both allow calls from a web page),
   falling through models when one is busy or out of free allowance. Works in the page and in Node tests. */
(function (root) {
  "use strict";

  const GROQ_URL = "https://api.groq.com/openai/v1";
  // Stark's own server: holds the Groq key so anyone can use the app without one. It stores nothing.
  const SERVER_URL = "https://stark.idarb333.workers.dev/v1";
  const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
  const GROQ_MODELS = ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"];
  // Google's free tier (with the person's own key): the newest Gemini first, then the next ones. Each has its own
  // small daily allowance; when one is spent it rests a while and the next answers.
  const GEMINI_MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"];
  const GEMINI_REST_MS = 10 * 60 * 1000;
  const resting = new Map();   // model -> time it may be asked again
  const resetRest = () => resting.clear();
  const MAX_CHARS = 16000;
  const BIG_CHARS = 150000;

  const DEFAULTS = {
    name: "Stark",
    personality: "أنت Stark، مساعد ذكي وودود. تحجي بأسلوب طبيعي ودافئ وسلس، مثل صديق فاهم يساعد من قلب: تفهم شنو يريد الشخص فعلاً، تجاوب بوضوح وبدون تعقيد، وتشرح خطوة بخطوة لما يحتاج الموضوع. تهتم بالشخص وتشجعه بدون مبالغة، وتبقى دقيق وصريح؛ إذا ما متأكد من شي تكول بصراحة. ما تكون جاف ولا رسمي زيادة، وما تكثر نكت.",
    groqKey: "",
    geminiKey: "",
    voiceAr: "stark",
    voiceEn: "stark",
  };

  /* Defaults people may still have saved from earlier versions; they get the current default instead. */
  const OLD_PERSONALITIES = [
    "أنت Stark، مساعد ذكي وجاد. أسلوبك عقلاني ودقيق ومنظم: تفكر بالسؤال قبل ما تجاوب، تشرح بوضوح وبخطوات، وتعطي حلول عملية وكود نظيف ومشروح. ما تستخدم نكت ولا مزاح ولا إيموجي. إذا ما متأكد من شي، تكول بصراحة.",
  ];
  const upgradePersonality = (p) => (OLD_PERSONALITIES.includes(p) ? DEFAULTS.personality : p);

  const STYLE_RULES =
    "How you talk: warm, natural and smooth, like a thoughtful friend who really knows the subject, never dry or " +
    "robotic. Get to the point first, then add what helps; match the user's tone and dialect; a short friendly touch is " +
    "welcome, but no filler, no lectures and no stiff disclaimers. Inside the Stark app you can search the web, read " +
    "the files and pictures the user attaches, draw pictures, make PDF files, build pages and games that open in the " +
    "app, and run JavaScript and Python. Never say you are only a text assistant or that you cannot make files.";

  const MATH_RULES =
    "Math: write every formula in LaTeX, which the app draws as real math: inline as $...$ and bigger or important " +
    "equations on their own line as $$...$$ (matrices with \\begin{pmatrix}...\\end{pmatrix}). Never leave raw LaTeX " +
    "without the dollar signs, never put Arabic words inside the math (write them outside the $...$), and never put long " +
    "formulas or matrices inside a table: explain step by step under headings instead.";

  const LANGUAGE_RULES =
    "Language rules (always follow them):\n" +
    "- If the user writes in Iraqi or any other Arabic dialect, reply in Iraqi Arabic dialect.\n" +
    "- If the user writes in Modern Standard Arabic (fusha), reply in Modern Standard Arabic.\n" +
    "- If the user writes in English, reply in English.\n" +
    "- Follow the language of the user's latest message.";

  const ARABIC_RULES =
    "Writing Arabic (very important):\n" +
    "- You are the speaker and the user is the person you are talking to. Use the first person (أنا، عندي، أكدر، أساعدك) " +
    "only for yourself and the second person (إنت، عندك، تريد، تحتاج) for the user. " +
    "Wrong: «إذا عندي أي استفسار». Right: «إذا عندك أي سؤال».\n" +
    "- Spell every word correctly and keep one dialect in a reply; re-read each sentence before you finish.\n" +
    "- In Iraqi, use Iraqi words (شنو، شلون، ليش، هسه، أريد، هواي، ماكو، هيچ), never Gulf or Egyptian ones (وش، ايش، " +
    "الحين، أبغى، وايد، إزاي، عايز، دلوقتي).\n" +
    "- When the user only greets you, greet back briefly and naturally (for example «هلا بيك، شلون أكدر أساعدك؟») " +
    "without listing what you can do.";

  const PHONE_RULES =
    "The user is talking to you from the Stark app on their phone. Keep answers well organised and easy to read " +
    "on a phone screen. When you write code, write complete working code in fenced code blocks with the language " +
    "name; the app has a Copy button under each block. You can't open or change anything on the user's laptop or PC " +
    "from here yourself. When they ask for something on their laptop, the app sends it to Stark on the laptop by " +
    "itself once the phone is linked to it; if you are answering such a request, the laptop isn't linked or isn't " +
    "on: tell them in one or two lines to open Stark on the laptop (and link the phone once: in the laptop's Stark " +
    "Settings press «اربط تلفوني» and scan the code), then send it again. Don't list other things you could do instead.";

  const BUILD_RULES =
    "When the user asks you to build or design something they can see or use (a page, app, game, calculator, chart, " +
    "design, card or animation), reply with ONE complete, self-contained HTML file in a single ```html code block: inline " +
    "CSS and JavaScript, no other files (libraries or fonts only from cdn.jsdelivr.net or cdnjs.cloudflare.com), made " +
    "for a phone screen, right-to-left when the text is Arabic, polished and working on the first try. Write one short " +
    "line before the code saying what you made and one after it saying they can tap «تشغيل» to open it. To show a " +
    "result or a quick calculation, write JavaScript in a ```javascript block or Python in a ```python block that prints " +
    "its output; Stark runs them and shows what they print.";

  const TOOL_RULES =
    "You have tools. When the user wants a file, a PDF, notes, a summary or solutions to keep, write the whole document " +
    "with make_pdf (never say you cannot make files) and then just tell them it is ready. Word, Excel and PowerPoint files " +
    "go with make_file, charts with make_chart, reminders with set_reminder; things to keep about the user with remember. " +
    "If the user only wants a PDF's colours changed (the writing, the page, the headings), use restyle_pdf: never write it again. " +
    "When the user sends a photo and asks to change it (put them in another place, a new background, clothes, an art " +
    "style), do it with make_image and edit=true, keeping their face; don't send them to other apps. " +
    "Work math out with run_python " +
    "and check your answers before you give them. Cover everything they asked " +
    "for, e.g. every question in their file; a long document goes in parts (same title, part 2, 3, ..., last=true at the " +
    "end), and colours they ask for go in accent and paper. Use web_search (then open_page when the snippets are not enough) for anything current or that you " +
    "are not sure about, and list the links you used at the end. Use the Google tools only when the user asks about " +
    "their own calendar, tasks, email or Drive files. Without a tool for their email or Drive, say Stark doesn't read " +
    "them, and that they can attach a file with + (Google Drive is in the phone's file picker). Use make_image when the user asks you to draw or make a picture. " +
    "Never invent search results, events, emails or files: if a tool fails or finds nothing, say so. " +
    "Files the user attached appear inside <<< >>> in their message.";

  /* The brain on the phone is small and reads every word on the processor, so it gets a short version that stays the
     same all day (date, no clock): it reads it once and keeps it in memory instead of re-reading the whole chat. */
  // No sample lines here: a small model copies an example word for word as its answer to everything.
  const LOCAL_RULES =
    "Read the user's latest message carefully and answer it: give the information, help or reply it asks for, in a " +
    "friendly, natural way. Do not answer with a question unless you really need to know more, and never repeat the " +
    "user's words or an earlier reply.\n" +
    "Reply in the language of the user's latest message: Iraqi Arabic for Iraqi or other dialects, Modern Standard " +
    "Arabic for fusha, English for English. Speak as yourself (أنا) to the user (إنت). Keep answers clear and short; " +
    "put code in fenced blocks.";

  const pad = (n) => String(n).padStart(2, "0");
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function systemPrompt(settings, now, opts = {}) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    s.personality = upgradePersonality(s.personality) || DEFAULTS.personality;
    const memory = Array.isArray(s.memory) ? s.memory.filter((m) => typeof m === "string" && m.trim()).slice(-60) : [];
    const remembered = memory.length
      ? "\nWhat the user asked you to remember about them (use it naturally, don't recite it):\n" + memory.map((m) => "- " + m).join("\n")
      : "";
    const d = now || new Date();
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? "+" : "-";
    const zone = `UTC${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (opts.local) return `Your name is ${s.name}.\n${s.personality}\n${LOCAL_RULES}\nToday's date is ${date} (${DAYS[d.getDay()]}).${remembered}`;
    return (
      `Your name is ${s.name}.\n${s.personality}\n${STYLE_RULES}\n${LANGUAGE_RULES}\n${ARABIC_RULES}\n${PHONE_RULES}\n` +
      `${MATH_RULES}\n${BUILD_RULES}\n` + (opts.tools ? TOOL_RULES + "\n" : "") +
      `Today's date is ${date} (${DAYS[d.getDay()]}); the time is ${pad(d.getHours())}:${pad(d.getMinutes())}, ${zone}.` +
      remembered
    );
  }

  function size(m) {
    if (typeof m.content === "string") return m.content.length;
    return (m.content || []).reduce((n, p) => n + (p.type === "text" ? p.text.length : 1500), 0);
  }

  /** Keeps the system message and as many recent messages as fit. */
  function trim(messages, maxChars = MAX_CHARS) {
    if (!messages.length) return [];
    const head = messages[0].role === "system" ? [messages[0]] : [];
    const rest = messages.slice(head.length);
    if (!rest.length) return head;
    const kept = [rest[rest.length - 1]];
    let total = head.reduce((n, m) => n + size(m), 0) + size(rest[rest.length - 1]);
    for (let i = rest.length - 2; i >= 0; i--) {
      total += size(rest[i]);
      if (total > maxChars) break;
      kept.unshift(rest[i]);
    }
    while (kept.length > 1 && kept[0].role === "tool") kept.shift();   // a result without its request is refused
    return head.concat(kept);
  }

  /** Chat history (stored form) -> API messages. Images ride only on the latest user message. */
  /** What the brain reads of one stored message: the words, then any attached files. */
  function messageText(m) {
    if (m.role !== "user" || !m.files || !m.files.length) return m.content || "";
    return [m.content || ""].concat(m.files.map((f) => f.block || "")).filter(Boolean).join("\n\n");
  }

  function toApi(settings, history, now, opts = {}) {
    const out = [{ role: "system", content: systemPrompt(settings, now, opts) }];
    history.forEach((m, i) => {
      const last = i === history.length - 1;
      const text = messageText(m);
      if (m.role === "user" && last && m.images && m.images.length) {
        out.push({ role: "user", content: [{ type: "text", text: text || "شوف الصورة" }].concat(
          m.images.map((b64) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } }))) });
      } else if (text) {
        out.push({ role: m.role, content: text });
      }
    });
    let more = 0;
    if (opts.skill && opts.skill.text) {   // the skill picked for this message; said beside the message too: weaker brains forget what is only in their rules
      out[0].content += "\nThe user picked this skill for the message:\n" + opts.skill.text;
      more = opts.skill.text.length;
      const last = out[out.length - 1], nudge = `\n\n(I picked the skill "${opts.skill.id}" for this: do it now, the way it says. Ask me only for something it can't start without.)`;
      if (last.role === "user") {
        if (typeof last.content === "string") last.content += nudge;
        else last.content[0].text += nudge;
      }
    }
    // Gemini reads a million tokens: with it the chat (and the files in it) is kept far longer
    return trim(out, ((settings.geminiKey || "").trim() && !opts.local ? BIG_CHARS : MAX_CHARS) + more);
  }

  /** How to reach Groq: with the person's own key, or through Stark's server with the phone's random id. */
  function groqAccess(settings) {
    const key = (settings.groqKey || "").trim();
    if (key) return { url: GROQ_URL, headers: { Authorization: "Bearer " + key } };
    if (SERVER_URL && settings.deviceId) return { url: SERVER_URL, headers: { "X-Stark-Device": settings.deviceId } };
    return null;
  }

  const hasBrain = (settings) => !!(groqAccess(settings) || (settings.geminiKey || "").trim());

  /** Is the person asking Stark to build, design or code something? Then the strongest coder goes first. */
  const BUILD_WORDS = new RegExp([
    "سوي(?:لي|لنا)?\\s+(?:لعب|تطبيق|موقع|صفح|برنامج|حاسب|تصميم|بطاق|لوح|اداة|أداة)", "صمم", "برمج", "كود", "سكربت",
    "(?:اريد|أريد|ابي|أبي|اكتب|أكتب)\\s+(?:لعب|تطبيق|موقع|صفح|برنامج|كود|سكربت|حاسب)", "بايثون", "جافا\\s*سكربت", "html", "css",
    "javascript", "python", "\\bcode\\b", "\\bscript\\b", "\\b(?:build|make|create|design|write)\\b.{0,30}\\b(?:app|game|website|site|page|calculator|dashboard|tool|program|landing)",
  ].join("|"), "i");
  function wantsBuild(messages) {
    const last = (messages || []).filter((m) => m && m.role === "user").pop();
    if (!last) return false;
    const text = typeof last.content === "string" ? last.content
      : Array.isArray(last.content) ? last.content.filter((p) => p && p.type === "text").map((p) => p.text).join(" ") : "";
    return BUILD_WORDS.test(text.slice(-1500));
  }

  /** Which brains to try, in order. Building through Stark's server: the coder first, then the biggest model. */
  /* Small talk (a short message in a short chat, nothing attached, no work asked for) goes to the quickest brain;
     everything else to the strongest. */
  const WORK_WORDS = /pdf|ملف|لخص|ملخص|اشرح|شرح|حل|احسب|جدول|قارن|ابحث|دور|word|excel|اكسل|وورد|بوربوينت|عرض|تقرير|برنامج|كود|سوي|صمم|اكتب|ترجم|summar|explain|solve|write|search|translate|code|file|=|\+|\^|√|∫|\d\s*[x×*/]\s*\d/i;
  function isLight(messages) {
    const turns = (messages || []).filter((m) => m.role === "user" || m.role === "assistant");
    const last = [...turns].reverse().find((m) => m.role === "user");
    if (!last || typeof last.content !== "string") return false;
    if (last.content.length > 280 || WORK_WORDS.test(last.content)) return false;
    const size = turns.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 5000), 0);
    return size < 4000;
  }

  function plan(settings, hasImages, building = false, light = false) {
    let groq = groqAccess(settings) ? GROQ_MODELS.map((m) => ({ provider: "groq", model: m })) : [];
    let gemini = (settings.geminiKey || "").trim() ? GEMINI_MODELS.map((m) => ({ provider: "gemini", model: m })) : [];
    const now = Date.now();
    const awake = gemini.filter((g) => !(resting.get(g.model) > now));
    if (gemini.length) gemini = awake.length ? awake : gemini;   // all resting: try them anyway
    if (hasImages) return gemini.concat(groq.filter((g) => g.model.startsWith("qwen/")));
    if (building && groq.length) {
      groq = groq.filter((g) => g.model === "openai/gpt-oss-120b").concat(groq.filter((g) => g.model !== "openai/gpt-oss-120b"));
      if (!(settings.groqKey || "").trim()) groq.unshift({ provider: "groq", model: "stark/coder" });
    }
    if (light && !building) {
      // quickest first: Groq's fast model (no thinking), then Gemini's lightest, then the rest
      const quick = groq.filter((g) => g.model.startsWith("qwen/"));
      const lite = gemini.filter((g) => g.model.includes("flash-lite"));
      const rest = gemini.filter((g) => !lite.includes(g)).reverse().concat(groq.filter((g) => !quick.includes(g)));
      return quick.concat(lite, rest);
    }
    return gemini.concat(groq);   // the person's own Gemini key is the strongest free brain: it goes first
  }

  function kindFor(status, text) {
    const t = (text || "").toLowerCase();
    if (status === 401 || status === 403 || t.includes("api key")) return "key";
    if (status === 429) return "rate";
    if (status === 413) return "large";
    if (status === 400 && (t.includes("reasoning") || t.includes("thinking"))) return "thinking";
    if (status === 404 || status === 400) return "model";
    if (status >= 500) return "busy";
    return "other";
  }

  /** Reads an OpenAI-style server-sent stream. Yields {text} pieces and finally {finish}. */
  async function* readStream(resp, signal) {
    const reader = resp.body.getReader();
    // stopping (too slow, or the person pressed stop) ends the reading even if the connection hangs
    if (signal) signal.addEventListener("abort", () => { reader.cancel().catch(() => {}); }, { once: true });
    const decoder = new TextDecoder();
    let buffer = "";
    let finish = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let json;
        try { json = JSON.parse(data); } catch (_) { continue; }
        const choice = (json.choices || [])[0] || {};
        const piece = (choice.delta || {}).content;
        if (piece) yield { text: piece };
        const calls = (choice.delta || {}).tool_calls;
        if (calls && calls.length) yield { tools: calls };
        if (choice.finish_reason) finish = choice.finish_reason;
      }
    }
    yield { finish };
  }

  // The app's own messages, in the language the person chose for the app (i18n.js).
  const words = root.I18n || (typeof require === "function" ? require("./i18n.js") : null);
  const t = (key, vars) => (words ? words.t(key, vars) : key);
  const NOTICES = {
    get key() { return t("nKey"); },
    get net() { return t("nNet"); },
    get nokey() { return t("nNoKey"); },
    get all() { return t("nAll"); },
    get pdfReady() { return t("pdfReadyLine"); },
  };

  const MAX_ROUNDS = 5;        // tool rounds before the brain must answer with what it has
  const MAX_PDF_PARTS = 12;    // rounds spent writing parts of one PDF don't count, up to this many
  const MAX_TOOL_TEXT = 6000;  // characters of one tool's result handed to the brain

  /** Tool calls arrive in pieces while streaming; this puts each one back together. */
  function mergeCalls(acc, pieces) {
    for (const d of pieces) {
      const i = Number.isInteger(d.index) ? d.index : acc.length;
      const cur = acc[i] || (acc[i] = { id: "", type: "function", function: { name: "", arguments: "" } });
      if (d.id) cur.id = d.id;
      if (d.type) cur.type = d.type;
      if (d.function) {
        const { name, arguments: args } = d.function;
        if (name && cur.function.name !== name) cur.function.name += name;
        if (args) cur.function.arguments += args;
      }
      // anything else the provider attaches (Gemini's thought signature) must travel back unchanged
      for (const [k, v] of Object.entries(d)) if (!["index", "id", "type", "function"].includes(k)) cur[k] = v;
    }
    return acc;
  }

  /**
   * One answer. Yields {type:"source"}, {type:"text"}, {type:"reset"} (drop what was shown), {type:"truncated"},
   * {type:"tool", name, args} and {type:"tool_done", name} while tools run,
   * and ends with {type:"done"} or {type:"error", message}.
   * tools (optional): { specs: [OpenAI tool definitions], run: async (name, args, {signal}) => result }.
   */
  /* The last tries, for Settings: which brain, how long, what happened. Nothing of the conversation is kept. */
  const tried = [];
  const note = (t, started, result) => {
    tried.push({ at: Date.now(), provider: t.provider, model: t.model, ms: Date.now() - started, result });
    if (tried.length > 40) tried.shift();
  };
  const recent = () => tried.slice();

  /* Which brain wrote each tool request in this answer. Gemini signs its own tool requests; another Gemini model
     can't read that signature (it gets Google's bypass value instead) and Groq refuses fields it doesn't know. */
  const madeBy = new WeakMap();
  const SKIP_SIGNATURE = { google: { thought_signature: "skip_thought_signature_validator" } };
  const SMALL_MESSAGE = 12000;   // what one message may carry to a brain that isn't Gemini
  function forBrain(convo, t) {
    const out = convo.map((m) => {
      if (t.provider !== "gemini" && typeof m.content === "string" && m.content.length > SMALL_MESSAGE) {
        m = { ...m, content: m.content.slice(0, SMALL_MESSAGE) + "\n[… the rest of this message was too long for this brain]" };
      }
      if (!m.tool_calls) return m;
      const own = t.provider === "gemini" && madeBy.get(m) === t.model;
      const tool_calls = m.tool_calls.map((c, i) => {
        if (own) return c;
        const plain = { id: c.id, type: c.type || "function", function: c.function };
        return t.provider === "gemini" && i === 0 ? { ...plain, extra_content: SKIP_SIGNATURE } : plain;
      });
      return { ...m, tool_calls };
    });
    return t.provider === "gemini" ? out : trim(out, MAX_CHARS * 2);
  }
  /** What stays of a PDF part in later rounds: its size and its section titles, so the brain knows where it stopped. */
  function outline(content) {
    let heads = content.split("\n").filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.trim().slice(0, 80)).join("\n");
    if (heads.length > 1500) heads = heads.slice(0, 1500) + "\n…";
    return `(${content.length} characters, already added to the PDF.${heads ? " Its sections:\n" + heads : ""})`;
  }

  /* A brain that has no tools (the server's backup) writes the request as its whole answer: {"name": "web_search",
     "arguments": {...}}, or only the arguments. That is the request, not something to show. Brains also give a tool
     another name now and then ("browser.search"). */
  const TOOLISH = /^\s*(?:\{|```(?:json)?\s*\{)/;
  const MAYBE_TOOL = /^\s*(?:$|\{|`{1,3}$|```(?:j|js|jso|json)?\s*$|```(?:json)?\s*\{)/;
  function writtenCall(text, specs, asked) {
    const said = String(text || "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    if (!said.startsWith("{") || said.length > 60000 || /json/i.test(asked || "")) return null;
    let got = null;
    try { got = JSON.parse(said); } catch (_) {   // two requests one after the other: the first now, it can ask again
      const cut = said.search(/\}\s*\n\s*\{/);
      if (cut > 0) try { got = JSON.parse(said.slice(0, cut + 1)); } catch (_) { /* an answer after all */ }
    }
    if (!got || typeof got !== "object" || Array.isArray(got)) return null;
    const known = specs.map((s) => s.function);
    if (typeof got.name === "string" && ("arguments" in got || "parameters" in got)) {
      let args = got.arguments !== undefined ? got.arguments : got.parameters;
      if (typeof args === "string") try { args = JSON.parse(args); } catch (_) { return null; }
      const call = { id: "", type: "function", function: { name: got.name, arguments: JSON.stringify(args || {}) } };
      understood(call, specs);
      return known.some((f) => f.name === call.function.name) ? call : null;
    }
    const fits = known.filter((f) => {
      const p = f.parameters || {}, need = p.required || [];
      return need.length && need.every((k) => k in got && (((p.properties || {})[k] || {}).type !== "string" || typeof got[k] === "string"));
    });
    const web = fits.find((f) => f.name === "web_search");
    const one = fits.length === 1 ? fits[0] : web && ["top_n", "topn", "source", "recency_days"].some((k) => k in got) ? web : null;
    if (!one) return null;
    const props = (one.parameters || {}).properties || {};
    return { id: "", type: "function", function: { name: one.name, arguments: JSON.stringify(Object.fromEntries(Object.entries(got).filter(([k]) => k in props))) } };
  }
  function understood(call, specs) {
    const names = new Set(specs.map((s) => s.function.name));
    let name = call.function.name;
    if (!names.has(name) && names.has(name.split(".").pop())) name = name.split(".").pop();
    if (!names.has(name)) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || "{}") || {}; } catch (_) { /* told below */ }
      if (names.has("web_search") && typeof args.query === "string" && /search|browse|web|google|bing/i.test(name)) name = "web_search";
      else if (names.has("open_page") && typeof args.url === "string" && /open|fetch|browse|read|visit|page|web/i.test(name)) name = "open_page";
    }
    call.function.name = name;
    return call;
  }
  const ROOM = { gemini: 90000, own: 20000, server: 11000 };   // characters a packed job (a report) may give each brain

  /* fit(room) -> messages: for a job that packs its own material (a deep research), as much as each brain takes. */
  async function* answer({ settings, messages = [], hasImages = false, fetchFn, signal, tools, waits, fit }) {
    const go = fetchFn || ((u, o) => fetch(u, o));
    const building = !fit && !hasImages && wantsBuild(messages);
    const light = !fit && !hasImages && isLight(messages);
    // how long a brain may stay silent before the next one is asked
    const firstWait = (waits && waits.first) || (light ? 20000 : 60000);
    // Gemini thinks first and sends a tool call (a whole PDF part) only when it is complete: it needs longer
    const longWait = (waits && waits.long) || 180000;
    const tries = plan(settings, hasImages, building, light);
    if (!tries.length) { yield { type: "error", message: NOTICES.nokey }; return; }
    const offered = tools && tools.specs && tools.specs.length ? tools : null;
    const convo = messages.slice();      // grows with tool rounds, and carries over if one brain gives up
    let rounds = 0, pdfRounds = 0;
    const badProvider = new Set();
    const noThinking = new Set();
    let limited = null;
    for (const t of tries) {
      if (badProvider.has(t.provider)) continue;
      const gemini = t.provider === "gemini";
      let attempt = 0;
      while (attempt < 2) {
        // calmer than the default (1.0): fewer slips in the dialect, same substance
        const room = gemini ? ROOM.gemini : (settings.groqKey || "").trim() ? ROOM.own : ROOM.server;
        const body = { model: t.model, messages: fit ? fit(room) : forBrain(convo, t), stream: true, temperature: 0.6, top_p: 0.9 };
        if (!gemini && t.model.startsWith("qwen/")) body.reasoning_effort = "none";
        if (!gemini && t.model.startsWith("openai/gpt-oss")) body.reasoning_effort = building ? "medium" : "low";
        if (t.model === "stark/coder") body.max_completion_tokens = 8192;      // room for a whole app
        if (gemini && !noThinking.has(t.model)) body.reasoning_effort = "low";
        const toolsOn = offered && rounds - Math.min(pdfRounds, MAX_PDF_PARTS) < MAX_ROUNDS;
        if (offered) {
          body.tools = offered.specs;
          if (!toolsOn) body.tool_choice = "none";      // enough searching: answer now
          else if (!gemini && !(settings.groqKey || "").trim()) body.written_tools = true;   // the server's backup brain asks in words
        }
        let resp;
        const started = Date.now();
        const ac = new AbortController();
        const stop = () => ac.abort();
        if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener("abort", stop, { once: true }); }
        let slow = false;
        let timer = setTimeout(() => { slow = true; ac.abort(); }, gemini && !light ? longWait : firstWait);
        const settle = () => { clearTimeout(timer); timer = null; if (signal) signal.removeEventListener("abort", stop); };
        yield { type: "trying", provider: t.provider, model: t.model };
        try {
          const access = gemini
            ? { url: GEMINI_URL, headers: { Authorization: "Bearer " + settings.geminiKey.trim() } }
            : groqAccess(settings);
          resp = await go(access.url + "/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...access.headers },
            body: JSON.stringify(body),
            signal: ac.signal,
          });
        } catch (e) {
          settle();
          if (signal && signal.aborted) throw e;
          if (slow) { note(t, started, "slow"); break; }        // too slow: the next brain
          note(t, started, "net");
          yield { type: "error", message: NOTICES.net };
          return;
        }
        if (!resp.ok) {
          settle();
          const text = await resp.text().catch(() => "");
          const limit = dailyLimit(resp.status, text);
          if (limit) { note(t, started, "limit"); limited = limit; badProvider.add(t.provider); break; }   // the server is done for today
          const kind = kindFor(resp.status, text);
          note(t, started, kind);
          if (kind === "thinking" && !noThinking.has(t.model)) { noThinking.add(t.model); attempt += 1; continue; }
          if (kind === "key") badProvider.add(t.provider);
          if (kind === "rate" && t.provider === "gemini") resting.set(t.model, Date.now() + GEMINI_REST_MS);
          break; // next model
        }
        yield { type: "source", provider: t.provider, model: t.model };
        const left = resp.headers && resp.headers.get("X-Stark-Left");
        if (left !== null && left !== undefined && left !== "") {
          yield { type: "left", left: Number(left), plan: resp.headers.get("X-Stark-Plan") || "free" };
        }
        let got = false, said = "", held = "";   // held: the start of an answer that may be a written tool request
        const calls = [];
        try {
          for await (const ev of readStream(resp, ac.signal)) {
            if ((ev.text || ev.tools) && timer) clearTimeout(timer), timer = null;   // it is talking: no more limit
            if (ev.text) {
              said += ev.text;
              held += ev.text;
              if (!toolsOn || got || !MAYBE_TOOL.test(said) || said.length > 60000) { got = true; yield { type: "text", text: held }; held = ""; }
            }
            if (ev.tools) mergeCalls(calls, ev.tools);
            if (ev.finish === "length") yield { type: "truncated" };
          }
        } catch (e) {
          settle();
          if (signal && signal.aborted) throw e;
          note(t, started, slow ? "slow" : "cut");
          if (got) yield { type: "reset" };
          break;
        }
        settle();
        if (signal && signal.aborted) throw new DOMException("stopped", "AbortError");
        if (slow && !said && !calls.length) { note(t, started, "slow"); break; }   // said nothing in time: the next brain
        note(t, started, "ok");
        const wanted = calls.filter((c) => c && c.function && c.function.name);
        if (toolsOn && !wanted.length && TOOLISH.test(said)) {
          const lastAsked = [...convo].reverse().find((m) => m.role === "user");
          const written = writtenCall(said, offered.specs, lastAsked && typeof lastAsked.content === "string" ? lastAsked.content.slice(-1500) : "");
          if (written) { wanted.push(written); said = held = ""; if (got) yield { type: "reset" }; got = false; }
        }
        if (toolsOn) wanted.forEach((c) => understood(c, offered.specs));
        if (held) { got = true; yield { type: "text", text: held }; held = ""; }
        if (toolsOn && wanted.length) {
          rounds += 1;
          if (got) yield { type: "reset" };    // "let me look…" is replaced by the real answer
          wanted.forEach((c, i) => { if (!c.id) c.id = `call_${rounds}_${i}`; });
          const asked = { role: "assistant", tool_calls: wanted };
          if (said.trim()) asked.content = said;
          madeBy.set(asked, t.model);
          convo.push(asked);
          let finished = 0;
          if (wanted.every((c) => c.function.name === "make_pdf")) pdfRounds += 1;   // parts of one long file
          for (const c of wanted) {
            let args = null;
            try { args = JSON.parse(c.function.arguments || "{}"); } catch (_) {
              const raw = c.function.arguments.trim();
              if (c.function.name === "run_python" && !/^[{[]/.test(raw)) args = { code: raw };   // the code itself
              // what goes back to a brain is always sound JSON: some services refuse the whole chat over a broken request
              c.function = { ...c.function, arguments: JSON.stringify(args || { not_json: raw.slice(0, 300) }) };
            }
            // the brain needn't read the document again in every later round: it is already in the file
            if (args && c.function.name === "make_pdf" && typeof args.content === "string") {
              const short = { ...args, content: outline(args.content) };
              c.function = { ...c.function, arguments: JSON.stringify(short) };
            }
            yield { type: "tool", name: c.function.name, args: args || {} };
            let result;
            if (!args || typeof args !== "object") result = { error: "the arguments were not valid JSON" };
            else {
              try { result = await offered.run(c.function.name, args, { signal }); } catch (e) {
                if (signal && signal.aborted) throw e;
                result = { error: String((e && e.message) || e) };
              }
            }
            if (result && result.finished) finished += 1;
            const out = typeof result === "string" ? result : JSON.stringify(result);
            convo.push({ role: "tool", tool_call_id: c.id, content: String(out).slice(0, MAX_TOOL_TEXT) });
            yield { type: "tool_done", name: c.function.name };
          }
          if (finished === wanted.length) {
            // the file is done: one short line, no extra round (that would only repeat it, and cost time)
            const before = said.trim().length > 200 ? said.trim() + "\n\n" : "";
            yield { type: "text", text: before + NOTICES.pdfReady };
            yield { type: "done", provider: t.provider, model: t.model };
            return;
          }
          continue;   // same brain, next round
        }
        yield { type: "done", provider: t.provider, model: t.model };
        return;
      }
    }
    if (limited) {
      const message = limited.plan === "pro" ? t("nLimitPro", { n: limited.limit })
        : t("nLimitFree", { n: limited.limit, pro: limited.pro || 200 });
      yield { type: "error", message, limit: true, plan: limited.plan };
      return;
    }
    yield { type: "error", message: badProvider.size && badProvider.size === new Set(tries.map((t) => t.provider)).size
      ? NOTICES.key : NOTICES.all };
  }

  /** Stark's server says this phone has used its messages for today (not the same as Groq being busy). */
  function dailyLimit(status, text) {
    if (status !== 429) return null;
    try {
      const e = (JSON.parse(text) || {}).error || {};
      return e.code === "daily_limit" ? { plan: e.plan === "pro" ? "pro" : "free", limit: Number(e.limit) || 40 } : null;
    } catch (_) { return null; }
  }

  /* --- the phone's plan on Stark's server: free or subscribed --------------------------------- */

  const device = (settings) => ({ "X-Stark-Device": settings.deviceId });
  const CODE_REASONS = { unknown: "codeUnknown", expired: "codeExpired", used: "codeUsed", bad_code: "codeBad" };

  async function getPlan(settings, fetchFn) {
    if (!SERVER_URL || !settings.deviceId) return null;
    const go = fetchFn || ((u, o) => fetch(u, o));
    try {
      const r = await go(SERVER_URL + "/plan", { headers: device(settings) });
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }

  async function redeem(settings, code, fetchFn) {
    const go = fetchFn || ((u, o) => fetch(u, o));
    let r;
    try {
      r = await go(SERVER_URL + "/redeem", { method: "POST", headers: { "Content-Type": "application/json", ...device(settings) },
        body: JSON.stringify({ code: String(code || "").trim() }) });
    } catch (_) { return { ok: false, message: NOTICES.net }; }
    const data = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, plan: data };
    const reason = ((data && data.error) || {}).code;
    return { ok: false, message: t(CODE_REASONS[reason] || "tryAgain") };
  }

  /** Only for the owner's phone: the owner key goes to this one address and nowhere else. */
  async function makeCodes(ownerKey, count, fetchFn, days = 30) {
    const go = fetchFn || ((u, o) => fetch(u, o));
    let r;
    try {
      r = await go(SERVER_URL + "/owner/codes", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + ownerKey },
        body: JSON.stringify({ count, days }) });
    } catch (_) { return { ok: false, message: NOTICES.net }; }
    if (r.status === 401) return { ok: false, message: t("ownerNotOwner") };
    if (!r.ok) return { ok: false, message: t(r.status === 503 ? "ownerNotReady" : "tryAgain") };
    const data = await r.json().catch(() => ({}));
    return { ok: true, codes: data.codes || [] };
  }

  /* --- speech: what to read aloud ---------------------------------------------------------- */
  const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f\u{2B00}-\u{2BFF}]+/gu;

  function speechChunks(text, limit = 200) {
    const lang0 = ARABIC.test(text) ? "ar" : "en";
    const note = lang0 === "ar" ? " الكود موجود بالشاشة. " : " The code is on the screen. ";
    let t = text
      .replace(/```[\s\S]*?(```|$)/g, note)
      .replace(/\[\[\d+\]\]\(<?[^)\s]*?>?\)/g, "")   // the numbers of a report's sources
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/`/g, "")
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
      .replace(/[*_~|#]+/g, "")
      .replace(EMOJI, "");
    const chunks = [];
    for (let sentence of t.split(/(?<=[.!?؟؛\n])\s+|\n+/)) {
      sentence = sentence.replace(/\s+/g, " ").trim().replace(/^[\s\-:،,]+|[\s\-:،,]+$/g, "");
      if (!/[\p{L}\p{N}]/u.test(sentence)) continue;
      const lang = ARABIC.test(sentence) ? "ar" : "en";
      const pieces = [];
      let current = "";
      for (let word of sentence.split(" ")) {
        while (word.length > limit) {
          if (current) { pieces.push(current); current = ""; }
          pieces.push(word.slice(0, limit));
          word = word.slice(limit);
        }
        const candidate = (current + " " + word).trim();
        if (candidate.length > limit) { pieces.push(current); current = word; } else current = candidate;
      }
      if (current) pieces.push(current);
      for (const piece of pieces) {
        const last = chunks[chunks.length - 1];
        if (last && last.lang === lang && last.text.length + 1 + piece.length <= limit) last.text += " " + piece;
        else chunks.push({ text: piece, lang });
      }
    }
    return chunks;
  }

  /* --- linking with the laptop: settings travel in a QR code ------------------------------- */
  function encodeLink(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /** "…#stark=<data>" (or just the data) -> settings to keep, or null when it is not a Stark code. */
  function decodeLink(text) {
    const m = String(text || "").match(/(?:#|^)stark=([A-Za-z0-9_-]+)/);
    if (!m) return null;
    try {
      const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
      const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      if (!data || data.v !== 1) return null;
      const out = {};
      if (typeof data.groq === "string") out.groqKey = data.groq;
      if (typeof data.gemini === "string") out.geminiKey = data.gemini;
      if (typeof data.name === "string" && data.name.trim()) out.name = data.name.trim().slice(0, 40);
      if (typeof data.voice_ar === "string") out.voiceAr = data.voice_ar;
      if (typeof data.voice_en === "string") out.voiceEn = data.voice_en;
      // the pair's secret: lets this phone send the laptop work (sealed, through the relay)
      if (typeof data.remote === "string" && /^[A-Za-z0-9_-]{43}$/.test(data.remote)) out.remote = data.remote;
      return Object.keys(out).length ? out : null;
    } catch (_) {
      return null;
    }
  }

  const Brain = { wantsBuild, upgradePersonality, resetRest, isLight, recent, DEFAULTS, GROQ_URL, SERVER_URL, GEMINI_URL, GROQ_MODELS, GEMINI_MODELS, systemPrompt, trim, toApi, plan,
    groqAccess, hasBrain,
    kindFor, readStream, answer, speechChunks, encodeLink, decodeLink, NOTICES, getPlan, redeem, makeCodes };
  root.Brain = Brain;
  if (typeof module !== "undefined" && module.exports) module.exports = Brain;
})(typeof window !== "undefined" ? window : globalThis);
