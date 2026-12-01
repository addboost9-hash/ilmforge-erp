/**
 * The MCQ answer sheet (OMR, board pattern): one A4 page per student with a
 * circle for every option of the paper's objective questions. Students fill
 * the right circle; a photo or scan of the sheet is read back by omrRead.js.
 *
 * Everything here is in millimetres on the A4 page (210 × 297), so the
 * printed sheet (omrPrint.js) and the reader use the very same positions.
 * No React and no browser, so it is tested in backend/tests/exams/omr.test.mjs.
 *
 *   objectiveQuestions(paper)  the questions on the sheet, in paper order:
 *                              multiple choice and true/false
 *   sheetLayout(questions)     where every circle, the roll number circles and
 *                              the student code are
 *   encodeStudent / decodeStudent   the code printed on a student's own sheet
 *                              (student id and a check tied to the paper)
 *   scoreAnswers(questions, sections, answers)  correct, wrong, blank, marks
 *
 * The four black corner squares let the reader find the page in a photo
 * taken at an angle; the bar at the top tells which way up the page is.
 */

export const PAGE = { w: 210, h: 297 };
/* Corner squares: size and centres, clockwise from top left. */
export const MARK = { size: 9, centers: [[14, 14], [196, 14], [196, 283], [14, 283]] };
/* A bar at the top only: which way up the page is. */
export const BAR = { x: 80, y: 9.5, w: 50, h: 4 };
export const BUBBLE_R = 2.3;
export const ROW_PITCH = 6;
export const OPT_PITCH = 6.5;
export const MAX_ROWS = 25;
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const AREA = { left: 16, right: 194, top: 126 };
const NUM_W = 10;
const COL_GAP = 5;

/* Roll number circles (blank sheets): 5 digits, 0 to 9 downwards. */
export const ROLL = { digits: 5, x0: 24, pitch: 7, boxY: 47, y0: 58, rowPitch: 5.6 };
/* The student code (sheets printed for each student): 2 rows of 16 cells. */
export const CODE = { x0: 114, y0: 103, cell: 4, pitch: 5, perRow: 16, rows: 2, bits: 32, idBits: 24 };

/** The questions on the sheet, in paper order (numbered as on the paper). */
export function objectiveQuestions(paper) {
  const out = [];
  let n = 0;
  (paper?.sections || []).forEach((sec, si) => {
    (sec.questions || []).forEach((q, qi) => {
      n += 1;
      if (q.type === 'mcq') {
        const options = Math.max(2, Math.min(6, (q.options || []).length || 4));
        const a = q.answer === null || q.answer === undefined || q.answer === '' ? null : Number(q.answer);
        out.push({ n, si, qi, type: 'mcq', options, labels: LETTERS.slice(0, options), answer: Number.isInteger(a) && a >= 0 && a < options ? a : null, marks: Number(q.marks) || 0 });
      } else if (q.type === 'truefalse') {
        const answer = q.answer === true || q.answer === 'true' ? 0 : q.answer === false || q.answer === 'false' ? 1 : null;
        out.push({ n, si, qi, type: 'truefalse', options: 2, labels: ['T', 'F'], answer, marks: Number(q.marks) || 0 });
      }
    });
  });
  return out;
}

/** Where everything is, in mm. Returns { ok, error } when the questions do not fit one page. */
export function sheetLayout(questions) {
  const qs = questions || [];
  const maxOpt = Math.max(2, ...qs.map((q) => q.options));
  const colW = NUM_W + maxOpt * OPT_PITCH;
  const width = AREA.right - AREA.left;
  const fit = Math.max(1, Math.floor((width + COL_GAP) / (colW + COL_GAP)));
  const capacity = fit * MAX_ROWS;
  const base = {
    roll: rollLayout(),
    code: codeLayout(),
    questions: [],
    capacity,
  };
  if (qs.length > capacity) {
    return { ...base, ok: false, error: `One sheet holds ${capacity} questions with ${maxOpt} options each; this paper has ${qs.length}.` };
  }
  // Columns of at least 10 where the page has room (20 questions: 2 × 10).
  const cols = Math.min(fit, Math.max(1, Math.ceil(qs.length / 10)));
  const rows = Math.max(1, Math.ceil(qs.length / cols));
  const span = cols * colW + (cols - 1) * COL_GAP;
  const left = AREA.left + (width - span) / 2;
  base.questions = qs.map((q, i) => {
    const c = Math.floor(i / rows);
    const r = i % rows;
    const x0 = left + c * (colW + COL_GAP);
    const y = AREA.top + r * ROW_PITCH;
    return {
      n: q.n, col: c, row: r, x0, y,
      bubbles: Array.from({ length: q.options }, (_, k) => ({ x: x0 + NUM_W + OPT_PITCH / 2 + k * OPT_PITCH, y, label: q.labels?.[k] || LETTERS[k] })),
    };
  });
  return { ...base, ok: true, cols, rows };
}

function rollLayout() {
  return Array.from({ length: ROLL.digits }, (_, d) => {
    const x = ROLL.x0 + d * ROLL.pitch;
    return { x, boxY: ROLL.boxY, bubbles: Array.from({ length: 10 }, (_, v) => ({ x, y: ROLL.y0 + v * ROLL.rowPitch, label: String(v) })) };
  });
}

function codeLayout() {
  return Array.from({ length: CODE.bits }, (_, i) => ({
    x: CODE.x0 + (i % CODE.perRow) * CODE.pitch,
    y: CODE.y0 + Math.floor(i / CODE.perRow) * (CODE.cell + 2),
    w: CODE.cell,
    h: CODE.cell,
  }));
}

/* CRC-8 (polynomial 0x07) of the bytes. */
function crc8(bytes) {
  let c = 0;
  for (const b of bytes) {
    c ^= b & 0xff;
    for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  return c;
}
const bytesOf = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 0xff);
/* The check ties the code to the paper and its number of questions: a sheet
   printed for another paper (or before the questions changed) is refused. */
const checkOf = (studentId, paperId, count) => crc8([...bytesOf(studentId, 3), ...bytesOf(paperId, 4), count & 0xff]) ^ 0x5a;

/** The 32 cells of a student's code: true = black. */
export function encodeStudent(studentId, paperId, count) {
  const id = Number(studentId);
  if (!Number.isInteger(id) || id < 1 || id >= 2 ** CODE.idBits) return null;
  const word = id + checkOf(id, Number(paperId) || 0, count) * 2 ** CODE.idBits;
  return Array.from({ length: CODE.bits }, (_, i) => Math.floor(word / 2 ** i) % 2 === 1);
}

/** The student id from the cells read off a sheet, or null when the check fails. */
export function decodeStudent(bits, paperId, count) {
  if (!Array.isArray(bits) || bits.length !== CODE.bits) return null;
  let id = 0;
  let check = 0;
  bits.forEach((b, i) => {
    if (!b) return;
    if (i < CODE.idBits) id += 2 ** i; else check += 2 ** (i - CODE.idBits);
  });
  if (id < 1) return null;
  return check === checkOf(id, Number(paperId) || 0, count) ? id : null;
}

/**
 * Marks for the answers read off a sheet: answers[i] is the option filled for
 * questions[i] (null nothing, -1 two or more). "Attempt any" in a part counts
 * the best answers up to that many. Questions without a correct option ticked
 * yet are left out (`unkeyed`).
 */
export function scoreAnswers(questions, sections, answers) {
  const qs = questions || [];
  const list = Array.isArray(answers) ? answers : [];
  let correct = 0; let wrong = 0; let blank = 0; let multiple = 0; let unkeyed = 0;
  const bySection = new Map();
  qs.forEach((q, i) => {
    const a = list[i] === undefined ? null : list[i];
    const s = bySection.get(q.si) || { got: [], all: [] };
    s.all.push(q.marks);
    if (q.answer === null) unkeyed += 1;
    else if (a === null) blank += 1;
    else if (a === -1) { multiple += 1; wrong += 1; }
    else if (a === q.answer) { correct += 1; s.got.push(q.marks); }
    else wrong += 1;
    bySection.set(q.si, s);
  });
  let score = 0; let outOf = 0;
  for (const [si, s] of bySection) {
    const att = Number(sections?.[si]?.attempt);
    const top = (arr) => {
      const sorted = [...arr].sort((x, y) => y - x);
      return (Number.isInteger(att) && att >= 1 && att < s.all.length ? sorted.slice(0, att) : sorted).reduce((x, y) => x + y, 0);
    };
    score += top(s.got);
    outOf += top(s.all);
  }
  return { correct, wrong, blank, multiple, unkeyed, score, outOf };
}

/** The roll number read from the roll circles: digits (null = column empty, -1 = two filled). */
export function rollFromDigits(digits) {
  const d = Array.isArray(digits) ? digits : [];
  const first = d.findIndex((x) => x !== null);
  if (first < 0) return { roll: null, why: 'empty' };
  const rest = d.slice(first);
  const lastFilled = rest.length - 1 - [...rest].reverse().findIndex((x) => x !== null);
  const used = rest.slice(0, lastFilled + 1);
  if (used.some((x) => x === -1)) return { roll: null, why: 'two circles in one column' };
  if (used.some((x) => x === null)) return { roll: null, why: 'a column left empty in the middle' };
  return { roll: Number(used.join('')), why: null };
}

/** Students whose roll number is `roll`: the exam roll number when the exam has them, else the class roll number. */
export function studentsWithRoll(students, roll) {
  if (roll === null || roll === undefined) return [];
  const digits = (v) => {
    const m = String(v ?? '').match(/\d+/g);
    return m ? Number(m.join('')) : null;
  };
  const byExam = (students || []).filter((s) => s.examRoll !== null && s.examRoll !== undefined && Number(s.examRoll) === roll);
  if (byExam.length) return byExam;
  return (students || []).filter((s) => digits(s.rollNo) === roll);
}
