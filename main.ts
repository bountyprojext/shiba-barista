// Shiba Barista Latte Art Sprint — one original picture, drawn entirely in code.
// A focused Shiba Inu barista pours a rosetta into a ceramic cup in a warm cafe.
// Software rasterizer at 2x supersampling, PNG encoded with node:zlib. No assets,
// no network, no dependencies, fully deterministic.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";

const W = 1024;
const SS = 2; // supersample factor for smooth edges
const SW = W * SS;
const buf = new Uint8ClampedArray(SW * SW * 4);

type Col = [number, number, number];
const C = (hex: string): Col => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const mix = (a: Col, b: Col, t: number): Col => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const shade = (a: Col, f: number): Col => [a[0] * f, a[1] * f, a[2] * f];

// palette — warm cafe, orange shiba, deep teal apron accents
const WALL_TOP = C("#f9e7c8"), WALL_BOT = C("#eebd8f");
const WOOD_D = C("#8a5a33"), WOOD = C("#a9743f"), WOOD_L = C("#c98f52");
const TEAL = C("#1f5f5b"), TEAL_D = C("#174a47"), TEAL_L = C("#2e7d76");
const CREAM = C("#fff3df"), PAPER = C("#fdf8ec");
const FUR = C("#e08a3c"), FUR_D = C("#c46f2a"), FUR_L = C("#efa557");
const Ura = C("#fdf0d8"); // cream urajiro markings
const INK = C("#3a2417"), NOSE = C("#2b1a12");
const PINK = C("#f2a0a0"), TONGUE = C("#ef8fa5");
const COFFEE = C("#7a4a26"), COFFEE_D = C("#5d3719"), MILK = C("#fff6e6");
const STEEL = C("#cfd6da"), STEEL_D = C("#9aa7ad"), STEEL_L = C("#eef3f5");
const RED = C("#c2453a");

function blend(x: number, y: number, col: Col, a: number) {
  if (x < 0 || y < 0 || x >= SW || y >= SW || a <= 0) return;
  const i = (y * SW + x) * 4;
  const ia = 1 - a;
  buf[i] = col[0] * a + buf[i] * ia;
  buf[i + 1] = col[1] * a + buf[i + 1] * ia;
  buf[i + 2] = col[2] * a + buf[i + 2] * ia;
  buf[i + 3] = 255;
}

// iterate pixels in a 1024-space bounding box; fn gets 1024-space coords
function scan(x0: number, y0: number, x1: number, y1: number,
              fn: (x: number, y: number) => void) {
  const ix0 = Math.max(0, Math.floor(x0 * SS)), ix1 = Math.min(SW - 1, Math.ceil(x1 * SS));
  const iy0 = Math.max(0, Math.floor(y0 * SS)), iy1 = Math.min(SW - 1, Math.ceil(y1 * SS));
  for (let iy = iy0; iy <= iy1; iy++)
    for (let ix = ix0; ix <= ix1; ix++) fn((ix + 0.5) / SS, (iy + 0.5) / SS);
}
function put(x: number, y: number, col: Col, a = 1) {
  blend(Math.round(x * SS - 0.5), Math.round(y * SS - 0.5), col, a);
}

function rect(x: number, y: number, w: number, h: number, col: Col, a = 1) {
  scan(x, y, x + w, y + h, (px, py) => { if (px >= x && px < x + w && py >= y && py < y + h) put(px, py, col, a); });
}
function rrect(x: number, y: number, w: number, h: number, r: number, col: Col, a = 1) {
  scan(x, y, x + w, y + h, (px, py) => {
    const dx = Math.max(x + r - px, px - (x + w - r), 0);
    const dy = Math.max(y + r - py, py - (y + h - r), 0);
    if (px >= x && px < x + w && py >= y && py < y + h && dx * dx + dy * dy <= r * r) put(px, py, col, a);
  });
}
function ellipse(cx: number, cy: number, rx: number, ry: number, col: Col, a = 1, rot = 0) {
  const m = Math.max(rx, ry);
  const cs = Math.cos(-rot), sn = Math.sin(-rot);
  scan(cx - m, cy - m, cx + m, cy + m, (px, py) => {
    const dx = px - cx, dy = py - cy;
    const lx = dx * cs - dy * sn, ly = dx * sn + dy * cs;
    if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1) put(px, py, col, a);
  });
}
const circle = (cx: number, cy: number, r: number, col: Col, a = 1) => ellipse(cx, cy, r, r, col, a);
// soft radial blob (glows, shadows, blush)
function glow(cx: number, cy: number, r: number, col: Col, a: number, ryScale = 1) {
  scan(cx - r, cy - r * ryScale, cx + r, cy + r * ryScale, (px, py) => {
    const d = Math.hypot(px - cx, (py - cy) / ryScale) / r;
    if (d < 1) put(px, py, col, a * (1 - d) * (1 - d));
  });
}
type Pt = [number, number];
function poly(pts: Pt[], col: Col, a = 1) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  scan(x0, y0, x1, y1, (px, py) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) put(px, py, col, a);
  });
}
function distSeg(px: number, py: number, a: Pt, b: Pt): number {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - (a[0] + vx * t), py - (a[1] + vy * t));
}
// thick stroked path; width may taper via wEnd
function stroke(pts: Pt[], w: number, col: Col, a = 1, wEnd?: number) {
  const we = wEnd ?? w;
  for (let s = 0; s < pts.length - 1; s++) {
    const p = pts[s], q = pts[s + 1];
    const wa = w + (we - w) * (s / (pts.length - 1));
    const wb = w + (we - w) * ((s + 1) / (pts.length - 1));
    const m = Math.max(wa, wb) / 2 + 2;
    scan(Math.min(p[0], q[0]) - m, Math.min(p[1], q[1]) - m,
         Math.max(p[0], q[0]) + m, Math.max(p[1], q[1]) + m, (px, py) => {
      // width interpolated along the segment by projection
      const vx = q[0] - p[0], vy = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((px - p[0]) * vx + (py - p[1]) * vy) / (vx * vx + vy * vy || 1)));
      if (distSeg(px, py, p, q) <= (wa + (wb - wa) * t) / 2) put(px, py, col, a);
    });
  }
}
function bez(p0: Pt, p1: Pt, p2: Pt, n = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
              u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return out;
}
function bez3(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 36): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
              u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]);
  }
  return out;
}
const rotPt = (p: Pt, cx: number, cy: number, ang: number): Pt => {
  const cs = Math.cos(ang), sn = Math.sin(ang);
  return [cx + p[0] * cs - p[1] * sn, cy + p[0] * sn + p[1] * cs];
};
const rotAll = (pts: Pt[], cx: number, cy: number, ang: number): Pt[] =>
  pts.map((p) => rotPt(p, cx, cy, ang));
// ellipse outline as a stroked path
function ring(cx: number, cy: number, rx: number, ry: number, w: number, col: Col, a = 1, a0 = 0, a1 = Math.PI * 2) {
  const pts: Pt[] = [];
  const n = 72;
  for (let i = 0; i <= n; i++) {
    const t = a0 + (a1 - a0) * (i / n);
    pts.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]);
  }
  stroke(pts, w, col, a);
}
// dashed stitch line
function dashes(pts: Pt[], w: number, col: Col, dash = 12, gap = 9) {
  let acc = 0;
  for (let s = 0; s < pts.length - 1; s++) {
    const p = pts[s], q = pts[s + 1];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const steps = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      if ((acc + len * t) % (dash + gap) < dash)
        circle(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, w / 2, col, 0.85);
    }
    acc += len;
  }
}

// ---------- background: warm cafe wall, window, menu board, lamps ----------
function background() {
  for (let iy = 0; iy < SW; iy++) {
    const t = iy / SW;
    const col = mix(WALL_TOP, WALL_BOT, Math.pow(t, 1.15));
    for (let ix = 0; ix < SW; ix++) {
      const i = (iy * SW + ix) * 4;
      buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
    }
  }
  // subtle wall planks / wainscot line
  rect(0, 618, W, 10, shade(WALL_BOT, 0.88), 0.55);
  rect(0, 628, W, 160, mix(WALL_BOT, WOOD_L, 0.35), 0.5);

  // arched window, left — morning light
  const wx = 58, wy = 96, ww = 238, wh = 430;
  const arch = (inset: number): Pt[] => {
    const pts: Pt[] = [];
    const cx = wx + ww / 2, r = ww / 2 - inset, topY = wy + r + inset * 0.4;
    for (let i = 0; i <= 24; i++) {
      const t = Math.PI + (Math.PI * i) / 24;
      pts.push([cx + Math.cos(t) * r, topY + Math.sin(t) * r]);
    }
    pts.push([wx + ww - inset, wy + wh - inset], [wx + inset, wy + wh - inset]);
    return pts;
  };
  poly(arch(0), WOOD_D);
  poly(arch(14), C("#bfe0e2"));
  // sky gradient inside + sun + distant rooftops
  scan(wx, wy, wx + ww, wy + wh, (px, py) => {
    const inside = arch(14);
    let inn = false;
    for (let i = 0, j = inside.length - 1; i < inside.length; j = i++) {
      const [xi, yi] = inside[i], [xj, yj] = inside[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inn = !inn;
    }
    if (inn) put(px, py, mix(C("#dff2ec"), C("#fdeecb"), Math.min(1, Math.max(0, (py - wy) / wh))));
  });
  glow(wx + 168, wy + 118, 92, C("#fff3b0"), 0.85);
  circle(wx + 168, wy + 118, 34, C("#ffdf7e"));
  poly([[wx + 14, wy + 352], [wx + 92, wy + 300], [wx + 150, wy + 352]], C("#d9a06b"), 0.8);
  poly([[wx + 120, wy + 352], [wx + 190, wy + 312], [wx + 224, wy + 352]], C("#c98a52"), 0.8);
  rect(wx + 14, wy + 352, ww - 28, 64, C("#e8b57e"), 0.85);
  // muntins
  rect(wx + ww / 2 - 5, wy + 16, 10, wh - 30, WOOD_D);
  rect(wx + 14, wy + 238, ww - 28, 10, WOOD_D);
  rect(wx - 8, wy + wh - 4, ww + 16, 18, WOOD); // sill
  // little plant on the sill
  poly([[wx + 34, wy + wh - 4], [wx + 44, wy + wh - 44], [wx + 84, wy + wh - 44], [wx + 94, wy + wh - 4]], C("#b45f43"));
  for (const [lx, ly, lr, la] of [[52, -66, 26, -0.6], [72, -80, 30, 0.1], [92, -62, 24, 0.7]] as const)
    ellipse(wx + lx, wy + wh + ly, lr, lr * 0.42, C("#5d8a4e"), 1, la);

  // menu board, right — chalk scribbles, no readable words
  rrect(706, 84, 262, 252, 16, WOOD_D);
  rrect(720, 98, 234, 224, 10, C("#2e3d38"));
  const chalk = C("#e9f2e4");
  // chalk cup doodle
  stroke(bez([790, 150], [790, 186], [816, 190]), 5, chalk, 0.9);
  stroke(bez([816, 190], [844, 190], [844, 150]), 5, chalk, 0.9);
  stroke([[786, 150], [848, 150]], 5, chalk, 0.9);
  stroke(bez([844, 156], [868, 160], [846, 182]), 5, chalk, 0.9);
  stroke(bez([806, 132], [798, 118], [808, 104]), 4, chalk, 0.75);
  stroke(bez([828, 132], [820, 118], [830, 104]), 4, chalk, 0.75);
  // chalk heart in the doodle cup
  poly([[817, 178], [803, 162], [810, 154], [817, 160], [824, 154], [831, 162]], chalk, 0.9);
  for (let r = 0; r < 4; r++) {
    const y = 222 + r * 26;
    stroke(bez([742, y], [800, y - 4], [852, y]), 4, chalk, 0.55);
    stroke(bez([884, y], [904, y - 3], [926, y]), 4, chalk, 0.7);
    circle(736, y - 2, 3.5, chalk, 0.7);
  }

  // shelf with jars under the menu board
  rect(700, 392, 276, 14, WOOD);
  rect(700, 406, 276, 6, WOOD_D, 0.7);
  const jar = (jx: number, jw: number, jh: number, fill: Col) => {
    rrect(jx, 392 - jh, jw, jh, 8, C("#e8ded0"), 0.92);
    rrect(jx + 5, 392 - jh + 16, jw - 10, jh - 22, 6, fill, 0.95);
    rrect(jx + 3, 392 - jh - 10, jw - 6, 14, 5, WOOD_D);
    rect(jx + 8, 392 - jh + 10, 6, jh - 26, PAPER, 0.5);
  };
  jar(716, 52, 78, COFFEE_D);
  jar(782, 44, 62, C("#d9b380"));
  jar(840, 56, 86, C("#8a5a33"));
  // stacked cups on the shelf
  for (let i = 0; i < 3; i++) {
    const cy = 384 - i * 22;
    poly([[916, cy - 16], [962, cy - 16], [954, cy + 6], [924, cy + 6]], i % 2 ? TEAL_L : PAPER);
    ellipse(939, cy - 16, 23, 5, shade(i % 2 ? TEAL_L : PAPER, 0.82));
  }

  // pendant lamps
  for (const lx of [392, 618]) {
    rect(lx - 3, 0, 6, 74, INK, 0.8);
    glow(lx, 128, 130, C("#ffd98a"), 0.34);
    poly([[lx - 52, 128], [lx - 20, 74], [lx + 20, 74], [lx + 52, 128]], TEAL_D);
    poly([[lx - 52, 128], [lx + 52, 128], [lx + 44, 138], [lx - 44, 138]], TEAL);
    circle(lx, 140, 15, C("#ffe9a8"));
    glow(lx, 140, 44, C("#ffdf8e"), 0.8);
  }
  // bunting string across the top for cafe charm
  const bunt = bez3([318, 44], [470, 96], [600, 96], [700, 40], 40);
  stroke(bunt, 3.5, WOOD_D, 0.75);
  const flagCols = [RED, TEAL_L, C("#e9b44c"), C("#e58aa5"), TEAL_L, RED];
  for (let i = 0; i < 6; i++) {
    const p = bunt[4 + i * 6], q = bunt[8 + i * 6];
    poly([p, q, [(p[0] + q[0]) / 2, Math.max(p[1], q[1]) + 34]], flagCols[i], 0.95);
  }
  // soft depth shadow on the wall where the shiba will stand
  glow(435, 500, 340, C("#c98a52"), 0.22, 1.05);
}

// ---------- the shiba barista ----------
function shiba() {
  // curled tail peeking out on the left, cream tip
  const tail: Pt[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, ang = -2.4 + t * 4.6, r = 78 - t * 44;
    tail.push([218 + Math.cos(ang) * r, 668 + Math.sin(ang) * r * 0.92]);
  }
  stroke(tail, 62, FUR_D, 1, 40);
  stroke(tail, 50, FUR, 1, 30);
  stroke(tail.slice(30), 34, Ura, 1, 22);

  // torso: cream shirt
  poly([[262, 812], [278, 612], [348, 552], [522, 552], [598, 614], [612, 812]], PAPER);
  poly([[262, 812], [278, 612], [348, 552], [392, 552], [372, 812]], shade(PAPER, 0.94));
  // neck fur + collar
  ellipse(435, 556, 74, 44, Ura);
  poly([[388, 540], [435, 592], [482, 540], [500, 566], [435, 626], [370, 566]], shade(PAPER, 0.9));

  // apron: deep teal bib with straps, pocket, stitching, paw logo
  stroke(bez([372, 596], [392, 548], [420, 540]), 15, TEAL_D);
  stroke(bez([498, 596], [478, 548], [450, 540]), 15, TEAL_D);
  poly([[348, 600], [522, 600], [566, 812], [306, 812]], TEAL);
  poly([[348, 600], [408, 600], [392, 812], [306, 812]], TEAL_L, 0.55);
  poly([[522, 600], [566, 812], [516, 812], [486, 600]], TEAL_D, 0.6);
  dashes([[362, 616], [508, 616], [548, 800]], 4, C("#bfe3d8"));
  dashes([[362, 616], [324, 800]], 4, C("#bfe3d8"));
  // waist strap + bow at the side
  rect(312, 716, 248, 20, TEAL_D, 0.85);
  poly([[312, 726], [272, 706], [276, 744]], TEAL_D);
  poly([[312, 726], [282, 752], [306, 758]], TEAL_D, 0.85);
  // pocket
  rrect(388, 748, 118, 64, 10, TEAL_D, 0.75);
  dashes([[396, 756], [498, 756], [498, 804], [396, 804], [396, 756]], 3.5, C("#bfe3d8"));
  // cream paw-print logo on the bib
  ellipse(435, 668, 21, 16, CREAM, 0.95);
  for (const [tx, ty] of [[404, 644], [424, 634], [446, 634], [466, 644]] as const)
    ellipse(tx, ty, 9, 12, CREAM, 0.95);
  // name tag (dots, no words)
  rrect(486, 626, 52, 30, 6, CREAM);
  circle(498, 641, 5, RED);
  rect(508, 636, 22, 5, INK, 0.55);
  rect(508, 645, 16, 5, INK, 0.4);

  // left arm with a real elbow: upper arm angles out, forearm folds back in
  // diagonally so the paw can rest flat on the counter (paw drawn after counter)
  // forearm FIRST so the sleeve covers its top cap — it emerges from the hem
  // at a clear 45-degree fold instead of sitting on top of the sleeve
  stroke(bez([258, 724], [298, 780], [336, 826]), 68, FUR_D, 1, 52);       // underside shadow
  stroke(bez([252, 716], [292, 772], [330, 820]), 64, FUR, 1, 48);         // forearm
  glow(288, 762, 46, FUR_L, 0.32, 1.2);                                   // soft top light, no hard stripe
  stroke(bez([316, 622], [272, 672], [254, 726]), 84, shade(PAPER, 0.87)); // sleeve shadow side
  stroke(bez([310, 614], [266, 664], [248, 718]), 76, PAPER);              // sleeve
  circle(248, 716, 36, PAPER);                                             // rounded elbow
  stroke(bez([288, 642], [260, 684], [250, 714]), 11, shade(PAPER, 0.9), 0.8); // sleeve fold
  // sleeve hem wrapping the upper arm just above the elbow
  stroke(bez([218, 700], [246, 714], [276, 720]), 15, shade(PAPER, 0.88));
  stroke(bez([220, 696], [246, 709], [274, 715]), 7, TEAL_L, 0.85);

  // ---- head ----
  // ears: tall triangles, dark tips, cream-pink inners
  const ear = (tip: Pt, b1: Pt, b2: Pt, flip: number) => {
    poly([tip, b1, b2], FUR);
    poly([tip, [tip[0] + 34 * flip, tip[1] + 74], [tip[0] - 30 * flip, tip[1] + 66]], FUR_D, 0.85);
    poly([[tip[0] + 4 * flip, tip[1] + 52],
          [b1[0] + 26 * flip, b1[1] - 26],
          [b2[0] - 30 * flip, b2[1] - 34]], C("#f6cfa8"));
    poly([[tip[0] + 6 * flip, tip[1] + 78],
          [b1[0] + 34 * flip, b1[1] - 30],
          [b2[0] - 40 * flip, b2[1] - 40]], PINK, 0.55);
  };
  ear([298, 118], [262, 308], [386, 244], 1);
  ear([570, 122], [606, 308], [484, 244], -1);

  // skull + cheek fluff
  ellipse(435, 388, 208, 188, FUR);
  ellipse(435, 388, 208, 188, FUR_L, 0.0);
  ellipse(520, 360, 130, 160, FUR_L, 0.35); // warm light from the right
  for (const s of [-1, 1]) {
    poly([[435 + s * 196, 430], [435 + s * 238, 486], [435 + s * 188, 500]], FUR);
    poly([[435 + s * 188, 492], [435 + s * 224, 540], [435 + s * 172, 548]], FUR);
  }
  // cream cheeks + muzzle (urajiro)
  ellipse(435, 482, 172, 122, Ura);
  ellipse(435, 512, 108, 74, C("#fff8ea"));
  ellipse(435, 300, 150, 96, FUR, 0.0);
  // cream brow dots
  ellipse(350, 342, 30, 16, Ura, 0.95, -0.18);
  ellipse(520, 342, 30, 16, Ura, 0.95, 0.18);
  // concentrated brows, angled in
  stroke(bez([316, 350], [350, 360], [386, 374]), 13, FUR_D);
  stroke(bez([554, 350], [520, 360], [484, 374]), 13, FUR_D);

  // eyes locked down-right on the cup
  const eye = (ex: number) => {
    ellipse(ex, 404, 29, 34, PAPER);
    circle(ex + 8, 413, 20, C("#4a2c17"));
    circle(ex + 9, 414, 13, NOSE);
    circle(ex + 16, 404, 6.5, PAPER);
    circle(ex + 2, 422, 3.2, PAPER, 0.9);
    stroke(bez([ex - 29, 396], [ex, 368], [ex + 29, 396]), 8, INK);
    stroke([[ex + 26, 390], [ex + 38, 382]], 6, INK);
  };
  eye(352); eye(518);
  // blush
  glow(296, 472, 46, PINK, 0.5, 0.62);
  glow(574, 472, 46, PINK, 0.5, 0.62);
  // nose + mouth + concentration tongue tip
  ellipse(435, 480, 31, 22, NOSE);
  ellipse(424, 472, 11, 6, PAPER, 0.55, -0.4);
  stroke(bez([435, 500], [435, 516], [420, 524]), 6, INK, 0.85);
  stroke(bez([435, 500], [436, 518], [454, 524]), 6, INK, 0.85);
  ellipse(402, 540, 18, 27, TONGUE, 1, 0.35);
  stroke(bez([398, 522], [402, 540], [406, 556]), 4, shade(TONGUE, 0.8), 0.8);
  // whisker dots
  for (const [dx, dy] of [[-52, 8], [-66, 20], [-44, 24], [52, 8], [66, 20], [44, 24]] as const)
    circle(435 + dx, 496 + dy, 2.6, FUR_D, 0.55);

  // flat barista cap tilted between the ears
  ellipse(435, 206, 122, 46, C("#7a5230"), 1, -0.05);
  ellipse(435, 190, 104, 40, C("#8a5f38"), 1, -0.05);
  ellipse(435, 232, 134, 21, C("#664326"), 1, -0.05);
  circle(435, 158, 11, C("#664326"));
  dashes(bez([330, 196], [435, 164], [540, 192]), 3.5, C("#d9b380"));
  // tiny coffee-bean pin on the cap
  ellipse(512, 196, 13, 17, COFFEE_D, 1, 0.5);
  stroke(bez([506, 184], [514, 196], [518, 208]), 3.5, C("#d9b380"));
  // red bowtie at the collar, drawn last so the chin does not swallow it
  poly([[435, 606], [390, 584], [390, 628]], RED);
  poly([[435, 606], [480, 584], [480, 628]], shade(RED, 0.88));
  circle(435, 606, 12, shade(RED, 0.78));
}

// ---------- counter, cup, pitcher, props ----------
function counterAndProps() {
  // counter top surface + front
  poly([[0, 802], [W, 802], [W, 928], [0, 928]], WOOD_L);
  glow(512, 806, 540, INK, 0.13, 0.055); // soft shadow where counter meets the wall
  for (let i = 0; i < 4; i++) rect(0, 830 + i * 26, W, 3, WOOD, 0.45);
  poly([[0, 802], [W, 802], [W, 820], [0, 820]], C("#e0aa6a"), 0.8);
  rect(0, 928, W, 96, WOOD);
  rect(0, 928, W, 10, WOOD_D, 0.8);
  for (let x = 64; x < W; x += 128) rect(x, 938, 4, 86, WOOD_D, 0.55);
  glow(760, 850, 300, C("#ffe2ae"), 0.28, 0.32); // warm pool of light at the cup

  // left paw resting flat and relaxed on the counter, toes toward the viewer
  glow(348, 872, 104, INK, 0.24, 0.27); // contact shadow under forearm + paw
  // forearm continuing over the counter surface at the same diagonal
  stroke(bez([320, 802], [336, 828], [346, 848]), 56, FUR_D, 1, 48);
  stroke(bez([316, 798], [332, 824], [342, 844]), 52, FUR, 1, 44);
  glow(328, 818, 36, FUR_L, 0.32, 1.2);
  // relaxed paw, weight settled down, rounder than long
  ellipse(354, 854, 58, 33, FUR_D, 1, -0.05);
  ellipse(352, 850, 56, 32, FUR, 1, -0.05);
  ellipse(344, 841, 44, 22, FUR_L, 1, -0.05);
  // three soft toe bumps along the front (viewer) edge
  for (const [tx, ty] of [[318, 872], [352, 878], [386, 870]] as const) {
    ellipse(tx, ty, 19, 14, FUR);
    ellipse(tx - 3, ty - 5, 12, 8, FUR_L, 0.9);
  }
  // toe separations curving up from the front edge
  stroke(bez([335, 884], [334, 868], [336, 856]), 5, FUR_D, 0.9);
  stroke(bez([369, 884], [369, 868], [368, 856]), 5, FUR_D, 0.9);
  ring(352, 852, 56, 32, 5, FUR_D, 0.45, 0.3, Math.PI - 0.4);

  // croissant on a plate, foreground left
  glow(168, 952, 128, INK, 0.22, 0.3);
  ellipse(168, 940, 124, 34, PAPER);
  ellipse(168, 934, 104, 27, shade(PAPER, 0.92));
  const crois = (cx: number, cy: number, r: number, rot: number) =>
    ellipse(cx, cy, r, r * 0.62, C("#d99a4e"), 1, rot);
  crois(112, 922, 34, 0.5); crois(142, 906, 40, 0.25); crois(176, 900, 44, 0);
  crois(210, 906, 40, -0.25); crois(238, 922, 34, -0.5);
  for (const [cx, cy] of [[142, 900], [176, 894], [210, 900]] as const)
    ellipse(cx, cy, 22, 10, C("#eab26a"), 0.9);
  stroke(bez([128, 916], [142, 906], [156, 914]), 5, C("#b57a36"), 0.8);
  stroke(bez([196, 914], [210, 906], [224, 916]), 5, C("#b57a36"), 0.8);

  // scattered coffee beans near the cup
  const bean = (bx: number, by: number, rot: number) => {
    ellipse(bx, by, 15, 10.5, COFFEE_D, 1, rot);
    const p = rotAll([[-11, 0], [0, 3], [11, 0]], bx, by, rot);
    stroke(bez(p[0], p[1], p[2], 12), 3.5, C("#3c2412"));
  };
  bean(596, 912, 0.4); bean(632, 928, -0.5); bean(566, 934, 1.1);
  bean(918, 916, 0.8); bean(952, 934, -0.3);

  // ---- the ceramic cup with rosetta ----
  const cupX = 760;
  glow(cupX, 900, 190, INK, 0.26, 0.28);
  ellipse(cupX, 890, 168, 34, TEAL_D);            // saucer
  ellipse(cupX, 883, 168, 34, TEAL);
  ellipse(cupX, 880, 128, 25, TEAL_L);
  // handle behind body edge
  ring(cupX + 128, 822, 44, 40, 21, PAPER);
  ring(cupX + 128, 822, 44, 40, 21, shade(PAPER, 0.9), 0.35, -0.6, 1.2);
  // cup body
  poly([[cupX - 118, 772], [cupX + 118, 772], [cupX + 88, 876], [cupX - 88, 876]], PAPER);
  poly([[cupX - 118, 772], [cupX - 60, 772], [cupX - 44, 876], [cupX - 88, 876]], shade(PAPER, 0.93));
  poly([[cupX + 70, 772], [cupX + 118, 772], [cupX + 88, 876], [cupX + 52, 876]], C("#ffe9c4"), 0.75);
  ellipse(cupX, 876, 88, 15, shade(PAPER, 0.9));
  // teal band + tiny heart on the cup
  poly([[cupX - 108, 812], [cupX + 108, 812], [cupX + 102, 838], [cupX - 102, 838]], TEAL_L, 0.92);
  poly([[cupX, 850], [cupX - 15, 834], [cupX - 7, 826], [cupX, 832], [cupX + 7, 826], [cupX + 15, 834]], RED);
  // coffee surface + crema ring
  ellipse(cupX, 772, 118, 31, COFFEE_D);
  ellipse(cupX, 770, 110, 27, COFFEE);
  ring(cupX, 770, 104, 24, 5, C("#a9743f"), 0.8);
  // rosetta: stem, paired leaves, heart at the base
  stroke([[cupX, 748], [cupX, 792]], 6, MILK, 0.95);
  const leafRows: [number, number][] = [[754, 30], [764, 36], [774, 34], [784, 27]];
  for (const [ly, len] of leafRows) {
    ellipse(cupX - len * 0.52, ly, len * 0.58, 6.5, MILK, 0.95, 0.42);
    ellipse(cupX + len * 0.52, ly, len * 0.58, 6.5, MILK, 0.95, -0.42);
  }
  poly([[cupX, 800], [cupX - 14, 786], [cupX - 6, 779], [cupX, 784], [cupX + 6, 779], [cupX + 14, 786]], MILK);
  ellipse(cupX, 766, 16, 5, MILK, 0.5); // pour ripple

  // steam curls either side of the stream
  stroke(bez3([688, 742], [668, 700], [700, 668], [684, 622]), 10, PAPER, 0.5, 5);
  stroke(bez3([836, 742], [856, 702], [826, 670], [842, 626]), 10, PAPER, 0.45, 5);

  // ---- right arm reaching up to the pitcher handle ----
  stroke(bez([578, 628], [604, 594], [614, 562]), 76, shade(PAPER, 0.86)); // sleeve shade
  stroke(bez([572, 620], [598, 588], [608, 556]), 68, PAPER);              // sleeve
  stroke(bez([604, 602], [592, 572], [580, 546]), 52, FUR_D, 1, 44);       // forearm underside
  stroke(bez([600, 596], [588, 566], [576, 540]), 47, FUR, 1, 40);         // forearm to the palm
  stroke(bez([590, 592], [578, 564], [568, 540]), 12, FUR_L, 0.85, 9);     // forearm top light
  stroke(bez([580, 612], [596, 600], [608, 590]), 20, TEAL_L);             // cuff

  // ---- stainless milk pitcher, tilted mid-pour ----
  const px = 665, py = 602, ang = 0.6;
  const L = (pts: Pt[]) => rotAll(pts, px, py, ang);
  glow(px + 30, 884, 120, INK, 0.14, 0.24);
  // palm BEHIND the handle: handle crosses over it, fingers wrap over the
  // handle in front — that sandwich is what makes the grip read
  const palmC = rotPt([-120, -4], px, py, ang);
  ellipse(palmC[0], palmC[1], 37, 44, FUR_D, 1, ang);
  ellipse(palmC[0] - 4, palmC[1] - 5, 32, 39, FUR, 1, ang);
  ellipse(palmC[0] - 10, palmC[1] - 14, 20, 26, FUR_L, 0.9, ang);
  // handle: a big open loop standing clear of the body, gap visible inside
  stroke(L(bez([-52, -52], [-160, -20], [-64, 56], 28)), 22, STEEL_D);
  stroke(L(bez([-52, -52], [-160, -20], [-64, 56], 28)), 13, STEEL);
  stroke(L(bez([-54, -54], [-158, -26], [-68, 50], 28)), 4.5, STEEL_L, 0.9);
  // body
  poly(L([[-58, -72], [50, -72], [68, 52], [42, 80], [-44, 80], [-66, 50]]), STEEL);
  poly(L([[-58, -72], [-18, -72], [-8, 80], [-44, 80], [-66, 50]]), STEEL_L, 0.85);
  poly(L([[28, -72], [50, -72], [68, 52], [42, 80], [22, 80]]), STEEL_D, 0.75);
  // spout
  poly(L([[38, -72], [92, -54], [58, -30], [44, -44]]), STEEL);
  poly(L([[38, -72], [92, -54], [62, -46]]), STEEL_L);
  // rim + milk inside, tipping toward the spout
  const rimC = rotPt([-4, -72], px, py, ang);
  ellipse(rimC[0], rimC[1], 56, 15, STEEL_D, 1, ang);
  const milkC = rotPt([8, -70], px, py, ang);
  ellipse(milkC[0], milkC[1], 46, 11.5, MILK, 1, ang);
  // measurement ticks
  for (let i = 0; i < 3; i++) {
    const t = L([[30, -20 + i * 26], [48, -20 + i * 26]]);
    stroke(t, 4, STEEL_D, 0.8);
  }
  // fingers curled OVER the handle bar, steel showing in the gaps between
  // them; fingertips tuck toward the body, thumb braces the near side low
  const fingerYs = [-37, -13, 11, 35];
  for (const fy of fingerYs) // dark outline pass first, all fingers
    stroke(L([[-120, fy], [-82, fy + 7]]), 22, FUR_D);
  for (const fy of fingerYs) {
    stroke(L([[-120, fy], [-82, fy + 7]]), 18, FUR);
    stroke(L([[-114, fy - 4], [-88, fy + 2]]), 7, FUR_L, 0.9); // knuckle light
    const tip = rotPt([-80, fy + 8], px, py, ang);
    ellipse(tip[0], tip[1], 10, 9, FUR_D, 0.85, ang);           // fingertip curl shadow
  }
  // thumb pressing across the lower handle, angled against the fingers
  stroke(L([[-104, 52], [-76, 34]]), 24, FUR_D);
  stroke(L([[-104, 52], [-76, 34]]), 19, FUR);
  stroke(L([[-100, 47], [-82, 35]]), 7, FUR_L, 0.9);

  // ---- the pour: one clean stream from spout lip to rosetta heart ----
  const lip = rotPt([90, -52], px, py, ang);
  stroke(bez3(lip, [lip[0] + 8, 668], [cupX + 4, 716], [cupX, 764]), 11, MILK, 0.98, 6);
  stroke(bez3([lip[0] - 3, lip[1] + 4], [lip[0] + 3, 668], [cupX, 716], [cupX - 3, 762]), 4, PAPER, 0.9, 2.5);
  circle(lip[0] + 12, 700, 4.5, MILK, 0.9);
  circle(lip[0] + 2, 736, 3.5, MILK, 0.85);
}

function finish() {
  glow(830, 90, 560, C("#ffdf9e"), 0.16);          // warm light wash
  glow(120, 180, 420, C("#fff0cd"), 0.14);          // window light
  for (const [cx, cy] of [[0, 0], [W, 0], [0, W], [W, W]] as const)
    glow(cx, cy, 520, C("#7a4a26"), 0.2);           // gentle vignette
}

// ---------- PNG encode (RGBA, filter 0, zlib) ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(): Buffer {
  // box-downsample 2x -> 1024
  const raw = Buffer.alloc((W * 4 + 1) * W);
  for (let y = 0; y < W; y++) {
    const rowOff = y * (W * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * SW + x * SS + dx) * 4;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
      const o = rowOff + 1 + x * 4, n = SS * SS;
      raw[o] = r / n; raw[o + 1] = g / n; raw[o + 2] = b / n; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

background();
shiba();
counterAndProps();
finish();
const png = encodePng();
mkdirSync("output", { recursive: true });
writeFileSync("output/entry.png", png);
if (existsSync("/output")) writeFileSync("/output/entry.png", png);
console.log(`entry.png ${W}x${W} ${png.length} bytes`);
