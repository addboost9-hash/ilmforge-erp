/**
 * Printing MCQ answer sheets (board pattern), drawn to the millimetre from
 * omrSheet.js so a photo of the printed sheet is read back by omrRead.js.
 *
 *   printOmrSheets({ paper, school, questions, students })  one sheet for each
 *        student: name and roll number printed, and the student's code, so the
 *        sheet is matched to the student by itself
 *   printOmrSheets({ ..., blank: n })   n blank sheets: the student writes the
 *        name and fills the roll number circles
 *   printOmrSheets({ ..., answerKey: true })  the key: the right circles
 *        filled, to check by hand or to show the class
 *
 * Print on A4 at actual size (or "fit"): the reader works from the corner
 * squares, so the page may be scaled but must have all four of them.
 */
import { printHTML } from '../../utils/print';
import { MARK, BAR, BUBBLE_R, ROLL, CODE, sheetLayout, encodeStudent } from './omrSheet';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (x, y, s, text, extra = '') => `<text x="${x}" y="${y}" font-size="${s}" ${extra}>${esc(text)}</text>`;
const cut = (v, n) => { const s = String(v ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

function bubble(x, y, label, filled) {
  return `<circle cx="${x}" cy="${y}" r="${BUBBLE_R}" fill="${filled ? '#000' : '#fff'}" stroke="#000" stroke-width="0.35"/>`
    + (filled ? '' : `<text x="${x}" y="${y + 0.8}" font-size="2.2" text-anchor="middle" fill="#9a9a9a">${esc(label)}</text>`);
}

function sheetSVG({ layout, paper, school, questions, student = null, answerKey = false }) {
  const parts = [];
  // Corner squares and the bar at the top.
  MARK.centers.forEach(([cx, cy]) => parts.push(`<rect x="${cx - MARK.size / 2}" y="${cy - MARK.size / 2}" width="${MARK.size}" height="${MARK.size}" fill="#000"/>`));
  parts.push(`<rect x="${BAR.x}" y="${BAR.y}" width="${BAR.w}" height="${BAR.h}" fill="#000"/>`);

  // Heading.
  const total = questions.reduce((s, q) => s + q.marks, 0);
  parts.push(t(105, 24, 5, cut(school.name || 'School', 60), 'font-weight="800" text-anchor="middle"'));
  parts.push(t(105, 30, 3.6, `${answerKey ? 'ANSWER KEY — ' : ''}MCQ ANSWER SHEET${paper.examTitle ? ` — ${cut(paper.examTitle, 50)}` : ''}`, 'font-weight="700" text-anchor="middle"'));
  parts.push(t(105, 35.5, 3, [paper.className && `Class: ${[paper.className, paper.sectionName].filter(Boolean).join(' — ')}`, paper.subjectName && `Subject: ${paper.subjectName}`, `Questions: ${questions.length}`, `Marks: ${total}`].filter(Boolean).join('  ·  '), 'text-anchor="middle" xml:space="preserve"'));
  parts.push('<line x1="16" y1="38.5" x2="194" y2="38.5" stroke="#000" stroke-width="0.3"/>');

  // Left: who the sheet is for.
  if (student) {
    parts.push(t(19, 46, 2.6, 'Student', 'fill="#555"'));
    parts.push(t(19, 53, 4.4, cut(student.name, 34), 'font-weight="800"'));
    if (student.fatherName) parts.push(t(19, 60, 3, `Father: ${cut(student.fatherName, 40)}`));
    parts.push(t(19, 67, 3, `Class: ${[paper.className, student.sectionName].filter(Boolean).join(' — ')}`));
    parts.push(t(19, 76, 5, `Roll No: ${student.examRollNo || student.rollNo || '—'}`, 'font-weight="800"'));
    parts.push(t(19, 90, 3, 'Student\'s signature:'));
    parts.push('<line x1="50" y1="90.6" x2="100" y2="90.6" stroke="#000" stroke-width="0.25"/>');
    parts.push(t(19, 99, 2.4, 'This sheet is printed for this student only.', 'fill="#555"'));
  } else if (!answerKey) {
    parts.push(t(19, 45.3, 2.6, 'Roll No.', 'font-weight="700"'));
    layout.roll.forEach((col) => {
      parts.push(`<rect x="${col.x - 3}" y="${ROLL.boxY}" width="6" height="6.5" fill="none" stroke="#000" stroke-width="0.3"/>`);
      col.bubbles.forEach((b) => parts.push(bubble(b.x, b.y, b.label, false)));
    });
    // Writing lines that stop short of the "How to fill" box.
    const line = (x, y, label, x2) => {
      parts.push(t(x, y, 3, label));
      parts.push(`<line x1="${x + label.length * 1.75 + 1}" y1="${y + 0.6}" x2="${x2}" y2="${y + 0.6}" stroke="#000" stroke-width="0.25"/>`);
    };
    line(62, 47, 'Name:', 104);
    line(62, 56, 'Class:', 85);
    line(87, 56, 'Sec:', 104);
    line(62, 65, 'Signature:', 104);
    ['Write your roll number in the', 'boxes, one digit in each, then', 'fill the circle of that digit', 'under each box.'].forEach((line, i) => parts.push(t(62, 78 + i * 4.2, 2.7, line, 'fill="#333"')));
  } else {
    parts.push(t(19, 53, 5, 'ANSWER KEY', 'font-weight="800"'));
    parts.push(t(19, 61, 3, 'The right circle of each question is filled.'));
    parts.push(t(19, 67, 3, 'Laid over a student\'s sheet, it shows'));
    parts.push(t(19, 72, 3, 'the right answers to check by hand.'));
  }

  // Right: how to fill.
  parts.push('<rect x="108" y="41" width="86" height="55" fill="none" stroke="#000" stroke-width="0.3"/>');
  parts.push(t(111, 46.5, 3.2, 'How to fill', 'font-weight="800"'));
  parts.push(t(111, 52, 2.7, 'Fill the circle fully with a black or blue pen.'));
  parts.push(t(111, 60.8, 2.7, 'Right:', 'font-weight="700"'));
  parts.push(`<circle cx="125" cy="60" r="${BUBBLE_R}" fill="#000" stroke="#000" stroke-width="0.35"/>`);
  parts.push(t(133, 60.8, 2.7, 'Wrong:', 'font-weight="700"'));
  const wrong = [
    '<path d="M-1.2 0 L-0.3 1 L1.3 -1.2" fill="none" stroke="#000" stroke-width="0.5"/>', // tick
    '<path d="M-1.1 -1.1 L1.1 1.1 M1.1 -1.1 L-1.1 1.1" stroke="#000" stroke-width="0.5"/>', // cross
    '<path d="M0 -2.3 A2.3 2.3 0 0 1 0 2.3 Z" fill="#000"/>', // half
    '<circle r="0.6" fill="#000"/>', // dot
  ];
  wrong.forEach((mark, i) => {
    const x = 148 + i * 7.5;
    parts.push(`<g transform="translate(${x} 60)"><circle r="${BUBBLE_R}" fill="#fff" stroke="#000" stroke-width="0.35"/>${mark}</g>`);
  });
  [
    'Fill only one circle for each question.',
    'Two circles filled is counted wrong.',
    'Do not fold the sheet, and do not write',
    'on or near the black squares.',
    'To change an answer, ask for a new sheet.',
  ].forEach((line, i) => parts.push(t(111, 69.5 + i * 4.6, 2.7, line)));

  // The student's code: a sheet printed for a student reads as that student.
  if (student) {
    parts.push(t(114, 100.5, 2.2, 'Office use — do not write here', 'fill="#777"'));
    const bits = encodeStudent(student.id, paper.id, questions.length) || [];
    layout.code.forEach((c, i) => { if (bits[i]) parts.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="#000"/>`); });
  }

  // The answers.
  parts.push(t(16, 119.5, 3, 'Answers — fill one circle for each question', 'font-weight="800"'));
  layout.questions.forEach((row, i) => {
    const q = questions[i];
    parts.push(t(row.x0 + 8.3, row.y + 1.1, 3, `${row.n}.`, 'font-weight="700" text-anchor="end"'));
    row.bubbles.forEach((b, k) => parts.push(bubble(b.x, b.y, b.label, answerKey && q.answer === k)));
  });

  parts.push(t(30, 277.5, 2.6, 'Invigilator:'));
  parts.push('<line x1="46" y1="278" x2="100" y2="278" stroke="#000" stroke-width="0.25"/>');
  parts.push(t(110, 277.5, 2.6, 'Checked by:'));
  parts.push('<line x1="126" y1="278" x2="180" y2="278" stroke="#000" stroke-width="0.25"/>');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm" font-family="Arial, Helvetica, sans-serif">${parts.join('')}</svg>`;
}

/** The sheets as one printable document. */
export function buildOmrHTML({ paper, school = {}, questions, students = null, blank = 0, answerKey = false }) {
  const layout = sheetLayout(questions);
  if (!layout.ok) throw new Error(layout.error);
  let pages;
  if (answerKey) pages = [sheetSVG({ layout, paper, school, questions, answerKey: true })];
  else if (students?.length) pages = students.map((s) => sheetSVG({ layout, paper, school, questions, student: s }));
  else pages = Array.from({ length: Math.max(1, Math.min(500, blank || 1)) }, () => sheetSVG({ layout, paper, school, questions }));
  const title = `${paper.title || 'Question paper'} — ${answerKey ? 'MCQ answer key' : 'MCQ answer sheets'}`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  *{margin:0;padding:0;box-sizing:border-box}
  @page{size:A4 portrait;margin:0}
  html,body{background:#fff}
  .page{width:210mm;height:297mm;overflow:hidden;break-after:page;page-break-after:always}
  .page:last-child{break-after:auto;page-break-after:auto}
  .page svg{display:block}
  @media screen{body{background:#e5e7eb}.page{margin:10px auto;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.2)}}
</style></head><body>${pages.map((p) => `<div class="page">${p}</div>`).join('')}</body></html>`;
}

export function printOmrSheets(opts) {
  printHTML(buildOmrHTML(opts), { title: 'MCQ answer sheets' });
}

export { CODE };
