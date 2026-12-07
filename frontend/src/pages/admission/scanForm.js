/**
 * The scan admission form: an A4 form filled by hand in CAPITAL letters, one
 * letter in each box, with a passport photo pasted on it, then photographed
 * or scanned and read by the app (scanFormRead.js): every box by OCR, the
 * gender circle, and the photo cut out of its box.
 *
 * Everything is in millimetres on the page, as for the MCQ answer sheets
 * (the same corner squares and bar, so the page is found at any slant).
 *   FIELDS, GENDER, PHOTO     where each part of the form is
 *   boxesOf(field)            the boxes of a field (lines, gaps)
 *   buildScanFormHTML(...)    the forms to print: blank ones, or one for each
 *                             student of a class with the roll number printed
 *                             in (to correct and complete their records)
 */
import { MARK, BAR, BUBBLE_R, encodeStudent, decodeStudent } from '../exams/omrSheet';
import { printHTML } from '../../utils/print';

/* A form printed for a student carries the student in a code of 32 small
   squares (as an MCQ answer sheet does): read exactly, where an OCR of the
   roll number may take a 9 for an O. The check ties it to this form. */
const FORM_KEY = 9001;
export const STUDENT_CODE = { x0: 88, y0: 48.5, cell: 3.2, pitch: 4, perRow: 16, rowGap: 5 };
export const codeCells = () => Array.from({ length: 32 }, (_, i) => ({
  x: STUDENT_CODE.x0 + (i % STUDENT_CODE.perRow) * STUDENT_CODE.pitch,
  y: STUDENT_CODE.y0 + Math.floor(i / STUDENT_CODE.perRow) * STUDENT_CODE.rowGap,
  w: STUDENT_CODE.cell, h: STUDENT_CODE.cell,
}));
export const encodeFormStudent = (id) => encodeStudent(id, FORM_KEY, 1);
export const decodeFormStudent = (bits) => decodeStudent(bits, FORM_KEY, 1);

export const BOX = { w: 6, h: 7.5 };
export const LINE_GAP = 9.5; // a second line of boxes
export const PHOTO = { x: 158, y: 23, w: 33, h: 41 }; // clear of the corner square above it
export const GENDER = { y: 101.75, options: [{ value: 'Male', label: 'M', x: 26 }, { value: 'Female', label: 'F', x: 40 }] };

/* kind: text (A–Z), digits, date (DD MM YYYY), code (roll number: letters, digits, - /) */
export const FIELDS = [
  { key: 'name', label: "Student's full name", x: 18, y: 70, boxes: 29, kind: 'text' },
  { key: 'fatherName', label: "Father's name", x: 18, y: 84, boxes: 29, kind: 'text' },
  { key: 'dob', label: 'Date of birth (DD MM YYYY)', x: 55, y: 98, boxes: 8, kind: 'date', gaps: [2, 4] },
  { key: 'className', label: 'Class', x: 120, y: 98, boxes: 7, kind: 'class' },
  { key: 'sectionName', label: 'Section', x: 172, y: 98, boxes: 2, kind: 'text' },
  { key: 'rollNo', label: 'Roll No. (only if already a student)', x: 18, y: 112, boxes: 8, kind: 'code' },
  { key: 'emergencyPhone', label: "Parent's mobile (03XXXXXXXXX)", x: 80, y: 112, boxes: 11, kind: 'digits' },
  { key: 'bFormNo', label: 'B-Form No. (13 digits)', x: 18, y: 126, boxes: 13, kind: 'digits' },
  { key: 'fatherCnic', label: "Father's CNIC (13 digits)", x: 106, y: 126, boxes: 13, kind: 'digits' },
  { key: 'motherName', label: "Mother's name", x: 18, y: 140, boxes: 29, kind: 'text' },
  { key: 'address', label: 'Address', x: 18, y: 154, boxes: 29, kind: 'mixed', lines: 2 },
  { key: 'city', label: 'City', x: 18, y: 178, boxes: 16, kind: 'text' },
  { key: 'prevSchoolName', label: 'Previous school (if any)', x: 18, y: 192, boxes: 29, kind: 'text' },
];

/** The boxes of a field: [{ x, y, w, h, line, i }] in reading order. */
export function boxesOf(f) {
  const out = [];
  for (let line = 0; line < (f.lines || 1); line += 1) {
    let extra = 0;
    for (let i = 0; i < f.boxes; i += 1) {
      if ((f.gaps || []).includes(i)) extra += 2;
      out.push({ x: f.x + i * BOX.w + extra, y: f.y + line * LINE_GAP, w: BOX.w, h: BOX.h, line, i });
    }
  }
  return out;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (x, y, s, text, extra = '') => `<text x="${x}" y="${y}" font-size="${s}" ${extra}>${esc(text)}</text>`;

/* Letters printed into a field's boxes (a roll number filled in for the student). */
function printedIn(f, value) {
  const chars = String(value || '').toUpperCase().slice(0, f.boxes).split('');
  return boxesOf(f).slice(0, chars.length).map((b, k) => (chars[k] === ' ' ? '' : t(b.x + b.w / 2, b.y + 5.6, 4.6, chars[k], 'text-anchor="middle" font-weight="700"'))).join('');
}

function formSVG({ school = {}, student = null }) {
  const p = [];
  MARK.centers.forEach(([cx, cy]) => p.push(`<rect x="${cx - MARK.size / 2}" y="${cy - MARK.size / 2}" width="${MARK.size}" height="${MARK.size}" fill="#000"/>`));
  p.push(`<rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" fill="#000"/>`);
  p.push(t(18, 23, 5, String(school.name || 'School').slice(0, 48), 'font-weight="800"'));
  p.push(t(18, 30, 4.2, 'ADMISSION FORM', 'font-weight="800" letter-spacing="0.4"'));
  [
    'Write in CAPITAL letters with a black or blue pen: one letter or digit in each box,',
    'and an empty box between words. Fill the circle for M or F. Paste a recent photo in the box.',
    'Do not write on or near the black squares, and do not fold the form.',
  ].forEach((line, i) => p.push(t(18, 36 + i * 4.3, 2.75, line, 'fill="#333"')));
  // An example.
  p.push(t(18, 54.2, 2.75, 'Example:', 'font-weight="700"'));
  'ALI KHAN'.split('').forEach((c, i) => {
    const x = 33 + i * BOX.w;
    p.push(`<rect x="${x}" y="49" width="${BOX.w}" height="${BOX.h}" fill="none" stroke="#999" stroke-width="0.25"/>`);
    if (c !== ' ') p.push(t(x + 3, 55, 4.6, c, 'text-anchor="middle" fill="#555" font-family="Comic Sans MS, Segoe Print, cursive"'));
  });
  // Photo box.
  p.push(`<rect x="${PHOTO.x}" y="${PHOTO.y}" width="${PHOTO.w}" height="${PHOTO.h}" fill="none" stroke="#555" stroke-width="0.35" stroke-dasharray="1.2 0.8"/>`);
  ['Paste a recent', 'passport-size', 'photo here'].forEach((line, i) => p.push(t(PHOTO.x + PHOTO.w / 2, PHOTO.y + 18 + i * 4, 2.6, line, 'text-anchor="middle" fill="#aaa"')));

  for (const f of FIELDS) {
    p.push(t(f.x, f.y - 1.6, 2.7, f.label, 'font-weight="700" fill="#222"'));
    for (const b of boxesOf(f)) p.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#777" stroke-width="0.25"/>`);
    if (f.kind === 'date') {
      // Day / month / year separators.
      [2, 4].forEach((g) => { const b = boxesOf(f)[g]; p.push(t(b.x - 1, b.y + 5.5, 4, '/', 'text-anchor="middle" fill="#999"')); });
    }
  }
  p.push(t(18, GENDER.y - 3.85, 2.7, 'Gender', 'font-weight="700" fill="#222"'));
  GENDER.options.forEach((o) => {
    p.push(`<circle cx="${o.x}" cy="${GENDER.y}" r="${BUBBLE_R}" fill="#fff" stroke="#000" stroke-width="0.35"/>`);
    p.push(t(o.x + 3.6, GENDER.y + 1.1, 3.2, o.label, 'font-weight="700"'));
  });

  if (student) {
    const roll = FIELDS.find((f) => f.key === 'rollNo');
    p.push(printedIn(roll, student.rollNo));
    const bits = student.id ? encodeFormStudent(student.id) || [] : [];
    codeCells().forEach((c, i) => { if (bits[i]) p.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="#000"/>`); });
    if (bits.length) p.push(t(STUDENT_CODE.x0, STUDENT_CODE.y0 - 1.2, 2.2, 'Office use — do not write here', 'fill="#888"'));
    p.push(t(18, 62.5, 3, `For: ${student.name}${student.className ? ` — ${student.className}${student.sectionName ? ` ${student.sectionName}` : ''}` : ''} (correct anything that has changed)`, 'fill="#1B2F6E" font-weight="700"'));
  }

  p.push(t(18, 216, 3, "Parent's signature:"));
  p.push('<line x1="47" y1="216.6" x2="105" y2="216.6" stroke="#000" stroke-width="0.25"/>');
  p.push(t(115, 216, 3, 'Date:'));
  p.push('<line x1="124" y1="216.6" x2="165" y2="216.6" stroke="#000" stroke-width="0.25"/>');
  p.push(t(18, 230, 2.8, 'For the office: Admission No. ________   Fee: ________   Checked by: ________', 'fill="#444"'));
  p.push(t(18, 276.5, 2.4, 'Read by the app: Import & Export → Filled admission forms. Keep the four black squares clear.', 'fill="#888"'));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm" font-family="Arial, Helvetica, sans-serif">${p.join('')}</svg>`;
}

/** Forms to print: `count` blank ones, or one for each student given. */
export function buildScanFormHTML({ school = {}, count = 1, students = null }) {
  const pages = students?.length
    ? students.map((s) => formSVG({ school, student: s }))
    : Array.from({ length: Math.max(1, Math.min(300, count)) }, () => formSVG({ school }));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Admission forms</title><style>
  *{margin:0;padding:0;box-sizing:border-box}@page{size:A4 portrait;margin:0}
  .page{width:210mm;height:297mm;overflow:hidden;break-after:page;page-break-after:always}.page:last-child{break-after:auto;page-break-after:auto}
  .page svg{display:block}@media screen{body{background:#e5e7eb}.page{margin:10px auto;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.2)}}
</style></head><body>${pages.map((s) => `<div class="page">${s}</div>`).join('')}</body></html>`;
}

export const printScanForms = (opts) => printHTML(buildScanFormHTML(opts), { title: 'Admission forms' });
