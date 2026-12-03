/**
 * Reads a question paper a teacher wrote (by hand or typed) from photos, a
 * scan or a PDF of its pages, and returns it as a paper's parts and
 * questions, to open in the paper editor for checking.
 *
 *   readPaper({ files: [dataUrl], subject, className }) ->
 *     { title, instructions, durationMin, sections, unclear, notes, provider }
 *
 * Reading handwriting needs a model that reads images: the school's AI keys
 * (Settings → AI keys: Gemini, Groq, OpenRouter, Qwen, ChatGPT, Grok,
 * Claude…), then the server's own, through services/aiProvider.service.js;
 * the page checks are formReader.service.js's. PAPER_READER_MODEL overrides
 * the server key's model. Whatever comes back goes through
 * cleanPaper(): unknown kinds, options with their letters still on, marks
 * as words, answers as letters are put right; a question hard to read is
 * flagged `unclear`, and missing marks get the usual ones (`marksGuessed`).
 */
const { parseFiles } = require('./formReader.service');
const { askAI, status: aiStatus } = require('./aiProvider.service');

const TIMEOUT_MS = 170_000;
const TYPES = ['mcq', 'truefalse', 'fill', 'short', 'long'];
const USUAL_MARKS = { mcq: 1, truefalse: 1, fill: 1, short: 2, long: 5 };
const MAX_SECTIONS = 10;
const MAX_QUESTIONS = 200;

const INSTRUCTIONS = `You are reading a question paper that a teacher in Pakistan wrote by hand or typed, from photos or scans of its pages. It may be in English, Urdu or both, photographed at an angle, over several pages. Turn it into the paper's parts and questions.

Rules:
- Copy every question exactly as written, in the paper's order. Do not invent, correct, translate, answer or complete anything. Keep Urdu in Urdu script.
- A part is a heading such as "Section A", "Objective part", "Q.1 Choose the correct answer", "Q.2 Write short answers of any five". Its "note" is the instruction written under or beside it. "Attempt any 5" or "any five" means attempt = 5.
- Kinds: mcq (a question with options; give the options without their letters a/b/c/d), truefalse (to be answered true or false), fill (a blank to fill in: keep the blank as ______), short, long. Sub-parts (i), (ii)… of a question are separate questions of the same part.
- Marks: as written for each question ([2], (5), "2 marks"). When a part says "5 × 2 = 10", each of its questions is 2. Leave marks out when none are written.
- If the teacher marked the right option (a tick, a circle, underlined, "Ans:"), give answer: the option's number counting from 0 for mcq, true or false for truefalse, the text for the others. Otherwise leave answer out.
- A drawing or diagram in a question: write [diagram] where it is.
- In "unclear", list the numbers of the questions that were hard to read, counting straight through the paper from 1.
- Ignore the school's name and letterhead, boxes for the student's name and roll number, signatures and page numbers. Give the paper's title, time in minutes and total marks if written, and general instructions in "instructions".`;

const SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'The exam or paper title, if written' },
    instructions: { type: 'string', description: 'General instructions for the whole paper' },
    durationMin: { type: 'integer', description: 'Time allowed, in minutes' },
    totalMarks: { type: 'integer', description: 'Total marks, if written' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'The part heading, e.g. "Q.1 Choose the correct answer"' },
          note: { type: 'string', description: 'The instruction for this part' },
          attempt: { type: 'integer', description: '"Attempt any N": N' },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: TYPES },
                text: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                answer: { type: ['integer', 'boolean', 'string'] },
                marks: { type: 'integer' },
              },
              required: ['type', 'text'],
            },
          },
        },
        required: ['questions'],
      },
    },
    unclear: { type: 'array', items: { type: 'integer' }, description: 'Numbers of questions hard to read' },
    notes: { type: 'string', description: 'Anything the teacher should know, e.g. a page seems missing. Short.' },
  },
  required: ['sections'],
};

const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; return e; };
const txt = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const int = (v) => {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10);
  return Number.isInteger(n) ? n : null;
};

/* "(a) Lahore", "b) Karachi", "C. Quetta", "iv- Peshawar" -> the option alone. */
const stripLetter = (o) => txt(o, 500).replace(/^(?:\(\s*(?:[a-f]|i{1,3}|iv|vi?)\s*\)|(?:[a-f]|i{1,3}|iv|vi?)\s*\)|[a-f]\s*[.:-]\s)\s*/i, '').trim();

function cleanQuestion(raw) {
  const q = raw || {};
  const text = txt(q.text, 4000);
  if (!text) return null;
  let type = TYPES.includes(q.type) ? q.type : null;
  const options = (Array.isArray(q.options) ? q.options : []).map(stripLetter).filter(Boolean).slice(0, 6);
  if (!type) type = options.length >= 2 ? 'mcq' : /_{3,}/.test(text) ? 'fill' : /true\s*\/\s*false|\(t\s*\/\s*f\)/i.test(text) ? 'truefalse' : 'short';
  // An MCQ read with fewer than two options is kept as a short question, with what was read.
  if (type === 'mcq' && options.length < 2) type = 'short';
  const given = int(q.marks);
  const marksGuessed = !(given !== null && given >= 0 && given <= 100);
  const out = { type, text, marks: marksGuessed ? USUAL_MARKS[type] : given };
  if (marksGuessed) out.marksGuessed = true;
  if (type === 'mcq') {
    out.options = options;
    let a = null;
    if (Number.isInteger(q.answer)) a = q.answer;
    else if (typeof q.answer === 'string') {
      const s = q.answer.trim();
      const letter = /^\(?([a-fA-F])\)?$/.exec(s);
      if (letter) a = letter[1].toLowerCase().charCodeAt(0) - 97;
      else if (/^\d$/.test(s)) a = Number(s);
      else { const hit = options.findIndex((o) => o.toLowerCase() === stripLetter(s).toLowerCase()); a = hit >= 0 ? hit : null; }
    }
    out.answer = a !== null && a >= 0 && a < options.length ? a : null;
  } else if (type === 'truefalse') {
    const s = String(q.answer ?? '').trim().toLowerCase();
    out.answer = q.answer === true || ['true', 't', 'yes', 'صحیح', 'درست'].includes(s) ? true
      : q.answer === false || ['false', 'f', 'no', 'غلط'].includes(s) ? false : null;
    out.text = text.replace(/\s*\(?\s*(true\s*\/\s*false|t\s*\/\s*f)\s*\)?\s*\.?$/i, '').trim() || text;
  } else {
    out.answer = typeof q.answer === 'string' || typeof q.answer === 'number' ? txt(q.answer, 2000) : '';
  }
  return out;
}

/** What the model returned, as a paper the editor opens. */
function cleanPaper(raw = {}) {
  const sections = [];
  let count = 0;
  for (const sec of (Array.isArray(raw.sections) ? raw.sections : []).slice(0, MAX_SECTIONS)) {
    const questions = [];
    for (const q of (Array.isArray(sec?.questions) ? sec.questions : [])) {
      if (count >= MAX_QUESTIONS) break;
      const c = cleanQuestion(q);
      if (c) { questions.push(c); count += 1; }
    }
    if (!questions.length) continue;
    let attempt = int(sec.attempt);
    if (!(attempt >= 1 && attempt < questions.length)) attempt = null;
    sections.push({ title: txt(sec.title, 120) || `Section ${String.fromCharCode(65 + sections.length)}`, note: txt(sec.note, 500), attempt, questions });
  }
  // Questions hard to read, by their number through the paper.
  const unclear = new Set((Array.isArray(raw.unclear) ? raw.unclear : []).map(int).filter((n) => n >= 1));
  let n = 0;
  for (const sec of sections) for (const q of sec.questions) { n += 1; if (unclear.has(n)) q.unclear = true; }
  const duration = int(raw.durationMin);
  return {
    title: txt(raw.title, 200),
    instructions: txt(raw.instructions, 3000),
    durationMin: duration >= 1 && duration <= 600 ? duration : null,
    writtenTotal: int(raw.totalMarks) > 0 ? int(raw.totalMarks) : null,
    sections,
    unclear: [...unclear].filter((x) => x <= n).sort((a, b) => a - b),
    notes: txt(raw.notes, 400),
  };
}

const ask = (subject, className) => `Read this question paper${subject ? ` (${subject}${className ? `, ${className}` : ''})` : ''}.`;

async function readPaper({ files, subject = '', className = '', schoolId } = {}) {
  const pages = parseFiles(files);
  if (!pages.length) throw fail('Choose photos or a scan of the paper the teacher wrote.');
  let out;
  try {
    out = await askAI(schoolId, {
      system: INSTRUCTIONS, prompt: `${ask(subject, className)} Fill in the question_paper tool.`, schema: SCHEMA, toolName: 'question_paper',
      pages, maxTokens: 16000, temperature: 0, timeoutMs: TIMEOUT_MS, purposeEnv: 'PAPER_READER_MODEL',
    });
  } catch (e) {
    if (e.status === 503 && /not switched on/.test(e.message)) {
      throw fail('Reading written papers is not switched on yet: add a free AI key (Gemini, Groq or OpenRouter) in Settings → AI keys.', 503);
    }
    throw e;
  }
  const paper = cleanPaper(out.data || {});
  if (!paper.sections.length) throw fail('No questions could be read from these pages. Take the photos straight, close and in good light.', 422);
  return { ...paper, provider: out.provider };
}

const provider = async (schoolId) => ((await aiStatus(schoolId)).vision ? 'ai' : null);

module.exports = { readPaper, cleanPaper, cleanQuestion, provider, SCHEMA };
