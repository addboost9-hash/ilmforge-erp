/**
 * MCQ answer sheets (OMR): the sheet layout and student code
 * (frontend/src/pages/exams/omrSheet.js) and reading a photo of a sheet
 * (omrRead.js). The photos here are drawn: the sheet at a slant, turned,
 * upside down, in shade, with noise and blur, on a dark table.
 */
import { describe, it, expect } from 'vitest';
import {
  objectiveQuestions, sheetLayout, encodeStudent, decodeStudent, scoreAnswers,
  rollFromDigits, studentsWithRoll, MARK, BAR, BUBBLE_R, PAGE,
} from '../../../frontend/src/pages/exams/omrSheet.js';
import { readSheet, findMarks, homography, mapPoint, toGray, decide } from '../../../frontend/src/pages/exams/omrRead.js';
import { createRequire } from 'module';

const server = createRequire(import.meta.url)('../../src/services/omrScore.js');

const mcq = (answer, marks = 1, n = 4) => ({ type: 'mcq', text: 'q', marks, options: Array.from({ length: n }, (_, i) => `o${i}`), answer });
const paper = {
  sections: [
    { title: 'A', questions: Array.from({ length: 30 }, (_, i) => mcq(i % 4)) },
    { title: 'B', questions: [true, false, true, false, null].map((a) => ({ type: 'truefalse', text: 't', marks: 1, answer: a })) },
    { title: 'C', questions: [{ type: 'short', text: 's', marks: 5, answer: '' }] },
  ],
};

/* Draw a sheet as a camera would see it. `corners`: where the page corners
   (0,0) (210,0) (210,297) (0,297) land in the picture. */
function photo({ layout, answers = [], code = null, rollDigits = null, corners, w, h, ink = [30, 40, 150], shade = 0, noise = 10, blur = true, letters = 165 }) {
  const Hinv = homography(corners, [[0, 0], [PAGE.w, 0], [PAGE.w, PAGE.h], [0, PAGE.h]]);
  const circles = new Map();
  const add = (x, y, fill) => {
    const k = `${Math.floor(x / 3)},${Math.floor(y / 3)}`;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      const kk = `${Math.floor(x / 3) + i},${Math.floor(y / 3) + j}`;
      if (!circles.has(kk)) circles.set(kk, []);
      circles.get(kk).push({ x, y, fill });
    }
    return k;
  };
  layout.questions.forEach((q, i) => q.bubbles.forEach((b, k) => {
    const a = answers[i];
    const f = Array.isArray(a) ? a.includes(k) ? 1 : 0 : a && typeof a === 'object' ? (a.k === k ? a.level : 0) : a === k ? 1 : 0;
    add(b.x, b.y, f);
  }));
  if (rollDigits) layout.roll.forEach((col, d) => col.bubbles.forEach((b, v) => add(b.x, b.y, rollDigits[d] === v ? 1 : 0)));
  const cells = code ? layout.code.filter((_, i) => code[i]) : [];
  const g = new Float32Array(w * h);
  const rgba = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let v = 0; v < h; v += 1) {
    for (let u = 0; u < w; u += 1) {
      const [x, y] = mapPoint(Hinv, u + 0.5, v + 0.5);
      let c = [235, 235, 235];
      if (x < 0 || y < 0 || x > PAGE.w || y > PAGE.h) c = [60 + 20 * Math.sin(u / 9), 50, 45];
      else {
        if (MARK.centers.some(([cx, cy]) => Math.abs(x - cx) <= MARK.size / 2 && Math.abs(y - cy) <= MARK.size / 2)) c = [20, 20, 20];
        if (x >= BAR.x && x <= BAR.x + BAR.w && y >= BAR.y && y <= BAR.y + BAR.h) c = [20, 20, 20];
        // Some header writing.
        if (y > 20 && y < 38 && x > 30 && x < 180 && Math.floor(x * 1.7) % 3 === 0 && Math.floor(y) % 4 !== 0) c = [25, 25, 25];
        if (cells.some((cl) => x >= cl.x && x <= cl.x + cl.w && y >= cl.y && y <= cl.y + cl.h)) c = [20, 20, 20];
        for (const b of circles.get(`${Math.floor(x / 3)},${Math.floor(y / 3)}`) || []) {
          const d = Math.hypot(x - b.x, y - b.y);
          if (Math.abs(d - BUBBLE_R) <= 0.18) c = [35, 35, 35];
          else if (d < 1.0 && Math.abs(x - b.x) < 0.45) c = [letters, letters, letters];
          if (b.fill && d <= BUBBLE_R + 0.1 && (b.fill >= 1 || rnd() < b.fill)) c = b.fill >= 1 ? ink : [Math.min(235, ink[0] + 60), Math.min(235, ink[1] + 60), Math.min(235, ink[2] + 40)];
        }
      }
      const light = 1 - shade * (u / w);
      const nz = (rnd() - 0.5) * noise;
      const i = (v * w + u) * 4;
      rgba[i] = c[0] * light + nz; rgba[i + 1] = c[1] * light + nz; rgba[i + 2] = c[2] * light + nz; rgba[i + 3] = 255;
    }
  }
  if (blur) {
    const out = new Uint8ClampedArray(rgba);
    for (let v = 1; v < h - 1; v += 1) for (let u = 1; u < w - 1; u += 1) for (let ch = 0; ch < 3; ch += 1) {
      let s = 0;
      for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) s += rgba[((v + j) * w + u + i) * 4 + ch];
      out[(v * w + u) * 4 + ch] = s / 9;
    }
    return toGray({ width: w, height: h, data: out });
  }
  void g;
  return toGray({ width: w, height: h, data: rgba });
}

const qs = objectiveQuestions(paper);
const layout = sheetLayout(qs);
const key = qs.map((q) => q.answer);
const turn = (pts, r) => [0, 1, 2, 3].map((k) => pts[(k + r) % 4]);

describe('the answer sheet', () => {
  it('has the paper\'s multiple-choice and true/false questions, numbered as on the paper', () => {
    expect(qs).toHaveLength(35);
    expect(qs[0]).toMatchObject({ n: 1, type: 'mcq', options: 4, answer: 0 });
    expect(qs[30]).toMatchObject({ n: 31, type: 'truefalse', options: 2, labels: ['T', 'F'], answer: 0 });
    expect(qs[31].answer).toBe(1);
    expect(qs[34].answer).toBeNull();
    expect(layout.ok).toBe(true);
    expect(layout.cols).toBe(4); // columns of at least 10 where there is room
    expect(layout.rows).toBe(9);
  });

  it('keeps every circle inside the page, clear of the corner squares and of each other', () => {
    const all = [...layout.questions.flatMap((q) => q.bubbles), ...layout.roll.flatMap((c) => c.bubbles)];
    for (const b of all) {
      expect(b.x - BUBBLE_R).toBeGreaterThan(16);
      expect(b.x + BUBBLE_R).toBeLessThan(194);
      expect(b.y + BUBBLE_R).toBeLessThan(MARK.centers[2][1] - MARK.size / 2 - 3);
    }
    for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) {
      expect(Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y)).toBeGreaterThan(2 * BUBBLE_R + 0.8);
    }
  });

  it('holds 100 four-option questions on one page, and says so when there are more', () => {
    const many = (n, opts = 4) => sheetLayout(Array.from({ length: n }, (_, i) => ({ n: i + 1, options: opts, labels: ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, opts) })));
    expect(many(100).ok).toBe(true);
    expect(many(101).ok).toBe(false);
    expect(many(101).error).toMatch(/holds 100/);
    expect(many(75, 5).ok).toBe(true);
    expect(many(76, 5).ok).toBe(false);
  });

  it('codes a student for one paper only', () => {
    const bits = encodeStudent(4321, 17, 35);
    expect(bits).toHaveLength(32);
    expect(decodeStudent(bits, 17, 35)).toBe(4321);
    expect(decodeStudent(bits, 18, 35)).toBeNull(); // another paper
    expect(decodeStudent(bits, 17, 36)).toBeNull(); // the questions changed since
    expect(decodeStudent(Array(32).fill(false), 17, 35)).toBeNull(); // a blank sheet
    const flipped = [...bits]; flipped[3] = !flipped[3];
    expect(decodeStudent(flipped, 17, 35)).toBeNull(); // misread cell
    expect(encodeStudent(0, 1, 1)).toBeNull();
  });

  it('scores answers, with two circles wrong, blanks, unkeyed questions and "attempt any"', () => {
    const answers = [...key];
    answers[1] = 2; // wrong
    answers[2] = null; // blank
    answers[3] = -1; // two filled
    const s = scoreAnswers(qs, paper.sections, answers);
    expect(s).toMatchObject({ correct: 31, wrong: 2, blank: 1, multiple: 1, unkeyed: 1, score: 31, outOf: 35 });
    const att = scoreAnswers(qs, [{ attempt: 20 }, {}, {}], key);
    expect(att.outOf).toBe(25); // 20 of part A, and part B's 5 (one not keyed yet)
    expect(att.score).toBe(24);
  });

  it('gives the same key and marks on the server as in the browser', () => {
    const sk = server.objectiveKey(paper.sections);
    expect(sk).toEqual(qs);
    const answers = key.map((a, i) => (i % 3 === 0 ? null : i % 5 === 0 ? -1 : a));
    expect(server.scoreAnswers(sk, paper.sections, answers)).toEqual(scoreAnswers(qs, paper.sections, answers));
    expect(server.cleanAnswers(answers, sk).answers).toEqual(answers);
    expect(server.cleanAnswers(answers.slice(1), sk).error).toMatch(/34 answers/);
    const bad = [...answers]; bad[31] = 2;
    expect(server.cleanAnswers(bad, sk).error).toMatch(/Question 32/);
  });

  it('reads a roll number from its circles', () => {
    expect(rollFromDigits([null, 1, 0, 2, 3])).toEqual({ roll: 1023, why: null });
    expect(rollFromDigits([0, 0, 0, 1, 2])).toEqual({ roll: 12, why: null });
    expect(rollFromDigits([null, null, null, null, null]).roll).toBeNull();
    expect(rollFromDigits([1, null, 2, null, null]).why).toMatch(/middle/);
    expect(rollFromDigits([1, -1, null, null, null]).why).toMatch(/two/);
    const students = [{ id: 1, rollNo: '12', examRoll: null }, { id: 2, rollNo: 'A-7', examRoll: null }];
    expect(studentsWithRoll(students, 12).map((s) => s.id)).toEqual([1]);
    expect(studentsWithRoll(students, 7).map((s) => s.id)).toEqual([2]);
    const exam = [{ id: 1, rollNo: '12', examRoll: 1001 }, { id: 2, rollNo: '13', examRoll: 1002 }];
    expect(studentsWithRoll(exam, 1002).map((s) => s.id)).toEqual([2]);
  });

  it('decides a filled circle, none, two, and a faint mark to look at', () => {
    expect(decide([0.05, 0.9, 0.02, 0.04])).toEqual({ answer: 1, flag: null });
    expect(decide([0.05, 0.03, 0.02, 0.04])).toEqual({ answer: null, flag: null });
    expect(decide([0.8, 0.9, 0.02, 0.04])).toEqual({ answer: -1, flag: 'two' });
    expect(decide([0.05, 0.3, 0.02, 0.04]).flag).toBe('check');
  });
});

describe('reading a photo of the sheet', { timeout: 120000 }, () => {
  const s = 6; // pixels per mm, straight scan
  const scan = (opts) => photo({ layout, corners: [[20, 20], [20 + 210 * s, 20], [20 + 210 * s, 20 + 297 * s], [20, 20 + 297 * s]], w: 210 * s + 40, h: 297 * s + 40, ...opts });

  it('reads a straight scan: every answer, and the student from the printed code', () => {
    const code = encodeStudent(58, 9, qs.length);
    const r = readSheet(scan({ answers: key, code }), layout, { paperId: 9, count: qs.length });
    expect(r.ok).toBe(true);
    expect(r.answers.slice(0, 34)).toEqual(key.slice(0, 34));
    expect(r.flags.filter(Boolean)).toEqual([]);
    expect(r.studentId).toBe(58);
    expect(r.codeSeen).toBe(true);
  });

  it('reads a phone photo at a slant, turned, in shade, on a dark table', () => {
    const answers = key.map((a, i) => (i < 30 && i % 7 === 3 ? (a + 1) % 4 : a));
    answers[34] = 1;
    const img = photo({
      layout, answers, code: encodeStudent(77, 9, qs.length), w: 1500, h: 2000, shade: 0.45, noise: 18,
      corners: [[260, 170], [1330, 300], [1210, 1880], [110, 1730]],
    });
    const r = readSheet(img, layout, { paperId: 9, count: qs.length });
    expect(r.ok).toBe(true);
    expect(r.answers).toEqual(answers);
    expect(r.studentId).toBe(77);
  });

  it('reads it upside down and on its side', () => {
    const answers = key.map((a, i) => (i % 5 === 0 ? null : a));
    const base = [[150, 120], [1330, 160], [1300, 1840], [120, 1800]];
    const down = readSheet(photo({ layout, answers, w: 1450, h: 1950, corners: turn(base, 2) }), layout);
    expect(down.ok).toBe(true);
    expect(down.answers).toEqual(answers);
    const side = readSheet(photo({ layout, answers, w: 1950, h: 1450, corners: [[1800, 120], [1830, 1330], [150, 1300], [120, 140]] }), layout);
    expect(side.ok).toBe(true);
    expect(side.answers).toEqual(answers);
  });

  it('marks two filled circles as wrong and a faint one to be checked', () => {
    const answers = [...key];
    answers[4] = [0, 2]; // two circles
    answers[6] = { k: 1, level: 0.55 }; // a light, patchy stroke
    const r = readSheet(scan({ answers }), layout);
    expect(r.answers[4]).toBe(-1);
    expect(r.flags[4]).toBe('two');
    expect(r.flags[6]).toBe('check');
    expect(r.answers[0]).toBe(key[0]);
  });

  it('reads a light pencil against the student\'s own marks', () => {
    const r = readSheet(scan({ answers: key, ink: [150, 150, 150] }), layout);
    expect(r.ok).toBe(true);
    expect(r.answers.slice(0, 34)).toEqual(key.slice(0, 34));
  });

  it('is not misled by dark letters printed in the circles', () => {
    const r = readSheet(scan({ answers: key, letters: 60 }), layout);
    expect(r.answers.slice(0, 34)).toEqual(key.slice(0, 34));
  });

  it('reads the roll number circles of a blank sheet', () => {
    const r = readSheet(scan({ answers: key, rollDigits: [null, 1, 0, 2, 3] }), layout, { paperId: 9, count: qs.length });
    expect(r.studentId).toBeNull();
    expect(r.codeSeen).toBe(false);
    expect(r.roll.roll).toBe(1023);
  });

  it('refuses a sheet coded for another paper', () => {
    const r = readSheet(scan({ answers: key, code: encodeStudent(58, 9, qs.length) }), layout, { paperId: 10, count: qs.length });
    expect(r.ok).toBe(true);
    expect(r.codeSeen).toBe(true);
    expect(r.studentId).toBeNull();
  });

  it('reads a full sheet of 100 questions in a photo at a slant', () => {
    const big = Array.from({ length: 100 }, (_, i) => ({ n: i + 1, si: 0, options: 4, labels: ['A', 'B', 'C', 'D'], answer: (i * 7) % 4, marks: 1 }));
    const bigLayout = sheetLayout(big);
    expect(bigLayout.cols).toBe(4);
    expect(bigLayout.rows).toBe(25);
    const answers = big.map((q, i) => (i % 9 === 0 ? null : i % 13 === 0 ? (q.answer + 2) % 4 : q.answer));
    const img = photo({ layout: bigLayout, answers, w: 1500, h: 2000, shade: 0.35, noise: 14, corners: [[180, 140], [1360, 210], [1320, 1890], [130, 1820]] });
    const r = readSheet(img, bigLayout);
    expect(r.ok).toBe(true);
    expect(r.answers).toEqual(answers);
    expect(r.flags.filter(Boolean)).toEqual([]);
  });

  it('says so when there is no sheet in the picture', () => {
    const w = 600; const h = 800;
    const data = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : 120 + ((i * 13) % 40)));
    const r = readSheet(toGray({ width: w, height: h, data }), layout);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/black squares/);
    expect(findMarks(toGray({ width: w, height: h, data })).ok).toBe(false);
  });
});
