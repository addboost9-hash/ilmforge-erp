/**
 * The student's photo pasted on a filled paper form: found in a photo or a
 * scan of the form and cut out in colour, for the student's record.
 *
 *   findPhotoBlock(pixels, opts)        where the photo is in a picture:
 *                                       { rect (px) or null, paper: [r, g, b], score }
 *   findPastedPhoto(dataUrl, { hint })  one page of a form of any layout (the
 *                                       admission form the school prints):
 *                                       { rect, paper, photo, width, height, score } or null.
 *                                       hint: where an AI reader saw the photo
 *                                       ({ x, y, w, h } as parts of the page, 0 to 1)
 *   cutPhoto(picture, rect, paper)      the photo as a passport-size JPEG data URL
 *   cutFromPicture(dataUrl, rect, paper) the same from a data URL (a frame marked by hand)
 *
 * A form is white paper with dark print; a photo is a block of tone or colour
 * that print is not. So the picture is looked at small: where it is not
 * paper (darker than the paper near it, or coloured), with lines and letters
 * worn away and long bars (section headings, coloured boxes across the page)
 * taken out. Of the blocks left, the one most like a pasted photo: upright,
 * about a sixth of the page wide, filled, varied in tone, inside the page.
 * The colours are put right by the paper's white, so a form photographed
 * under a yellow bulb or in shade gives the photo as it is.
 */

const OUT_W = 300; const OUT_H = 380; // every student photo (utils/photo.js)
const QUALITY = 0.85;
const LOOK = 640; // a page is looked at this size (long side)

export const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('This picture could not be opened. Use a JPG or PNG photo.'));
  img.src = src;
});
const canvasOf = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
};
const median = (list) => {
  if (!list.length) return 0;
  const s = Float32Array.from(list).sort();
  return s[s.length >> 1];
};
const gauss = (d, sd) => Math.exp(-(d * d) / (2 * sd * sd));

/* A 0/1 mask worn away (erode) or grown (dilate) by a square of radius r. */
function morph(m, w, h, r, erode) {
  if (r <= 0) return m;
  const tmp = new Uint8Array(w * h); const out = new Uint8Array(w * h);
  const ps = new Int32Array(Math.max(w, h) + 1);
  for (let y = 0; y < h; y += 1) {
    const o = y * w;
    for (let x = 0; x < w; x += 1) ps[x + 1] = ps[x] + m[o + x];
    for (let x = 0; x < w; x += 1) {
      const a = Math.max(0, x - r); const b = Math.min(w - 1, x + r);
      const n = ps[b + 1] - ps[a];
      tmp[o + x] = erode ? (n === b - a + 1 ? 1 : 0) : (n > 0 ? 1 : 0);
    }
  }
  for (let x = 0; x < w; x += 1) {
    for (let y = 0; y < h; y += 1) ps[y + 1] = ps[y] + tmp[y * w + x];
    for (let y = 0; y < h; y += 1) {
      const a = Math.max(0, y - r); const b = Math.min(h - 1, y + r);
      const n = ps[b + 1] - ps[a];
      out[y * w + x] = erode ? (n === b - a + 1 ? 1 : 0) : (n > 0 ? 1 : 0);
    }
  }
  return out;
}

/* The paper's white near each point: the brightest of the tiles around it,
   so a photo or a dark block does not pass for paper, and a shadow across
   the page does not pass for print. tile 0: one white for the whole picture. */
function paperWhite(gray, w, h, tile, reach) {
  const T = tile > 0 ? tile : Math.max(w, h);
  const tx = Math.ceil(w / T); const ty = Math.ceil(h / T);
  const t = new Float32Array(tx * ty);
  const hist = new Uint32Array(256);
  for (let j = 0; j < ty; j += 1) {
    for (let i = 0; i < tx; i += 1) {
      hist.fill(0);
      let n = 0;
      const y1 = Math.min(h, (j + 1) * T); const x1 = Math.min(w, (i + 1) * T);
      for (let y = j * T; y < y1; y += 2) for (let x = i * T; x < x1; x += 2) { hist[gray[y * w + x] | 0] += 1; n += 1; }
      let acc = 0; let v = 0;
      for (; v < 255; v += 1) { acc += hist[v]; if (acc >= n * 0.9) break; }
      t[j * tx + i] = v;
    }
  }
  const near = new Float32Array(tx * ty);
  for (let j = 0; j < ty; j += 1) {
    for (let i = 0; i < tx; i += 1) {
      let m = 0;
      for (let b = Math.max(0, j - reach); b <= Math.min(ty - 1, j + reach); b += 1) {
        for (let a = Math.max(0, i - reach); a <= Math.min(tx - 1, i + reach); a += 1) m = Math.max(m, t[b * tx + a]);
      }
      near[j * tx + i] = Math.max(m, 40);
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const fy = Math.min(ty - 1, Math.max(0, (y + 0.5) / T - 0.5));
    const j0 = Math.floor(fy); const j1 = Math.min(ty - 1, j0 + 1); const dy = fy - j0;
    for (let x = 0; x < w; x += 1) {
      const fx = Math.min(tx - 1, Math.max(0, (x + 0.5) / T - 0.5));
      const i0 = Math.floor(fx); const i1 = Math.min(tx - 1, i0 + 1); const dx = fx - i0;
      out[y * w + x] = (near[j0 * tx + i0] * (1 - dx) + near[j0 * tx + i1] * dx) * (1 - dy)
        + (near[j1 * tx + i0] * (1 - dx) + near[j1 * tx + i1] * dx) * dy;
    }
  }
  return out;
}

/* Long bars taken out of the mask: a run along a row longer than maxW, or
   along a column longer than maxH (a section heading, a box across the page,
   the table or floor around the page). */
function removeBars(m, w, h, maxW, maxH) {
  const out = Uint8Array.from(m);
  for (let y = 0; y < h; y += 1) {
    let s = -1;
    for (let x = 0; x <= w; x += 1) {
      const on = x < w && m[y * w + x];
      if (on && s < 0) s = x;
      if (!on && s >= 0) { if (x - s > maxW) for (let k = s; k < x; k += 1) out[y * w + k] = 0; s = -1; }
    }
  }
  for (let x = 0; x < w; x += 1) {
    let s = -1;
    for (let y = 0; y <= h; y += 1) {
      const on = y < h && m[y * w + x];
      if (on && s < 0) s = y;
      if (!on && s >= 0) { if (y - s > maxH) for (let k = s; k < y; k += 1) out[k * w + x] = 0; s = -1; }
    }
  }
  return out;
}

/* The blocks of a mask (4-connected), with their size, edges and tone. */
function blocks(mask, gray, w, h, minArea) {
  const seen = new Uint8Array(w * h); const out = []; const stack = [];
  for (let s = 0; s < w * h; s += 1) {
    if (!mask[s] || seen[s]) continue;
    const b = { n: 0, x0: w, y0: h, x1: 0, y1: 0, sum: 0, sq: 0 };
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const p = stack.pop(); const x = p % w; const y = (p - x) / w;
      b.n += 1; b.sum += gray[p]; b.sq += gray[p] * gray[p];
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
    if (b.n >= minArea) out.push(b);
  }
  return out;
}

/* How plainly a straight edge runs along a line: the step in tone across it
   (3 px each side), the same way along most of it. vertical: an edge at
   column p, measured along the rows `along`; else at row p, along columns. */
function edgeAt(g, w, h, vertical, p, along, minStep, minShare) {
  const steps = new Float32Array(along.length);
  for (let k = 0; k < along.length; k += 1) {
    const q = along[k]; let a = 0; let b = 0;
    for (let d = 1; d <= 3; d += 1) {
      if (vertical) { a += g[q * w + Math.max(0, p - d)]; b += g[q * w + Math.min(w - 1, p + d - 1)]; } else { a += g[Math.max(0, p - d) * w + q]; b += g[Math.min(h - 1, p + d - 1) * w + q]; }
    }
    steps[k] = (b - a) / 3;
  }
  const m = median(steps);
  if (Math.abs(m) < minStep) return 0;
  let same = 0;
  for (const v of steps) if (v * m > 0 && Math.abs(v) >= minStep * 0.4) same += 1;
  return same / steps.length >= minShare ? Math.abs(m) : 0;
}
const span = (a, b) => { const out = []; const lo = Math.round(Math.min(a, b)); const hi = Math.round(Math.max(a, b)); for (let i = lo; i < hi; i += 1) out.push(i); return out; };
const middle = (a, b) => span(a + (b - a) * 0.15, b - (b - a) * 0.15);
/* The strongest edge between two places, or (nearest) the first one from `from`. */
function findEdge(g, w, h, vertical, from, to, along, { minStep, minShare, nearest = false }) {
  if (!along.length) return null;
  const lim = (vertical ? w : h) - 3;
  const dir = to >= from ? 1 : -1;
  let best = null;
  for (let p = Math.round(from); dir > 0 ? p <= Math.round(to) : p >= Math.round(to); p += dir) {
    if (p < 3 || p > lim) continue;
    const s = edgeAt(g, w, h, vertical, p, along, minStep, minShare);
    if (s && nearest) return { p, s };
    if (s && (!best || s > best.s)) best = { p, s };
  }
  return best;
}

/* The photo's own edges put the box right: where a box of the expected size
   was used and the photo is smaller, it is drawn in to the photo's edges;
   where the photo's background is as light as paper (a white background),
   it is let out to its edge, as far as a passport photo's shape allows. */
function fitToEdges(g, w, h, r, c) {
  let { x0, y0, x1, y1 } = r;
  const STRONG = { minStep: 8, minShare: 0.7 };
  const FAINT = { minStep: 2.5, minShare: 0.7, nearest: true };
  if (x0 < c.x0 - 1) { const e = findEdge(g, w, h, true, x0, c.x0, middle(y0, y1), STRONG); if (e) x0 = e.p; }
  if (x1 > c.x1 + 1) { const e = findEdge(g, w, h, true, x1, c.x1, middle(y0, y1), STRONG); if (e) x1 = e.p; }
  if (y0 < c.y0 - 1) { const e = findEdge(g, w, h, false, y0, c.y0, middle(x0, x1), STRONG); if (e) y0 = e.p; }
  if (y1 > c.y1 + 1) { const e = findEdge(g, w, h, false, y1, c.y1, middle(x0, x1), STRONG); if (e) y1 = e.p; }
  const ASPECT = 0.78; // a passport photo, 35 × 45 mm
  const bw = x1 - x0; const bh = y1 - y0;
  if (bw / bh > 0.82) {
    // Too wide for a photo: the light background above the head (or a white
    // shirt below) is missing.
    const more = (bw / ASPECT) * 1.1 - bh;
    const up = findEdge(g, w, h, false, y0 - 1, y0 - more, middle(x0, x1), FAINT);
    if (up) y0 = up.p;
    const left = (bw / ASPECT) * 1.1 - (y1 - y0);
    const down = left > 2 ? findEdge(g, w, h, false, y1 + 1, y1 + left, middle(x0, x1), FAINT) : null;
    if (down) y1 = down.p;
  } else if (bw / bh < 0.68) {
    const more = (bh * ASPECT * 1.1 - bw) / 2;
    const l = findEdge(g, w, h, true, x0 - 1, x0 - more, middle(y0, y1), FAINT);
    const rr = findEdge(g, w, h, true, x1 + 1, x1 + more, middle(y0, y1), FAINT);
    if (l) x0 = l.p; if (rr) x1 = rr.p;
  }
  return { x0, y0, x1, y1 };
}

const overlap = (a, b) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = x * y;
  return i / Math.max(1, a.w * a.h + b.w * b.h - i);
};

/**
 * Where a pasted photo is in a picture ({ data, width, height }: RGBA pixels).
 * opts:
 *   open     radius (px) of the print worn away (lines and letters thinner than ~2r+1)
 *   tile, reach  how the paper's white is measured (tile 0: one white)
 *   bars     runs longer than this part of the picture's width/height are taken out
 *   minArea  smallest block (px²)
 *   expect   the form's photo box { x, y, w, h, pad, slack, inset } (px): the photo
 *            is what touches it, and is taken to be at least the box's size
 *   hint     where an AI reader saw it { x, y, w, h } (px)
 */
export function findPhotoBlock({ data, width: w, height: h }, opts = {}) {
  const { open = 2, tile = 40, reach = 2, bars = 0, minArea = 4, expect = null, hint = null, dark = 0.78 } = opts;
  const N = w * h;
  const gray = new Float32Array(N); const chroma = new Float32Array(N);
  for (let i = 0, o = 0; i < N; i += 1, o += 4) {
    const r = data[o]; const g = data[o + 1]; const b = data[o + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  const white = paperWhite(gray, w, h, tile, reach);
  // The paper's own tint (a yellow bulb colours all of it a little).
  const tints = [];
  for (let i = 0; i < N; i += 5) if (gray[i] > 0.9 * white[i]) tints.push(chroma[i]);
  const tint = median(tints);
  const m = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) {
    const W = white[i]; const g = gray[i]; const c = chroma[i] - tint;
    m[i] = g < dark * W || c > 40 || (c > 16 && g < 0.93 * W) ? 1 : 0;
  }
  const opened = morph(morph(m, w, h, open, true), w, h, open, false);
  const mask = bars ? removeBars(opened, w, h, Math.round(bars * w), Math.round(bars * h)) : opened;
  // The tone with print (thin lines, letters, the dashed photo box) painted
  // over with the paper's white: what is left of an edge is a photo's.
  const plain = new Float32Array(N);
  for (let i = 0; i < N; i += 1) plain[i] = m[i] && !opened[i] ? white[i] : gray[i];
  const found = blocks(mask, gray, w, h, Math.max(4, minArea));

  let rect = null; let score = 0;
  if (expect) {
    const E = { x: expect.x - (expect.pad || 0), y: expect.y - (expect.pad || 0), w: expect.w + 2 * (expect.pad || 0), h: expect.h + 2 * (expect.pad || 0) };
    const touching = found.filter((b) => b.x1 >= E.x && b.x0 <= E.x + E.w && b.y1 >= E.y && b.y0 <= E.y + E.h);
    score = touching.reduce((s, b) => s + b.n, 0) / (expect.w * expect.h);
    if (touching.length && score >= 0.18) {
      const c = {
        x0: Math.min(...touching.map((b) => b.x0)), y0: Math.min(...touching.map((b) => b.y0)),
        x1: Math.max(...touching.map((b) => b.x1)) + 1, y1: Math.max(...touching.map((b) => b.y1)) + 1,
      };
      // Along each side: what is not paper, when it is at least the box's
      // size; else (a white background, a photo smaller than its box) the box,
      // moved only as far as needed to hold all of it.
      const slack = expect.slack || 0;
      const side = (b0, L, c0, c1) => {
        if (c1 - c0 >= L - slack) return [c0, c1];
        const s = Math.min(Math.max(b0, c1 - L), c0);
        return [s, s + L];
      };
      const [bx0, bx1] = side(expect.x, expect.w, c.x0, c.x1);
      const [by0, by1] = side(expect.y, expect.h, c.y0, c.y1);
      const { x0, y0, x1, y1 } = fitToEdges(plain, w, h, { x0: bx0, y0: by0, x1: bx1, y1: by1 }, c);
      const ins = expect.inset || 0;
      rect = { x: Math.max(0, x0 + ins), y: Math.max(0, y0 + ins) };
      rect.w = Math.min(w, x1 - ins) - rect.x; rect.h = Math.min(h, y1 - ins) - rect.y;
    }
  } else {
    // The page's width, from where the paper is (a photo of a form often has the table around it).
    const xs = []; const ys = [];
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const i = y * w + x; if (!m[i] && gray[i] > 0.85 * white[i]) { xs.push(x); ys.push(y); } }
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const pw = xs.length > 20 ? Math.max(w * 0.3, xs[Math.floor(xs.length * 0.98)] - xs[Math.floor(xs.length * 0.02)]) : w;
    let best = null;
    for (const b of found) {
      if (b.x0 <= 1 || b.y0 <= 1 || b.x1 >= w - 2 || b.y1 >= h - 2) continue;
      const bw = b.x1 - b.x0 + 1; const bh = b.y1 - b.y0 + 1;
      const aspect = bw / bh; const rel = bw / pw;
      if (aspect < 0.5 || aspect > 1.35 || rel < 0.07 || rel > 0.42) continue;
      const fill = b.n / (bw * bh);
      const mean = b.sum / b.n; const sd = Math.sqrt(Math.max(0, b.sq / b.n - mean * mean));
      let s = gauss(Math.log(rel / 0.16), 0.4) * gauss(Math.log(aspect / 0.78), 0.3)
        * (0.4 + 0.6 * Math.min(1, fill / 0.6)) * (0.4 + 0.6 * Math.min(1, sd / 40));
      if (hint) s *= 0.25 + 2 * overlap({ x: b.x0, y: b.y0, w: bw, h: bh }, hint);
      if (!best || s > best.s) best = { s, b };
    }
    if (best && best.s >= 0.1) {
      const c = { x0: best.b.x0, y0: best.b.y0, x1: best.b.x1 + 1, y1: best.b.y1 + 1 };
      const f = fitToEdges(plain, w, h, c, c);
      rect = { x: f.x0, y: f.y0, w: f.x1 - f.x0, h: f.y1 - f.y0 };
      score = best.s;
    }
  }

  // The paper's colour around the photo (or anywhere, if none), to put its colours right.
  const around = rect ? { x: rect.x - rect.w * 0.3, y: rect.y - rect.h * 0.3, w: rect.w * 1.6, h: rect.h * 1.6 } : { x: 0, y: 0, w, h };
  const sums = [0, 0, 0]; let n = 0;
  const step = Math.max(1, Math.round(Math.sqrt((around.w * around.h) / 4000)));
  for (let y = Math.max(0, Math.round(around.y)); y < Math.min(h, around.y + around.h); y += step) {
    for (let x = Math.max(0, Math.round(around.x)); x < Math.min(w, around.x + around.w); x += step) {
      if (rect && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h) continue;
      const i = y * w + x;
      if (m[i] || gray[i] < 0.88 * white[i]) continue;
      sums[0] += data[i * 4]; sums[1] += data[i * 4 + 1]; sums[2] += data[i * 4 + 2]; n += 1;
    }
  }
  const paper = n > 10 ? sums.map((s) => Math.round(s / n)) : null;
  return { rect, paper, score };
}

/** The photo cut from a picture (an image or a canvas) as a passport-size JPEG,
    its colours put right by the paper's colour (when known). */
export function cutPhoto(picture, rect, paper = null) {
  const k = Math.min(1, OUT_W / rect.w, OUT_H / rect.h);
  const c = canvasOf(rect.w * k, rect.h * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
  if (paper) {
    const gain = paper.map((v) => Math.min(1.7, Math.max(0.95, 245 / Math.max(1, v))));
    if (gain.some((g) => Math.abs(g - 1) > 0.02)) {
      const im = ctx.getImageData(0, 0, c.width, c.height); const d = im.data;
      for (let o = 0; o < d.length; o += 4) {
        d[o] = Math.min(255, d[o] * gain[0]); d[o + 1] = Math.min(255, d[o + 1] * gain[1]); d[o + 2] = Math.min(255, d[o + 2] * gain[2]);
      }
      ctx.putImageData(im, 0, 0);
    }
  }
  return c.toDataURL('image/jpeg', QUALITY);
}

export async function cutFromPicture(src, rect, paper = null) {
  return cutPhoto(await loadImage(src), rect, paper);
}

/**
 * The photo on one page of a form of any layout. src: a data URL of the page.
 * hint: where an AI reader saw it, as parts of the page ({ x, y, w, h }, 0 to 1):
 * it decides between blocks, and is used as it is when no block is found.
 */
export async function findPastedPhoto(src, { hint = null } = {}) {
  const img = await loadImage(src);
  const W = img.naturalWidth; const H = img.naturalHeight;
  const k = Math.min(1, LOOK / Math.max(W, H));
  const c = canvasOf(W * k, H * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height);
  const hintPx = hint ? { x: hint.x * c.width, y: hint.y * c.height, w: hint.w * c.width, h: hint.h * c.height } : null;
  const r = findPhotoBlock(px, { open: 2, tile: 40, reach: 2, bars: 0.3, minArea: Math.round(c.width * c.height * 0.003), hint: hintPx });
  let rect = r.rect && { x: r.rect.x / k, y: r.rect.y / k, w: r.rect.w / k, h: r.rect.h / k };
  if (!rect && hint) rect = { x: hint.x * W, y: hint.y * H, w: hint.w * W, h: hint.h * H };
  if (!rect) return null;
  rect = { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) };
  return { rect, paper: r.paper, photo: cutPhoto(img, rect, r.paper), width: W, height: H, score: r.rect ? r.score : 0 };
}
