/**
 * MCQ answer sheets (OMR): the paper's key and the marks of a sheet, worked
 * out here from the circles read, so the marks saved never rest on what the
 * browser added up. The same rules as frontend/src/pages/exams/omrSheet.js
 * (objectiveQuestions, scoreAnswers); tests/exams/omr.test.mjs checks that
 * both give the same marks.
 *
 *   objectiveKey(sections)        the questions on the sheet, in paper order:
 *                                 multiple choice and true/false
 *   cleanAnswers(raw, key)        the circles sent: one per question, the
 *                                 option's number, null (none) or -1 (two)
 *   scoreAnswers(key, sections, answers)  correct, wrong, blank, marks
 */
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function objectiveKey(sections) {
  const out = [];
  let n = 0;
  (Array.isArray(sections) ? sections : []).forEach((sec, si) => {
    (sec?.questions || []).forEach((q, qi) => {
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

function cleanAnswers(raw, key) {
  if (!Array.isArray(raw)) return { error: 'The circles read from the sheet were not sent.' };
  if (raw.length !== key.length) return { error: `The sheet has ${raw.length} answers; the paper has ${key.length} questions on its answer sheet. Read the sheet again.` };
  const answers = [];
  for (let i = 0; i < key.length; i += 1) {
    const a = raw[i];
    if (a === null || a === undefined || a === '') { answers.push(null); continue; }
    const v = Number(a);
    if (v === -1) { answers.push(-1); continue; }
    if (!Number.isInteger(v) || v < 0 || v >= key[i].options) return { error: `Question ${key[i].n}: that circle is not one of its options.` };
    answers.push(v);
  }
  return { answers };
}

function scoreAnswers(key, sections, answers) {
  const list = Array.isArray(answers) ? answers : [];
  let correct = 0; let wrong = 0; let blank = 0; let multiple = 0; let unkeyed = 0;
  const bySection = new Map();
  key.forEach((q, i) => {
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

module.exports = { objectiveKey, cleanAnswers, scoreAnswers };
