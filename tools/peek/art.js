/* Stark's cute characters, drawn as vectors. Every one can turn its head, look around, blink, think, laugh and be sad:
   nearer parts slide more than farther ones, so the head seems to turn. draw(kind, pose) gives an SVG of 360 x 360. */
"use strict";
let uid = 0;
const n = (x) => Math.round(x * 100) / 100;
const P = (d, fill, o = {}) => `<path d="${d}" fill="${fill || "none"}"${o.s ? ` stroke="${o.s}" stroke-width="${o.w || 3}" stroke-linecap="round" stroke-linejoin="round"` : ""}${o.a != null ? ` opacity="${o.a}"` : ""}${o.t ? ` transform="${o.t}"` : ""}/>`;
const E = (x, y, rx, ry, fill, o = {}) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}"${o.s ? ` stroke="${o.s}" stroke-width="${o.w || 3}"` : ""}${o.a != null ? ` opacity="${o.a}"` : ""}${o.t ? ` transform="${o.t}"` : ""}/>`;
const G = (t, ...x) => `<g transform="${t}">${x.join("")}</g>`;
const at = (x, y) => `translate(${n(x)} ${n(y)})`;
const both = (f) => [-1, 1].map((s) => f(s)).join("");
const lin = (a, b, x1 = 0, y1 = 0, x2 = 0, y2 = 1) => { const id = "g" + ++uid; return [`url(#${id})`, `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`]; };
const rad = (stops, cx = .5, cy = .5, r = .5) => { const id = "g" + ++uid; return [`url(#${id})`, `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</radialGradient>`]; };
const mix = (a, b, t) => { const h = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); const x = h(a), y = h(b); return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join(""); };

// ---------- the face ----------
const FACE = "M96 152C95 88 129 56 180 56S265 88 264 152C264 190 252 216 226 234 210 245 195 249 180 249S150 245 134 234C108 216 96 190 96 152Z";
function eye(s, c, p) {
  // drawn for the right-hand eye; the other one is its mirror. `s`: -1 left, 1 right (of the picture)
  const id = "c" + ++uid, W = c.eyeW || 23, H = c.eyeH || 27, far = Math.sign(p.yaw) === s ? 1 - .2 * Math.abs(p.yaw) : 1 + .02 * Math.abs(p.yaw);
  const ink = (p.joy || p.blink > .6) && c.closed || c.lash || "#2A1A1C", lw = c.lashW || 5.5; let out = "";
  if (c.shadow) out += P(`M${-W - 3} 3C${-W - 2} ${-H * 1.25} ${W * .8} ${-H * 1.45} ${W + 9} -9 ${W * .9} ${-H * .5} ${-W * .4} ${-H * .9} ${-W - 3} 3Z`, c.shadow, { a: .75 }) + P(`M${-W * .5} ${H * .86}Q${W * .5} ${H * 1.12} ${W + 3} ${H * .1}Q${W * .6} ${H * .8} ${-W * .5} ${H * .86}Z`, c.shadow, { a: .4 });
  if (p.joy) {
    out += P(`M${-W + 1} 7Q0 ${-H * .82} ${W - 1} 6`, "none", { s: ink, w: lw + 1 }) + (c.wing ? P(`M${W - 3} 4l9 -7M${W - 7} -3l7 -8`, "none", { s: ink, w: 3.6 }) : "");
    return G(`${at(s * 40, 0)} scale(${n(s * far)} 1)`, out);
  }
  if (p.blink > .6) {
    out += P(`M${-W + 1} 3Q0 ${H * .62} ${W - 1} 2`, "none", { s: ink, w: lw }) + (c.wing ? P(`M${W - 4} 5l8 5M${W - 11} 10l5 7M-3 14l1 7`, "none", { s: ink, w: 3 }) : "");
    return G(`${at(s * 40, 0)} scale(${n(s * far)} 1)`, out);
  }
  const lid = p.sad ? 5 : 0, up = p.wide ? -2.5 : 0;
  const white = `M${-W} ${5 + lid * .2}C${-W + 1} ${-H * .92 + up + lid * .3} ${W * .72} ${-H * 1.14 + up + lid * 1.4} ${W} ${-1 + lid}C${W * .98} ${H * .8} ${-W * .62} ${H * 1.05} ${-W} ${5 + lid * .2}Z`;
  const gx = (p.gx * 8) * s, gy = p.gy * 8, R = c.irisR || 17.5;
  const [ig, idef] = lin(mix(c.iris, "#000000", .42), mix(c.iris, "#ffffff", .32));
  out += `<defs><clipPath id="${id}"><path d="${white}"/></clipPath>${idef}</defs>` + P(white, "#FFFDFC");
  out += `<g clip-path="url(#${id})">` + G(at(gx - 1, gy + 1), E(0, 0, R, R * 1.14, ig, { s: mix(c.iris, "#000000", .62), w: 2.6 }), E(0, 1.5, R * .53, R * .64, "#140C12"),
    `<path d="M${-R * .72} ${R * .42}A${R * .85} ${R * .95} 0 0 0 ${R * .72} ${R * .42}" fill="none" stroke="${mix(c.iris, "#ffffff", .62)}" stroke-width="3.4" stroke-linecap="round" opacity=".6"/>`,
    G(`scale(${s} 1)`, E(-R * .34, -R * .46, R * .34, R * .38, "#fff"), E(R * .4, R * .44, R * .16, R * .17, "#fff", { a: .95 }), E(R * .5, -R * .36, R * .1, R * .1, "#fff", { a: .8 }))) +
    P(`M${-W - 4} ${-H * 1.3}H${W + 6}V${-H * .46 + lid}Q0 ${-H * .86 + lid} ${-W - 4} ${-H * .1}Z`, "#3A2030", { a: .2 }) + "</g>";
  // the upper lash line, thicker toward the outside, with a wing
  const y0 = 5 + lid * .2, y1 = -1 + lid;
  out += P(`M${-W - 1.5} ${y0 + 1}C${-W} ${-H * .98 + up + lid * .3} ${W * .72} ${-H * 1.22 + up + lid * 1.4} ${W + (c.wing ? 9 : 1.5)} ${y1 - (c.wing ? 9 : 0)}C${W + 4} ${y1 - 1} ${W + 1} ${y1 + 2} ${W - .5} ${y1 + 1}C${W * .7} ${-H * (c.wing ? 1.02 : .98) + up + lid * 1.4} ${-W * .82} ${-H * .82 + up + lid * .3} ${-W - 1.5} ${y0 + 1}Z`, ink, { s: ink, w: 1.4 });
  if (c.wing) out += P(`M${W * .84} ${-H * .42 + lid * 1.2}l9 -5.500`, "none", { s: ink, w: 2.8 });
  out += P(`M${-W * .55} ${H * .78}Q${W * .3} ${H * .92} ${W * .82} ${H * .42}`, "none", { s: ink, w: 1.8, a: c.wing ? .55 : .35 });
  out += P(`M${-W * .72} ${-H * .82 + up}Q0 ${-H * 1.42 + up} ${W * .88} ${-H * .82 + up}`, "none", { s: mix(c.skin, "#7a3b34", .42), w: 2, a: .55 });
  return G(`${at(s * 40, 0)} scale(${n(s * far)} 1)`, out);
}
function brow(s, c, p) {
  const far = Math.sign(p.yaw) === s ? 1 - .16 * Math.abs(p.yaw) : 1, lift = (p.brow || 0) * -7, r = p.sad ? 17 : p.think ? (s > 0 ? -9 : 5) : c.browR || 0, y = (c.browY || -41) + lift - (p.think && s > 0 ? 5 : 0), t = c.browT || 1;
  return G(`${at(s * 41, y)} scale(${n(s * far)} 1) rotate(${r})`, P(`M-19 ${4 * t}C-10 ${-5 * t} 6 ${-8 * t} 21 ${-1}C8 ${-3} -6 ${1.500 * t} -17 ${9 * t}Q-22 ${8 * t} -19 ${4 * t}Z`, c.brow, { s: c.brow, w: 1.4 }));
}
function mouth(c, p) {
  const L = c.lips, D = mix(L, "#3a0a18", .55), fem = c.fem; let k = p.mouth || "smile";
  if (k === "laugh" || k === "laugh2") {
    const h = k === "laugh2" ? 23 : 17, id = "c" + ++uid, d = `M-17 -3Q0 2 17 -3C19 ${h * .6} 10 ${h} 0 ${h}S-19 ${h * .6} -17 -3Z`;
    return `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs>` + P(d, "#8A2B3E") + `<g clip-path="url(#${id})">` + E(0, h + 1, 13, h * .5, "#F0788A") + P(`M-22 -8H22V${h * .1}Q0 ${h * .3} -22 ${h * .1}Z`, "#fff") + "</g>" + P(d, "none", { s: fem ? L : D, w: fem ? 3.4 : 3 });
  }
  if (k === "oh") return E(0, 4, 6.5, 8, "#6B1B2C", { s: fem ? L : D, w: fem ? 4 : 2.8 });
  if (k === "hmm") return fem ? P("M-12 3Q-4 -4 1 -1T13 0Q4 9 -3 8T-12 3Z", L) + P("M-12 3Q0 1 13 0", "none", { s: D, w: 2 }) : P("M-11 4Q0 -2 12 2", "none", { s: D, w: 3.4 });
  if (k === "sad") return fem ? P("M-14 9Q-5 -2 0 1T14 9Q0 6 -14 9Z", L) + P("M-14 9Q0 0 14 9", "none", { s: D, w: 2.2 }) + E(0, 12, 6, 2, L, { a: .6 }) : P("M-13 9Q0 -4 13 9", "none", { s: D, w: 3.6 });
  if (fem) return P("M-17 -1Q-7 -5.500 -3.500 -5T0 -3.500 3.500 -5 17 -1Q9 12 0 12T-17 -1Z", L) + P("M-17 -1Q-7 3 0 2.500T17 -1", "none", { s: D, w: 2.4 }) + E(1, 7.4, 5.5, 1.7, "#fff", { a: .42 }) + P("M-18 -3l-2.500 -1.500M18 -3l2.500 -1.500", "none", { s: D, w: 2.2, a: .7 });
  return P("M-17 -2Q0 12 17 -2", "none", { s: D, w: 3.6 }) + P("M-6 11Q0 13.500 6 11", "none", { s: D, w: 2, a: .28 });
}
function person(c, p) {
  const t = p.yaw, q = p.pitch, sk = c.skin, sd = c.skinD || mix(sk, "#b0503a", .32), out = mix(sk, "#6b2a20", .55);
  const [fg, d1] = rad([[0, mix(sk, "#ffffff", .22)], [.62, sk], [1, mix(sk, "#d0705a", .22)]], .46, .4, .66), [bl, d2] = rad([[0, c.blush || "#FF7F92", .62], [.55, c.blush || "#FF7F92", .3], [1, c.blush || "#FF7F92", 0]]);
  const fid = "f" + ++uid, [ng, d3] = lin(mix(sk, "#a04a3a", .42), sk, 0, 0, 0, 1);
  const feat = at(t * 18, q * 12), hair = at(t * 10, q * 6), back = at(-t * 8, -q * 4), face = at(t * 5, q * 3);
  const parts = c.parts(p);
  const head = `rotate(${n(p.roll)} 180 250)`;
  const eyes = both((s) => eye(s, c, p));
  return `<defs>${d1}${d2}${d3}<clipPath id="${fid}"><path d="${FACE}"/></clipPath></defs>` +
    G(head, G(back, parts.back || "")) +
    G("", P("M158 226C160 262 158 276 146 292H214C202 276 200 262 202 226Z", ng, { s: out, w: 2.6 }), G("translate(180 364) scale(1.04 1.19) translate(-180 -364)", parts.body || "")) +
    G(head, G(back, parts.behind || ""),
      parts.noEars ? "" : both((s) => G(`translate(${n(180 + s * 83 - t * 5)} ${n(178 + q * -2)}) scale(${s} 1)`, P("M-8 -20C6 -26 18 -16 15 2 13 16 2 22 -8 17Z", sk, { s: out, w: 2.6 }), P("M-1 -9C6 -10 8 -2 3 5", "none", { s: sd, w: 2.6 }), parts.ear ? parts.ear(s) : "")),
      G(face, P(FACE, fg, { s: out, w: 2.8 }), `<g clip-path="url(#${fid})">` + G(at(t * 8, q * 3 + 9), `<g opacity=".34" style="filter:brightness(0)">`.replace(' style="filter:brightness(0)"', "") + (parts.shade || "").replace(/@/g, mix(sk, "#8a2f2a", .75)) + "</g>") + G(at(180 + t * 13, 208 + q * 9), both((s) => E(s * 55, 0, 24, 15, bl))) + "</g>"),
      G(feat, c.marks || "", G(at(180, 176), eyes, both((s) => brow(s, c, p))),
        G(at(180 + t * 5, 203), P("M-6 1Q0 6.500 6 1", "none", { s: sd, w: 3.2 }), E(-1, -5, 3.4, 2.2, "#fff", { a: .5 })), G(at(180 + t * 1, 224), mouth(c, p))),
      G(hair, parts.front || ""), G(at(t * 17, q * 7), parts.top || ""));
}

// ---------- the people ----------
const strands = (list, col, w = 2.4, a = .55) => list.map((d) => P(d, "none", { s: col, w, a })).join("");
const WHO = {};
WHO.goth = (p) => {
  const H = "#1C1622", HL = "#4A3A62", O = "#0C0910", V = "#7B46C2", [hg, hd] = lin("#2E2440", "#100C16"), [tip, td] = lin("#17121E", "#8A4FD8", 0, .45, 0, 1), [lk, ld] = lin("#241C30", "#9A5CEB", 0, .5, 0, 1.02), sk = "#F9E9EA";
  const c = { skin: sk, skinD: "#D9A9B4", blush: "#F29BB8", iris: "#8E6BD0", lips: "#6E1F45", brow: "#221A28", browT: .8, browY: -40, lash: "#120C14", lashW: 6, wing: true, shadow: "#6B3C8E", fem: true, irisR: 18 };
  // a tiny heart under one eye
  c.marks = P("M236 206c-3 -5 -9 -1 -5.500 3.500l5.500 5 5.500 -5c3.500 -4.500 -2.500 -8.500 -5.500 -3.500z", "#120C14");
  const lace = Array.from({ length: 9 }, (_, i) => E(120 + i * 15, 306 + Math.abs(i - 4) * -3.2, 8.500, 7, "#15101A", { s: "#3A2E48", w: 1.6 })).join("");
  c.parts = () => ({
    back: `<defs>${hd}${td}${ld}</defs>` + P("M80 150C70 70 118 24 180 24S290 70 280 150C284 220 296 280 292 352 270 362 250 350 240 340H120C110 350 90 362 68 352 64 280 76 220 80 150Z", tip, { s: O, w: 3 }) + strands(["M88 200C84 260 80 300 82 346", "M272 200C276 260 280 300 278 346", "M100 240C98 290 96 320 98 348", "M260 240C262 290 264 320 262 348"], "#B98BF0", 2.6, .5),
    body: P("M70 362C72 322 96 302 132 296 150 306 210 306 228 296 264 302 288 322 290 362Z", "#19141F", { s: O, w: 3 }) + P("M136 292C142 318 218 318 224 292 214 300 146 300 136 292Z", mix(sk, "#d79aa8", .3)) +
      both((s) => G(`translate(180 0) scale(${s} 1)`, P("M72 312C92 318 104 334 107 362H86C84 340 78 322 66 316Z", "#6D3FB0", { a: .95 }), P("M52 306C62 316 68 336 70 362", "none", { s: "#3A2E48", w: 2.4 }))) + lace +
      P("M150 268Q180 282 210 268L211 279Q180 294 149 279Z", "#120D17", { s: O, w: 2 }) + P("M150 270Q180 284 210 270", "none", { s: "#4A3A62", w: 2 }) + G(at(180, 292), E(0, 0, 9, 9, "#D9DCEB", { s: "#8D90A8", w: 1.6 }), E(3.4, -2, 7.200, 7.200, "#19141F")),
    ear: (s) => G(at(8, 20), P("M0 0V9", "none", { s: "#C9CCDC", w: 2.4 }), P("M-6 9H6M0 9V24", "none", { s: "#D9DCEB", w: 3.6 })),
    shade: P("M84 150C84 70 128 40 180 40S276 70 276 150C268 152 262 148 258 138 250 146 240 148 232 140 224 150 210 150 202 140 194 150 176 150 168 140 160 150 144 150 136 141 128 148 116 148 106 138 102 150 92 154 84 150Z", "@"),
    front: P("M82 158C74 78 120 28 180 28S286 78 278 158C272 158 266 150 262 138 254 148 243 149 234 139 226 151 212 151 203 139 195 151 177 151 168 139 160 151 143 151 135 140 127 149 114 148 104 137 98 152 90 160 82 158Z", hg, { s: O, w: 3 }) +
      // long side locks in front of the ears
      both((s) => G(`translate(180 0) scale(${s} 1)`, P("M80 128C92 126 102 138 100 160 97 200 104 238 96 268 88 262 82 250 80 236 74 206 72 160 80 128Z", lk, { s: O, w: 2.8 }), P("M88 150C90 190 92 220 91 250", "none", { s: HL, w: 2.4, a: .8 }))) +
      strands(["M136 136C132 104 140 74 158 54", "M168 134C164 100 170 70 180 50", "M202 134C204 104 200 74 192 52", "M234 134C234 104 226 80 210 58", "M106 132C104 106 114 84 128 68", "M260 132C260 108 250 88 236 72"], O, 2.2, .7) +
      P("M112 88C134 62 164 52 196 54 226 57 246 70 254 88 236 74 212 68 186 68 158 68 134 76 112 88Z", "#8F78B8", { a: .55 }),
    top: G("translate(108 74) rotate(-24)", P("M0 -3C6 -14 20 -20 32 -15 28 -10 29 -5 33 -1 26 -2 21 1 19 6 14 1 6 1 0 6 -6 1 -14 1 -19 6 -21 1 -26 -2 -33 -1 -29 -5 -28 -10 -32 -15 -20 -20 -6 -14 0 -3Z", "#B07CF0", { s: "#5A2F92", w: 2.6 }), P("M-4 -4L-3 -10 0 -6 3 -10 4 -4Q0 2 -4 -4Z", "#B07CF0", { s: "#5A2F92", w: 1.8 })),
  });
  return person(c, p);
};
WHO.soft = (p) => {
  const O = "#A3683E", [hg, hd] = lin("#F7D7A0", "#E2A868"), sk = "#FFDCC8";
  const c = { skin: sk, blush: "#FF7C98", iris: "#A8713A", lips: "#F0708A", brow: "#B9814F", browT: .75, browY: -40, lash: "#5A332A", wing: true, fem: true, irisR: 18.5 };
  c.marks = both((s) => P(`M${180 + s * 50} 205l-3 6M${180 + s * 58} 204l-3 6`, "none", { s: "#F0708A", w: 2.4, a: .55 }));
  const tail = (s) => G(`translate(180 0) scale(${s} 1)`, P("M78 176C112 172 134 196 132 232 131 262 118 282 98 292 92 276 78 262 74 240 70 214 66 190 78 176Z", hg, { s: O, w: 3 }), strands(["M88 190C104 206 108 236 100 270", "M104 188C122 206 122 240 112 268"], O, 2.2, .5), P("M112 196C122 208 124 226 120 242", "none", { s: "#FFF1D0", w: 5, a: .65 }), E(80, 182, 9, 11, "#FF9DB8", { s: "#D8607F", w: 2.4 }));
  const [sw, sd] = lin("#FFC3D3", "#F79DB6");
  c.parts = () => ({
    back: `<defs>${hd}${sd}</defs>` + P("M84 160C74 78 120 28 180 28S286 78 276 160C276 190 262 214 240 222H120C98 214 84 190 84 160Z", mix("#E2A868", O, .25), { s: O, w: 3 }),
    behind: both(tail),
    body: P("M72 362C74 320 98 298 134 292 150 304 210 304 226 292 262 298 286 320 288 362Z", sw, { s: "#CF6F8D", w: 3 }) + P("M134 292C140 280 146 276 152 274 158 294 202 294 208 274 214 276 220 280 226 292 210 312 150 312 134 292Z", "#FFF4EC", { s: "#E3B9A6", w: 2.4 }) + G("translate(180 334) scale(1.5)", P("M0 -5C-5 -13 -16 -6 -9 2L0 10 9 2C16 -6 5 -13 0 -5Z", "#FF6F91", { s: "#D44E72", w: 1.8 })) + both((s) => P(`M${180 + s * 74} 322Q${180 + s * 82} 342 ${180 + s * 80} 362`, "none", { s: "#CF6F8D", w: 2.4, a: .7 })),
    shade: P("M84 156C84 74 128 40 180 40S276 74 276 156C262 150 250 132 244 112 226 134 196 142 160 136 172 128 180 116 184 104 160 128 126 138 108 134 104 146 94 156 84 156Z", "@"),
    front: P("M82 164C72 78 120 28 180 28S288 78 278 164C264 158 250 136 245 112 226 136 194 144 158 138 170 130 179 118 184 104 158 130 126 140 108 136 102 150 94 162 82 164Z", hg, { s: O, w: 3 }) + strands(["M118 130C122 100 140 74 168 58", "M184 104C190 86 192 72 190 56", "M245 112C242 90 230 72 212 58", "M262 134C262 104 250 82 234 68"], O, 2.2, .45) + P("M116 90C136 62 164 52 196 54 226 58 246 70 252 88 236 76 212 70 188 70 160 70 138 78 116 90Z", "#FFF3D6", { a: .75 }),
    top: G("translate(180 36)", P("M-4 0C-16 -20 -44 -24 -48 -8 -51 6 -44 22 -34 22 -22 22 -12 12 -4 4ZM4 0C16 -20 44 -24 48 -8 51 6 44 22 34 22 22 22 12 12 4 4Z", "#FF93B2", { s: "#D8587C", w: 3 }), P("M-14 0Q-28 -6 -40 -6M14 0Q28 -6 40 -6", "none", { s: "#FFC9D8", w: 3 }), E(0, 1, 9, 10, "#FF7BA0", { s: "#D8587C", w: 3 })),
  });
  return person(c, p);
};
WHO.oldmoney = (p) => {
  const O = "#3E2415", [hg, hd] = lin("#8A5A35", "#5A3620"), sk = "#F8D3B6";
  const c = { skin: sk, blush: "#F58E7E", iris: "#7C8A46", lips: "#C97A6C", brow: "#5A3823", browT: 1.05, browY: -39, lash: "#33201A", lashW: 4.5, eyeW: 21, eyeH: 24, irisR: 16 };
  const cable = (x) => Array.from({ length: 4 }, (_, i) => P(`M${x - 6} ${310 + i * 15}C${x + 8} ${314 + i * 15} ${x + 8} ${320 + i * 15} ${x - 6} ${325 + i * 15}M${x + 6} ${310 + i * 15}C${x - 8} ${314 + i * 15} ${x - 8} ${320 + i * 15} ${x + 6} ${325 + i * 15}`, "none", { s: "#CDB78F", w: 2.4 })).join("");
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + P("M92 166C80 96 122 44 180 44S280 96 268 166C264 190 256 204 246 210H114C104 204 96 190 92 166Z", "#54321D", { s: O, w: 3 }),
    body: P("M66 362C68 320 94 300 134 292H226C266 300 292 320 294 362Z", "#F6EAD2", { s: "#A98F63", w: 3 }) + cable(150) + cable(210) + P("M180 312V362", "none", { s: "#DCC9A3", w: 2.4 }) +
      // the shirt's collar and a navy sweater tied over the shoulders
      P("M152 274L180 304 208 274 222 288 200 316 180 304 160 316 138 288Z", "#FFFFFF", { s: "#A9B4C4", w: 2.6 }) +
      both((s) => G(`translate(180 0) scale(${s} 1)`, P("M44 290C78 292 108 306 118 338 121 350 121 356 120 362H86C82 334 62 314 30 312Z", "#22375C", { s: "#12203A", w: 3 }), P("M50 300C80 306 98 322 104 350", "none", { s: "#3E5B8C", w: 3 }))),
    shade: P("M92 142C92 76 132 52 180 52S268 76 268 142C262 130 258 120 250 112 220 120 160 118 132 96 122 112 104 120 92 142Z", "@"),
    front: P("M88 168C72 92 104 44 150 36 200 22 262 40 274 96 280 122 276 148 272 168 264 150 260 130 250 114 222 122 166 120 136 96 126 114 104 124 100 142 98 154 94 162 88 168Z", hg, { s: O, w: 3 }) + strands(["M136 96C140 74 156 58 180 50", "M160 108C168 84 190 66 214 60", "M192 116C204 96 222 82 240 78", "M224 118C236 106 246 98 258 96", "M110 118C108 92 120 70 138 58"], O, 2.4, .5) + P("M158 78C184 56 224 52 250 72 226 64 198 68 172 88Z", "#C08A5A", { a: .75 }) + P("M112 100C112 82 122 66 136 58 128 72 122 86 120 100Z", "#C08A5A", { a: .6 }),
  });
  return person(c, p);
};
const curls = (pts, f, o, w = 3) => pts.map(([x, y, r]) => E(x, y, r, r, f, { s: o, w })).join("") + pts.map(([x, y, r]) => E(x, y, r - w / 2 + .3, r - w / 2 + .3, f)).join("") + pts.map(([x, y, r]) => P(`M${x - r * .45} ${y + r * .1}A${r * .5} ${r * .5} 0 1 1 ${x + r * .3} ${y + r * .38}`, "none", { s: o, w: 2.2, a: .4 })).join("");
WHO.inventor = (p) => {
  const O = "#8E3517", H = "#E2703A", sk = "#FFDCC6";
  const c = { skin: sk, blush: "#FF8A78", iris: "#2FA08F", lips: "#D2705F", brow: "#B9512A", browT: 1, browY: -38, lash: "#4A2418", lashW: 4.6, eyeW: 21.5, eyeH: 25, irisR: 16.5 };
  c.marks = both((s) => [[46, 200], [54, 205], [62, 199], [57, 212]].map(([x, y]) => E(180 + s * x, y, 1.9, 1.9, "#D9825A", { a: .8 })).join(""));
  const top = [[98, 128, 20], [102, 98, 23], [124, 70, 25], [154, 54, 26], [186, 50, 26], [216, 58, 25], [242, 76, 24], [259, 102, 22], [262, 130, 19]];
  c.parts = () => ({
    back: curls([[88, 150, 21], [92, 182, 18], [272, 150, 21], [268, 182, 18], [110, 60, 24], [180, 38, 26], [250, 62, 24]], mix(H, O, .3), O) + E(180, 120, 92, 82, mix(H, O, .3)),
    body: P("M70 362C72 320 96 300 134 292H226C264 300 288 320 290 362Z", "#F7BE3E", { s: "#AD7510", w: 3 }) + P("M180 306V362", "none", { s: "#AD7510", w: 2.6 }) + both((s) => P(`M${180 + s * 4} 304L${180 + s * 30} 274 ${180 + s * 56} 286 ${180 + s * 40} 318Z`, "#FFD15E", { s: "#AD7510", w: 2.8 })) + E(196, 332, 5, 5, "#8A5A12") + both((s) => P(`M${180 + s * 72} 324Q${180 + s * 80} 342 ${180 + s * 78} 362`, "none", { s: "#AD7510", w: 2.4, a: .6 })),
    shade: top.map(([x, y, r]) => E(x, y, r, r, "@")).join(""), front: curls(top, H, O),
    top: P("M92 108C130 84 230 84 268 108L266 122C228 98 132 98 94 122Z", "#5B3A25", { s: "#33200F", w: 2.4 }) + both((s) => G(at(180 + s * 34, 92), E(0, 0, 28, 26, "#C9954A", { s: "#6E4715", w: 3 }), E(0, 0, 20, 18.5, "#8FE6DC", { s: "#6E4715", w: 2.4 }), P("M-12 -2Q-8 -12 3 -13", "none", { s: "#fff", w: 4.4, a: .9 }), P("M4 11Q11 8 13 2", "none", { s: "#fff", w: 3, a: .6 }))) + P("M174 92h12", "none", { s: "#6E4715", w: 6 }),
  });
  return person(c, p);
};
WHO.boy = (p) => {
  const O = "#0F0B10", H = "#2B2229", sk = "#EFBE96";
  const c = { skin: sk, blush: "#F2836F", iris: "#7A4A2A", lips: "#B9604F", brow: "#211A1E", browT: 1.15, browY: -39, lash: "#1D1317", lashW: 4.6, eyeW: 21.5, eyeH: 25, irisR: 16.5 };
  const top = [[106, 116, 18], [116, 92, 22], [140, 76, 24], [168, 88, 21], [196, 80, 23], [224, 84, 22], [246, 104, 19], [150, 54, 22], [186, 48, 23], [220, 58, 21], [122, 66, 19]];
  c.parts = () => ({
    back: P("M92 172C82 100 122 50 180 50S278 100 268 172Z", H, { s: O, w: 3 }) + P("M120 270C126 246 150 236 180 236S234 246 240 270Z", "#136C82", { s: "#0A4655", w: 3 }),
    body: P("M68 362C70 318 94 298 130 290 150 316 210 316 230 290 266 298 290 318 292 362Z", "#1E9BB5", { s: "#0C5566", w: 3 }) + P("M126 284C136 272 146 268 152 268 150 290 168 306 180 312 192 306 210 290 208 268 214 268 224 272 234 284 232 306 206 322 180 324 154 322 128 306 126 284Z", "#2BB5D1", { s: "#0C5566", w: 2.8 }) + both((s) => P(`M${180 + s * 15} 318V346`, "none", { s: "#F2FBFD", w: 5 }) + P(`M${180 + s * 15} 344v5`, "none", { s: "#B9DCE6", w: 5 }) + P(`M${180 + s * 76} 322Q${180 + s * 84} 342 ${180 + s * 82} 362`, "none", { s: "#0C5566", w: 2.4, a: .6 })),
    shade: top.map(([x, y, r]) => E(x, y, r, r, "@")).join(""), front: both((s) => P(`M${180 + s * 88} 110C${180 + s * 94} 134 ${180 + s * 90} 150 ${180 + s * 84} 168 ${180 + s * 78} 152 ${180 + s * 76} 134 ${180 + s * 74} 116Z`, H, { s: O, w: 2.6 })) + curls(top, H, O) + strands(["M132 62Q146 46 164 44", "M196 40Q212 42 222 52", "M118 80Q124 70 132 66"], "#7A6A78", 4, .7),
  });
  return person(c, p);
};
WHO.girl = (p) => {
  const O = "#3A2015", [hg, hd] = lin("#8A5638", "#5C3521"), sk = "#FBD3B4";
  const c = { skin: sk, blush: "#FF8585", iris: "#4F9A58", lips: "#E0667A", brow: "#6A4029", browT: .85, browY: -40, lash: "#2A1712", wing: true, fem: true };
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + P("M82 156C72 76 118 26 180 26S288 76 278 156C278 220 296 270 284 330 262 342 246 330 238 316H122C114 330 98 342 76 330 64 270 82 220 82 156Z", hg, { s: O, w: 3 }) + strands(["M94 210C90 260 88 290 92 326", "M266 210C270 260 272 290 268 326"], "#C48A62", 3, .6),
    body: P("M70 362C72 320 98 300 134 292 150 306 210 306 226 292 262 300 288 320 290 362Z", "#A97BE8", { s: "#5F3AA0", w: 3 }) + P("M138 288C142 276 148 272 154 270 160 288 200 288 206 270 212 272 218 276 222 288 210 306 150 306 138 288Z", "#BC93F2", { s: "#5F3AA0", w: 2.6 }) + P("M180 326l3.500 7.500 8 .8 -6 5.500 1.800 8 -7.300 -4 -7.300 4 1.800 -8 -6 -5.500 8 -.8z", "#FFE07A", { s: "#C79A2E", w: 1.6 }),
    behind: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M78 140C96 170 94 220 104 262 108 290 100 318 88 330 74 300 78 262 74 224 70 190 68 160 78 140Z", hg, { s: O, w: 2.8 }))),
    shade: P("M86 150C84 74 128 42 180 42S276 74 274 150C262 140 254 122 250 104 226 116 206 112 188 94 170 116 134 132 108 128 104 142 96 150 86 150Z", "@"),
    front: P("M82 168C70 78 118 26 180 26S290 78 278 168C264 154 254 130 250 106 226 118 206 114 188 94 168 118 134 136 108 132 104 148 96 162 82 168Z", hg, { s: O, w: 3 }) + strands(["M108 132C112 108 132 84 160 74", "M150 116C160 98 172 86 186 78", "M250 106C244 92 232 82 214 76", "M188 94C196 88 204 84 212 82"], O, 2.2, .45) + both((s) => G(`translate(180 0) scale(${s} 1)`, P("M80 130C90 140 94 160 92 184 91 206 96 226 92 246 82 236 78 216 78 196 76 172 74 148 80 130Z", hg, { s: O, w: 2.6 }))),
    top: P("M92 92C116 56 146 42 180 42S244 56 268 92L258 98C236 68 210 56 180 56S124 68 102 98Z", "#5FE0EC", { s: "#1F8FA0", w: 2.8 }) + P("M112 78C130 58 154 49 178 49", "none", { s: "#D6FBFF", w: 3.4, a: .9 }) + G("translate(256 86) rotate(38)", P("M0 0C-6 -12 -22 -13 -22 -2S-8 10 0 2C8 10 22 9 22 -2S6 -12 0 0Z", "#5FE0EC", { s: "#1F8FA0", w: 2.6 }), E(0, 0, 4.500, 4.500, "#D6FBFF", { s: "#1F8FA0", w: 2 })),
  });
  return person(c, p);
};
WHO.hijab = (p) => {
  const O = "#1E6B70", [hg, hd] = lin("#8FD9D2", "#4FB3B2"), sk = "#FAD0AE";
  const c = { skin: sk, blush: "#FF8585", iris: "#8A5530", lips: "#D9626F", brow: "#4A2E22", browT: .85, browY: -40, lash: "#24130F", wing: true, fem: true };
  c.parts = () => ({
    noEars: true,
    back: `<defs>${hd}</defs>` + P("M76 170C64 84 112 18 180 18S296 84 284 170C284 220 270 256 246 276H114C90 256 76 220 76 170Z", hg, { s: O, w: 3 }),
    body: P("M66 362C70 326 96 310 128 302H232C264 310 290 326 294 362Z", "#31507E", { s: "#182B4A", w: 3 }) + P("M96 318C84 292 110 262 146 252H214C250 262 276 292 264 318 250 340 214 336 180 344 146 336 110 340 96 318Z", hg, { s: O, w: 3 }) + strands(["M104 304C130 322 176 324 214 300", "M112 324C150 334 200 332 244 306", "M118 284C140 300 170 302 192 296"], O, 2.6, .5) + P("M122 300C146 312 176 312 200 302", "none", { s: "#D5F5F0", w: 4, a: .7 }) + G(at(238, 292), E(0, 0, 7, 7, "#FFE07A", { s: "#C79A2E", w: 2 }), E(-2, -2, 2, 2, "#fff")),
    shade: "",
    // the scarf around the face
    front: `<path fill-rule="evenodd" d="M78 172C66 84 112 20 180 20S294 84 282 172C280 226 250 268 180 274 110 268 80 226 78 172ZM106 158C105 200 130 240 180 243S255 200 254 158C253 112 226 86 180 86S107 112 106 158Z" fill="${hg}" stroke="${O}" stroke-width="3" stroke-linejoin="round"/>` + P("M106 158C107 112 134 86 180 86S253 112 254 158C250 122 224 98 180 98S110 122 106 158Z", "#2F8E90", { a: .5 }) + strands(["M94 200C90 150 100 92 142 62", "M266 200C270 150 262 96 224 64", "M112 236C134 258 160 264 186 264", "M250 226C236 246 220 256 200 260"], O, 2.4, .45) + P("M108 96C124 62 154 44 190 44 176 54 142 66 122 104Z", "#E0F8F4", { a: .75 }),
  });
  return person(c, p);
};
WHO.astro = (p) => {
  const O = "#8FA3B8", sk = "#B97B52", dk = "#20161A";
  const c = { skin: sk, blush: "#E0604A", iris: "#5A3520", lips: "#8E4436", brow: "#1E1416", browT: 1, browY: -37, lash: "#160E10", lashW: 4.6, eyeW: 21, eyeH: 24, irisR: 16 };
  const top = [[108, 118, 15], [116, 98, 17], [136, 84, 18], [160, 76, 18], [186, 74, 18], [210, 78, 18], [232, 90, 17], [248, 106, 16], [254, 124, 13]];
  const [gl, gd] = lin("#28406F", "#16264A"), [wh, wd] = lin("#FFFFFF", "#D3DEE9");
  c.parts = () => ({ back: `<defs>${gd}${wd}</defs>`, body: "", shade: top.map(([x, y, r]) => E(x, y, r, r, "@")).join(""), front: curls(top, dk, "#0B0709", 2.6) });
  const t = p.yaw, inner = person(c, p), id = "c" + ++uid, hx = 180 + t * 10, hy = 150 + p.pitch * 5;
  return `<defs>${gd}${wd}<clipPath id="${id}"><ellipse cx="${hx}" cy="${hy + 6}" rx="101" ry="95"/></clipPath></defs>` +
    G("translate(180 364) scale(1.04 1.2) translate(-180 -364)", P("M62 362C64 318 96 296 134 290H226C264 296 296 318 298 362Z", wh, { s: O, w: 3 }) + P("M150 322h60v30h-60z", "#E7EEF5", { s: O, w: 2.4 }) + E(166, 337, 5, 5, "#FF8B4A") + E(182, 337, 5, 5, "#4FE3F0") + E(198, 337, 5, 5, "#FFD15E") + both((s) => P(`M${180 + s * 78} 318Q${180 + s * 86} 340 ${180 + s * 84} 362`, "none", { s: O, w: 2.6 })) + P("M118 288Q180 312 242 288L246 302Q180 328 114 302Z", "#FF8B4A", { s: "#B9501A", w: 2.8 })) +
    G(`rotate(${n(p.roll * .7)} 180 250)`, both((s) => P(`M${180 + s * 124 - t * 8} 126h${s * 14}q${s * 10} 0 ${s * 10} 12v36q0 12 ${-s * 10} 12h${-s * 14}z`, "#FF8B4A", { s: "#B9501A", w: 2.8 })), E(180, 152, 132, 130, wh, { s: O, w: 3 }), P("M84 74C104 44 136 30 166 28", "none", { s: "#fff", w: 9 }), E(hx, hy + 6, 109, 103, "#FF8B4A", { s: "#B9501A", w: 2.8 }), E(hx, hy + 6, 101, 95, gl)) +
    `<g clip-path="url(#${id})">` + G(at(t * 4, 6), G("translate(180 170) scale(.93) translate(-180 -170)", inner)) + "</g>" + G(at(hx - 180, hy - 150), P("M96 118C106 90 128 74 152 68", "none", { s: "#fff", w: 10, a: .6 }), P("M93 142l1 -6", "none", { s: "#fff", w: 10, a: .55 }), P("M262 196C254 218 238 232 222 240", "none", { s: "#BFE6FF", w: 6, a: .4 }));
};

// ---------- the little creatures ----------
function beast(c, p) {
  const t = p.yaw, q = p.pitch, O = c.out, feat = at(t * 21, q * 13), id = "f" + ++uid, [fg, d1] = rad([[0, mix(c.fur, "#ffffff", .28)], [.65, c.fur], [1, mix(c.fur, O, .16)]], .46, .36, .7), [bl, d2] = rad([[0, c.blush || "#FF7F92", .65], [.55, c.blush || "#FF7F92", .32], [1, c.blush || "#FF7F92", 0]]);
  const F = c.face || "M84 164C82 100 124 70 180 70S278 100 276 164C274 218 236 246 180 246S86 218 84 164Z", ec = Object.assign({ skin: c.fur, lash: "#2B1C22", lashW: 4.6, eyeW: 22, eyeH: 26, irisR: 19 }, c.eye);
  const m = p.mouth || "smile", k = c.line || "#5A2E2A";
  const mouthy = m === "laugh" || m === "laugh2" ? P("M-22 2Q-11 11 0 3Q11 11 22 2", "none", { s: k, w: 3.2 }) + P(`M-12 7Q0 3 12 7Q12 ${m === "laugh2" ? 27 : 21} 0 ${m === "laugh2" ? 27 : 21}T-12 7Z`, "#7A2338", { s: k, w: 2.8 }) + E(0, m === "laugh2" ? 20 : 16.5, 7, 4.5, "#FF8CA0")
    : m === "oh" ? E(0, 9, 5.5, 6.5, "#7A2338", { s: k, w: 2.6 }) : m === "hmm" ? P("M-11 7Q0 1 11 5", "none", { s: k, w: 3.2 }) : m === "sad" ? P("M-13 12Q0 -1 13 12", "none", { s: k, w: 3.4 }) : P("M-20 1Q-19 11 -9 11T0 2Q1 11 10 11T20 1", "none", { s: k, w: 3.2 });
  const x = c.parts(p, fg);
  return `<defs>${d1}${d2}<clipPath id="${id}"><path d="${F}"/></clipPath></defs>` + G("translate(0 -40)", x.body || "") + G(`rotate(${n(p.roll)} 180 250)`, G(at(-t * 7, -q * 4), x.ears || ""), G(at(t * 5, q * 3), P(F, fg, { s: O, w: 3 }), `<g clip-path="url(#${id})">` + G(at(t * 10, q * 5), x.marks || "") + (x.patch ? "" : G(at(180 + t * 16, 210 + q * 10), both((s) => E(s * 62, 0, 21, 13, bl)))) + "</g>"),
    G(feat, x.under || "", x.patch ? G(at(180 - t * 4, 216), both((s) => E(s * 50, 0, 17, 10, bl))) : "", G(at(180, 172), both((s) => G(at(s * (c.apart || 6), 0), x.patch ? x.patch(s) : "", eye(s, ec, p)))), p.sad || p.think ? G(at(180, 172), both((s) => G(`${at(s * 46, p.think && s > 0 ? -45 : -39)} scale(${s} 1) rotate(${p.sad ? 18 : -6})`, P("M-10 2Q0 -4 11 0", "none", { s: c.browC || k, w: 4.4, a: .8 })))) : "", G(at(180 + t * 5, c.noseY || 200), x.nose || ""), G(at(180 + t * 3, (c.noseY || 200) + 7), mouthy), x.over || ""), G(at(t * 14, q * 7), x.top || ""));
}
const bust = (fill, O, belly) => P("M86 410C84 318 122 274 180 274S276 318 274 410Z", fill, { s: O, w: 3 }) + (belly ? P("M130 410C130 326 150 298 180 298S230 326 230 410Z", belly) : "");
WHO.cat = (p) => beast({ fur: "#FFB765", out: "#A85A1C", line: "#7A3C1A", noseY: 199, eye: { iris: "#5DB84E", lash: "#4A2412" }, parts: (q, fg) => ({
  body: bust("#FFB765", "#A85A1C", "#FFF3E2") + P("M136 276Q180 300 224 276L225 288Q180 313 135 288Z", "#4FC9DC", { s: "#1B7F92", w: 2.6 }) + E(180, 304, 11, 11, "#FFD75E", { s: "#B98A18", w: 2.6 }) + P("M172 303h16M180 306v6", "none", { s: "#B98A18", w: 2.2 }),
  ears: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M28 88C44 50 66 28 80 26 94 34 100 78 92 124Z", fg, { s: "#A85A1C", w: 3 }), P("M48 84C58 60 70 48 77 46 84 56 86 82 82 104Z", "#FF9FA8"), P("M52 92C62 80 72 78 82 100", "none", { s: "#FFF3E2", w: 7, a: .9 }))),
  marks: P("M180 60V100M156 62L160 92M204 62L200 92", "none", { s: "#E07F2C", w: 9 }) + P("M80 168L104 172M82 190L104 190M280 168L256 172M278 190L256 190", "none", { s: "#E07F2C", w: 7 }) + E(180, 222, 44, 34, "#FFF6EA"),
  nose: P("M-7 -4Q0 -8 7 -4Q5 4 0 5T-7 -4Z", "#F2738A", { s: "#A83E55", w: 2 }), over: both((s) => P(`M${180 + s * 66} 206l${s * 36} -6M${180 + s * 66} 214l${s * 36} 3M${180 + s * 64} 222l${s * 32} 11`, "none", { s: "#FFFDF8", w: 2.6, a: .95 })) }) }, p);
WHO.bunny = (p) => beast({ fur: "#FFF7F5", out: "#C08A98", line: "#A85A70", noseY: 200, blush: "#FF7C9C", eye: { iris: "#B0607E", lash: "#4A2430", wing: true }, parts: (q, fg) => ({
  body: bust("#FFF7F5", "#C08A98") + P("M138 276Q180 298 222 276C232 286 226 304 206 302 196 310 164 310 154 302 134 304 128 286 138 276Z", "#FFB3C8", { s: "#D66A8A", w: 2.6 }) + strands(["M152 290v10", "M180 294v12", "M208 290v10"], "#D66A8A", 2.4, .7),
  ears: both((s) => G(`translate(180 0) rotate(${s > 0 ? 9 : -5} 0 90) translate(0 9) scale(${s} .9)`, P("M12 92C8 40 24 -4 44 -4S74 50 60 98Z", fg, { s: "#C08A98", w: 3 }), P("M26 88C22 48 32 14 43 14S60 54 50 90Z", "#FFB3C8"))),
  marks: P("M168 66Q176 90 172 100M186 62Q188 84 184 96", "none", { s: "#E9C6CE", w: 3.4 }), nose: P("M-7 -4Q0 -8 7 -4Q5 4 0 5T-7 -4Z", "#FF8CA8", { s: "#C2557A", w: 2 }),
  top: G("translate(246 84) rotate(24) scale(.62)", P("M-4 0C-16 -20 -44 -24 -48 -8 -51 6 -44 22 -34 22 -22 22 -12 12 -4 4ZM4 0C16 -20 44 -24 48 -8 51 6 44 22 34 22 22 22 12 12 4 4Z", "#FF93B2", { s: "#D8587C", w: 4 }), E(0, 1, 9, 10, "#FF7BA0", { s: "#D8587C", w: 4 })) }) }, p);
WHO.panda = (p) => beast({ fur: "#FFFFFF", out: "#6F7785", line: "#2A2B33", browC: "#2A2B33", noseY: 200, eye: { iris: "#6A4630", lash: "#1A1A20", closed: "#F4F5FA", eyeW: 19, eyeH: 22, irisR: 17 }, parts: (q, fg) => ({
  body: bust("#34363F", "#15161B") + P("M136 276Q180 300 224 276L225 288Q180 313 135 288Z", "#FF6F7E", { s: "#B73347", w: 2.6 }) + P("M196 296l22 34 6 -14 14 -2 -20 -28z", "#FF6F7E", { s: "#B73347", w: 2.6 }),
  ears: both((s) => E(180 + s * 72, 78, 31, 31, "#34363F", { s: "#15161B", w: 3 }) + E(180 + s * 72, 82, 16, 16, "#5A5D6B")),
  patch: (s) => E(s * 41, 4, 32, 38, "#34363F", { t: `rotate(${s * 24} ${s * 41} 4)` }), nose: P("M-9 -5Q0 -10 9 -5Q7 5 0 6T-9 -5Z", "#2A2B33") + E(-2, -4, 3, 1.6, "#fff", { a: .6 }) }) }, p);
WHO.dino = (p) => beast({ fur: "#8ADB8C", out: "#2F7D45", line: "#1F5A32", noseY: 206, blush: "#FF8A7A", apart: 10, eye: { iris: "#F0A030", lash: "#1C4A2A", eyeW: 23, eyeH: 27 }, face: "M82 172C70 110 118 58 180 58S290 110 278 172C290 188 284 212 268 224 244 244 214 250 180 250S116 244 92 224C76 212 70 188 82 172Z", parts: (q, fg) => ({
  body: bust("#8ADB8C", "#2F7D45", "#F2F8C4") + strands(["M146 324h68", "M142 344h76"], "#C9D98A", 3, .9),
  ears: P("M150 66L158 28 182 58ZM176 58L192 14 214 58ZM104 98L98 58 134 74ZM226 74L262 58 256 98Z", "#FFB24F", { s: "#B9731A", w: 3 }),
  marks: E(110, 116, 8, 7, "#5FBF6A") + E(128, 98, 5.5, 5, "#5FBF6A") + E(250, 116, 8, 7, "#5FBF6A") + E(232, 98, 5.5, 5, "#5FBF6A") + P("M60 206Q180 262 300 206V270H60Z", "#D8F5B8", { a: .85 }),
  nose: E(-14, -2, 3.2, 3.8, "#2F7D45") + E(14, -2, 3.2, 3.8, "#2F7D45"), over: q.mouth === "smile" || !q.mouth ? P("M167 224l4 9 5 -8zM184 225l5 8 4 -9z", "#fff", { s: "#1F5A32", w: 1.6 }) : "" }) }, p);
WHO.ghost = (p) => {
  const t = p.yaw, [fg, d1] = lin("#FFFFFF", "#D6CFFB"), O = "#9C90DA";
  const body = `M84 170C80 86 122 34 180 34S280 86 276 170L284 362H76Z`;
  const [bl, d2] = rad([[0, "#FF8AB8", .7], [.55, "#FF8AB8", .34], [1, "#FF8AB8", 0]]), c = { skin: "#F2EFFF", lash: "#2F2658", lashW: 5, iris: "#6D5BD0", eyeW: 23, eyeH: 28, irisR: 20 };
  const m = p.mouth || "smile", k = "#3A2F6B", mo = m === "laugh" || m === "laugh2" ? P(`M-15 0Q0 4 15 0Q15 ${m === "laugh2" ? 24 : 18} 0 ${m === "laugh2" ? 24 : 18}T-15 0Z`, "#5B2E6E", { s: k, w: 2.8 }) + E(0, m === "laugh2" ? 18 : 13, 8, 4.5, "#FF8CB0") : m === "oh" ? E(0, 6, 6, 8, "#5B2E6E", { s: k, w: 2.6 }) : m === "hmm" ? P("M-9 6Q0 1 10 4", "none", { s: k, w: 3.4 }) : m === "sad" ? P("M-12 10Q0 -2 12 10", "none", { s: k, w: 3.6 }) : P("M-12 1Q0 13 12 1", "none", { s: k, w: 3.6 });
  return `<defs>${d1}${d2}</defs>` + G(`rotate(${n(p.roll * .7)} 180 340)`, both((s) => G(`translate(${n(180 + s * 96 - t * 5)} 244) scale(${s} 1) rotate(-24)`, P("M-14 -20C8 -26 26 -14 24 4 22 18 4 22 -12 18Z", "#EEEAFF", { s: O, w: 3 }))), P(body, fg, { s: O, w: 3 }), P("M104 128C108 88 132 60 164 52", "none", { s: "#fff", w: 9, a: .95 }), strands(["M120 300Q124 334 116 360", "M180 306Q184 336 178 360", "M240 300Q236 334 246 360"], O, 3, .45),
    G(at(t * 24, p.pitch * 13), G(at(180, 200), both((s) => E(s * 62, 0, 21, 13, bl))), G(at(180, 164), both((s) => eye(s, c, p))), p.sad || p.think ? G(at(180, 164), both((s) => G(`${at(s * 42, p.think && s > 0 ? -44 : -38)} scale(${s} 1) rotate(${p.sad ? 18 : -6})`, P("M-10 2Q0 -4 11 0", "none", { s: k, w: 4.4, a: .8 })))) : "", G(at(180 + t * 4, 206), mo)),
    G(`translate(${n(238 + t * 12)} ${n(70 + p.pitch * 5)}) rotate(26) scale(.6)`, P("M-4 0C-16 -20 -44 -24 -48 -8 -51 6 -44 22 -34 22 -22 22 -12 12 -4 4ZM4 0C16 -20 44 -24 48 -8 51 6 44 22 34 22 22 22 12 12 4 4Z", "#8F7BF0", { s: "#5745B0", w: 4 }), E(0, 1, 9, 10, "#B4A5FF", { s: "#5745B0", w: 4 })));
};
WHO.robot = (p) => {
  const t = p.yaw, q = p.pitch, O = "#5E8CA3", [fg, d1] = lin("#FFFFFF", "#BFDCE8"), [sc, d2] = lin("#0E2A47", "#071628"), Q = "#5FEAF6", g = (x, y, k) => G(at(x, y), k);
  const e = (s) => { const x = s * 34 + t * 9 + p.gx * 7, y = -6 + p.gy * 7; if (p.joy) return P(`M${x - 17} ${y + 8}Q${x} ${y - 18} ${x + 17} ${y + 8}`, "none", { s: Q, w: 8 }); if (p.blink > .6) return P(`M${x - 14} ${y + 2}Q${x} ${y + 8} ${x + 14} ${y + 2}`, "none", { s: Q, w: 7 });
    return E(x, y, 14.5, p.wide ? 20 : 18.5, Q) + E(x - 4, y - 7, 4.6, 5.4, "#fff") + E(x + 5, y + 7, 2.2, 2.4, "#fff", { a: .9 }) + (p.sad ? P(`M${x - 15} ${y - 24 - s * -5}L${x + 15} ${y - 24 + s * -5 + s * 10}`, "none", { s: Q, w: 5 }) : ""); };
  const m = p.mouth || "smile", mx = t * 12, mo = m === "laugh" || m === "laugh2" ? P(`M${mx - 14} 26H${mx + 14}Q${mx + 12} ${m === "laugh2" ? 46 : 41} ${mx} ${m === "laugh2" ? 46 : 41}T${mx - 14} 26Z`, Q) : m === "oh" ? E(mx, 32, 6, 7, Q) : m === "hmm" ? P(`M${mx - 9} 32h18`, "none", { s: Q, w: 5 }) : m === "sad" ? P(`M${mx - 13} 38Q${mx} 24 ${mx + 13} 38`, "none", { s: Q, w: 5.5 }) : P(`M${mx - 14} 27Q${mx} 41 ${mx + 14} 27`, "none", { s: Q, w: 5.5 });
  return `<defs>${d1}${d2}</defs>` + P("M96 362V322C96 298 118 286 142 286H218C242 286 264 298 264 322V362Z", fg, { s: O, w: 3 }) + P("M152 256h56v32q-28 12 -56 0z", "#7FB2C6", { s: O, w: 3 }) + strands(["M154 268h52", "M154 278h52"], O, 3, .7) + G("translate(180 330) scale(1.3)", P("M0 -5C-5 -13 -16 -6 -9 2L0 10 9 2C16 -6 5 -13 0 -5Z", "#FF7F9E", { s: "#D4557A", w: 2 })) +
    G(`rotate(${n(p.roll)} 180 256)`, P(`M180 60Q${180 - t * 6} 44 ${180 - t * 10} 30`, "none", { s: O, w: 6 }), E(180 - t * 10, 24, 12, 12, p.think ? "#FFD15E" : Q, { s: O, w: 3 }), E(176 - t * 10, 20, 3.4, 3.4, "#fff"), both((s) => E(180 + s * 104 - t * 8, 160, 17, 27, "#4FC3D6", { s: "#247F92", w: 3 })), P("M78 156C78 92 116 58 180 58S282 92 282 156C282 224 246 258 180 258S78 224 78 156Z", fg, { s: O, w: 3 }), P("M110 92C126 76 148 70 172 69", "none", { s: "#fff", w: 9 }),
      G(at(t * 15, q * 9), P("M98 160C98 116 124 100 180 100S262 116 262 160 236 224 180 224 98 206 98 160Z", sc, { s: "#3FB6CC", w: 4 }), P("M114 132C122 118 138 112 156 110", "none", { s: "#fff", w: 6, a: .3 }), G(at(180, 160), both((s) => E(s * 58 + t * 8, 22, 12, 7, "#FF7F9E", { a: .5 })), both(e), mo)));
};
// ---------- a hand on the edge of the box (100 x 100; the edge is at 59) ----------
function hand(k) {
  const f = (fill, o, nail, tip) => [[13, 80], [31.5, 86], [50, 87], [68.500, 81]].map(([x, b], i) => { const y = i === 1 || i === 2 ? 30 : 34; return `<rect x="${x}" y="${y}" width="18.500" height="${b - y}" rx="9.200" fill="${fill}" stroke="${o}" stroke-width="3"/>` + (tip ? `<path d="M${x + 1.500} ${b - 13}h15.500v3a7.700 8.500 0 0 1 -15.500 0z" fill="${tip}"/>` : "") + (nail ? `<rect x="${x + 4.700}" y="${b - 14.500}" width="9" height="11" rx="4.300" fill="${nail}"/>` : "") + P(`M${x + 6} ${y + 7}v5`, "none", { s: "#fff", w: 3, a: .5 }); }).join("");
  const paw = (fill, o, tip) => P("M10 58C8 40 24 32 50 32S92 40 90 58C92 74 84 84 74 83 68 82 65 80 63 77 61 86 56 89 50 89S39 86 37 77C35 80 32 82 26 83 16 84 8 74 10 58Z", fill, { s: o, w: 3.4 }) + (tip ? P("M12.500 64C22 58 34 60 37 72 34 79 30 80.500 25 81 17 81 12 74 12.500 64ZM39 70C42 60 58 60 61 70 61 82 56 87 50 87S39 82 39 70ZM63 72C66 60 78 58 87.500 64 88 74 83 81 75 81 70 80.500 66 79 63 72Z", tip) : "") + P("M37 66V78M63 66V78", "none", { s: o, w: 3.2 }) + P("M26 41Q36 37 46 37", "none", { s: "#fff", w: 3.6, a: .5 });
  return { goth: () => f("#F9E9EA", "#A98790", "#1A1420"), soft: () => f("#FFDCC8", "#C68E77", "#FF86A6"), oldmoney: () => f("#F8D3B6", "#B98A6C"), inventor: () => f("#FFDCC6", "#C68E77"), boy: () => f("#EFBE96", "#AE7B57"), girl: () => f("#FBD3B4", "#BF8A6C", "#5FE0EC"), hijab: () => f("#FAD0AE", "#BC8765", "#F2A0AC"),
    astro: () => f("#F6FAFD", "#8FA3B8", null, "#FF8B4A"), cat: () => paw("#FFB765", "#A85A1C", "#FFF3E2"), bunny: () => paw("#FFF7F5", "#C08A98"), panda: () => paw("#34363F", "#111217", "#4A4D5A"), robot: () => f("#EAF6FB", "#5E8CA3", null, "#4FC3D6"),
    ghost: () => P("M22 56C20 38 34 32 50 32S80 38 78 56C80 78 66 88 50 88S20 78 22 56Z", "#F1EDFF", { s: "#9C90DA", w: 3.4 }) + P("M34 44Q42 39 52 39", "none", { s: "#fff", w: 4 }),
    dino: () => paw("#8ADB8C", "#2F7D45") + P("M19 82l5 9 6 -9zM44 88l6 9 6 -9zM70 82l6 9 5 -9z", "#FFF6DC", { s: "#2F7D45", w: 2.4 }) }[k]();
}
const KINDS = ["goth", "soft", "oldmoney", "inventor", "boy", "girl", "hijab", "astro", "cat", "bunny", "panda", "dino", "ghost", "robot"];

// ---------- the 16 looks (the same order as LOOKS in www/peek.js) ----------
const base = { yaw: 0, pitch: 0, roll: 0, gx: 0, gy: 0, blink: 0, mouth: "smile" };
const POSES = [-1, -.5, 0, .5, 1].map((y) => ({ yaw: y, pitch: .75, gx: y * .55, gy: .75, roll: y * 2 })).concat(
  [{ pitch: .1, wide: 1 }, { pitch: .2, blink: 1 }], [-.62, -.31, 0, .31, .62].map((y) => ({ yaw: y, pitch: -.5, roll: y * 9, gx: y * .9, gy: -.85, think: 1, brow: .6, mouth: "hmm" })),
  [{ pitch: -.7, gy: -.75, wide: 1, brow: .5, mouth: "oh" }, { joy: 1, brow: .6, mouth: "laugh", roll: -4 }, { joy: 1, brow: .9, mouth: "laugh2", roll: 4, pitch: -.15 }, { sad: 1, pitch: .5, gy: .3, mouth: "sad" }]).map((p) => Object.assign({}, base, p));
const draw = (k, p) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">${WHO[k](Object.assign({}, base, p))}</svg>`;
if (typeof module !== "undefined") module.exports = { draw, hand: (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${hand(k)}</svg>`, KINDS, POSES };
