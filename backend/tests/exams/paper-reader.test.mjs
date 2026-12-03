/**
 * A paper the teacher wrote, read from photos (services/paperReader.service.js):
 * what the model returns is put right (kinds, option letters, answers as
 * letters, marks missing, questions hard to read), the request carries the
 * pages to Claude or Gemini, and the board pattern arrangement
 * (frontend/src/pages/exams/paperTools.js boardOrder).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRequire } from 'module';
import { boardOrder, sectionMarks } from '../../../frontend/src/pages/exams/paperTools.js';

const require = createRequire(import.meta.url);
const reader = require('../../src/services/paperReader.service.js');
const { cleanSections } = require('../../src/routes/paper.routes.js');

// A fetch Response as the AI services send it.
const reply = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const messy = {
  title: 'Mid Term 2026', durationMin: '90 min', totalMarks: 40, instructions: ' Attempt all questions. ',
  sections: [
    {
      title: 'Q.1 Choose the correct answer', note: 'Encircle the right option',
      questions: [
        { type: 'mcq', text: 'Capital of Pakistan?', options: ['(a) Lahore', 'b) Islamabad', 'C. Karachi', 'd- Quetta'], answer: 'b', marks: 1 },
        { type: 'mcq', text: '2 + 2 =', options: ['3', '4', '5', '6'], answer: 1 },
        { type: 'mcq', text: 'Only one option read', options: ['yes'] },
        { type: 'truefalse', text: 'The sun rises in the west. (T/F)', answer: 'F', marks: 1 },
        { type: 'other', text: 'Water boils at ______ °C.' },
        { type: 'mcq', text: '   ', options: ['a', 'b'] },
      ],
    },
    { title: 'Q.2 Write short answers of any three', attempt: 3, questions: [1, 2, 3, 4, 5].map((i) => ({ type: 'short', text: `Short ${i}`, marks: '2 marks' })) },
    { title: 'Q.3', attempt: 9, questions: [{ type: 'long', text: 'Describe the water cycle.', marks: 8 }, { type: 'long', text: 'ہوا کیا ہے؟', marks: 200 }] },
    { title: 'Empty', questions: [] },
  ],
  unclear: [3, '5', 99],
  notes: 'Page 2 is a little blurred.',
};

describe('what the model returns, put right', () => {
  const p = reader.cleanPaper(messy);
  const qs = p.sections.flatMap((s) => s.questions);

  it('keeps the parts with questions and their headings, notes and "attempt any"', () => {
    expect(p.sections.map((s) => s.title)).toEqual(['Q.1 Choose the correct answer', 'Q.2 Write short answers of any three', 'Q.3']);
    expect(p.sections[0].note).toBe('Encircle the right option');
    expect(p.sections[1].attempt).toBe(3);
    expect(p.sections[2].attempt).toBeNull(); // any 9 of 2: all of them
    expect(p.durationMin).toBe(90);
    expect(p.instructions).toBe('Attempt all questions.');
    expect(p.writtenTotal).toBe(40);
    expect(p.notes).toMatch(/blurred/);
  });

  it('takes the letters off options and reads answers given as letters', () => {
    expect(qs[0].options).toEqual(['Lahore', 'Islamabad', 'Karachi', 'Quetta']);
    expect(qs[0].answer).toBe(1);
    expect(qs[1].answer).toBe(1);
  });

  it('an MCQ with one option is kept as a short question; an empty question is dropped', () => {
    expect(qs[2]).toMatchObject({ type: 'short', text: 'Only one option read' });
    expect(qs.some((q) => !q.text)).toBe(false);
    expect(qs).toHaveLength(12);
  });

  it('true or false: "(T/F)" off the question, "F" is false', () => {
    expect(qs[3]).toMatchObject({ type: 'truefalse', text: 'The sun rises in the west.', answer: false });
  });

  it('an unknown kind is worked out from the question; missing or wrong marks get the usual ones', () => {
    expect(qs[4]).toMatchObject({ type: 'fill', marks: 1, marksGuessed: true });
    expect(qs[1]).toMatchObject({ marks: 1, marksGuessed: true });
    expect(qs[5]).toMatchObject({ type: 'short', marks: 2 }); // "2 marks"
    expect(qs[5].marksGuessed).toBeUndefined();
    expect(qs[11]).toMatchObject({ text: 'ہوا کیا ہے؟', marks: 5, marksGuessed: true }); // 200 is not a mark
  });

  it('marks the questions hard to read by their number through the paper', () => {
    expect(p.unclear).toEqual([3, 5]);
    expect(qs[2].unclear).toBe(true);
    expect(qs[4].unclear).toBe(true);
    expect(qs.filter((q) => q.unclear)).toHaveLength(2);
  });

  it('is a paper the server saves as a draft, keeping the "hard to read" marks', () => {
    const c = cleanSections(p.sections, { allowBlank: true });
    expect(c.error).toBeUndefined();
    expect(c.questions).toBe(12);
    expect(c.sections[0].questions[2].unclear).toBe(true);
    expect(c.sections[0].questions[0].unclear).toBeUndefined();
  });
});

describe('asking the model', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); });

  it('without an AI key: says how to switch it on', async () => {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.GEMINI_API_KEY;
    await expect(reader.readPaper({ files: [PNG] })).rejects.toMatchObject({ status: 503 });
  });

  it('refuses a file that is not a photo or PDF, and no pages at all', async () => {
    process.env.ANTHROPIC_API_KEY = 'k';
    await expect(reader.readPaper({ files: ['data:text/plain;base64,aGk='] })).rejects.toMatchObject({ status: 400 });
    await expect(reader.readPaper({ files: [] })).rejects.toMatchObject({ status: 400 });
  });

  it('Claude: every page as an image, the paper tool forced, the answer cleaned', async () => {
    process.env.ANTHROPIC_API_KEY = 'k'; delete process.env.GEMINI_API_KEY;
    let sent;
    vi.stubGlobal('fetch', async (url, init) => {
      sent = { url, body: JSON.parse(init.body), headers: init.headers };
      return reply({ content: [{ type: 'tool_use', name: 'question_paper', input: messy }] });
    });
    const out = await reader.readPaper({ files: [PNG, PNG], subject: 'Science', className: 'Class 5' });
    expect(sent.url).toMatch(/\/v1\/messages$/);
    expect(sent.headers['x-api-key']).toBe('k');
    expect(sent.body.tool_choice).toEqual({ type: 'tool', name: 'question_paper' });
    expect(sent.body.messages[0].content.filter((c) => c.type === 'image')).toHaveLength(2);
    expect(sent.body.messages[0].content.at(-1).text).toMatch(/Science, Class 5/);
    expect(out.provider).toMatch(/^Claude/);
    expect(out.sections).toHaveLength(3);
  });

  it('Gemini: the pages inline, the JSON answer read', async () => {
    delete process.env.ANTHROPIC_API_KEY; process.env.GEMINI_API_KEY = 'g';
    let sent;
    vi.stubGlobal('fetch', async (url, init) => {
      sent = { url, body: JSON.parse(init.body) };
      return reply({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(messy) + '\n```' }] } }] });
    });
    const out = await reader.readPaper({ files: [PNG] });
    expect(sent.url).toMatch(/generateContent\?key=g/);
    expect(sent.body.contents[0].parts[0].inline_data.mime_type).toBe('image/png');
    expect(out.provider).toMatch(/^Gemini/);
    expect(out.unclear).toEqual([3, 5]);
  });

  it('nothing readable: says to take clearer photos', async () => {
    process.env.ANTHROPIC_API_KEY = 'k';
    vi.stubGlobal('fetch', async () => reply({ content: [{ type: 'tool_use', input: { sections: [] } }] }));
    await expect(reader.readPaper({ files: [PNG] })).rejects.toMatchObject({ status: 422 });
  });

  it('a refused key and a busy service give messages a person can act on', async () => {
    process.env.ANTHROPIC_API_KEY = 'k';
    vi.stubGlobal('fetch', async () => reply({ error: { message: 'invalid x-api-key' } }, 401));
    await expect(reader.readPaper({ files: [PNG] })).rejects.toThrow(/Claude \(the server's key\): the key was refused/);
    vi.stubGlobal('fetch', async () => reply({ error: { message: 'rate limited' } }, 429));
    await expect(reader.readPaper({ files: [PNG] })).rejects.toThrow(/limit is used up/);
  });
});

describe('the board pattern', () => {
  const q = (type, text, marks = 1) => ({ type, text, marks });
  it('puts MCQs first, then true/false, fill, short and long, keeping their order', () => {
    const out = boardOrder([
      { title: 'Q1', note: 'Answer these', questions: [q('short', 's1', 2), q('mcq', 'm1'), q('long', 'l1', 5)] },
      { title: 'Q2', questions: [q('mcq', 'm2'), q('fill', 'f1'), q('short', 's2', 2)] },
    ]);
    expect(out.map((s) => s.title)).toEqual(['Section A — Multiple choice questions', 'Section B — Fill in the blanks', 'Section C — Short questions', 'Section D — Long questions']);
    expect(out[0].questions.map((x) => x.text)).toEqual(['m1', 'm2']);
    expect(out[2].questions.map((x) => x.text)).toEqual(['s1', 's2']);
    expect(out[0].note).toBe('Choose the correct answer.');
  });

  it('a part of one kind keeps its own note', () => {
    const out = boardOrder([{ title: 'Q1', note: 'Encircle', questions: [q('mcq', 'a'), q('mcq', 'b')] }]);
    expect(out[0].note).toBe('Encircle');
  });

  it('"attempt any" parts stay parts of their own (never joined with compulsory questions)', () => {
    const out = boardOrder([
      { title: 'Q2', attempt: 3, questions: [1, 2, 3, 4, 5].map((i) => q('short', `a${i}`, 2)) },
      { title: 'Q3', questions: [q('short', 'b1', 2), q('short', 'b2', 2)] },
      { title: 'Q4', attempt: 1, questions: [q('long', 'l1', 5), q('long', 'l2', 5)] },
    ]);
    expect(out.map((s) => [s.title, s.attempt, s.questions.length])).toEqual([
      ['Section A — Short questions', 3, 5], ['Section B — Short questions', null, 2], ['Section C — Long questions', 1, 2],
    ]);
    expect(out.reduce((a, s) => a + sectionMarks(s), 0)).toBe(6 + 4 + 5);
  });

  it('the marks stay the same as the teacher\'s paper', () => {
    const teacher = reader.cleanPaper(messy).sections;
    expect(boardOrder(teacher).reduce((a, s) => a + sectionMarks(s), 0)).toBe(teacher.reduce((a, s) => a + sectionMarks(s), 0));
  });
});
