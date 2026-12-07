/**
 * Reads a filled paper admission form (a phone photo, a scan or a PDF, or the
 * details pasted as text) and returns the admission wizard's fields, so the
 * office checks and corrects instead of typing everything again.
 *
 *   readAdmissionForm({ files: [dataUrl], text }) -> { fields, unclear, provider }
 *
 * Handwriting needs a model that can read images: the school's AI keys
 * (Settings → AI keys), then the server's own (ANTHROPIC_API_KEY,
 * GEMINI_API_KEY), through services/aiProvider.service.js.
 * FORM_READER_MODEL overrides the server key's model.
 * Whatever comes back is cleaned by cleanFields(): unknown keys are dropped,
 * dates, CNICs, phones and blood groups are put in the forms the rest of the
 * app stores, and anything that does not fit is left for a person to fill in.
 */

const { askAI, status: aiStatus } = require('./aiProvider.service');

/* The fields of the admission form, as the printed form labels them. */
const FIELDS = {
  name: "Student's full name in English (Full Name (English))",
  firstNameUrdu: "Student's name written in Urdu script, if given",
  gender: 'Gender: Male or Female',
  dob: 'Date of birth',
  admissionDate: 'Admission date, if filled in',
  className: 'Class applied for (e.g. Nursery, KG, Prep, 1, 5, 9th)',
  sectionName: 'Section, if written (e.g. A, B)',
  religion: 'Religion',
  nationality: 'Nationality',
  caste: 'Caste',
  bFormNo: "Student's B-Form number (13 digits)",
  familyNo: 'Family number',
  address: 'Permanent address',
  city: 'City',
  province: 'Province',
  postalAddress: 'Postal address',
  fatherName: "Father's full name",
  fatherNameUrdu: "Father's name in Urdu script",
  fatherCnic: "Father's CNIC (13 digits)",
  fatherOccupation: "Father's occupation",
  fatherQualification: "Father's qualification",
  emergencyPhone: 'Parent mobile / WhatsApp number',
  motherName: "Mother's full name",
  motherCnic: "Mother's CNIC (13 digits)",
  motherOccupation: "Mother's occupation",
  motherQualification: "Mother's qualification",
  motherPhone: "Mother's mobile number",
  email: 'Email address',
  prevSchoolName: 'Previous school name',
  prevAdmissionNo: 'Admission number at the previous school',
  prevSchoolAddress: 'Previous school address',
  prevSchoolPhone: 'Previous school contact number',
  prevSchoolFocalPerson: 'Focal / contact person at the previous school',
  prevGrade: 'Previous grade / last class passed',
  prevTestGrade: 'Grade or result in the last test',
  admissionTestMarks: 'Admission test marks (a number), if the office filled it in',
  bloodGroup: 'Blood group',
  foodDietaryReq: 'Food / dietary needs',
  allergies: 'Allergies / major illness',
  childCondition: 'Condition of the child (medical notes)',
};
const KEYS = Object.keys(FIELDS);

const INSTRUCTIONS = `You are reading a filled admission form of a school in Pakistan. It may be handwritten or typed, in English or Urdu, photographed at an angle, and may span several pages. The printed form has these sections: Student Information, Guardian Information, Previous School, Medical Information, Transport, Siblings.

Copy what is written into the fields. Rules:
- Copy values exactly as written; do not invent, guess or complete anything. Leave a field out when it is blank, crossed out or not on the form.
- If a value is hard to read, give your best reading AND list the field name in "unclear".
- Dates in Pakistan are written day first (14/03/2017 is 14 March 2017). Give dates as YYYY-MM-DD.
- CNIC and B-Form numbers: 13 digits, give them as 12345-1234567-1.
- Phone numbers: digits as written (e.g. 03001234567).
- Gender: Male or Female.
- Names in Urdu script go only in the "...Urdu" fields; English names in the others.
- Ignore the school's own letterhead, printed labels and signatures.
- If a photo of the child is pasted on the form, give where it is in "photoBox": the page it is on (1 is the first) and its box as parts of that page's picture from the top-left corner (x, y, w, h, each 0 to 1). Leave photoBox out when no photo is pasted.`;

/* JSON schema shared by both providers. */
const SCHEMA = {
  type: 'object',
  properties: {
    ...Object.fromEntries(KEYS.map((k) => [k, { type: 'string', description: FIELDS[k] }])),
    unclear: { type: 'array', items: { type: 'string' }, description: 'Names of the fields above that were hard to read' },
    notes: { type: 'string', description: 'Anything the office should know, e.g. a page seems missing. Short.' },
    photoBox: {
      type: 'object',
      description: "Only if a photo of the child is pasted on the form: where it is.",
      properties: {
        page: { type: 'number', description: 'The page it is on, 1 for the first' },
        x: { type: 'number', description: "Its left edge, as a part of the page picture's width (0 to 1)" },
        y: { type: 'number', description: "Its top edge, as a part of the page picture's height (0 to 1)" },
        w: { type: 'number', description: "Its width, as a part of the page picture's width" },
        h: { type: 'number', description: "Its height, as a part of the page picture's height" },
      },
    },
  },
};

const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; return e; };

/* ── Uploads ─────────────────────────────────────────────────────── */
const MEDIA = { 'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'image/gif': 'image', 'application/pdf': 'pdf' };
const MAX_FILES = 6;
const MAX_TOTAL_BYTES = 9 * 1024 * 1024;

function parseFiles(files) {
  const list = Array.isArray(files) ? files : [];
  if (list.length > MAX_FILES) throw fail(`Send at most ${MAX_FILES} pages at a time.`);
  let total = 0;
  return list.map((f, i) => {
    const raw = typeof f === 'string' ? f : f?.data;
    const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(raw || ''));
    if (!m || !MEDIA[m[1].toLowerCase()]) throw fail(`Page ${i + 1} is not a photo (JPG, PNG, WebP) or a PDF.`);
    const data = m[2].replace(/\s/g, '');
    total += Math.floor(data.length * 0.75);
    if (total > MAX_TOTAL_BYTES) throw fail('The pages are too large together (9 MB at most). Take the photos a little further away or send fewer pages.');
    return { mime: m[1].toLowerCase(), kind: MEDIA[m[1].toLowerCase()], data };
  });
}

/* ── Cleaning what the model returns ─────────────────────────────── */
const text = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function dateValue(v) {
  const s = text(v, 30);
  let y, m, d, x;
  if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2,4})$/.exec(s))) {
    [d, m, y] = [+x[1], +x[2], +x[3]];
    if (y < 100) y += y > 50 ? 1900 : 2000;
  } else return '';
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function cnicValue(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : '';
}

function phoneValue(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('92')) return `0${d.slice(2)}`;
  if (d.length === 11 && d.startsWith('0')) return d;
  if (d.length === 10 && d.startsWith('3')) return `0${d}`;
  return '';
}

function bloodValue(v) {
  const s = text(v, 20).toUpperCase().replace(/\s+/g, '')
    .replace(/POSITIVE|POS|\+VE$/, '+').replace(/NEGATIVE|NEG|-VE$/, '-');
  return /^(A|B|AB|O)[+-]$/.test(s) ? s : '';
}

function genderValue(v) {
  const s = text(v, 20).toLowerCase();
  if (/^(m|male|boy|son|larka|لڑکا)$/.test(s)) return 'Male';
  if (/^(f|female|girl|daughter|larki|لڑکی)$/.test(s)) return 'Female';
  return '';
}

/**
 * Keep known fields only, in the forms the app stores. A value that is
 * present but cannot be put right (a 12-digit CNIC, a date that does not
 * exist) is dropped and its field added to `unclear`, so the office sees
 * which boxes to fill in by hand.
 */
function cleanFields(raw = {}) {
  const fields = {};
  const unclear = new Set((Array.isArray(raw.unclear) ? raw.unclear : []).filter((k) => KEYS.includes(k)));
  const put = (k, val, given) => { if (val) fields[k] = val; else if (given) unclear.add(k); };

  for (const k of KEYS) {
    const given = text(raw[k], 300);
    if (!given || /^(n\/?a|nil|none|-+|—)$/i.test(given)) continue;
    switch (k) {
      case 'dob': case 'admissionDate': put(k, dateValue(given), given); break;
      case 'bFormNo': case 'fatherCnic': case 'motherCnic': put(k, cnicValue(given), given); break;
      case 'emergencyPhone': case 'motherPhone': put(k, phoneValue(given), given); break;
      case 'bloodGroup': put(k, bloodValue(given), given); break;
      case 'gender': put(k, genderValue(given), given); break;
      case 'email': put(k, /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(given) ? given.toLowerCase() : '', given); break;
      case 'admissionTestMarks': put(k, /^\d{1,4}(\.\d+)?$/.test(given) ? given : '', given); break;
      case 'address': case 'postalAddress': case 'prevSchoolAddress':
      case 'foodDietaryReq': case 'allergies': case 'childCondition':
        fields[k] = given.slice(0, 300); break;
      default: fields[k] = given.slice(0, 120);
    }
  }
  // A future date of birth or admission is a misreading.
  const today = new Date().toISOString().slice(0, 10);
  for (const k of ['dob', 'admissionDate']) if (fields[k] && fields[k] > today) { delete fields[k]; unclear.add(k); }

  return { fields, unclear: [...unclear], notes: text(raw.notes, 300) };
}

/**
 * Where the AI saw the child's photo: { page (1 = first), x, y, w, h } as
 * parts of the page (0 to 1), or null. Boxes given in per cent or in
 * thousandths (as some readers answer) are read as such; a box off the page,
 * or not the size of a photo, is dropped. The app finds the photo itself and
 * uses this only to choose, so a rough box is enough.
 */
function cleanPhotoBox(raw, pageCount = 1) {
  if (!raw || typeof raw !== 'object') return null;
  const v = ['x', 'y', 'w', 'h'].map((k) => Number(raw[k]));
  if (v.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const far = Math.max(v[0] + v[2], v[1] + v[3]);
  const unit = far > 101 ? 1000 : far > 1.5 ? 100 : 1;
  const [x, y, w, h] = v.map((n) => n / unit);
  const page = Number.isFinite(Number(raw.page)) ? Math.round(Number(raw.page)) : 1;
  if (page < 1 || page > Math.max(1, pageCount)) return null;
  if (w < 0.03 || h < 0.03 || w > 0.6 || h > 0.6 || x + w > 1.02 || y + h > 1.02) return null;
  const r4 = (n) => Math.round(n * 10000) / 10000;
  return { page, x: r4(x), y: r4(y), w: r4(Math.min(w, 1 - x)), h: r4(Math.min(h, 1 - y)) };
}

/* ── Asking the school's AI (services/aiProvider.service.js) ──────── */
async function readAdmissionForm({ files, text: pastedText, schoolId } = {}) {
  const pages = parseFiles(files);
  const pasted = text(pastedText, 6000);
  if (!pages.length && !pasted) throw fail('Choose a photo or scan of the filled form, or paste its details.');
  const prompt = `${pasted ? `The details as sent by the parent:\n"""\n${pasted}\n"""\n\n` : ''}Fill in the admission_form tool with what this form says.`;
  try {
    const out = await askAI(schoolId, { system: INSTRUCTIONS, prompt, schema: SCHEMA, toolName: 'admission_form', pages, maxTokens: 4096, temperature: 0, purposeEnv: 'FORM_READER_MODEL' });
    return { ...cleanFields(out.data || {}), photoBox: pages.length ? cleanPhotoBox(out.data?.photoBox, pages.length) : null, provider: out.provider };
  } catch (e) {
    if (e.status === 503 && /not switched on/.test(e.message)) {
      throw fail('Reading paper forms is not switched on for this school yet: add a free AI key (Gemini, Groq or OpenRouter) in Settings → AI keys.', 503);
    }
    throw e;
  }
}

const provider = async (schoolId) => ((await aiStatus(schoolId)).vision ? 'ai' : null);

module.exports = { readAdmissionForm, cleanFields, cleanPhotoBox, parseFiles, FIELDS, provider };
