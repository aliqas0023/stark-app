"use strict";

/* Word, Excel and PowerPoint files, and charts, made on the phone from what the brain wrote. Each library (all MIT) is
   loaded the first time it is needed. Arabic documents are right-to-left in Word, Excel and PowerPoint. */
const Office = (() => {
  let base = "vendor/";
  const setBase = (b) => { base = b; };
  const loading = {};
  function load(file, global) {
    if (window[global]) return Promise.resolve(window[global]);
    if (window.Loader) return window.Loader.script(base + file, { ready: () => window[global] }).then(() => window[global]);
    if (!loading[file]) {
      loading[file] = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = base + file;
        s.onload = () => resolve(window[global]);
        s.onerror = () => { delete loading[file]; reject(new Error("could not load " + file)); };
        document.head.appendChild(s);
      });
    }
    return loading[file];
  }

  const MIME = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  };
  const KINDS = Object.keys(MIME);
  const arabic = (t) => {
    const ar = (String(t).match(/[\u0600-\u06FF]/g) || []).length, en = (String(t).match(/[A-Za-z]/g) || []).length;
    return ar > 0 && ar >= en * 0.3;
  };
  const okHex = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ""));
  const hex6 = (c, fallback) => (okHex(c) ? c.slice(1).toUpperCase() : fallback);
  function fileName(title, kind) {
    const b = String(title || "").replace(/\.(docx|xlsx|pptx|pdf)$/i, "").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ")
      .trim().slice(0, 60).trim();
    return (b || "Stark") + "." + kind;
  }

  /* ---------- Word ---------- */
  // inline Markdown → plain runs (bold, italic, code); math keeps its TeX without the dollar signs
  function inlineRuns(D, tokens, rtl, style = {}) {
    const out = [];
    for (const tk of tokens || []) {
      if (tk.type === "strong") out.push(...inlineRuns(D, tk.tokens, rtl, { ...style, bold: true }));
      else if (tk.type === "em") out.push(...inlineRuns(D, tk.tokens, rtl, { ...style, italics: true }));
      else if (tk.type === "codespan") out.push(new D.TextRun({ text: tk.text, font: "Consolas", ...style }));
      else if (tk.type === "link") out.push(...inlineRuns(D, tk.tokens, rtl, { ...style, color: "0B6C8F", underline: {} }));
      else if (tk.type === "br") out.push(new D.TextRun({ text: "", break: 1 }));
      else if (tk.tokens) out.push(...inlineRuns(D, tk.tokens, rtl, style));
      else {
        const text = String(tk.text || tk.raw || "").replace(/\$\$?([^$]+)\$\$?/g, "$1").replace(/\\\(|\\\)|\\\[|\\\]/g, "")
          .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        if (text) out.push(new D.TextRun({ text, rightToLeft: rtl, ...style }));
      }
    }
    return out;
  }

  async function docx({ title, markdown, accent }) {
    const D = await load("docx.iife.js", "docx");
    const md = String(markdown || "");
    const rtl = arabic(md);
    const colour = hex6(accent, "0D3347");
    const para = (opts) => new D.Paragraph({ bidirectional: rtl, alignment: rtl ? D.AlignmentType.RIGHT : D.AlignmentType.LEFT, ...opts });
    const blocks = [];
    const walk = (tokens, quote = false) => {
      for (const tk of tokens) {
        if (tk.type === "heading") {
          const level = [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3][Math.min(tk.depth, 3) - 1];
          blocks.push(para({ heading: level, children: inlineRuns(D, tk.tokens, rtl, { color: colour, bold: true }),
            spacing: { before: tk.depth === 1 ? 0 : 280, after: 120 } }));
        } else if (tk.type === "paragraph" || tk.type === "text") {
          const runs = inlineRuns(D, tk.tokens || [tk], rtl);
          blocks.push(para(quote ? { children: runs, shading: { fill: "EEF3F6" }, indent: rtl ? { right: 240 } : { left: 240 },
            border: rtl ? { right: { style: D.BorderStyle.SINGLE, size: 18, color: colour, space: 8 } }
              : { left: { style: D.BorderStyle.SINGLE, size: 18, color: colour, space: 8 } }, spacing: { after: 80 } }
            : { children: runs, spacing: { after: 120 } }));
        } else if (tk.type === "list") {
          tk.items.forEach((item, i) => {
            const runs = [new D.TextRun({ text: tk.ordered ? `${(Number(tk.start) || 1) + i}. ` : "• ", bold: true, color: colour, rightToLeft: rtl })]
              .concat(inlineRuns(D, item.tokens.flatMap((t) => t.tokens || [t]), rtl));
            blocks.push(para({ children: runs, indent: rtl ? { right: 360 } : { left: 360 }, spacing: { after: 60 } }));
          });
        } else if (tk.type === "blockquote") {
          walk(tk.tokens.map((t) => (t.type === "paragraph" ? { ...t, tokens: (t.tokens || []).filter((x) => !/^\[![A-Za-z]+\]$/.test(String(x.text || "").trim())) } : t)), true);
        } else if (tk.type === "code") {
          String(tk.text).split("\n").forEach((line) => blocks.push(new D.Paragraph({ children: [new D.TextRun({ text: line || " ", font: "Consolas", size: 19 })],
            shading: { fill: "F3F6F8" }, spacing: { after: 0 } })));
          blocks.push(para({ children: [] }));
        } else if (tk.type === "table") {
          const cell = (cells, head) => new D.TableCell({
            children: [para({ children: inlineRuns(D, cells.tokens, rtl, head ? { bold: true, color: colour } : {}) })],
            shading: head ? { fill: "EAF1F5" } : undefined,
          });
          const rows = [new D.TableRow({ tableHeader: true, children: tk.header.map((c) => cell(c, true)) })]
            .concat(tk.rows.map((r) => new D.TableRow({ children: r.map((c) => cell(c, false)) })));
          blocks.push(new D.Table({ rows, width: { size: 100, type: D.WidthType.PERCENTAGE }, visuallyRightToLeft: rtl }));
          blocks.push(para({ children: [] }));
        } else if (tk.type === "hr") {
          blocks.push(para({ children: [], border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: "C9D4DB", space: 4 } } }));
        }
      }
    };
    const tokens = window.marked.lexer(md);
    if (!tokens.some((t) => t.type === "heading" && t.depth === 1) && title) walk(window.marked.lexer("# " + title));
    walk(tokens);
    const doc = new D.Document({
      creator: "Stark", title: String(title || ""),
      styles: { default: { document: { run: { font: rtl ? "Arial" : "Calibri", size: 23, rightToLeft: rtl } } } },
      sections: [{ properties: { bidi: rtl }, children: blocks }],
    });
    return D.Packer.toBlob(doc);
  }

  /* ---------- Excel ---------- */
  function cellValue(v) {
    if (typeof v === "string" && v.startsWith("=") && v.length > 1) return { formula: v.slice(1) };
    if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
    return v === null || v === undefined ? "" : v;
  }
  async function xlsx({ title, sheets, accent }) {
    const ExcelJS = await load("exceljs.min.js", "ExcelJS");
    const wb = new ExcelJS.Workbook();
    wb.creator = "Stark";
    const colour = "FF" + hex6(accent, "0D3347");
    const list = Array.isArray(sheets) && sheets.length ? sheets : [{ name: title || "Sheet1", rows: [] }];
    const used = new Set();
    for (const sh of list) {
      let name = String(sh.name || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet";
      while (used.has(name)) name = name.slice(0, 28) + " " + used.size;
      used.add(name);
      const rows = Array.isArray(sh.rows) ? sh.rows : [];
      const columns = Array.isArray(sh.columns) ? sh.columns : null;
      const rtl = arabic(JSON.stringify([columns, rows.slice(0, 20)]));
      const ws = wb.addWorksheet(name, { views: [{ rightToLeft: rtl, state: columns ? "frozen" : "normal", ySplit: columns ? 1 : 0 }] });
      if (columns) {
        const head = ws.addRow(columns.map(String));
        head.eachCell((c) => {
          c.font = { bold: true, color: { argb: "FFFFFFFF" } };
          c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: colour } };
          c.alignment = { vertical: "middle", horizontal: "center" };
        });
      }
      for (const r of rows) ws.addRow((Array.isArray(r) ? r : [r]).map(cellValue));
      const width = Math.max(columns ? columns.length : 0, ...rows.map((r) => (Array.isArray(r) ? r.length : 1)), 1);
      for (let i = 1; i <= width; i++) {
        let w = 8;
        ws.getColumn(i).eachCell({ includeEmpty: false }, (c) => { w = Math.max(w, String(c.value && c.value.formula ? "0000000000" : c.value).length + 2); });
        ws.getColumn(i).width = Math.min(w, 60);
      }
    }
    const buf = await wb.xlsx.writeBuffer();
    return new Blob([buf], { type: MIME.xlsx });
  }

  /* ---------- PowerPoint ---------- */
  async function pptx({ title, slides, accent }) {
    const Pptx = await load("pptxgen.bundle.js", "PptxGenJS");
    const deck = new Pptx();
    deck.layout = "LAYOUT_WIDE";
    deck.author = "Stark";
    deck.title = String(title || "");
    const colour = hex6(accent, "0D3347");
    const all = Array.isArray(slides) ? slides : [];
    const rtl = arabic(JSON.stringify([title, all.slice(0, 5)]));
    const align = rtl ? "right" : "left";
    const font = rtl ? "Arial" : "Calibri";
    const cover = deck.addSlide();
    cover.background = { color: colour };
    cover.addText(String(title || "Stark"), { x: 0.7, y: 2.4, w: 11.9, h: 1.6, fontSize: 40, bold: true, color: "FFFFFF", align, fontFace: font, rtlMode: rtl });
    cover.addText("Stark", { x: 0.7, y: 4.1, w: 11.9, h: 0.6, fontSize: 16, color: "DDE6EC", align, fontFace: font });
    for (const sl of all) {
      const s = deck.addSlide();
      s.background = { color: "FFFFFF" };
      s.addShape("rect", { x: 0, y: 0, w: 13.33, h: 0.18, fill: { color: colour }, line: { color: colour } });
      s.addText(String(sl.title || ""), { x: 0.6, y: 0.45, w: 12.1, h: 0.9, fontSize: 30, bold: true, color: colour, align, fontFace: font, rtlMode: rtl });
      const bullets = (Array.isArray(sl.bullets) ? sl.bullets : String(sl.bullets || "").split("\n")).filter((b) => String(b).trim());
      if (bullets.length) {
        s.addText(bullets.map((b) => ({ text: String(b).replace(/^[-•*]\s*/, ""), options: { bullet: { indent: 18 }, paraSpaceAfter: 10 } })),
          { x: 0.7, y: 1.55, w: 11.9, h: 5.4, fontSize: 21, color: "1F2A33", align, valign: "top", fontFace: font, rtlMode: rtl });
      }
      if (sl.notes) s.addNotes(String(sl.notes));
    }
    return deck.write({ outputType: "blob" });
  }

  /* ---------- charts ---------- */
  const PALETTE = ["#2f6fb0", "#d4882b", "#2f9e6b", "#c0504d", "#7a5cc9", "#1e9aa8", "#a36a2f", "#5d6a75"];
  /** → a JPEG picture (base64, no prefix) of the chart. */
  async function chart({ type = "bar", title = "", labels = [], series = [] }) {
    const Chart = await load("chart.umd.min.js", "Chart");
    const kind = ["bar", "line", "pie", "doughnut", "scatter", "radar"].includes(type) ? type : "bar";
    const canvas = document.createElement("canvas");
    canvas.width = 1000; canvas.height = 640;
    canvas.style.cssText = "position:fixed;left:-10000px;top:0;width:1000px;height:640px";
    document.body.appendChild(canvas);
    try {
      const round = kind === "pie" || kind === "doughnut";
      const datasets = (Array.isArray(series) ? series : []).map((s, i) => ({
        label: String(s.name || ""),
        data: kind === "scatter" ? (s.points || []).map((p) => ({ x: Number(p[0]), y: Number(p[1]) })) : (s.values || []).map(Number),
        backgroundColor: round ? (labels || []).map((_, j) => PALETTE[j % PALETTE.length]) : PALETTE[i % PALETTE.length] + (kind === "line" ? "33" : "dd"),
        borderColor: round ? "#ffffff" : PALETTE[i % PALETTE.length],
        borderWidth: kind === "line" ? 3 : 1, tension: 0.25, fill: kind === "line" && series.length === 1,
      }));
      const c = new Chart(canvas.getContext("2d"), {
        type: kind,
        data: { labels: (labels || []).map(String), datasets },
        options: {
          responsive: false, animation: false, devicePixelRatio: 1,
          plugins: { title: { display: !!title, text: String(title), font: { size: 22, weight: "bold" }, color: "#17222c" },
            legend: { display: round || datasets.length > 1, labels: { font: { size: 15 } } } },
          scales: round || kind === "radar" ? {} : { x: { ticks: { font: { size: 14 } } }, y: { ticks: { font: { size: 14 } }, beginAtZero: kind === "bar" } },
        },
        plugins: [{ id: "paper", beforeDraw: (ch) => { const g = ch.ctx; g.save(); g.fillStyle = "#ffffff"; g.fillRect(0, 0, ch.width, ch.height); g.restore(); } }],
      });
      const url = canvas.toDataURL("image/jpeg", 0.92);
      c.destroy();
      return url.split(",")[1];
    } finally {
      canvas.remove();
    }
  }

  /* ---------- reading what people attach ---------- */
  async function readXlsx(bytes) {
    const ExcelJS = await load("exceljs.min.js", "ExcelJS");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    const parts = [];
    wb.eachSheet((ws) => {
      const lines = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals = row.values.slice(1).map((v) => (v && typeof v === "object" ? (v.result ?? v.text ?? (v.richText ? v.richText.map((r) => r.text).join("") : "")) : v ?? ""));
        lines.push(vals.join("\t"));
      });
      parts.push(`## ${ws.name}\n${lines.join("\n")}`);
    });
    return { text: parts.join("\n\n") };
  }
  async function readPptx(bytes) {
    const JSZip = await load("jszip.min.js", "JSZip");
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const out = [];
    for (const [i, n] of names.entries()) {
      const xml = await zip.file(n).async("string");
      const paras = xml.split(/<\/a:p>/).map((p) => (p.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((t) => t.slice(5, -6)).join("")).filter(Boolean);
      out.push(`## Slide ${i + 1}\n${paras.join("\n")}`);
    }
    return { text: out.join("\n\n"), pages: names.length };
  }

  /** Makes the file → {blob, name}. */
  async function make(d) {
    const kind = d.kind;
    const blob = kind === "docx" ? await docx(d) : kind === "xlsx" ? await xlsx(d) : kind === "pptx" ? await pptx(d) : null;
    if (!blob) throw new Error("unknown kind " + kind);
    return { blob: blob.type ? blob : new Blob([blob], { type: MIME[kind] }), name: fileName(d.title, kind) };
  }

  return { make, chart, readXlsx, readPptx, fileName, setBase, KINDS, MIME, _arabic: arabic };
})();
if (typeof window !== "undefined") window.Office = Office;
if (typeof module !== "undefined" && module.exports) module.exports = Office;
