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
      G(face, P(FACE, fg, { s: out, w: 2.8 }), `<g clip-path="url(#${fid})">` + G(at(t * 8, q * 3 + 9), `<g opacity=".34" style="filter:brightness(0)">`.replace(' style="filter:brightness(0)"', "") + (parts.shade || "").replace(/@/g, mix(sk, "#8a2f2a", .75)) + "</g>") + G(at(180 + t * 13, 208 + q * 9), both((s) => E(s * 55, 0, 24, 15, bl))) + G(at(t * 14, q * 9), c.beard || "") + "</g>"),
      G(feat, c.marks || "", G(at(180, 176), eyes, both((s) => brow(s, c, p))),
        G(at(180 + t * 5, 203), P("M-6 1Q0 6.500 6 1", "none", { s: sd, w: 3.2 }), E(-1, -5, 3.4, 2.2, "#fff", { a: .5 })), G(at(180 + t * 1, 224), mouth(c, p)), G(at(180, 176), c.glasses ? c.glasses(t) : "")),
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
const scarf = (S) => (p) => {
  const O = S.o, [hg, hd] = lin(S.a, S.b), sk = S.skin;
  const c = { skin: sk, blush: "#FF8585", iris: S.iris, lips: S.lips, brow: "#4A2E22", browT: .85, browY: -40, lash: "#24130F", wing: true, fem: true };
  c.parts = () => ({
    noEars: true,
    back: `<defs>${hd}</defs>` + P("M76 170C64 84 112 18 180 18S296 84 284 170C284 220 270 256 246 276H114C90 256 76 220 76 170Z", hg, { s: O, w: 3 }),
    body: P("M66 362C70 326 96 310 128 302H232C264 310 290 326 294 362Z", S.dress, { s: S.dressO, w: 3 }) + P("M96 318C84 292 110 262 146 252H214C250 262 276 292 264 318 250 340 214 336 180 344 146 336 110 340 96 318Z", hg, { s: O, w: 3 }) + strands(["M104 304C130 322 176 324 214 300", "M112 324C150 334 200 332 244 306", "M118 284C140 300 170 302 192 296"], O, 2.6, .5) + P("M122 300C146 312 176 312 200 302", "none", { s: S.hi, w: 4, a: .7 }) + G(at(238, 292), E(0, 0, 7, 7, "#FFE07A", { s: "#C79A2E", w: 2 }), E(-2, -2, 2, 2, "#fff")),
    shade: "",
    // the scarf around the face
    front: `<path fill-rule="evenodd" d="M78 172C66 84 112 20 180 20S294 84 282 172C280 226 250 268 180 274 110 268 80 226 78 172ZM106 158C105 200 130 240 180 243S255 200 254 158C253 112 226 86 180 86S107 112 106 158Z" fill="${hg}" stroke="${O}" stroke-width="3" stroke-linejoin="round"/>` + P("M106 158C107 112 134 86 180 86S253 112 254 158C250 122 224 98 180 98S110 122 106 158Z", S.in, { a: .5 }) + strands(["M94 200C90 150 100 92 142 62", "M266 200C270 150 262 96 224 64", "M112 236C134 258 160 264 186 264", "M250 226C236 246 220 256 200 260"], O, 2.4, .45) + P("M108 96C124 62 154 44 190 44 176 54 142 66 122 104Z", S.hi, { a: S.ha }),
  });
  return person(c, p);
};
WHO.hijab = scarf({ o: "#1E6B70", a: "#8FD9D2", b: "#4FB3B2", in: "#2F8E90", hi: "#E0F8F4", ha: .75, skin: "#FAD0AE", iris: "#8A5530", lips: "#D9626F", dress: "#31507E", dressO: "#182B4A" });
WHO.noir = scarf({ o: "#08070B", a: "#3A3743", b: "#18161D", in: "#050508", hi: "#8C879B", ha: .45, skin: "#FFE3D0", iris: "#8C8F9E", lips: "#C2455C", dress: "#8E2F48", dressO: "#4F1526" });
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

// ---------- the two with crowns ----------
const LETTERS = { Q: "M0 -8A6.6 8 0 1 0 0 8A6.6 8 0 1 0 0 -8M2 3.500L7.500 9.500", U: "M-6 -8V1.500Q-6 8 0 8T6 1.500V-8", E: "M5.500 -8H-5V8H5.500M-5 0H4", N: "M-6 8V-8L6 8V-8", K: "M-5 -8V8M6 -8L-4.500 1M-1.500 -1.500L6.500 8", I: "M0 -8V8", G: "M6 -4.500Q4 -8 0 -8C-9 -8 -9 8 0 8Q5.500 8 6 2.500V.500H1" };
/** A crown over the hair, with a word around its band. */
function crown(k, word) {
  const [cg, cd] = lin(k.light, k.dark), y = (x) => { const t = (x - 98) / 164; return (1 - t) * (1 - t) * 79 + 2 * t * (1 - t) * 43 + t * t * 79; }, turn = (x) => Math.atan((y(x + 1) - y(x - 1)) / 2) * 57.3;
  const gap = Math.min(27, 116 / word.length), first = 180 - gap * (word.length - 1) / 2, tips = [[92, 4], [134, -22], [180, -34], [226, -22], [268, 4]];
  const gem = (x, yy, r, c) => E(x, yy, r, r * 1.18, c, { s: mix(c, "#000000", .45), w: 2.2 }) + E(x - r * .3, yy - r * .4, r * .3, r * .36, "#fff", { a: .9 });
  return `<defs>${cd}</defs>` + P("M99 66L92 6 122 36 134 -20 158 24 180 -32 202 24 226 -20 238 36 268 6 261 66 262 94Q180 56 98 94Z", cg, { s: k.line, w: 3.4 }) +
    P("M103 58L99 26 121 46M137 -2L156 34M183 -14L203 34M228 -2L240 46", "none", { s: k.shine, w: 3.6, a: .75 }) +
    P("M98 94L99 64Q180 28 261 64L262 94Q180 56 98 94Z", k.band, { s: k.line, w: 3 }) + P("M103 68Q180 34 257 68", "none", { s: k.shine, w: 2.4, a: .8 }) +
    [...word].map((l, i) => { const x = first + i * gap; return G(`${at(x, y(x) - 1)} rotate(${n(turn(x))}) scale(1.06)`, P(LETTERS[l], "none", { s: k.word, w: 4.6 })); }).join("") +
    tips.map(([x, yy]) => E(x, yy, 6.4, 6.4, k.ball, { s: k.line, w: 2.6 }) + E(x - 1.8, yy - 2, 2, 2, "#fff", { a: .85 })).join("") + gem(180, 8, 8.5, k.gem) + gem(135, 20, 5.6, k.gem) + gem(225, 20, 5.6, k.gem);
}
const lower = (drawing) => G("translate(180 364) scale(.88) translate(-180 -364)", drawing);   // room for the crown
WHO.queen = (p) => {
  const O = "#2C1512", [hg, hd] = lin("#5A3328", "#40211A"), [lk, ld] = lin("#4A2820", "#9C4A2C", 0, .35, 0, 1.02), [pg, pd] = lin("#FFD3DB", "#F9AFC0"), sk = "#F8D2B0";
  const c = { skin: sk, blush: "#F77F86", iris: "#7A431F", lips: "#B23A5C", brow: "#4A2A20", browT: .8, browY: -40, lash: "#1D0F0E", lashW: 6, wing: true, shadow: "#D98A93", fem: true, irisR: 17.5 };
  const lock = (s) => G(`translate(180 0) scale(${s} 1)`, P("M74 138C98 160 96 214 102 256 108 296 110 326 96 352 88 346 86 338 82 330 80 340 74 346 66 350 60 316 66 280 66 240 64 200 62 164 74 138Z", lk, { s: O, w: 2.8 }), strands(["M80 164C90 204 84 262 92 318", "M74 186C76 232 70 280 74 326"], O, 2.2, .4), P("M86 172C94 206 92 236 96 262", "none", { s: "#C97A55", w: 4.4, a: .55 }));
  c.parts = () => ({
    back: `<defs>${hd}${ld}${pd}</defs>` + P("M80 156C70 74 118 26 180 26S290 74 280 156C284 230 296 290 290 344 262 356 246 344 238 326H122C114 344 98 356 70 344 64 290 76 230 80 156Z", lk, { s: O, w: 3 }),
    behind: both(lock),
    body: P("M70 362C72 322 96 302 134 294H226C264 302 288 322 290 362Z", pg, { s: "#C46A80", w: 3 }) + P("M148 276L180 336 212 276Z", sk) + P("M180 334V362", "none", { s: "#6C8FC4", w: 3 }) + E(189, 350, 3.4, 3.4, "#fff", { s: "#C46A80", w: 1.6 }) +
      both((s) => G(`translate(180 0) scale(${s} 1)`, P("M28 272C44 278 58 288 64 300L46 312 54 322 0 340 8 318C18 304 26 290 28 272Z", "#FFE0E6", { s: "#C46A80", w: 2.8 }), P("M56 300L38 312 45 320 9 333", "none", { s: "#6C8FC4", w: 2.6 }), P("M82 318Q90 338 88 362", "none", { s: "#C46A80", w: 2.4 }))) + P("M150 284Q180 312 210 284", "none", { s: "#F0C65A", w: 3 }) + G("translate(180 303) scale(.95)", P("M0 -4C-5 -12 -15 -5 -8 2L0 9 8 2C15 -5 5 -12 0 -4Z", "#E5475F", { s: "#9C2138", w: 1.8 })),
    shade: P("M86 158C84 76 128 42 180 42S276 76 274 158C262 146 256 130 250 122 226 116 200 96 180 72 160 96 134 116 110 122 104 130 98 146 86 158Z", "@"),
    // a curtain fringe, parted in the middle
    front: P("M80 172C66 80 116 26 180 26S294 80 280 172C268 164 260 148 256 132 224 128 194 102 180 70 166 102 136 128 104 132 100 148 92 164 80 172Z", hg, { s: O, w: 3 }) + strands(["M108 128C112 100 134 72 170 54", "M130 122C140 98 156 76 176 62", "M252 128C248 100 226 72 190 54", "M230 122C220 98 204 76 184 62", "M92 146C92 118 104 90 122 72", "M268 146C268 118 256 90 238 72"], O, 2.2, .5) + P("M112 104C122 84 140 68 160 60 146 78 134 94 126 112ZM248 104C238 84 220 68 200 60 214 78 226 94 234 112Z", "#A8674C", { a: .6 }),
    top: crown({ light: "#FFE07A", dark: "#F3AE34", band: "#FFCF55", line: "#A86A12", shine: "#FFF6CC", word: "#7A1E3C", ball: "#FFF3C4", gem: "#E8365A" }, "QUEEN"),
  });
  return lower(person(c, p));
};
WHO.king = (p) => {
  const O = "#0B090C", H = "#232026", sk = "#E3AD7C", B = "#2B1F1B";
  const c = { skin: sk, blush: "#E88466", iris: "#5F3A1E", lips: "#B4574A", brow: "#19151A", browT: 1.35, browY: -41, lash: "#171114", lashW: 4.8, eyeW: 21, eyeH: 23.5, irisR: 16 };
  const top = [[104, 122, 17], [110, 100, 20], [132, 84, 22], [160, 78, 22], [190, 74, 24], [220, 80, 22], [246, 98, 20], [256, 120, 16], [148, 60, 22], [184, 52, 24], [220, 62, 21]];
  c.beard = P("M84 150H99C103 178 112 196 130 203 146 208 156 205 166 207 173 209 187 209 194 207 204 205 214 208 230 203 248 196 257 178 261 150H276V262H84Z", B) + P("M153 216C160 211 170 212 180 215 190 212 200 211 207 216 211 226 198 241 180 241S149 226 153 216Z", sk) + P("M172 243Q180 247 188 243", "none", { s: "#4B3830", w: 3, a: .8 }) + strands(["M112 206Q118 222 130 234", "M248 206Q242 222 230 234", "M142 214Q140 230 150 242", "M218 214Q220 230 210 242"], "#6A5046", 2.4, .5);
  c.glasses = (t) => both((s) => { const far = Math.sign(t) === s ? 1 - .2 * Math.abs(t) : 1 + .02 * Math.abs(t); return G(`${at(s * 40, 0)} scale(${n(s * far)} 1)`, P("M-27 -20Q-26 -27 -17 -28H19Q30 -28 31 -18L29 10Q26 28 4 28T-24 12Z", "#FFFFFF", { s: "#141116", w: 6, a: 1 }).replace('fill="#FFFFFF"', 'fill="#FFFFFF" fill-opacity=".04"'), P("M-15 -18L-6 -18M-18 -10L-14 -10", "none", { s: "#fff", w: 3, a: .7 }), P("M31 -14L46 -17", "none", { s: "#141116", w: 6 })); }) + P("M-13 -10Q0 -17 13 -10", "none", { s: "#141116", w: 6 });
  c.parts = () => ({
    back: P("M90 172C80 100 122 50 180 50S280 100 270 172Z", H, { s: O, w: 3 }),
    body: P("M62 362C64 316 92 296 130 288H230C268 296 296 316 298 362Z", "#2A2A31", { s: "#08080A", w: 3 }) + P("M150 280L180 304 210 280 222 362H138Z", "#17171C", { s: "#08080A", w: 2.4 }) + P("M156 283Q180 306 204 283L200 300Q180 314 160 300Z", "#F4F5F8", { s: "#8C90A0", w: 2 }) +
      both((s) => G(`translate(180 0) scale(${s} 1)`, P("M28 270C52 274 72 288 78 306 66 316 54 330 46 362H24C32 330 34 300 28 270Z", "#383842", { s: "#08080A", w: 3 }), P("M34 282C52 288 62 296 68 306", "none", { s: "#5C5C6A", w: 3, a: .8 }), P("M88 318Q98 338 97 362", "none", { s: "#08080A", w: 2.6 }))),
    shade: top.map(([x, y, r]) => E(x, y, r, r, "@")).join(""),
    front: both((s) => P(`M${180 + s * 90} 108C${180 + s * 96} 134 ${180 + s * 92} 152 ${180 + s * 86} 172 ${180 + s * 78} 156 ${180 + s * 76} 136 ${180 + s * 74} 114Z`, H, { s: O, w: 2.6 })) + curls(top, H, O) + strands(["M128 78Q142 60 160 56", "M196 50Q212 52 222 62", "M172 80Q184 68 200 72"], "#6E6878", 4, .7),
    top: crown({ light: "#8E929E", dark: "#4B4E5A", band: "#5E616E", line: "#17181D", shine: "#D3D7E2", word: "#FFFFFF", ball: "#C3C7D2", gem: "#E02438" }, "KING"),
  });
  return lower(person(c, p));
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
// ---------- the second group of people ----------
WHO.gothboy = (p) => {
  const O = "#08070B", [hg, hd] = lin("#33303D", "#121017"), sk = "#F7E6E4";
  const c = { skin: sk, skinD: "#D3A6A8", blush: "#E9929E", iris: "#7F92B8", lips: "#A8606C", brow: "#1D1A22", browT: 1, browY: -38, lash: "#100C12", lashW: 5, eyeW: 21, eyeH: 24, irisR: 16.5, shadow: "#4A4358" };
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + P("M88 176C74 92 120 38 180 38S288 92 272 176C274 196 264 208 250 210H110C96 208 86 196 88 176Z", "#1A1720", { s: O, w: 3 }),
    body: P("M68 362C70 320 96 300 134 292H226C264 300 290 320 292 362Z", "#1D1B24", { s: O, w: 3 }) + P("M140 284C146 272 214 272 220 284L224 304Q180 322 136 304Z", "#2B2834", { s: O, w: 2.8 }) + both((s) => P(`M${180 + s * 58} 298L${180 + s * 26} 362`, "none", { s: "#4C475A", w: 2.6 })) + P("M142 304Q180 352 218 304", "none", { s: "#B9BECF", w: 3.4 }) + P("M180 330V354M171 338H189", "none", { s: "#E1E4F0", w: 5 }) + P("M180 330V354M171 338H189", "none", { s: "#8D92A8", w: 1.4 }),
    ear: () => E(6, 14, 3.6, 3.6, "#E1E4F0", { s: "#8D92A8", w: 1.4 }),
    shade: P("M86 176C82 84 126 44 180 44S278 84 274 160C262 150 256 132 254 116 230 142 190 158 142 158 150 150 156 142 160 134 140 150 122 156 108 156 104 166 96 174 86 176Z", "@"),
    front: P("M84 186C66 96 112 34 180 34S296 92 276 178C266 166 260 146 256 122 232 146 194 164 140 164 150 154 158 144 162 134 142 152 124 160 110 160 106 172 96 182 84 186Z", hg, { s: O, w: 3 }) + P("M206 52C176 74 146 108 128 154 150 146 176 126 192 104 204 86 210 68 206 52Z", "#C23A58", { a: .95 }) + strands(["M112 150C124 112 152 78 188 58", "M166 158C200 136 226 104 236 70", "M210 150C236 128 252 104 256 84", "M100 150C100 114 116 80 146 58"], O, 2.6, .7) + P("M108 104C116 78 136 60 158 52 144 68 128 86 122 108Z", "#8B87A0", { a: .5 }),
  });
  return person(c, p);
};
WHO.gamer = (p) => {
  const O = "#13213F", [hg, hd] = lin("#4A6BB0", "#263D73"), sk = "#FBD7BC";
  const c = { skin: sk, blush: "#FF8A80", iris: "#3C9AD6", lips: "#C9705F", brow: "#23355F", browT: 1.05, browY: -39, lash: "#1A2036", lashW: 4.6, eyeW: 21.5, eyeH: 25, irisR: 16.5 };
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + P("M90 172C78 92 122 44 180 44S282 92 270 172C268 196 258 212 246 216H114C102 212 92 196 90 172Z", "#223765", { s: O, w: 3 }),
    body: P("M68 362C70 318 94 298 130 290 150 314 210 314 230 290 266 298 290 318 292 362Z", "#353B4B", { s: "#171B26", w: 3 }) + P("M128 284C138 272 146 268 152 268 150 290 168 304 180 310 192 304 210 290 208 268 214 268 222 272 232 284 230 306 206 320 180 322 154 320 130 306 128 284Z", "#454D62", { s: "#171B26", w: 2.8 }) + P("M190 326L170 346H182L174 362 200 340H187Z", "#5FF0C8", { s: "#1F9C7E", w: 2 }),
    noEars: true,
    shade: P("M88 160C84 78 126 48 180 48S276 78 272 160L254 128 238 146 224 116 200 148 184 112 160 146 146 116 126 146 112 126Z", "@"),
    front: P("M84 172C70 92 104 48 140 40 148 24 176 22 188 34 206 20 236 30 244 50 280 66 288 118 276 172L256 130 240 150 226 118 202 152 186 114 162 150 148 118 128 150 112 128 104 158 84 172Z", hg, { s: O, w: 3 }) + strands(["M128 146C126 112 136 80 156 60", "M162 146C164 112 170 84 184 62", "M202 148C206 116 204 86 196 64", "M240 146C240 114 232 86 216 64"], O, 2.4, .5) + P("M112 100C122 74 142 58 166 54 188 52 206 58 218 66 194 64 166 68 146 80 132 88 122 96 112 100Z", "#9DBBF0", { a: .7 }),
    top: P("M84 164C78 76 122 24 180 24S282 76 276 164", "none", { s: "#171B26", w: 19 }) + P("M84 164C78 76 122 24 180 24S282 76 276 164", "none", { s: "#4E566B", w: 13 }) + P("M112 62C130 40 154 32 178 31", "none", { s: "#9AA4BC", w: 4, a: .8 }) + both((s) => G(`translate(${180 + s * 96} 178) scale(${s} 1)`, P("M-16 -30C-6 -38 12 -34 16 -22V22C12 34 -6 38 -16 30Z", "#2A303E", { s: "#171B26", w: 3 }), P("M4 -16V16", "none", { s: "#5FF0C8", w: 6 }))) + P("M92 206C96 232 116 246 140 246", "none", { s: "#2A303E", w: 5 }) + E(144, 246, 8, 5.5, "#2A303E", { s: "#171B26", w: 2 }),
  });
  return person(c, p);
};
WHO.anime = (p) => {
  const O = "#A04A88", [hg, hd] = lin("#FFC0E2", "#E287C6"), sk = "#FFE3D8";
  const c = { skin: sk, blush: "#FF7FA6", iris: "#9A62DC", lips: "#EE6F98", brow: "#C267A4", browT: .75, browY: -40, lash: "#5A2550", wing: true, fem: true, irisR: 19 };
  c.marks = both((s) => P(`M${180 + s * 50} 205l-3 6M${180 + s * 58} 204l-3 6`, "none", { s: "#EE6F98", w: 2.4, a: .55 }));
  const star = (x, y, k) => G(`translate(${x} ${y}) scale(${k})`, P("M0 -10L3 -3.500 10 -3 4.500 2 6.500 9 0 5 -6.500 9 -4.500 2 -10 -3 -3 -3.500Z", "#FFE27A", { s: "#D79C2B", w: 2.2 }));
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + both((s) => E(180 + s * 74, 58, 34, 33, hg, { s: O, w: 3 }) + P(`M${180 + s * 74 - 18} 58A18 17 0 1 1 ${180 + s * 74 + 12} 70`, "none", { s: O, w: 2.4, a: .5 }) + P(`M${180 + s * 74 - 16} 40Q${180 + s * 74 - 4} 31 ${180 + s * 74 + 10} 34`, "none", { s: "#FFF0FA", w: 5, a: .8 })) + P("M84 162C74 80 120 32 180 32S286 80 276 162C278 206 284 240 276 262 258 272 246 262 240 250H120C114 262 102 272 84 262 76 240 82 206 84 162Z", "#D578B6", { s: O, w: 3 }),
    body: P("M72 362C74 320 98 300 134 292 150 306 210 306 226 292 262 300 286 320 288 362Z", "#FFFFFF", { s: "#9AA2C8", w: 3 }) + P("M126 290C146 276 150 274 156 272L180 316 204 272C210 274 214 276 234 290L226 328 180 344 134 328Z", "#8E9BF0", { s: "#4F5BB5", w: 2.8 }) + P("M134 318L180 334 226 318", "none", { s: "#fff", w: 3.4 }) + P("M180 330C168 318 152 322 156 334S172 344 180 336C188 344 200 346 204 334S192 318 180 330Z", "#FF93C2", { s: "#C74E8C", w: 2.6 }) + E(180, 333, 6, 6, "#FF75B2", { s: "#C74E8C", w: 2.4 }),
    shade: P("M86 158C84 76 128 42 180 42S276 76 274 158L262 150 250 116 236 142 212 148 198 112 182 146 156 150 146 114 126 144 106 142 100 156Z", "@"),
    front: P("M82 168C70 80 118 30 180 30S290 80 278 168C268 160 258 142 252 118 246 136 232 148 210 154 206 142 202 128 200 112 194 132 182 146 154 156 150 144 148 130 148 114 140 132 128 144 106 148 102 158 94 166 82 168Z", hg, { s: O, w: 3 }) + both((s) => G(`translate(180 0) scale(${s} 1)`, P("M82 140C98 156 100 190 96 222 94 240 90 248 84 254 76 236 74 200 72 176 72 160 76 148 82 140Z", hg, { s: O, w: 2.6 }))) + strands(["M126 140C126 106 140 76 160 58", "M176 146C180 114 184 86 182 56", "M232 142C232 108 220 78 204 58"], O, 2.2, .4) + P("M114 90C134 62 164 52 196 54 226 58 246 70 252 88 236 76 212 70 188 70 160 70 138 78 114 90Z", "#FFF3FA", { a: .8 }),
    top: star(118, 92, 1.15) + star(98, 112, .8),
  });
  return person(c, p);
};
WHO.princess = (p) => {
  const O = "#7E2D1C", [hg, hd] = lin("#D9683F", "#A8412A"), sk = "#FFDFCC";
  const c = { skin: sk, blush: "#FF8088", iris: "#3E9ACB", lips: "#E0556F", brow: "#A04A30", browT: .8, browY: -40, lash: "#4A1C18", wing: true, fem: true, irisR: 18.5 };
  const wave = (s) => P("M78 140C102 158 88 186 102 208 116 230 96 246 108 270 118 292 104 316 84 322 62 316 60 294 66 276 72 258 58 244 62 222 66 202 56 186 62 166 66 154 70 146 78 140Z", hg, { s: O, w: 2.8 }) + strands(["M80 160C94 180 82 200 92 222 100 244 88 256 94 282"], O, 2.2, .45) + P("M70 176C66 190 76 200 74 216", "none", { s: "#FFB28F", w: 5, a: .7 });
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + P("M82 158C72 78 118 28 180 28S288 78 278 158C284 210 290 250 280 290H80C70 250 76 210 82 158Z", "#96391F", { s: O, w: 3 }),
    body: P("M98 340C104 304 140 296 158 276H202C220 296 256 304 262 340Z", sk, { s: mix(sk, "#6b2a20", .55), w: 2.6 }) + P("M84 362C88 336 102 320 128 312 150 326 210 326 232 312 258 320 272 336 276 362Z", "#B79CF5", { s: "#6A4DB8", w: 3 }) + P("M126 300C140 318 220 318 234 300L240 322Q180 346 120 322Z", "#D9C9FF", { s: "#6A4DB8", w: 2.6 }) + both((s) => E(180 + s * 92, 330, 25, 22, "#D9C9FF", { s: "#6A4DB8", w: 2.8 })) + P("M146 282Q180 304 214 282", "none", { s: "#F2D27A", w: 3.4 }) + E(180, 296, 7, 8, "#6FD3F2", { s: "#2B83A6", w: 2 }) + E(178, 293, 2, 2.4, "#fff"),
    behind: both((s) => G(`translate(180 0) scale(${s} 1)`, wave(s))),
    shade: P("M86 156C84 76 128 42 180 42S276 76 274 156C258 142 244 124 236 102 214 118 194 112 180 96 166 112 146 118 124 102 116 124 102 142 86 156Z", "@"),
    front: P("M82 166C70 80 118 28 180 28S290 80 278 166C262 152 246 130 238 106 216 122 194 116 180 98 166 116 144 122 122 106 114 130 98 152 82 166Z", hg, { s: O, w: 3 }) + strands(["M104 138C112 110 132 84 158 70", "M256 138C248 110 228 84 202 70", "M138 112C146 94 160 82 176 74", "M222 112C214 94 200 82 184 74"], O, 2.2, .45) + P("M112 92C130 66 154 56 174 56 156 66 136 80 122 100ZM248 92C236 74 220 62 204 57 222 74 232 86 238 100Z", "#FFC1A0", { a: .7 }),
    top: P("M128 66L120 28 146 48 158 14 180 42 202 14 214 48 240 28 232 66Q180 48 128 66Z", "#FFD763", { s: "#B4831C", w: 3 }) + P("M130 60Q180 44 230 60", "none", { s: "#FFF2B8", w: 3.4 }) + E(180, 47, 6, 7, "#FF7FA6", { s: "#B8405E", w: 2 }) + E(151, 52, 4, 4.6, "#7FD8F2", { s: "#2B83A6", w: 1.8 }) + E(209, 52, 4, 4.6, "#7FD8F2", { s: "#2B83A6", w: 1.8 }) + [[120, 27], [158, 13], [202, 13], [240, 27]].map(([x, y]) => E(x, y, 4.6, 4.6, "#fff", { s: "#B4831C", w: 2 })).join(""),
  });
  return person(c, p);
};
WHO.shemagh = (p) => {
  const O = "#8E8A92", sk = "#EDBD96", id = "k" + ++uid, R = "#D9333F";
  const c = { skin: sk, blush: "#F2836F", iris: "#6A4226", lips: "#B9604F", brow: "#1D1517", browT: 1.25, browY: -39, lash: "#171012", lashW: 4.8, eyeW: 21.5, eyeH: 25, irisR: 16.5 };
  const cloth = `<pattern id="${id}" width="17" height="17" patternUnits="userSpaceOnUse" patternTransform="rotate(12)"><rect width="17" height="17" fill="#FFFDFB"/><path d="M0 0h8.500v8.500h-8.500zM8.500 8.500h8.500v8.500h-8.500z" fill="${R}" opacity=".82"/><path d="M0 4.200h17M4.200 0v17" stroke="#FFFDFB" stroke-width="1.500"/></pattern>`;
  c.parts = () => ({
    noEars: true,
    back: `<defs>${cloth}</defs>` + P("M78 158C68 74 116 28 180 28S292 74 282 158C288 220 306 270 312 330H48C54 270 72 220 78 158Z", `url(#${id})`, { s: O, w: 3 }) + P("M78 158C68 74 116 28 180 28S292 74 282 158C288 220 306 270 312 330H48C54 270 72 220 78 158Z", "#5A1820", { a: .16 }),
    body: P("M72 362C74 322 98 302 134 294H226C262 302 286 322 288 362Z", "#FDFEFF", { s: "#A9B4C4", w: 3 }) + P("M152 276L180 300 208 276 214 300 180 316 146 300Z", "#fff", { s: "#A9B4C4", w: 2.6 }) + P("M180 312V362", "none", { s: "#C4CDDA", w: 2.6 }) + E(180, 328, 3.4, 3.4, "#C4CDDA") + E(180, 346, 3.4, 3.4, "#C4CDDA"),
    shade: P("M80 158C80 78 126 46 180 46S280 78 280 158C268 148 262 128 258 112 214 98 146 98 102 112 98 128 92 148 80 158Z", "@"),
    front: P("M76 164C62 74 114 26 180 26S298 74 284 164C290 214 304 262 310 312 282 320 268 306 264 284 258 240 268 190 254 112 208 96 152 96 106 112 92 190 102 240 96 284 92 306 78 320 50 312 56 262 70 214 76 164Z", `url(#${id})`, { s: O, w: 3 }) + strands(["M92 150C86 200 78 250 70 300", "M268 150C274 200 282 250 290 300"], "#7A2A32", 3, .3) + P("M106 112C152 96 208 96 254 112", "none", { s: "#fff", w: 5, a: .8 }),
    top: P("M82 92C112 66 144 56 180 56S248 66 278 92", "none", { s: "#0C0A0D", w: 17 }) + P("M84 76C114 50 146 40 180 40S246 50 276 76", "none", { s: "#0C0A0D", w: 17 }) + P("M84 92C114 67 146 58 180 58S246 67 276 92M86 76C116 51 146 42 180 42S244 51 274 76", "none", { s: "#38343E", w: 5, a: .9 }),
  });
  return person(c, p);
};
WHO.witch = (p) => {
  const O = "#8A86B4", [hg, hd] = lin("#F4F2FF", "#C6C0EE"), sk = "#FFE6DC", V = "#5B3A94", VO = "#2E1A54";
  const c = { skin: sk, blush: "#FF86A6", iris: "#3FA88C", lips: "#D9567E", brow: "#A49CCB", browT: .8, browY: -39, lash: "#3A2A52", wing: true, fem: true, irisR: 18.5 };
  c.marks = P("M126 206l2.400 5 5.400 .6 -4 3.800 1.200 5.400 -5 -2.800 -5 2.800 1.200 -5.400 -4 -3.800 5.400 -.6z", "#FFD763", { s: "#C79A2E", w: 1.2 });
  c.parts = () => ({
    back: `<defs>${hd}</defs>` + P("M84 158C76 82 120 36 180 36S284 82 276 158C280 220 294 270 284 326 262 338 246 326 238 314H122C114 326 98 338 76 326 66 270 80 220 84 158Z", hg, { s: O, w: 3 }) + strands(["M96 220C92 262 90 292 94 322", "M264 220C268 262 270 292 266 322"], O, 2.6, .5),
    body: P("M70 362C72 322 96 302 132 296 150 308 210 308 228 296 264 302 288 322 290 362Z", V, { s: VO, w: 3 }) + P("M128 290C146 310 214 310 232 290L246 316Q180 346 114 316Z", "#7A54BD", { s: VO, w: 2.8 }) + P("M180 312C168 300 150 304 154 317S171 328 180 319C189 328 202 330 206 317S192 300 180 312Z", "#FF9A4A", { s: "#B85A12", w: 2.6 }) + E(180, 315, 6, 6, "#FFD763", { s: "#B4831C", w: 2.2 }),
    behind: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M80 146C98 172 94 220 102 258 106 284 100 306 88 318 74 292 78 256 74 222 70 192 70 164 80 146Z", hg, { s: O, w: 2.8 }))),
    shade: P("M82 156V100H278V156C262 142 254 130 250 118 228 134 204 130 188 114 170 132 138 144 108 138 102 148 94 154 82 156Z", "@"),
    front: P("M82 168C72 110 90 84 110 76H250C272 86 290 110 278 168C264 156 256 140 252 122 228 140 206 134 188 116 168 136 136 148 108 142 104 154 96 164 82 168Z", hg, { s: O, w: 3 }) + strands(["M112 136C118 116 130 100 148 90", "M150 128C162 112 176 102 190 96", "M250 120C244 106 234 96 222 90"], O, 2.2, .5),
    top: P("M108 92C126 54 154 24 200 9 210 7 216 14 208 21 218 38 240 64 256 92Z", V, { s: VO, w: 3 }) + P("M146 54Q164 34 186 23", "none", { s: "#9C78DE", w: 6, a: .8 }) + P("M106 92C128 74 232 74 256 92L258 104C230 88 130 88 104 104Z", "#FF9A4A", { s: "#B85A12", w: 2.6 }) + P("M52 112C84 88 276 88 308 112 316 122 306 130 294 126 242 104 118 104 66 126 54 130 44 122 52 112Z", V, { s: VO, w: 3 }) + P("M78 108C114 96 170 94 210 95", "none", { s: "#9C78DE", w: 4.4, a: .8 }) + G("translate(180 88) scale(1.25)", P("M0 -10L3 -3.500 10 -3 4.500 2 6.500 9 0 5 -6.500 9 -4.500 2 -10 -3 -3 -3.500Z", "#FFE27A", { s: "#B4831C", w: 2 })),
  });
  return person(c, p);
};
WHO.curly = (p) => {
  const O = "#24120E", H = "#5A3327", sk = "#C98B62";
  const c = { skin: sk, blush: "#E8644E", iris: "#7A4A24", lips: "#B8485A", brow: "#2E1A15", browT: .95, browY: -39, lash: "#1A0E0D", wing: true, fem: true };
  const ring = []; for (let i = 0; i < 17; i++) { const a = Math.PI * (.86 + 1.28 * i / 16); ring.push([180 + Math.cos(a) * 116, 148 + Math.sin(a) * 100, 31]); }
  const bangs = [[108, 104, 21], [134, 86, 22], [162, 78, 22], [192, 78, 22], [220, 84, 22], [248, 102, 21]];
  c.parts = () => ({
    back: curls(ring.concat([[70, 200, 29], [84, 236, 27], [290, 200, 29], [276, 236, 27]]), H, O) + E(180, 142, 112, 104, H),
    body: P("M70 362C72 322 98 302 134 294 150 308 210 308 226 294 262 302 288 322 290 362Z", "#FF9A55", { s: "#B5561A", w: 3 }) + both((s) => P(`M${180 + s * 48} 294L${180 + s * 42} 362`, "none", { s: "#FFD9B0", w: 7, a: .8 })) + P("M144 284Q180 310 216 284", "none", { s: "#FFD763", w: 4 }),
    ear: () => E(8, 34, 13, 14, "none", { s: "#FFD763", w: 5 }),
    shade: bangs.map(([x, y, r]) => E(x, y, r, r, "@")).join(""), front: curls(bangs, H, O) + strands(["M150 66Q166 58 184 60", "M112 86Q118 76 128 72"], "#A9745E", 4.4, .8),
    top: P("M80 92C108 50 146 36 180 36S252 50 280 92L268 108C242 70 212 58 180 58S118 70 92 108Z", "#FFC93F", { s: "#B4831C", w: 3 }) + [[112, 76], [146, 55], [180, 48], [214, 55], [248, 76]].map(([x, y]) => E(x, y, 4.4, 4.4, "#FF7A59")).join("") + P("M170 42C150 16 126 14 128 32 130 44 150 48 170 44ZM190 42C210 16 234 14 232 32 230 44 210 48 190 44Z", "#FFC93F", { s: "#B4831C", w: 3 }) + E(180, 42, 11, 10, "#FFDC78", { s: "#B4831C", w: 2.8 }),
  });
  return person(c, p);
};
WHO.cool = (p) => {
  const O = "#1A1012", sk = "#D9A074", R = "#D7404E";
  const c = { skin: sk, blush: "#EC7A62", iris: "#5E3A22", lips: "#A9574A", brow: "#23171A", browT: 1.2, browY: -39, browR: -3, lash: "#1A1012", lashW: 4.8, eyeW: 21, eyeH: 23, irisR: 16 };
  c.parts = () => ({
    back: P("M92 170C80 100 122 50 180 50S280 100 268 170Z", "#2C1E20", { s: O, w: 3 }),
    body: P("M66 362C68 318 94 298 132 290H228C266 298 292 318 294 362Z", R, { s: "#6E1420", w: 3 }) + both((s) => G(`translate(180 0) scale(${s} 1)`, P("M52 292C84 300 108 318 114 362H88C86 336 74 316 44 304Z", "#FBF6EF", { s: "#6E1420", w: 2.6 }))) + P("M150 280L180 314 210 280 224 292 206 362H154L136 292Z", "#fff", { s: "#A9B4C4", w: 2.6 }) + both((s) => P(`M${180 + s * 44} 290L${180 + s * 24} 362`, "none", { s: "#6E1420", w: 3 })) + P("M146 290Q180 336 214 290", "none", { s: "#F2C84C", w: 4.4 }),
    shade: P("M84 150V96H276V150L262 118C216 104 144 104 98 118Z", "@"),
    front: both((s) => P(`M${180 + s * 74} 112C${180 + s * 88} 124 ${180 + s * 90} 146 ${180 + s * 85} 166 ${180 + s * 79} 154 ${180 + s * 76} 134 ${180 + s * 72} 120Z`, "#2C1E20", { s: O, w: 2.4 })) + P("M86 120C78 58 124 24 180 24S282 58 274 120C216 100 144 100 86 120Z", "#2B3142", { s: "#11141E", w: 3 }) + P("M180 24V104M132 36C120 58 114 84 114 110M228 36C240 58 246 84 246 110", "none", { s: "#11141E", w: 2.4, a: .55 }) + E(180, 25, 8, 5, "#D7404E", { s: "#6E1420", w: 2 }) + P("M104 80C112 58 128 44 148 38", "none", { s: "#8D97B2", w: 6, a: .7 }) + P("M86 120C144 100 216 100 274 120L275 130C216 112 144 112 85 130Z", R, { s: "#6E1420", w: 2.6 }),
    top: both((s) => P(`M${180 + s * 9} 80C${180 + s * 30} 70 ${180 + s * 62} 72 ${180 + s * 76} 84 ${180 + s * 76} 104 ${180 + s * 60} 114 ${180 + s * 40} 112 ${180 + s * 20} 110 ${180 + s * 9} 98 ${180 + s * 9} 80Z`, "#15161D", { s: "#C9A24A", w: 3.4 }) + P(`M${180 + s * 20} 84Q${180 + s * 34} 78 ${180 + s * 48} 80`, "none", { s: "#8FC7FF", w: 5, a: .75 })) + P("M171 82Q180 77 189 82", "none", { s: "#C9A24A", w: 4 }),
  });
  return person(c, p);
};

// ---------- the second group of creatures ----------
WHO.fox = (p) => beast({ fur: "#FF9350", out: "#9C4316", line: "#6B2C12", noseY: 201, face: "M80 156C80 98 124 70 180 70S280 98 280 156C282 186 262 210 236 226 214 240 198 250 180 250S146 240 124 226C98 210 78 186 80 156Z", eye: { iris: "#C9812A", lash: "#3E1A0E", wing: true }, parts: (q, fg) => ({
  body: bust("#FF9350", "#9C4316", "#FFF4E8") + P("M136 276Q180 300 224 276L225 288Q180 313 135 288Z", "#57A56A", { s: "#256B3A", w: 2.6 }) + P("M196 296l22 34 6 -14 14 -2 -20 -28z", "#57A56A", { s: "#256B3A", w: 2.6 }),
  ears: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M24 92C40 48 68 16 86 12 104 28 108 80 96 134Z", fg, { s: "#9C4316", w: 3 }), P("M66 30C74 18 82 13 86 12 98 24 102 44 102 62 90 48 78 38 66 30Z", "#5A2A1A"), P("M48 90C58 62 72 48 80 46 88 60 90 84 86 108Z", "#FFE3D0"))),
  marks: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M0 262V206C14 196 26 206 40 198 62 186 84 184 110 170V262Z", "#FFF8F0"))) + P("M172 72Q180 100 188 72Z", "#FFB98A"), nose: P("M-8 -5Q0 -9 8 -5Q6 4 0 6T-8 -5Z", "#4A1F14") + E(-2, -4, 2.6, 1.5, "#fff", { a: .6 }) }) }, p);
WHO.blackcat = (p) => beast({ fur: "#4A4358", out: "#191521", line: "#E9DFF5", browC: "#E9DFF5", noseY: 199, blush: "#E86FA8", eye: { iris: "#F2C230", lash: "#0F0C15", closed: "#E9DFF5", wing: true }, parts: (q, fg) => ({
  body: bust("#4A4358", "#191521") + P("M136 276Q180 300 224 276L225 288Q180 313 135 288Z", "#9B5DE8", { s: "#4E2590", w: 2.6 }) + E(180, 305, 11, 11, "#F2F0FA", { s: "#8D90A8", w: 2 }) + E(184.5, 302, 9, 9, "#4A4358"),
  ears: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M28 88C44 50 66 28 80 26 94 34 100 78 92 124Z", fg, { s: "#191521", w: 3 }), P("M48 84C58 60 70 48 77 46 84 56 86 82 82 104Z", "#B07CCB"))) + E(262, 88, 5, 6, "none", { s: "#E1E4F0", w: 3 }),
  marks: G("translate(180 104) scale(.9)", P("M7 -13A14 14 0 1 0 7 13 11 11 0 1 1 7 -13Z", "#F2D27A")),
  nose: P("M-7 -4Q0 -8 7 -4Q5 4 0 5T-7 -4Z", "#F07BA8", { s: "#8E2F5C", w: 2 }), over: both((s) => P(`M${180 + s * 66} 206l${s * 36} -6M${180 + s * 66} 214l${s * 36} 3M${180 + s * 64} 222l${s * 32} 11`, "none", { s: "#D9CFEA", w: 2.4, a: .9 })) }) }, p);
WHO.bear = (p) => beast({ fur: "#C98F5E", out: "#6E4324", line: "#4E2B16", noseY: 201, eye: { iris: "#6B4024", lash: "#3A2012" }, parts: (q, fg) => ({
  body: bust("#C98F5E", "#6E4324", "#EFD3AE") + P("M180 288C162 268 138 274 142 294S168 310 180 298C192 310 214 314 218 294S198 268 180 288Z", "#FF7A86", { s: "#B73E50", w: 2.8 }) + E(180, 293, 8.500, 9, "#FFA3AB", { s: "#B73E50", w: 2.6 }),
  ears: both((s) => E(180 + s * 70, 82, 32, 31, fg, { s: "#6E4324", w: 3 }) + E(180 + s * 70, 86, 17, 16, "#F2C0A0")), marks: E(180, 222, 42, 31, "#F2DCBC"),
  nose: P("M-10 -6Q0 -11 10 -6Q8 5 0 7T-10 -6Z", "#4E2B16") + E(-3, -5, 3, 1.7, "#fff", { a: .6 }) }) }, p);
WHO.frog = (p) => beast({ fur: "#9BE07A", out: "#3E8A35", line: "#2C6428", noseY: 194, blush: "#FF8E9C", apart: 14, face: "M74 176C74 116 118 92 180 92S286 116 286 176C286 224 240 250 180 250S74 224 74 176Z", eye: { iris: "#3F9E5A", lash: "#235224", eyeW: 23, eyeH: 27, irisR: 19 }, parts: (q, fg) => ({
  body: bust("#9BE07A", "#3E8A35", "#F6F9CF") + P("M144 292Q180 312 216 292", "none", { s: "#3E8A35", w: 3, a: .5 }),
  ears: "", marks: P("M60 214Q180 276 300 214V276H60Z", "#E9F8C0", { a: .9 }) + E(118, 114, 8, 6, "#74C45A") + E(242, 114, 8, 6, "#74C45A") + E(180, 104, 6, 5, "#74C45A"),
  under: both((s) => E(180 + s * 55, 158, 35, 38, "#9BE07A", { s: "#3E8A35", w: 3 }) + E(180 + s * 55, 178, 40, 26, "#9BE07A")),
  nose: E(-7, -1, 2.200, 2.800, "#3E8A35") + E(7, -1, 2.200, 2.800, "#3E8A35"),
  top: G("translate(180 86)", P("M0 6C-10 -8 -26 -10 -26 2S-12 14 0 8", "#FFB3D0", { s: "#D66A9A", w: 2.6 }), P("M0 6C10 -8 26 -10 26 2S12 14 0 8", "#FFB3D0", { s: "#D66A9A", w: 2.6 }), P("M0 4C-8 -12 -4 -24 0 -24S8 -12 0 4", "#FFB3D0", { s: "#D66A9A", w: 2.6 }), E(0, 4, 6, 6, "#FFE27A", { s: "#C79A2E", w: 2.2 })) }) }, p);
WHO.penguin = (p) => beast({ fur: "#3F4E74", out: "#1A2340", line: "#1A2340", noseY: 198, eye: { iris: "#4A6FC0", lash: "#141A30", eyeW: 20, eyeH: 24, irisR: 17 }, parts: (q, fg) => ({
  body: bust("#3F4E74", "#1A2340", "#FFFFFF") + P("M128 272Q180 304 232 272L236 290Q180 324 124 290Z", "#FF6F7E", { s: "#A82E42", w: 2.8 }) + strands(["M150 286l-3 14", "M180 292v16", "M210 286l3 14"], "#FFC3CB", 4, .8),
  ears: "", marks: P("M180 118C160 92 108 100 104 158 100 206 134 240 180 242S260 206 256 158C252 100 200 92 180 118Z", "#FFFFFF"),
  nose: P("M-15 -3Q0 -13 15 -3Q9 9 0 11T-15 -3Z", "#FFB03F", { s: "#B4660E", w: 2.6 }) + P("M-15 -3Q0 3 15 -3", "none", { s: "#B4660E", w: 2 }),
  top: P("M180 74C170 52 182 40 192 34 190 46 196 50 206 46 200 56 196 66 186 74Z", "#3F4E74", { s: "#1A2340", w: 3 }) }) }, p);
WHO.koala = (p) => beast({ fur: "#B7BFCE", out: "#66708A", line: "#474E63", noseY: 196, eye: { iris: "#6A5448", lash: "#2C3042", eyeW: 19.5, eyeH: 23, irisR: 17 }, parts: (q, fg) => ({
  body: bust("#B7BFCE", "#66708A", "#F6F8FC") + G("translate(214 292) rotate(18)", P("M0 0C-6 -20 10 -34 26 -34 28 -16 18 0 0 0Z", "#7CCB7E", { s: "#357A44", w: 2.6 }), P("M4 -4Q14 -14 22 -30", "none", { s: "#357A44", w: 2 })),
  ears: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M44 104C40 60 66 40 92 44 120 46 130 78 118 104 110 124 88 134 72 130Z", fg, { s: "#66708A", w: 3 }), P("M66 102C62 78 76 64 92 66 108 68 114 86 106 102 98 114 82 116 74 112Z", "#FFD3DC"), P("M108 112l12 6M100 122l9 10", "none", { s: "#66708A", w: 2.6 }))),
  marks: E(180, 236, 40, 22, "#F1F3F8"), nose: P("M-15 -12C-15 -26 15 -26 15 -12 17 4 9 9 0 9S-17 4 -15 -12Z", "#3B4156", { s: "#23283A", w: 2.4 }) + P("M-7 -16Q-2 -20 4 -19", "none", { s: "#fff", w: 3.4, a: .6 }) }) }, p);
WHO.unicorn = (p) => beast({ fur: "#FFFFFF", out: "#A79BC9", line: "#7A5E9C", noseY: 204, blush: "#FF8AB8", eye: { iris: "#7A7BE8", lash: "#4A3A6B", wing: true, irisR: 19 }, parts: (q, fg) => ({
  body: bust("#FFFFFF", "#A79BC9") + P("M228 262C262 276 276 312 274 360H236C244 326 236 292 214 276Z", "#FFB3DC", { s: "#C76AA4", w: 2.6 }) + P("M136 280Q180 302 214 282", "none", { s: "#FFD763", w: 5 }),
  ears: both((s) => G(`translate(180 0) scale(${s} 1)`, P("M44 88C46 54 62 34 76 30 86 46 86 74 78 104Z", fg, { s: "#A79BC9", w: 3 }), P("M56 86C58 64 66 52 73 48 77 60 76 78 72 94Z", "#FFC9DE"))),
  marks: E(180, 230, 52, 26, "#FFE3EE"), nose: E(-9, -1, 2.600, 3.200, "#C78AA8") + E(9, -1, 2.600, 3.200, "#C78AA8"),
  top: P("M180 6L196 76H164Z", "#FFD763", { s: "#C28F1F", w: 3 }) + P("M171 42l15 -9M168 58l22 -12M165 72l28 -14", "none", { s: "#C28F1F", w: 2.6, a: .75 }) + P("M176 22l-6 34", "none", { s: "#FFF6CF", w: 3.4 }) +
    P("M166 78C146 58 118 62 106 82 92 104 96 128 84 146 108 148 124 134 130 118 136 126 150 122 156 112 164 106 170 92 166 78Z", "#FFB3DC", { s: "#C76AA4", w: 2.8 }) + P("M150 84C132 80 120 92 116 112", "none", { s: "#FFE3F2", w: 5 }) + P("M176 80C196 62 222 66 232 84 236 94 236 104 232 112 220 112 208 106 202 98 194 100 180 94 176 80Z", "#B9A6FF", { s: "#7E68CF", w: 2.8 }) + P("M192 82Q208 76 220 88", "none", { s: "#E3DAFF", w: 4.6 }) }) }, p);
WHO.axolotl = (p) => beast({ fur: "#FFC2D6", out: "#C2688C", line: "#99426A", noseY: 194, blush: "#FF5F92", apart: 18, face: "M72 168C72 106 120 78 180 78S288 106 288 168C288 222 240 250 180 250S72 222 72 168Z", eye: { iris: "#5A4A8C", lash: "#5A2444", eyeW: 19, eyeH: 23, irisR: 18 }, parts: (q, fg) => ({
  body: bust("#FFC2D6", "#C2688C", "#FFEDF3"),
  ears: both((s) => G(`translate(180 0) scale(${s} 1)`, [[-34, 92, 116], [-6, 102, 150], [22, 100, 188]].map(([a, x, y]) => G(`translate(${x - 8} ${y}) rotate(${a})`, P("M0 -11C18 -16 40 -12 50 0 40 12 18 14 0 11Z", "#FF7FA8", { s: "#B23E6C", w: 2.8 }), P("M10 -14l-3 -8M22 -14l0 -8M34 -11l4 -7M10 13l-3 8M22 13l0 8M34 10l4 7", "none", { s: "#FF7FA8", w: 5 }), P("M4 0H40", "none", { s: "#FFB3CB", w: 3.4 }))).join(""))),
  marks: E(140, 108, 6, 5, "#FF9FBE") + E(126, 120, 4, 3.4, "#FF9FBE") + E(222, 106, 6, 5, "#FF9FBE") + E(238, 118, 4, 3.4, "#FF9FBE"), nose: "",
  top: "" }) }, p);

// ---------- a hand on the edge of the box (100 x 100; the edge is at 59) ----------
function hand(k) {
  const f = (fill, o, nail, tip) => [[13, 80], [31.5, 86], [50, 87], [68.500, 81]].map(([x, b], i) => { const y = i === 1 || i === 2 ? 30 : 34; return `<rect x="${x}" y="${y}" width="18.500" height="${b - y}" rx="9.200" fill="${fill}" stroke="${o}" stroke-width="3"/>` + (tip ? `<path d="M${x + 1.500} ${b - 13}h15.500v3a7.700 8.500 0 0 1 -15.500 0z" fill="${tip}"/>` : "") + (nail ? `<rect x="${x + 4.700}" y="${b - 14.500}" width="9" height="11" rx="4.300" fill="${nail}"/>` : "") + P(`M${x + 6} ${y + 7}v5`, "none", { s: "#fff", w: 3, a: .5 }); }).join("");
  const paw = (fill, o, tip) => P("M10 58C8 40 24 32 50 32S92 40 90 58C92 74 84 84 74 83 68 82 65 80 63 77 61 86 56 89 50 89S39 86 37 77C35 80 32 82 26 83 16 84 8 74 10 58Z", fill, { s: o, w: 3.4 }) + (tip ? P("M12.500 64C22 58 34 60 37 72 34 79 30 80.500 25 81 17 81 12 74 12.500 64ZM39 70C42 60 58 60 61 70 61 82 56 87 50 87S39 82 39 70ZM63 72C66 60 78 58 87.500 64 88 74 83 81 75 81 70 80.500 66 79 63 72Z", tip) : "") + P("M37 66V78M63 66V78", "none", { s: o, w: 3.2 }) + P("M26 41Q36 37 46 37", "none", { s: "#fff", w: 3.6, a: .5 });
  return { queen: () => f("#F8D2B0", "#BE8D6C", "#B23A5C"), king: () => f("#E3AD7C", "#A0713F"), goth: () => f("#F9E9EA", "#A98790", "#1A1420"), soft: () => f("#FFDCC8", "#C68E77", "#FF86A6"), oldmoney: () => f("#F8D3B6", "#B98A6C"), inventor: () => f("#FFDCC6", "#C68E77"), boy: () => f("#EFBE96", "#AE7B57"), girl: () => f("#FBD3B4", "#BF8A6C", "#5FE0EC"), hijab: () => f("#FAD0AE", "#BC8765", "#F2A0AC"),
    astro: () => f("#F6FAFD", "#8FA3B8", null, "#FF8B4A"), cat: () => paw("#FFB765", "#A85A1C", "#FFF3E2"), bunny: () => paw("#FFF7F5", "#C08A98"), panda: () => paw("#34363F", "#111217", "#4A4D5A"), robot: () => f("#EAF6FB", "#5E8CA3", null, "#4FC3D6"),
    ghost: () => P("M22 56C20 38 34 32 50 32S80 38 78 56C80 78 66 88 50 88S20 78 22 56Z", "#F1EDFF", { s: "#9C90DA", w: 3.4 }) + P("M34 44Q42 39 52 39", "none", { s: "#fff", w: 4 }),
    gothboy: () => f("#F7E6E4", "#A98A88", "#1A1720"), gamer: () => f("#FBD7BC", "#BC8E70"), anime: () => f("#FFE3D8", "#C9938A", "#C9A3FF"), princess: () => f("#FFDFCC", "#C68E77", "#F2A0C0"), shemagh: () => f("#EDBD96", "#AE7B57"), witch: () => f("#FFE6DC", "#C9938A", "#7A54BD"),
    curly: () => f("#C98B62", "#8A5736", "#FFC93F"), cool: () => f("#D9A074", "#99683F"), noir: () => f("#FFE3D0", "#C49A82", "#C2455C"), fox: () => paw("#5A2A1A", "#2E120A"), blackcat: () => paw("#4A4358", "#191521", "#6A6280"), bear: () => paw("#C98F5E", "#6E4324", "#EFD3AE"),
    frog: () => paw("#9BE07A", "#3E8A35", "#D2F2A8"), koala: () => paw("#B7BFCE", "#66708A", "#DDE2EC"), penguin: () => P("M10 56C10 38 28 32 50 32S90 38 90 56C88 78 68 88 50 88S12 78 10 56Z", "#3F4E74", { s: "#1A2340", w: 3.4 }) + P("M28 42Q38 38 50 38", "none", { s: "#fff", w: 3.6, a: .4 }),
    unicorn: () => P("M16 34C30 30 70 30 84 34L88 74C80 86 20 86 12 74Z", "#FFFFFF", { s: "#A79BC9", w: 3.4 }) + P("M13 64C30 70 70 70 87 64L88 74C80 86 20 86 12 74Z", "#B9A6FF", { s: "#7E68CF", w: 3 }), axolotl: () => paw("#FFC2D6", "#C2688C", "#FFE3EC"),
    dino: () => paw("#8ADB8C", "#2F7D45") + P("M19 82l5 9 6 -9zM44 88l6 9 6 -9zM70 82l6 9 5 -9z", "#FFF6DC", { s: "#2F7D45", w: 2.4 }) }[k]();
}
const PEOPLE = ["queen", "king", "goth", "soft", "oldmoney", "gothboy", "anime", "princess", "witch", "gamer", "cool", "curly", "girl", "boy", "hijab", "noir", "shemagh", "inventor", "astro"];
const PETS = ["blackcat", "bunny", "cat", "fox", "bear", "panda", "koala", "penguin", "frog", "axolotl", "unicorn", "dino", "ghost", "robot"];
const KINDS = PEOPLE.concat(PETS);

// ---------- the 16 looks (the same order as LOOKS in www/peek.js) ----------
const base = { yaw: 0, pitch: 0, roll: 0, gx: 0, gy: 0, blink: 0, mouth: "smile" };
const POSES = [-1, -.5, 0, .5, 1].map((y) => ({ yaw: y, pitch: .75, gx: y * .55, gy: .75, roll: y * 2 })).concat(
  [{ pitch: .1, wide: 1 }, { pitch: .2, blink: 1 }], [-.62, -.31, 0, .31, .62].map((y) => ({ yaw: y, pitch: -.5, roll: y * 9, gx: y * .9, gy: -.85, think: 1, brow: .6, mouth: "hmm" })),
  [{ pitch: -.7, gy: -.75, wide: 1, brow: .5, mouth: "oh" }, { joy: 1, brow: .6, mouth: "laugh", roll: -4 }, { joy: 1, brow: .9, mouth: "laugh2", roll: 4, pitch: -.15 }, { sad: 1, pitch: .5, gy: .3, mouth: "sad" }]).map((p) => Object.assign({}, base, p));
const draw = (k, p) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 360">${WHO[k](Object.assign({}, base, p))}</svg>`;
if (typeof module !== "undefined") module.exports = { draw, hand: (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${hand(k)}</svg>`, KINDS, PEOPLE, PETS, POSES };
