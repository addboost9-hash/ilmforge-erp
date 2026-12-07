/**
 * Reading an MCQ answer sheet (omrSheet.js) from a photo or a scan.
 *
 *   1. toGray(imageData)     grey levels of the picture
 *   2. findMarks(img)        the four black corner squares, wherever the
 *                            sheet is in the picture and at whatever angle
 *   3. readSheet(img, ...)   the page is mapped from the squares (so a sheet
 *                            photographed at a slant is read straight), the
 *                            bar at the top says which way up it is, and every
 *                            circle is measured: how much of its inside is
 *                            dark, against the paper around it, so shadows
 *                            and dim light do not count as filled.
 *
 * Each question gives the option filled, null for none, or -1 for two or
 * more, with a flag where a person should look (a faint mark, two circles).
 * Pure JavaScript on plain arrays: no browser needed, so it is tested in
 * backend/tests/exams/omr.test.mjs with drawn sheets at slants and in shade.
 */
import { MARK, BAR, BUBBLE_R, CODE, ROLL, decodeStudent, rollFromDigits } from './omrSheet.js';

export const FILLED = 0.42;
export const FAINT = 0.22;

/** Grey levels (0 black … 255 white) of RGBA pixels ({ width, height, data }). */
export function toGray({ width, height, data }) {
  const g = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < g.length; i += 1, j += 4) g[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  return { w: width, h: height, g };
}

/* ── Finding the corner squares ─────────────────────────────────────── */

/* Dark pixels: darker than the area around them (a window a tenth of the
   picture), so one side of the sheet in shade still reads. */
function darkMask({ w, h, g }) {
  const W1 = w + 1;
  const ii = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += g[y * w + x];
      ii[(y + 1) * W1 + x + 1] = ii[y * W1 + x + 1] + row;
    }
  }
  const half = Math.max(8, Math.round(Math.max(w, h) / 20));
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - half); const y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - half); const x1 = Math.min(w, x + half + 1);
      const sum = ii[y1 * W1 + x1] - ii[y0 * W1 + x1] - ii[y1 * W1 + x0] + ii[y0 * W1 + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      const v = g[y * w + x];
      if (v < mean * 0.62 && v < 150) dark[y * w + x] = 1;
    }
  }
  return dark;
}

/* Connected dark areas: size, box and centre of each. */
function blobs(dark, w, h) {
  const label = new Int32Array(w * h);
  const out = [];
  const stack = new Int32Array(w * h);
  let next = 0;
  for (let start = 0; start < w * h; start += 1) {
    if (!dark[start] || label[start]) continue;
    next += 1;
    let top = 0; stack[top++] = start; label[start] = next;
    let area = 0; let sx = 0; let sy = 0;
    let minX = w; let maxX = 0; let minY = h; let maxY = 0;
    while (top) {
      const p = stack[--top];
      const x = p % w; const y = (p - x) / w;
      area += 1; sx += x; sy += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && dark[p - 1] && !label[p - 1]) { label[p - 1] = next; stack[top++] = p - 1; }
      if (x < w - 1 && dark[p + 1] && !label[p + 1]) { label[p + 1] = next; stack[top++] = p + 1; }
      if (y > 0 && dark[p - w] && !label[p - w]) { label[p - w] = next; stack[top++] = p - w; }
      if (y < h - 1 && dark[p + w] && !label[p + w]) { label[p + w] = next; stack[top++] = p + w; }
    }
    out.push({ id: next, area, cx: sx / area, cy: sy / area, minX, maxX, minY, maxY });
  }
  return { label, list: out };
}

/* A filled square (not a filled circle, a letter or a line). */
function squareLike(b, label, w, maxDim) {
  const bw = b.maxX - b.minX + 1; const bh = b.maxY - b.minY + 1;
  const lo = 0.005 * maxDim; const hi = 0.09 * maxDim;
  if (bw < lo || bh < lo || bw > hi || bh > hi) return false;
  if (Math.max(bw, bh) / Math.min(bw, bh) > 2) return false;
  if (b.area / (bw * bh) < 0.5) return false;
  // Area against the farthest point from the centre: a square about 2, a circle about 3.1.
  let far = 0;
  for (let y = b.minY; y <= b.maxY; y += 1) {
    for (let x = b.minX; x <= b.maxX; x += 1) {
      if (label[y * w + x] !== b.id) continue;
      const d = (x - b.cx) ** 2 + (y - b.cy) ** 2;
      if (d > far) far = d;
    }
  }
  const ratio = b.area / Math.max(1, far);
  return ratio > 1.4 && ratio < 2.65;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function quadArea(p) {
  let s = 0;
  for (let i = 0; i < 4; i += 1) { const a = p[i]; const b = p[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}
/* Clockwise on the screen (y downwards), from the point nearest the top left. */
function clockwise(points) {
  const c = [points.reduce((s, p) => s + p[0], 0) / 4, points.reduce((s, p) => s + p[1], 0) / 4];
  return [...points].sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]));
}
/* Four corners that look like the page: convex, sides in proportion, squares the right size for it. */
function pageLike(p, side) {
  for (let i = 0; i < 4; i += 1) if (cross(p[i], p[(i + 1) % 4], p[(i + 2) % 4]) <= 0) return false;
  const s = [0, 1, 2, 3].map((i) => dist(p[i], p[(i + 1) % 4]));
  if (Math.max(s[0], s[2]) / Math.min(s[0], s[2]) > 2 || Math.max(s[1], s[3]) / Math.min(s[1], s[3]) > 2) return false;
  const a = (s[0] + s[2]) / 2; const b = (s[1] + s[3]) / 2;
  const r = Math.min(a, b) / Math.max(a, b);
  if (r < 0.35 || r > 0.98) return false;
  const rel = side / Math.min(a, b);
  return rel > 0.02 && rel < 0.12;
}

/** The centres of the four corner squares in the picture, clockwise; or { ok: false, error }. */
export function findMarks(img) {
  const { w, h } = img;
  const maxDim = Math.max(w, h);
  const dark = darkMask(img);
  const { label, list } = blobs(dark, w, h);
  const squares = list.filter((b) => b.area >= 20 && squareLike(b, label, w, maxDim)).sort((a, b) => b.area - a.area);
  for (let ref = 0; ref < Math.min(squares.length, 8); ref += 1) {
    const A = squares[ref].area;
    const group = squares.filter((b) => b.area >= A * 0.3 && b.area <= A * 3.2).slice(0, 24);
    if (group.length < 4) continue;
    // The four outermost: the largest quadrilateral of them.
    let best = null;
    const n = group.length;
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) for (let k = j + 1; k < n; k += 1) for (let l = k + 1; l < n; l += 1) {
      const pts = clockwise([group[i], group[j], group[k], group[l]].map((b) => [b.cx, b.cy]));
      const area = quadArea(pts);
      if (!best || area > best.area) best = { area, pts, members: [group[i], group[j], group[k], group[l]] };
    }
    if (!best) continue;
    const areas = best.members.map((b) => b.area);
    if (Math.max(...areas) / Math.min(...areas) > 3.2) continue;
    const side = Math.sqrt(areas.reduce((s, x) => s + x, 0) / 4);
    if (!pageLike(best.pts, side)) continue;
    return { ok: true, points: best.pts, side };
  }
  return { ok: false, error: 'The four black squares at the corners of the sheet were not found. Take the picture again with the whole sheet in it, flat and in good light.' };
}

/* ── Mapping the page ───────────────────────────────────────────────── */

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k += 1) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** The 3×3 mapping (as 9 numbers) taking the four `from` points to the four `to` points. */
export function homography(from, to) {
  const A = []; const b = [];
  for (let i = 0; i < 4; i += 1) {
    const [x, y] = from[i]; const [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}
export const mapPoint = (H, x, y) => {
  const d = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
};

function sampler({ w, h, g }, H) {
  return (x, y) => {
    const [u, v] = mapPoint(H, x, y);
    if (!(u >= 0 && v >= 0 && u < w - 1 && v < h - 1)) return 255;
    const x0 = Math.floor(u); const y0 = Math.floor(v);
    const fx = u - x0; const fy = v - y0;
    const i = y0 * w + x0;
    return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
  };
}

const ring = (r, n) => Array.from({ length: n }, (_, k) => [r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n)]);
const INNER = [[0, 0], ...ring(0.65, 6), ...ring(1.3, 12)];
const RING = ring(BUBBLE_R, 16);
const OUTER = ring(2.75, 16);
const mean = (arr) => arr.reduce((s, x) => s + x, 0) / (arr.length || 1);
const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const quantile = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
const avgAt = (S, x, y, pts) => mean(pts.map(([dx, dy]) => S(x + dx, y + dy)));

/* How dark a printed black area is next to the white around it (0 to 1, lower is blacker). */
function blackLevel(S) {
  const half = MARK.size / 2;
  const ratios = MARK.centers.map(([cx, cy]) => {
    const inside = [];
    for (let i = -2; i <= 2; i += 1) for (let j = -2; j <= 2; j += 1) inside.push(S(cx + i * 1.4, cy + j * 1.4));
    const around = [];
    for (let k = 0; k < 16; k += 1) {
      const t = (2 * Math.PI * k) / 16;
      const r = (half + 2.5) / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
      around.push(S(cx + r * Math.cos(t), cy + r * Math.sin(t)));
    }
    return median(inside) / Math.max(1, quantile(around, 0.75));
  });
  return Math.min(0.7, median(ratios));
}

/* How strongly the page looks right way up with this mapping: the bar is dark. */
function barScore(S) {
  const inside = [];
  for (let i = 0; i <= 10; i += 1) for (let j = 0; j <= 2; j += 1) inside.push(S(BAR.x + 2 + (i * (BAR.w - 4)) / 10, BAR.y + 0.8 + j * ((BAR.h - 1.6) / 2)));
  const around = [];
  for (let i = 0; i <= 10; i += 1) { around.push(S(BAR.x + (i * BAR.w) / 10, BAR.y - 2.5)); around.push(S(BAR.x + (i * BAR.w) / 10, BAR.y + BAR.h + 2.5)); }
  return 1 - median(inside) / Math.max(1, quantile(around, 0.75));
}

/* A group of circles read together (one question, or one roll number column):
   moved by up to 1.6 mm to sit on the printed rings, then each one's fill. */
function readGroup(S, centres, black, white0) {
  let best = { score: -Infinity, dx: 0, dy: 0 };
  for (let dx = -1.6; dx <= 1.61; dx += 0.4) {
    for (let dy = -1.6; dy <= 1.61; dy += 0.4) {
      let score = 0;
      for (const [x, y] of centres) score += avgAt(S, x + dx, y + dy, OUTER) - avgAt(S, x + dx, y + dy, RING);
      if (score > best.score) best = { score, dx, dy };
    }
  }
  return { dx: best.dx, dy: best.dy, measure: (dx, dy) => fillsAt(S, centres, dx, dy, black, white0) };
}
function fillsAt(S, centres, dx, dy, black, white0) {
  const outer = [];
  const inner = centres.map(([x, y]) => {
    OUTER.forEach(([ox, oy]) => outer.push(S(x + dx + ox, y + dy + oy)));
    return avgAt(S, x + dx, y + dy, INNER);
  });
  const white = Math.max(quantile(outer, 0.75), white0 * 0.5, 1);
  return inner.map((v) => Math.max(0, Math.min(1.5, (1 - v / white) / (1 - black))));
}

/* The option filled from the fills of one question's circles. */
export function decide(fills, filled = FILLED, faint = FAINT) {
  const order = fills.map((f, i) => [f, i]).sort((a, b) => b[0] - a[0]);
  const [f1, i1] = order[0] || [0, 0];
  const f2 = order[1] ? order[1][0] : 0;
  if (f1 < faint) return { answer: null, flag: null };
  if (f2 >= filled) return { answer: -1, flag: 'two' };
  if (f1 >= filled && f2 < faint) return { answer: i1, flag: null };
  if (f1 - f2 >= 0.25) return { answer: i1, flag: 'check' };
  return { answer: f1 >= filled ? i1 : null, flag: 'check' };
}

/* Smooth each column's shifts (a smudge must not pull one row off its rings). */
function smoothShifts(groups, key) {
  const byCol = new Map();
  groups.forEach((g, i) => { const list = byCol.get(g[key]) || []; list.push(i); byCol.set(g[key], list); });
  const out = groups.map((g) => ({ dx: g.dx, dy: g.dy }));
  for (const idx of byCol.values()) {
    idx.forEach((gi, k) => {
      const near = idx.slice(Math.max(0, k - 2), k + 3);
      out[gi] = { dx: median(near.map((j) => groups[j].dx)), dy: median(near.map((j) => groups[j].dy)) };
    });
  }
  return out;
}

/**
 * Read a sheet. `layout` from sheetLayout(); `count` and `paperId` check a
 * student's code. Returns { ok, error } or { ok: true, answers, flags, fills,
 * studentId, codeSeen, roll, H, pxPerMm, warning }.
 */
/**
 * The page in a picture: any sheet printed with the four corner squares and
 * the bar at the top (MCQ answer sheets, the scan admission form). Returns
 * { ok, H (page mm -> picture pixels), S (grey at a point of the page, in mm),
 * black, white, pxPerMm } or { ok: false, error }.
 */
export function locatePage(img, what = 'one of the answer sheets') {
  const marks = findMarks(img);
  if (!marks.ok) return marks;
  // Which way up: the bar is at the top.
  let best = null;
  for (let r = 0; r < 4; r += 1) {
    const to = [0, 1, 2, 3].map((k) => marks.points[(k + r) % 4]);
    const H = homography(MARK.centers, to);
    if (!H) continue;
    const s = barScore(sampler(img, H));
    if (!best || s > best.s) best = { s, H };
  }
  if (!best || best.s < 0.35) {
    return { ok: false, error: `This does not look like ${what} (the black bar at the top was not found). Take the picture again.` };
  }
  const { H } = best;
  const S = sampler(img, H);
  const pxPerMm = dist(mapPoint(H, 14, 14), mapPoint(H, 196, 14)) / 182;
  if (pxPerMm < 2.6) return { ok: false, error: 'The sheet is too small in the picture. Take it closer, so the sheet fills the picture.' };
  const black = blackLevel(S);
  const white = quantile(MARK.centers.flatMap(([cx, cy]) => [S(cx + 8, cy), S(cx, cy + 8), S(cx - 8, cy), S(cx, cy - 8)]), 0.5);
  return { ok: true, H, S, black, white, pxPerMm };
}

/** The fill of a group of circles on a located page (0 empty … 1 filled), and the option chosen. */
export function circleFills(page, centres) {
  const g = readGroup(page.S, centres, page.black, page.white);
  const fills = g.measure(g.dx, g.dy);
  return { fills, ...decide(fills) };
}

export function readSheet(img, layout, { paperId = 0, count = layout?.questions?.length || 0 } = {}) {
  const page = locatePage(img);
  if (!page.ok) return page;
  const { H, S, pxPerMm, black } = page;
  const whiteAll = page.white;

  // Questions: each row's circles together.
  const groups = layout.questions.map((q) => {
    const centres = q.bubbles.map((b) => [b.x, b.y]);
    const g = readGroup(S, centres, black, whiteAll);
    return { col: q.col, dx: g.dx, dy: g.dy, measure: g.measure };
  });
  const shifts = smoothShifts(groups, 'col');
  const rawFills = groups.map((g, i) => g.measure(shifts[i].dx, shifts[i].dy));

  // The roll number circles (blank sheets), measured the same way.
  const rollGroups = layout.roll.map((col, d) => {
    const centres = col.bubbles.map((b) => [b.x, b.y]);
    const g = readGroup(S, centres, black, whiteAll);
    return { col: d, dx: g.dx, dy: g.dy, measure: g.measure };
  });
  const rawRoll = rollGroups.map((g) => g.measure(g.dx, g.dy));

  // Most circles are empty: what an empty one measures (the letter printed in
  // it, a printer's grey) is taken off every circle.
  // (The roll circles only on a short paper: a student's own sheet prints
  // the name over them.)
  const pool = rawFills.flat().length >= 16 ? rawFills.flat() : [...rawFills.flat(), ...rawRoll.flat()];
  const base = Math.max(0, Math.min(0.4, quantile(pool, 0.4)));
  const adjust = (f) => f.map((v) => Math.max(0, (v - base) / (1 - base)));
  const fills = rawFills.map(adjust);
  const rollFills = rawRoll.map(adjust);

  // A light hand (pencil, a dry pen): judge against how dark this student's marks are.
  const tops = fills.map((f) => Math.max(...f)).filter((f) => f >= FAINT);
  const level = tops.length >= 3 ? median(tops) : 1;
  const filledAt = Math.max(0.28, Math.min(FILLED, level * 0.6));
  const faintAt = Math.min(FAINT, filledAt * 0.55);
  const decided = fills.map((f) => decide(f, filledAt, faintAt));

  // The student's code (sheets printed for each student).
  const codeWhite = quantile(layout.code.flatMap((c) => [S(c.x + c.w / 2, c.y - 1.2), S(c.x + c.w / 2, c.y + c.h + 0.9)]), 0.75);
  const cellDark = layout.code.map((c) => {
    const v = [];
    for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) v.push(S(c.x + 0.9 + i * 1.1, c.y + 0.9 + j * 1.1));
    return (1 - median(v) / Math.max(1, codeWhite)) / (1 - black);
  });
  const bits = cellDark.map((d) => d > 0.5);
  const codeSeen = bits.filter(Boolean).length >= 4;
  const studentId = codeSeen ? decodeStudent(bits, paperId, count) : null;

  // The roll number read from its circles.
  const digits = rollFills.map((f) => decide(f, filledAt, faintAt).answer);
  const roll = rollFromDigits(digits);

  return {
    ok: true,
    H,
    pxPerMm,
    answers: decided.map((d) => d.answer),
    flags: decided.map((d) => d.flag),
    fills,
    shifts,
    studentId,
    codeSeen,
    roll: { ...roll, digits },
    warning: pxPerMm < 3.3 ? 'The sheet is small in the picture: check the answers, or take it closer.' : null,
  };
}

/** Where a point of the sheet (mm) is in the picture. */
export const onPicture = (H, x, y) => mapPoint(H, x, y);
export { ROLL, CODE };
