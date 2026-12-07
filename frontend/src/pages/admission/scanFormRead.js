/**
 * Reading a filled scan admission form (scanForm.js) from a photo or scan,
 * on this device: free, no AI key.
 *
 *   const reader = createScanFormReader();
 *   const r = await reader.read(fileOrDataUrl, onProgress);
 *     -> { ok, fields: { name, fatherName, gender, dob, … }, strips: { key: picture of the
 *          field's boxes }, doubt: [keys to look at], photo: data URL or null,
 *          photoArea: { src, rect, paper } (the part of the form around the photo box,
 *          to mark the photo by hand), preview }
 *   await reader.close();
 *
 * The page is found from its corner squares (omrRead.js), so a photo at a
 * slant is read straight. Each box is looked at on its own: an empty box
 * separates words; the letters of a word are put side by side and read by
 * Tesseract allowed only capitals (or only digits for numbers), as a word
 * first and, when the count of letters does not match the boxes, letter by
 * letter. The gender is the circle filled. The photo is found around its box
 * (pasted a little off it, bigger or smaller than it) and cut in colour from
 * the picture as taken, its colours put right by the paper's white.
 */
import { toGray, locatePage, circleFills, mapPoint } from '../exams/omrRead';
import { FIELDS, GENDER, PHOTO, boxesOf, codeCells, decodeFormStudent } from './scanForm';
import { findPhotoBlock, cutPhoto } from '../../utils/photoFind';
import { snapWord, isKnownWord } from './nameWords';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ALLOWED = {
  text: `${LETTERS}.-`,
  mixed: `${LETTERS}0123456789-/`,
  class: `${LETTERS}0123456789-`,
  code: `${LETTERS}0123456789-/`,
  digits: '0123456789',
  date: '0123456789',
};
const PX = 10; // pixels per mm for the letters read
const INSET = 0.45; // mm inside a box's printed lines (what is left of them is wiped)
/* Ways of putting a word's letters before Tesseract: the first that reads as
   many letters as there are boxes wins. Whole words read far better than
   single letters (tried on handwriting: 94% of letters against 74%). */
const WAYS = [{ inset: INSET, gap: 2 }, { inset: 0.6, gap: 8 }, { inset: INSET, gap: 2, thick: true }];

async function loadPicture(input) {
  const src = typeof input === 'string' ? input : URL.createObjectURL(input);
  const release = () => { if (typeof input !== 'string') URL.revokeObjectURL(src); };
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This picture could not be opened. Use a JPG or PNG photo of the form.'));
      i.src = src;
    });
    const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const small = document.createElement('canvas');
    const k = Math.min(1, 700 / Math.max(c.width, c.height));
    small.width = Math.round(c.width * k); small.height = Math.round(c.height * k);
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    // The picture as taken is kept until the form is read: the photo is cut from it.
    return { gray: toGray(ctx.getImageData(0, 0, c.width, c.height)), preview: small.toDataURL('image/jpeg', 0.7), img, scale, release };
  } catch (e) {
    release();
    throw e;
  }
}

/* Around the photo box (mm): a photo pasted a little off its box is still in
   it; clear of the student code on the left and the corner square above. */
const AROUND = { x: 152.5, y: 19.5, w: 52.5, h: 50 };

/* A part of the page (mm) drawn straight, in colour, at P pixels a mm, from
   the picture as taken (not the shrunk one the page was found in). */
function colourPart(pic, H, part, P) {
  const toPic = (x, y) => { const [u, v] = mapPoint(H, x, y); return [u / pic.scale, v / pic.scale]; };
  const W = pic.img.naturalWidth; const Hh = pic.img.naturalHeight;
  const corners = [[part.x, part.y], [part.x + part.w, part.y], [part.x + part.w, part.y + part.h], [part.x, part.y + part.h]].map(([x, y]) => toPic(x, y));
  const u0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0]))) - 2);
  const v0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1]))) - 2);
  const u1 = Math.min(W - 1, Math.ceil(Math.max(...corners.map((p) => p[0]))) + 2);
  const v1 = Math.min(Hh - 1, Math.ceil(Math.max(...corners.map((p) => p[1]))) + 2);
  const out = document.createElement('canvas');
  out.width = Math.round(part.w * P); out.height = Math.round(part.h * P);
  const octx = out.getContext('2d', { willReadFrequently: true });
  const od = octx.createImageData(out.width, out.height);
  od.data.fill(255);
  if (u1 > u0 && v1 > v0) {
    const sw = u1 - u0 + 1; const sh = v1 - v0 + 1;
    const sc = document.createElement('canvas');
    sc.width = sw; sc.height = sh;
    const sctx = sc.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(pic.img, u0, v0, sw, sh, 0, 0, sw, sh);
    const sd = sctx.getImageData(0, 0, sw, sh).data;
    for (let j = 0; j < out.height; j += 1) {
      for (let i = 0; i < out.width; i += 1) {
        const [pu, pv] = toPic(part.x + (i + 0.5) / P, part.y + (j + 0.5) / P);
        const u = pu - u0; const v = pv - v0;
        if (!(u >= 0 && v >= 0 && u < sw - 1 && v < sh - 1)) continue;
        const x0 = Math.floor(u); const y0 = Math.floor(v); const fx = u - x0; const fy = v - y0;
        const a = (y0 * sw + x0) * 4; const b = a + 4; const c = a + sw * 4; const d = c + 4;
        const o = (j * out.width + i) * 4;
        for (let ch = 0; ch < 3; ch += 1) {
          od.data[o + ch] = (sd[a + ch] * (1 - fx) + sd[b + ch] * fx) * (1 - fy) + (sd[c + ch] * (1 - fx) + sd[d + ch] * fx) * fy;
        }
      }
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

/* The photo pasted on the form: found around its box and cut in colour. */
function photoOf(pic, page) {
  const P = Math.max(5, Math.min(11, Math.round(page.pxPerMm / pic.scale)));
  const part = colourPart(pic, page.H, AROUND, P);
  const px = part.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, part.width, part.height);
  const box = { x: (PHOTO.x - AROUND.x) * P, y: (PHOTO.y - AROUND.y) * P, w: PHOTO.w * P, h: PHOTO.h * P };
  const got = findPhotoBlock(px, {
    open: Math.max(1, Math.round(0.6 * P)), tile: 0, reach: 0, minArea: Math.round(4 * P * P), dark: 0.82,
    expect: { ...box, pad: 2 * P, slack: 1.5 * P, inset: 0.4 * P },
  });
  const round = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
  return {
    photo: got.rect ? cutPhoto(part, got.rect, got.paper) : null,
    photoArea: { src: part.toDataURL('image/jpeg', 0.88), rect: round(got.rect || box), paper: got.paper },
    // Where on the page it was found (mm), or null.
    at: got.rect ? { x: AROUND.x + got.rect.x / P, y: AROUND.y + got.rect.y / P, w: got.rect.w / P, h: got.rect.h / P } : null,
  };
}

/** Only the photo of a filled form (no text read): { ok, photo, photoArea, at } or { ok: false, error }. */
export async function photoOnForm(input) {
  const pic = await loadPicture(input);
  try {
    const page = locatePage(pic.gray, 'the scan admission form');
    return page.ok ? { ok: true, ...photoOf(pic, page) } : { ok: false, error: page.error };
  } finally { pic.release(); }
}

/* A part of the page (mm) drawn straight onto a canvas, grey or as ink/no ink. */
function render(S, x, y, w, h, px, ink = null) {
  const cw = Math.max(1, Math.round(w * px)); const ch = Math.max(1, Math.round(h * px));
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const ctx = c.getContext('2d');
  const im = ctx.createImageData(cw, ch);
  for (let j = 0; j < ch; j += 1) {
    for (let i = 0; i < cw; i += 1) {
      let v = S(x + (i + 0.5) / px, y + (j + 0.5) / px);
      if (ink) v = v < ink ? 0 : 255;
      const o = (j * cw + i) * 4;
      im.data[o] = v; im.data[o + 1] = v; im.data[o + 2] = v; im.data[o + 3] = 255;
    }
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

/* What is left of a box's printed lines at the cell's edges, wiped: a column
   or row near an edge that is mostly ink. */
function wipeEdges(c) {
  const ctx = c.getContext('2d');
  const im = ctx.getImageData(0, 0, c.width, c.height);
  const d = im.data; const w = c.width; const h = c.height;
  const band = Math.max(2, Math.round(0.8 * PX));
  const dark = (x, y) => d[(y * w + x) * 4] < 128;
  const clear = (x, y) => { const o = (y * w + x) * 4; d[o] = d[o + 1] = d[o + 2] = 255; };
  for (let x = 0; x < w; x += 1) {
    if (x >= band && x < w - band) continue;
    let n = 0; for (let y = 0; y < h; y += 1) if (dark(x, y)) n += 1;
    if (n / h > 0.6) for (let y = 0; y < h; y += 1) clear(x, y);
  }
  for (let y = 0; y < h; y += 1) {
    if (y >= band && y < h - band) continue;
    let n = 0; for (let x = 0; x < w; x += 1) if (dark(x, y)) n += 1;
    if (n / w > 0.6) for (let x = 0; x < w; x += 1) clear(x, y);
  }
  ctx.putImageData(im, 0, 0);
  return c;
}
function thicken(c) {
  const t = document.createElement('canvas');
  t.width = c.width; t.height = c.height;
  const x = t.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, t.width, t.height);
  x.globalCompositeOperation = 'darken';
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) x.drawImage(c, dx, dy);
  return t;
}

/* Letters side by side, with white around them (Tesseract reads them best so). */
function strip(cells, gap = 8, pad = 18) {
  const h = Math.max(...cells.map((c) => c.height)) + pad * 2;
  const w = cells.reduce((a, c) => a + c.width, 0) + gap * (cells.length - 1) + pad * 2;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  let x = pad;
  for (const cell of cells) { ctx.drawImage(cell, x, pad); x += cell.width + gap; }
  return c;
}

/* Which boxes of a field have writing in them, and the ink level of the field. */
function boxInk(S, f) {
  const boxes = boxesOf(f);
  const samples = boxes.map((b) => {
    const v = [];
    for (let j = 0; j < 12; j += 1) for (let i = 0; i < 9; i += 1) v.push(S(b.x + INSET + (i + 0.5) * ((b.w - 2 * INSET) / 9), b.y + INSET + (j + 0.5) * ((b.h - 2 * INSET) / 12)));
    return v;
  });
  const all = samples.flat().sort((a, b) => a - b);
  const white = all[Math.floor(all.length * 0.9)] || 255;
  const ink = white * 0.62;
  return { boxes, ink, filled: samples.map((v) => v.filter((x) => x < ink).length / v.length > 0.035) };
}

const fix = {
  digits: (s) => s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/\D/g, ''),
  // A word of a mixed field (an address): mostly digits is a number, else letters.
  mixed: (s) => {
    const digits = (s.match(/\d/g) || []).length;
    return digits * 2 >= s.length
      ? s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/Z/g, '2').replace(/B/g, '8')
      : s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/2/g, 'Z').replace(/8/g, 'B');
  },
};
const WORDY = ['text', 'mixed'];

export function createScanFormReader() {
  let worker = null;
  const ready = async (onProgress) => {
    if (worker) return worker;
    const { createWorker } = await import('tesseract.js').catch(() => { throw new Error('The text reader could not be loaded. Check the internet connection and try again.'); });
    onProgress?.('Getting the text reader ready (the first time it fetches a few MB)…');
    worker = await createWorker('eng', 1).catch(() => { throw new Error('The text reader could not get its language file. It needs the internet the first time.'); });
    return worker;
  };
  const ocr = async (w, canvas, allowed, psm) => {
    await w.setParameters({ tessedit_char_whitelist: allowed, tessedit_pageseg_mode: psm });
    const { data } = await w.recognize(canvas);
    return { text: String(data?.text || '').replace(/\s+/g, ''), conf: Number(data?.confidence) || 0 };
  };

  async function read(input, onProgress) {
    const pic = await loadPicture(input);
    try { return await readPicture(pic, onProgress); } finally { pic.release(); }
  }

  async function readPicture(pic, onProgress) {
    const { gray, preview } = pic;
    const page = locatePage(gray, 'the scan admission form');
    if (!page.ok) return { ok: false, error: page.error.replace('the black squares at the corners of the sheet', 'the black squares at the corners of the form'), preview };
    const { S } = page;
    // A form printed for a student: the student's code, read exactly.
    const bits = codeCells().map((c) => {
      const v = [];
      for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) v.push(S(c.x + 0.7 + i * 0.9, c.y + 0.7 + j * 0.9));
      v.sort((a, b) => a - b);
      return (1 - v[4] / Math.max(1, page.white)) / (1 - page.black) > 0.5;
    });
    const studentId = bits.filter(Boolean).length >= 4 ? decodeFormStudent(bits) : null;
    const w = await ready(onProgress);
    const fields = {}; const strips = {}; const doubt = [];
    let n = 0;
    for (const f of FIELDS) {
      n += 1;
      onProgress?.(`Reading ${f.label.replace(/\s*\(.*\)$/, '').toLowerCase()}… (${n} of ${FIELDS.length})`);
      const { boxes, ink, filled } = boxInk(S, f);
      const lines = f.lines || 1;
      strips[f.key] = render(S, f.x - 1, f.y - 1, boxes.filter((b) => b.line === 0).reduce((m, b) => Math.max(m, b.x + b.w), 0) - f.x + 2, (lines - 1) * 9.5 + 9.5, 6).toDataURL('image/jpeg', 0.85);
      if (!filled.some(Boolean)) { fields[f.key] = ''; continue; }
      // Words: runs of filled boxes on a line.
      const words = [];
      let cur = null;
      boxes.forEach((b, k) => {
        if (filled[k] && (!cur || cur.line !== b.line || cur.last !== k - 1)) { cur = { line: b.line, last: k, boxes: [b] }; words.push(cur); } else if (filled[k]) { cur.boxes.push(b); cur.last = k; }
        if (!filled[k]) cur = null;
      });
      const allowed = ALLOWED[f.kind];
      let low = false;
      const got = [];
      for (const wd of words) {
        const want = wd.boxes.length;
        // In an address a word of letters may be read better without digits allowed.
        const ways = f.kind === 'mixed' ? [...WAYS, { ...WAYS[0], only: ALLOWED.text }] : WAYS;
        const tries = [];
        for (const way of ways) {
          const cells = wd.boxes.map((b) => {
            const c = wipeEdges(render(S, b.x + way.inset, b.y + way.inset, b.w - 2 * way.inset, b.h - 2 * way.inset, PX, ink));
            return way.thick ? thicken(c) : c;
          });
          const one = await ocr(w, strip(cells, way.gap), way.only || allowed, want === 1 ? '10' : '8');
          if (f.kind === 'digits' || f.kind === 'date') one.text = fix.digits(one.text);
          if (f.kind === 'mixed') one.text = fix.mixed(one.text);
          tries.push(one);
          if (one.text.length === want && one.conf >= 80) break;
        }
        // The reading with as many letters as boxes (the surest of them), else the nearest in length.
        tries.sort((a, b) => Math.abs(a.text.length - want) - Math.abs(b.text.length - want) || b.conf - a.conf);
        let r = tries[0];
        // Names, places and school words put right from the words forms are made of:
        // the first reading, nearest first, that comes out as a known word.
        if (WORDY.includes(f.kind)) {
          for (const t of tries) {
            if (!/^[A-Z]+$/.test(t.text)) continue;
            const snapped = snapWord(t.text, want);
            if (snapped !== t.text || (t.text.length === want && isKnownWord(t.text))) { r = { text: snapped, conf: 90 }; break; }
          }
        }
        if (r.conf < 70 || r.text.length !== want) low = true;
        got.push({ line: wd.line, text: r.text });
      }
      let value = got.map((x) => x.text).join(' ');
      if (f.kind === 'date') {
        const d = value.replace(/\D/g, '');
        value = d.length === 8 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : value;
        if (d.length !== 8) low = true;
      }
      if (f.key === 'address' && lines > 1) {
        value = [0, 1].map((ln) => got.filter((x) => x.line === ln).map((x) => x.text).join(' ')).filter(Boolean).join(', ');
      }
      if (f.kind === 'digits' && value && ((f.key === 'emergencyPhone' && value.length !== 11) || (f.key !== 'emergencyPhone' && value.length !== 13))) low = true;
      fields[f.key] = value;
      if (low) doubt.push(f.key);
    }
    // Gender: the circle filled.
    const g = circleFills(page, GENDER.options.map((o) => [o.x, GENDER.y]));
    fields.gender = g.answer === 0 ? 'Male' : g.answer === 1 ? 'Female' : '';
    strips.gender = render(S, GENDER.options[0].x - 4, GENDER.y - 4, GENDER.options[1].x - GENDER.options[0].x + 12, 8, 6).toDataURL('image/jpeg', 0.85);
    if (g.flag) doubt.push('gender');
    // The photo, when one is pasted on the form.
    const { photo, photoArea } = photoOf(pic, page);
    return { ok: true, fields, strips, doubt, photo, photoArea, preview, studentId };
  }

  return { read, close: async () => { if (worker) { await worker.terminate().catch(() => {}); worker = null; } } };
}
