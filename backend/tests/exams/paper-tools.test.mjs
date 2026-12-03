/**
 * Making papers and syllabi quickly (frontend/src/pages/exams/paperTools.js
 * and syllabusTools.js, tested here as the frontend has no test runner):
 * patterns that add up to the subject's marks, questions and chapters
 * pasted from Word or WhatsApp; and the server's rule that a draft may
 * hold questions not written yet but a ready paper may not.
 */
import { describe, it, expect } from 'vitest';
import { patternRows, patternTotal, layOut, parseQuestions, sectionMarks, paperFromText, boardOrder } from '../../../frontend/src/pages/exams/paperTools.js';
import { parseChapterList } from '../../../frontend/src/pages/exams/syllabusTools.js';
import paperRoutes from '../../src/routes/paper.routes.js';

const { cleanSections } = paperRoutes;

describe('paper patterns', () => {
  it('every pattern adds up exactly to the subject total, 10 to 200 marks', () => {
    for (const kind of ['board', 'junior', 'subjective', 'mcq']) {
      for (let t = 10; t <= 200; t++) {
        const rows = patternRows(kind, t);
        expect(patternTotal(rows), `${kind} ${t}`).toBe(t);
        expect(rows.every((r) => r.count >= 1 && r.marks >= 1), `${kind} ${t}`).toBe(true);
      }
    }
  });

  it('board style for 100: 20 MCQs, short and long with "attempt any"', () => {
    const rows = patternRows('board', 100);
    expect(rows.map((r) => r.type)).toEqual(['mcq', 'short', 'long']);
    expect(rows[0]).toMatchObject({ count: 20, marks: 1 });
    expect(rows[1].attempt).toBeLessThan(rows[1].count);
  });

  it('MCQs only: one mark each, and never more than the 100 one answer sheet holds', () => {
    expect(patternRows('mcq', 50).map((r) => [r.type, r.count, r.marks])).toEqual([['mcq', 50, 1]]);
    expect(patternRows('mcq', 150).map((r) => [r.count, r.marks])).toEqual([[75, 2]]);
    expect(patternRows('mcq', 101).map((r) => [r.count, r.marks])).toEqual([[1, 2], [99, 1]]);
    for (let t = 10; t <= 500; t++) expect(patternRows('mcq', t).reduce((a, r) => a + r.count, 0), String(t)).toBeLessThanOrEqual(100);
  });

  it('junior classes: fill, true/false, MCQs and short questions in balance', () => {
    expect(patternRows('junior', 50).map((r) => [r.type, r.count, r.marks])).toEqual([['fill', 10, 1], ['truefalse', 10, 1], ['mcq', 10, 1], ['short', 10, 2]]);
  });

  it('lays out parts with empty questions to write, keeping "attempt any"', () => {
    const sections = layOut(patternRows('board', 50));
    expect(sections[0].title).toMatch(/^Section A — Multiple choice/);
    expect(sections[0].questions.every((q) => q.type === 'mcq' && q.text === '' && q.options.length === 4)).toBe(true);
    expect(sections.reduce((a, s) => a + sectionMarks(s), 0)).toBe(50);
  });
});

describe('questions pasted from elsewhere', () => {
  const pasted = [
    '1. What is the capital of Pakistan?', 'a) Lahore', 'b) Islamabad *', 'c) Karachi', 'd) Quetta',
    '2. The sun rises in the ______.',
    '3. Water boils at 100 °C. (True/False)',
    '4. Describe the water cycle.', 'Explain with a diagram.',
    '5) Which is a prime number?', 'a) 4  b) 6  c) 7 *  d) 9',
  ].join('\n');
  const qs = parseQuestions(pasted, { type: 'long', marks: 5 });

  it('finds each question and its kind', () => {
    expect(qs.map((q) => q.type)).toEqual(['mcq', 'fill', 'truefalse', 'long', 'mcq']);
  });
  it('options and the starred answer', () => {
    expect(qs[0]).toMatchObject({ text: 'What is the capital of Pakistan?', options: ['Lahore', 'Islamabad', 'Karachi', 'Quetta'], answer: 1, marks: 1 });
    expect(qs[4]).toMatchObject({ options: ['4', '6', '7', '9'], answer: 2 });
  });
  it('a question on two lines stays one question, with the chosen marks', () => {
    expect(qs[3]).toMatchObject({ text: 'Describe the water cycle.\nExplain with a diagram.', marks: 5 });
  });
  it('"(True/False)" is taken off the question', () => {
    expect(qs[2].text).toBe('Water boils at 100 °C.');
  });
  it('Urdu questions too', () => {
    expect(parseQuestions('1. پاکستان کا دارالحکومت کیا ہے؟\n2. سورج ______ سے نکلتا ہے۔').map((q) => q.type)).toEqual(['short', 'fill']);
  });
});

describe('syllabus chapters pasted as a list', () => {
  it('splits what to prepare from the chapter, drops numbers and bullets', () => {
    expect(parseChapterList('1. Numbers 1 to 50 - pages 1-15\n2. Addition\tExercises 2.1, 2.2\n• Shapes\n\n')).toEqual([
      { title: 'Numbers 1 to 50', details: 'pages 1-15' },
      { title: 'Addition', details: 'Exercises 2.1, 2.2' },
      { title: 'Shapes', details: '' },
    ]);
  });
  it('a hyphen inside a word is not a separator', () => {
    expect(parseChapterList('Chapter 4: Self-respect')).toEqual([{ title: 'Chapter 4: Self-respect', details: '' }]);
  });
});

describe('draft and ready papers', () => {
  const blank = [{ title: 'A', questions: [{ type: 'short', text: '', marks: 2 }, { type: 'mcq', text: 'Pick', marks: 1, options: ['', '', '', ''], answer: null }] }];
  it('a draft may hold questions not written yet, counted', () => {
    const r = cleanSections(blank, { allowBlank: true });
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ blanks: 2, questions: 2, totalMarks: 3 });
  });
  it('a ready paper may not', () => {
    expect(cleanSections(blank).error).toMatch(/write the question/);
    expect(cleanSections([{ title: 'A', questions: [blank[0].questions[1]] }]).error).toMatch(/fill in every option/);
  });
  it('the type and marks are still checked in a draft', () => {
    expect(cleanSections([{ title: 'A', questions: [{ type: 'essay', text: '', marks: 2 }] }], { allowBlank: true }).error).toMatch(/type/);
    expect(cleanSections([{ title: 'A', questions: [{ type: 'short', text: '', marks: 1.5 }] }], { allowBlank: true }).error).toMatch(/whole number/);
  });
});

describe('a whole paper from its text (OCR of a typed paper)', () => {
  // As OCR gives it: single spaces, options on the question's line, the
  // school's heading and boxes first.
  const english = `THE CITY SCHOOL
Name: ____________ Roll No: ______
Class 5 Science Time: 1 hour Total Marks: 25
Q.1 Choose the correct answer.
1. Which planet is nearest to the sun? (a) Venus (b) Mercury (c) Earth (d) Mars
2. Plants make food by
(a) respiration (b) digestion (c) photosynthesis (d) evaporation
3. Water boils at ______ °C.
4. The sun rises in the west. (True/False)
Q.2 Write short answers of any three. (3x2=6)
(i) What is a cell? (ii) Name the parts of a flower.
(iii) What is friction? (iv) Why do we sweat?
(v) What is a lever?
Q.3 Answer any one question in detail.
i. Describe the water cycle. [6]
ii. Explain the parts of the digestive system. [6]
Q.4 Write a note on pollution. (7)`;
  const p = paperFromText(english);

  it('finds the parts, leaving out the school\'s heading and the name boxes', () => {
    expect(p.sections.map((s) => s.title)).toEqual(['Q.1 Choose the correct answer.', 'Q.2 Write short answers of any three.', 'Q.3 Answer any one question in detail.', 'Q.4 Write a note on pollution. (7)']);
    expect(p.skipped).toBe(3);
    expect(p.durationMin).toBe(60);
  });

  it('MCQs with their options, whether on the question\'s line or the next; blanks and true/false', () => {
    const q = p.sections[0].questions;
    expect(q.map((x) => x.type)).toEqual(['mcq', 'mcq', 'fill', 'truefalse']);
    expect(q[0].options).toEqual(['Venus', 'Mercury', 'Earth', 'Mars']);
    expect(q[0].text).toBe('Which planet is nearest to the sun?');
    expect(q[1].options).toEqual(['respiration', 'digestion', 'photosynthesis', 'evaporation']);
    expect(q[3].text).toBe('The sun rises in the west.');
  });

  it('(i) (ii) … as questions, "any three" and "(3x2=6)" as attempt any 3 of 2 marks each', () => {
    const s = p.sections[1];
    expect(s.questions.map((x) => x.text)).toEqual(['What is a cell?', 'Name the parts of a flower.', 'What is friction?', 'Why do we sweat?', 'What is a lever?']);
    expect(s.questions.every((x) => x.type === 'short' && x.marks === 2)).toBe(true);
    expect(s.attempt).toBe(3);
    expect(sectionMarks(s)).toBe(6);
  });

  it('a part "in detail" makes long questions; "[6]" is a question\'s marks; a heading alone is one question', () => {
    expect(p.sections[2].questions.map((x) => [x.type, x.marks, x.text])).toEqual([['long', 6, 'Describe the water cycle.'], ['long', 6, 'Explain the parts of the digestive system.']]);
    expect(p.sections[2].attempt).toBe(1);
    expect(p.sections[3].questions).toEqual([{ type: 'long', text: 'Write a note on pollution.', marks: 7, answer: '' }]);
  });

  it('adds up, and arranges in the board pattern', () => {
    expect(p.sections.reduce((a, s) => a + sectionMarks(s), 0)).toBe(4 + 6 + 6 + 7);
    expect(boardOrder(p.sections).map((s) => s.title)).toEqual(['Section A — Multiple choice questions', 'Section B — True or false', 'Section C — Fill in the blanks', 'Section D — Short questions', 'Section E — Long questions', 'Section F — Long questions']);
  });

  it('an Urdu paper: سوال نمبر, Urdu digits, (الف) (ب) (ج) (د) options, "کوئی سے"', () => {
    const urdu = `گورنمنٹ ہائی سکول
سوال نمبر ۱ درست جواب کا انتخاب کریں۔
۱۔ پاکستان کا دارالحکومت کون سا ہے؟ (الف) لاہور (ب) اسلام آباد (ج) کراچی (د) کوئٹہ
سوال نمبر ۲ کوئی سے ۲ سوالات کے مختصر جواب لکھیں۔
(i) خلیہ کیا ہے؟
(ii) رگڑ کیا ہے؟
(iii) ہمیں پسینہ کیوں آتا ہے؟`;
    const u = paperFromText(urdu);
    expect(u.skipped).toBe(1);
    expect(u.sections).toHaveLength(2);
    expect(u.sections[0].questions[0]).toMatchObject({ type: 'mcq', options: ['لاہور', 'اسلام آباد', 'کراچی', 'کوئٹہ'] });
    expect(u.sections[1].questions.map((x) => x.type)).toEqual(['short', 'short', 'short']);
    expect(u.sections[1].attempt).toBe(2);
  });

  it('what Tesseract really read from a photo: (¢) for (c), a blank as one "_", "| hour", "(8)" for the part', () => {
    const ocr = `THE CITY SCHOOL
Name: _                           Roll No: _
Class 5 Science Time: | hour Total Marks: 20
Q.1 Choose the correct answer.
1. Which planet is nearest to the sun?
(a) Venus (b) Mercury   (c) Earth (d) Mars
2. Plants make their food by
(a) respiration (b) digestion (¢) photosynthesis (d) evaporation
3. The unit of force is
(a) joule  (b) newton   (¢) watt (d) pascal
4. Water boils at _       degrees Celsius.
Q.2 Write short answers of any three. (3x2=6)
(i) What is a cell?
(ii) Name the parts of a flower.
(iii) What is friction?
(iv) Why do we sweat?
Q.3 Answer any one question in detail. (8)
(i) Describe the water cycle.
(ii) Explain the parts of the digestive system.`;
    const r = paperFromText(ocr);
    expect(r.durationMin).toBe(60);
    const q1 = r.sections[0].questions;
    expect(q1.map((x) => x.type)).toEqual(['mcq', 'mcq', 'mcq', 'fill']);
    expect(q1[1].options).toEqual(['respiration', 'digestion', 'photosynthesis', 'evaporation']);
    expect(q1[2].options).toEqual(['joule', 'newton', 'watt', 'pascal']);
    expect(q1[3].text).toBe('Water boils at ______ degrees Celsius.');
    expect(r.sections[2].questions.map((x) => [x.type, x.marks])).toEqual([['long', 8], ['long', 8]]);
    expect(r.sections.reduce((a, s) => a + sectionMarks(s), 0)).toBe(4 + 6 + 8);
  });

  it('what Tesseract really read from a typed Urdu paper: direction marks, "۱۔", (1), a misread (iii), "کوئی سے دو"', () => {
    const LRM = '‎'; const RLM = '‏';
    const ocr = `گورنمنٹ ہائیسکول
 سوال نمبر ${LRM}١${RLM} درست جواب کا انتخابکریں۔
 ١۔${RLM} پاکستان کا دارالحکومت کون ساہے؟
 (الف) لاہور (ب) اسلام آباد (ج) کراچی _(د)کوئٹہ
 ٢۔${RLM} پانی کس درجہ حرارت پر ابلتاہے؟
 (الف) ۰ھ (ب) ${LRM}۱۰۰١${RLM} (ع) ۵۰(ہم٢۲${RLM}
 سوال نمبر ${LRM}٢${RLM} کوئی سے دو سوالات کے مختصر جواب لکھیں۔
 (1) خلیہ کیاہے؟
 (أ1) رگڑ کیاہے؟
 (أٗ) ہمیں پسینہ کیوں آتاہے؟`;
    const r = paperFromText(ocr);
    expect(r.skipped).toBe(1);
    expect(r.sections).toHaveLength(2);
    expect(r.sections[0].questions[0]).toMatchObject({ type: 'mcq', text: 'پاکستان کا دارالحکومت کون ساہے؟', options: ['لاہور', 'اسلام آباد', 'کراچی', 'کوئٹہ'] });
    expect(r.sections[0].questions[1].type).toBe('mcq'); // its options misread: the teacher corrects them
    expect(r.sections[1].questions.map((x) => [x.type, x.text])).toEqual([['short', 'خلیہ کیاہے؟'], ['short', 'رگڑ کیاہے؟'], ['short', 'ہمیں پسینہ کیوں آتاہے؟']]);
    expect(r.sections[1].attempt).toBe(2);
  });

  it('a paper with no headings: one part of its numbered questions', () => {
    const plain = paperFromText('Weekly test\n1. What is 2 + 2?\na) 3\nb) 4\n2. Define a noun.');
    expect(plain.sections).toHaveLength(1);
    expect(plain.sections[0].questions.map((x) => x.type)).toEqual(['mcq', 'short']);
    expect(plain.skipped).toBe(1);
    expect(paperFromText('').sections).toEqual([]);
  });
});
