"use strict";

/* PDF files made on the phone. The document is laid out like a printed A4 page (Arabic, tables, equations and all),
   cut into pages between lines, each page drawn to a picture (html2canvas-pro, MIT) and the pictures written into a
   small PDF file by the code below, so it looks exactly as it does in the app on every phone. */
const Pdf = (() => {
  const A4 = { w: 794, h: 1123, pt: [595.28, 841.89] };      // CSS pixels and PDF points
  const MARGIN = { x: 56, top: 60, bottom: 74 };
  const SCALE = 2;

  /** Where pages end: the lowest point on each page that cuts through no line. rects: [{top, bottom}] */
  function cuts(rects, total, pageH) {
    const sorted = rects.filter((r) => r.bottom > r.top).sort((a, b) => a.top - b.top);
    const safe = (y) => !sorted.some((r) => r.top < y - 0.5 && r.bottom > y + 0.5);
    const ends = [...new Set(sorted.map((r) => r.bottom))].sort((a, b) => a - b);
    const out = [];
    let top = 0;
    while (total - top > pageH) {
      const limit = top + pageH;
      let cut = 0;
      for (let i = ends.length - 1; i >= 0; i--) {
        const y = ends[i];
        if (y > limit || y <= top + pageH * 0.3) continue;   // keep pages reasonably full
        const roomy = Math.min(y + 2, limit);
        if (safe(roomy)) { cut = roomy; break; }
        if (safe(y)) { cut = y; break; }
      }
      if (!cut) cut = limit;                                  // taller than a page: cut where we must
      out.push([top, cut]);
      top = cut;
    }
    out.push([top, Math.max(top, total)]);
    return out;
  }

  /* ---------- the PDF file ---------- */
  const latin = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  function utf16hex(s) {
    let h = "FEFF";
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (c > 0xffff) {
        const v = c - 0x10000;
        h += (0xd800 + (v >> 10)).toString(16).padStart(4, "0") + (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, "0");
      } else h += c.toString(16).padStart(4, "0");
    }
    return "<" + h.toUpperCase() + ">";
  }

  /** One A4 page per JPEG picture. pages: [{jpeg: Uint8Array, w, h}] → the file's bytes. */
  function build(pages, { title = "Stark" } = {}) {
    const [W, H] = A4.pt;
    const chunks = [], offsets = [];
    let size = 0;
    const put = (b) => { const bytes = typeof b === "string" ? latin(b) : b; chunks.push(bytes); size += bytes.length; };
    const obj = (n, body) => { offsets[n] = size; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
    put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const first = 4, kids = pages.map((_, i) => `${first + i * 3} 0 R`).join(" ");
    obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
    obj(2, () => put(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
    obj(3, () => put(`<< /Title ${utf16hex(title)} /Producer (Stark) /Creator (Stark) >>`));
    pages.forEach((p, i) => {
      const n = first + i * 3;
      obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
      const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(n + 1, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
      obj(n + 2, () => {
        put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
        put(p.jpeg);
        put("\nendstream");
      });
    });
    const count = first + pages.length * 3;
    const xref = size;
    let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let n = 1; n < count; n++) table += String(offsets[n]).padStart(10, "0") + " 00000 n \n";
    put(table + `trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }

  /** A name that works on every phone: letters of any language, digits, spaces, . _ - */
  function fileName(title) {
    const base = String(title || "").replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim()
      .slice(0, 60).trim();
    return (base || "Stark") + ".pdf";
  }

  /** The document's title: its first heading, or its first line. */
  function titleOf(markdown) {
    const text = String(markdown || "");
    const h = text.match(/^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/m);
    const line = (h ? h[1] : text.split("\n").find((l) => l.trim()) || "").replace(/[*_`#>$\\]/g, "").trim();
    return line.slice(0, 50) || "Stark";
  }

  /* ---------- making it in the page ---------- */
  let loading = null;
  let base = "vendor/";
  const setBase = (b) => { base = b; };
  function loadDrawer() {
    if (typeof window !== "undefined" && window.html2canvas) return Promise.resolve();
    if (typeof window !== "undefined" && window.Loader) return window.Loader.script(base + "html2canvas-pro.min.js", { ready: () => window.html2canvas });
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = base + "html2canvas-pro.min.js";
        s.onload = () => resolve();
        s.onerror = () => { loading = null; reject(new Error("drawer")); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  const arabicShare = (t) => {
    const ar = (t.match(/[\u0600-\u06FF]/g) || []).length, en = (t.match(/[A-Za-z]/g) || []).length;
    return ar >= en * 0.5 && ar > 0;
  };

  function lineRects(root, base) {
    const out = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (!n.nodeValue.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.height > 0) out.push({ top: r.top - base, bottom: r.bottom - base });
    }
    root.querySelectorAll("img, svg, hr, .katex, .katex-display, tr").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 0) out.push({ top: r.top - base, bottom: r.bottom - base });
    });
    // boxes and the title band stay whole when they fit on a page; a heading stays with what follows it
    const page = A4.h - MARGIN.top - MARGIN.bottom;
    root.querySelectorAll(".call, .pdf-cover").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.height < page * 0.45) out.push({ top: r.top - base, bottom: r.bottom - base });
    });
    root.querySelectorAll("h1, h2, h3").forEach((h) => {
      const r = h.getBoundingClientRect(), next = h.nextElementSibling;
      const after = next ? Math.min(next.getBoundingClientRect().bottom, next.getBoundingClientRect().top + 60) : r.bottom;
      out.push({ top: r.top - base, bottom: Math.max(r.bottom, after) - base });
    });
    return out;
  }

  /* colours: an accent for headings and lines on a light page; a soft off-white unless the user chose one */
  const PAPER = "#fdfcf8", ACCENT = "#0d3347", INK = "#111111";   // the writing is black, easy to read
  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((pa >> s) & 255) * t + ((pb >> s) & 255) * (1 - t));
    return "#" + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0");
  }
  const okHex = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ""));

  /** The title band on the first page: the title, a short line under it if the document starts with one, and the date. */
  function cover(doc, title) {
    const h1 = doc.querySelector(":scope > h1");
    if (!h1 || h1 !== doc.firstElementChild) return;
    const band = document.createElement("div");
    band.className = "pdf-cover";
    h1.replaceWith(band);
    band.appendChild(h1);
    const next = band.nextElementSibling;
    if (next && next.tagName === "P" && next.textContent.length < 220 && !next.classList.contains("call")) {
      next.classList.add("pdf-sub");
      band.appendChild(next);
    }
    const meta = document.createElement("p");
    meta.className = "pdf-meta";
    meta.textContent = "Stark · " + new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    band.appendChild(meta);
  }

  /* The drawer copies the page into a hidden frame and draws the copy. On the iPhone that copy may not get the app's
     stylesheet (it then drew pale text in a narrow column, and the same first page again), so the rules are handed to
     the copy as text, and the few that matter most are also set on the elements themselves. */
  function pageCss() {
    let css = "";
    for (const sheet of Array.from(document.styleSheets)) {
      try { for (const r of Array.from(sheet.cssRules)) css += r.cssText + "\n"; } catch (_) { /* another site's sheet */ }
    }
    return css;
  }

  const jpegBytes = (dataUrl) => {
    const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  };

  /** Lays the document out on A4 pages and makes the PDF. render(target, markdown) formats it like the chat does.
      → {blob, name, pages: [picture of each page]} */
  async function make({ title, markdown, render, onPage, accent, paper, text: textColor }) {
    accent = okHex(accent) ? accent : ACCENT;
    paper = okHex(paper) ? paper : PAPER;
    const ink = okHex(textColor) ? textColor : INK;
    const css = pageCss();
    await loadDrawer();
    let text = String(markdown || "");
    if (!/^\s{0,3}#\s/.test(text) && title) text = "# " + title + "\n\n" + text;
    if (window.MathText && MathText.has(text)) await MathText.load();
    const host = document.createElement("div");
    host.className = "pdf-host";
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:682px;pointer-events:none;color-scheme:light";
    const view = document.createElement("div");
    view.className = "pdf-view";
    view.style.cssText = "width:682px;overflow:hidden";
    const doc = document.createElement("div");
    doc.className = "pdf-doc";
    doc.style.cssText = "width:682px;color:" + ink + ";display:flow-root";
    doc.dir = arabicShare(text) ? "rtl" : "ltr";
    doc.style.setProperty("--pdf-accent", accent);
    doc.style.setProperty("--pdf-paper", paper);
    doc.style.setProperty("--pdf-tint", mix(accent, paper, 0.12));
    doc.style.setProperty("--pdf-line", mix(accent, paper, 0.35));
    view.style.background = paper;
    render(doc, text);
    cover(doc, title || titleOf(text));
    view.appendChild(doc);
    host.appendChild(view);
    document.body.appendChild(host);
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const base = doc.getBoundingClientRect().top;
      const total = Math.ceil(doc.getBoundingClientRect().height);
      const pageH = A4.h - MARGIN.top - MARGIN.bottom;
      const slices = cuts(lineRects(doc, base), total, pageH);
      const pictures = [], pages = [];
      for (let i = 0; i < slices.length; i++) {
        const [a, b] = slices[i];
        view.style.height = Math.max(1, Math.ceil(b - a)) + "px";
        doc.style.marginTop = -a + "px";
        const shot = await window.html2canvas(view, {
          scale: SCALE, backgroundColor: paper, logging: false,
          onclone: (copy) => {
            const st = copy.createElement("style");
            st.textContent = css;
            (copy.head || copy.documentElement).appendChild(st);
            const h = copy.querySelector(".pdf-host");
            if (h) h.style.left = "0px";
          },
        });
        const page = document.createElement("canvas");
        page.width = A4.w * SCALE;
        page.height = A4.h * SCALE;
        const ctx = page.getContext("2d");
        ctx.fillStyle = paper;
        ctx.fillRect(0, 0, page.width, page.height);
        ctx.drawImage(shot, MARGIN.x * SCALE, MARGIN.top * SCALE);
        ctx.fillStyle = mix(accent, paper, 0.55);
        ctx.font = `${11 * SCALE}px "Plex Arabic", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(`${i + 1} / ${slices.length}`, (A4.w / 2) * SCALE, (A4.h - 34) * SCALE);
        if (i > 0) {   // the title at the top of every later page, with a thin line under it
          const rtl = doc.dir === "rtl";
          ctx.direction = rtl ? "rtl" : "ltr";
          ctx.textAlign = rtl ? "right" : "left";
          ctx.fillText(String(title || titleOf(text)).slice(0, 80), (rtl ? A4.w - MARGIN.x : MARGIN.x) * SCALE, 34 * SCALE);
          ctx.fillStyle = mix(accent, paper, 0.25);
          ctx.fillRect(MARGIN.x * SCALE, 42 * SCALE, (A4.w - 2 * MARGIN.x) * SCALE, 1 * SCALE);
        }
        const url = page.toDataURL("image/jpeg", 0.9);
        pictures.push(url);
        pages.push({ jpeg: jpegBytes(url), w: page.width, h: page.height });
        if (onPage) onPage(i + 1, slices.length);
      }
      const bytes = build(pages, { title: title || titleOf(text) });
      return { blob: new Blob([bytes], { type: "application/pdf" }), name: fileName(title || titleOf(text)), pages: pictures };
    } finally {
      host.remove();
    }
  }

  return { cuts, build, fileName, titleOf, make, setBase, mix, A4 };
})();
if (typeof window !== "undefined") window.Pdf = Pdf;
if (typeof module !== "undefined" && module.exports) module.exports = Pdf;
