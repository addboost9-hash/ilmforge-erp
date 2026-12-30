/**
 * Voice control: what was said → a command, and a spoken name → the page or
 * on-screen item it means.
 *
 * No browser code here, so it runs under `node --test frontend/tests/voice`.
 *
 * Matching is forgiving on purpose. Speech recognition mishears ("dash
 * board", "attendence"), people say part of a name ("register" for "Fee
 * Register"), and in Urdu the recognizer writes English words in Urdu script
 * ("سٹوڈنٹس"). Every name is scored three ways and the best counts:
 *   - word by word (which words were said, which words the name has),
 *   - spelling of the whole phrase (spaces ignored),
 *   - how it sounds: consonants only, so Urdu script can match English.
 */
import {
  NUMBER_WORDS, GO_BEFORE, GO_AFTER, CLICK_BEFORE, CLICK_AFTER, ACT_AFTER, POLITE_BEFORE, POLITE_AFTER,
  FILLER_PHRASES, FILLER_WORDS, PUNCTUATION,
} from './vocabulary.js';

const ARABIC = /[؀-ۿ]/;
const URDU_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
/* Arabic letters Urdu writes differently: one spelling for matching. */
const URDU_FORMS = { 'ي': 'ی', 'ى': 'ی', 'ك': 'ک', 'ه': 'ہ', 'ة': 'ہ', 'ە': 'ہ' };

/** Lower case, no accents or Urdu vowel marks, no punctuation, one space. */
export function normalize(input) {
  return String(input ?? '')
    .replace(/[​-‍﻿]/g, '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ًͯ-ٰٟۖ-ۭ]/g, '')
    .replace(/[يىكهةە]/g, (c) => URDU_FORMS[c])
    .replace(/[۰-۹]/g, (d) => String(URDU_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/* Words whose final s is part of the word. */
const KEEP_S = new Set([
  'sms', 'bus', 'gas', 'yes', 'this', 'his', 'is', 'was', 'has', 'status', 'analysis', 'alumni', 'canvas',
  'news', 'series', 'basis', 'plus', 'campus', 'syllabus', 'bonus', 'focus', 'previous', 'various', 'sops',
]);

/** "fees" → "fee", "classes" → "class", "salaries" → "salary". */
export function stem(word) {
  if (word.length <= 3 || ARABIC.test(word) || /^\d+$/.test(word) || KEEP_S.has(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:ss|sh|ch|x)es$/.test(word) || word.endsWith('uses')) return word.slice(0, -2);
  if (word.endsWith('ss') || word.endsWith('us')) return word;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

/** Edit distance (insert, delete, change one letter). */
export function distance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 1 for the same text, 0 for nothing in common. */
export const likeness = (a, b) => {
  const longest = Math.max(a.length, b.length);
  return longest ? 1 - distance(a, b) / longest : 1;
};

/* Urdu letters as the sounds an English spelling would use. */
const TRANSLIT = {
  'ا': 'a', 'آ': 'a', 'ب': 'b', 'پ': 'p', 'ت': 't', 'ٹ': 't', 'ث': 's', 'ج': 'j', 'چ': 'C', 'ح': 'h',
  'خ': 'k', 'د': 'd', 'ڈ': 'd', 'ذ': 'z', 'ر': 'r', 'ڑ': 'r', 'ز': 'z', 'ژ': 'z', 'س': 's', 'ش': 'S',
  'ص': 's', 'ض': 'z', 'ط': 't', 'ظ': 'z', 'ع': '', 'غ': 'g', 'ف': 'f', 'ق': 'k', 'ک': 'k', 'گ': 'g',
  'ل': 'l', 'م': 'm', 'ن': 'n', 'ں': 'n', 'و': 'o', 'ہ': 'h', 'ھ': 'h', 'ء': '', 'ی': 'i', 'ے': 'e',
};

/** How a word sounds, as its consonants: "dashboard" and "ڈیش بورڈ" both → "dSbrd". */
export function sound(word) {
  let s;
  if (ARABIC.test(word)) {
    s = [...word].map((c) => TRANSLIT[c] ?? (/[a-z0-9]/.test(c) ? c : '')).join('');
  } else {
    s = word
      .replace(/sh/g, 'S').replace(/ch/g, 'C').replace(/ph/g, 'f').replace(/ck/g, 'k')
      .replace(/([tkgd])h/g, '$1').replace(/q/g, 'k').replace(/x/g, 'ks')
      .replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
  }
  s = s.replace(/[aeiouywvh]/g, '').replace(/(.)\1+/g, '$1');
  if (s.length > 3 && /[sz]$/.test(s)) s = s.slice(0, -1); // plural
  return s;
}

const STOP = new Set(FILLER_WORDS.map(normalize));
/* Number words as digits, so "class paanch" finds "Class 5". Words that are
   also everyday English or Urdu ("to", "for", "do") stay words. */
const NOT_NUMBERS = new Set(['to', 'too', 'for', 'won', 'ate', 'do', 'sat', 'che', 'chay', 'zero']);
const DIGITS = new Map(Object.entries(NUMBER_WORDS)
  .filter(([w]) => !NOT_NUMBERS.has(w))
  .map(([w, n]) => [normalize(w), String(n)]));
const FILLER_RX = new RegExp(
  `(?:^|\\s)(?:${FILLER_PHRASES.map(normalize).sort((a, b) => b.length - a.length).join('|')})(?=\\s|$)`,
  'gu',
);

/** A name or a spoken phrase, ready to compare. Prepare names once. */
export function prepare(text) {
  const norm = normalize(text).replace(FILLER_RX, ' ').replace(/\s+/g, ' ').trim();
  const words = norm.split(' ').filter(Boolean);
  const kept = words.filter((w) => !STOP.has(w));
  // A name made only of small words ("OK") keeps them.
  const toks = (kept.length ? kept : words).map((w) => DIGITS.get(w) ?? stem(w));
  const joined = toks.join('');
  return { norm, toks, joined, sound: sound(joined), urdu: ARABIC.test(joined) };
}

export function wordLikeness(a, b) {
  if (a === b) return 1;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 4 && long.startsWith(short)) return 0.7 + 0.2 * (short.length / long.length);
  if (short.length >= 4) {
    const r = likeness(a, b);
    if (r >= 0.75) return r * 0.95;
  }
  // Sound only bridges Urdu script and English: between two English words it
  // makes "print" and "parent" the same.
  if (ARABIC.test(a) !== ARABIC.test(b)) {
    const sa = sound(a);
    if (sa.length >= 3 && sa === sound(b)) return 0.8;
  }
  return 0;
}

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/* The same word, or a long word misheard by a letter or two. */
const sameWord = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && likeness(a, b) >= 0.85);

/* What was said appears, word for word and in order, inside a longer name:
   1 when every word is exact, 0.9 when one was misheard, else 0. */
function inside(q, p) {
  let found = 0;
  for (let i = 0; i + q.length <= p.length && found < 1; i += 1) {
    let j = 0;
    let exact = true;
    while (j < q.length && sameWord(q[j], p[i + j])) { if (q[j] !== p[i + j]) exact = false; j += 1; }
    if (j === q.length) found = Math.max(found, exact ? 1 : 0.9);
  }
  return found;
}

const digitsOf = (x) => x.toks.filter((t) => /^\d+$/.test(t));

/** 0..1: how well the spoken phrase `q` names `p` (both from prepare). */
export function similarity(q, p) {
  if (!q.toks.length || !p.toks.length) return 0;
  // Exactly as written beats the same word in another form ("Admissions" / "Admission").
  if (q.joined === p.joined) return q.norm === p.norm ? 1 : 0.985;
  const best = (from, to) => from.map((a) => Math.max(...to.map((b) => wordLikeness(a, b))));
  const precision = mean(best(q.toks, p.toks)); // how much of what was said the name explains
  const recall = mean(best(p.toks, q.toks)); // how much of the name was said
  let score = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  // "Class 5" is not "Class 6", however alike the letters.
  const qd = digitsOf(q);
  const pd = digitsOf(p);
  if (qd.length && pd.length && !qd.every((d) => pd.includes(d))) return score;
  // Part of a longer name, said as written: "net this month" on a card
  // reading "Net this month Rs 0", "Ali Khan" in a row of the student list.
  if (p.toks.length > q.toks.length && q.toks.some((t) => t.length >= 3)) {
    const within = inside(q.toks, p.toks);
    if (within) score = Math.max(score, within * Math.min(0.94, 0.72 + 0.22 * (q.toks.length / p.toks.length)));
  }
  const spelled = likeness(q.joined, p.joined);
  if (spelled >= 0.8) score = Math.max(score, spelled * 0.96);
  if (q.urdu !== p.urdu && q.sound.length >= 3 && p.sound.length >= 3) {
    const heard = likeness(q.sound, p.sound);
    if (heard >= 0.8) score = Math.max(score, heard * 0.86);
  }
  return score;
}

/**
 * Candidates are `{ key, phrases: [prepare(...)], weight? }`; the key says
 * what acting on it does, so two names for one page count once.
 * Returns `[{ item, score }]`, best first.
 */
export function rank(query, candidates) {
  const q = typeof query === 'string' ? prepare(query) : query;
  const out = [];
  if (!q.toks.length) return out;
  for (const item of candidates) {
    let s = 0;
    for (const p of item.phrases) {
      const v = similarity(q, p);
      if (v > s) s = v;
      if (s === 1) break;
    }
    if (s > 0) out.push({ item, score: s * (item.weight ?? 1) });
  }
  return out.sort((a, b) => b.score - a.score);
}

export const ACCEPT = 0.62;
export const FLOOR = 0.45;

/**
 * What to do with ranked results:
 *   run     – one clear winner,
 *   pick    – the same label on several things ("Edit" on every row): ask which,
 *   suggest – a few close guesses: "did you mean…",
 *   none    – nothing near.
 */
export function decide(results, { accept = ACCEPT, floor = FLOOR, margin = 0.05 } = {}) {
  const seen = new Set();
  const list = [];
  for (const r of results) {
    if (seen.has(r.item.key)) continue;
    seen.add(r.item.key);
    list.push(r);
  }
  const [best, second] = list;
  if (!best || best.score < floor) return { action: 'none', items: list.slice(0, 3) };
  if (best.score >= accept) {
    const twins = best.item.twin
      ? list.filter((r) => r.item.twin === best.item.twin && r.score >= best.score - 0.001)
      : [];
    if (twins.length > 1) return { action: 'pick', items: twins.slice(0, 40) };
    if (!second || best.score >= 0.9 || best.score - second.score >= margin) return { action: 'run', best };
  }
  return { action: 'suggest', items: list.filter((r) => r.score >= floor).slice(0, 3) };
}

/* ── Commands ─────────────────────────────────────────────────────────── */

/* Whole commands, said on their own. */
const SYSTEM = [
  [{ type: 'stop' }, ['stop', 'stop listening', 'stop voice', 'cancel listening', 'mic off', 'turn off mic',
    'turn off the mic', 'bas', 'bas karo', 'bus karo', 'ruk jao', 'ruko', 'mic band karo', 'thats all',
    'that is all', 'رکو', 'بس', 'بس کرو', 'مائیک بند کرو']],
  [{ type: 'help' }, ['help', 'voice help', 'commands', 'voice commands', 'show commands', 'what can i say',
    'what can you do', 'madad', 'help me', 'kya bol sakta hoon', 'kya bolun', 'مدد', 'ہیلپ']],
  [{ type: 'settings' }, ['voice settings', 'mic settings', 'speech settings', 'microphone settings']],
  [{ type: 'back' }, ['back', 'go back', 'previous page', 'wapas', 'wapis', 'wapas jao', 'wapis jao', 'peeche',
    'peeche jao', 'pichhe jao', 'واپس', 'واپس جاؤ', 'پیچھے', 'پیچھے جاؤ']],
  [{ type: 'forward' }, ['forward', 'go forward', 'aage jao', 'آگے جاؤ']],
  [{ type: 'scroll', to: 'down' }, ['scroll', 'scroll down', 'down', 'go down', 'move down', 'neeche', 'niche',
    'nichay', 'neechay', 'neeche karo', 'neeche jao', 'neeche scroll karo', 'scroll neeche', 'scroll down karo',
    'نیچے', 'نیچے کرو', 'نیچے جاؤ', 'نیچے سکرول کرو']],
  [{ type: 'scroll', to: 'up' }, ['scroll up', 'up', 'go up', 'move up', 'upar', 'oopar', 'uper', 'upar karo',
    'upar jao', 'upar scroll karo', 'scroll upar', 'scroll up karo', 'اوپر', 'اوپر کرو', 'اوپر جاؤ']],
  [{ type: 'scroll', to: 'top' }, ['top', 'go to top', 'go to the top', 'scroll to top', 'scroll to the top',
    'back to top', 'sab se upar', 'upar tak', 'سب سے اوپر']],
  [{ type: 'scroll', to: 'bottom' }, ['bottom', 'end', 'go to bottom', 'go to the bottom', 'scroll to bottom',
    'scroll to the bottom', 'sab se neeche', 'neeche tak', 'سب سے نیچے']],
  [{ type: 'scroll', to: 'pageDown' }, ['page down', 'next screen']],
  [{ type: 'scroll', to: 'pageUp' }, ['page up', 'previous screen']],
  [{ type: 'refresh' }, ['refresh', 'refresh data', 'reload data', 'update data', 'refresh karo',
    'data refresh karo', 'ریفریش', 'ریفریش کرو']],
  [{ type: 'reload' }, ['reload', 'reload page', 'reload the page', 'refresh page', 'refresh the page',
    'page reload karo']],
  [{ type: 'numbers', show: true }, ['show numbers', 'numbers', 'number', 'show labels', 'labels',
    'numbers dikhao', 'number dikhao', 'نمبر دکھاؤ', 'نمبر']],
  [{ type: 'numbers', show: false }, ['hide numbers', 'remove numbers', 'clear numbers', 'hide labels',
    'numbers hatao', 'number hatao', 'نمبر ہٹاؤ']],
  [{ type: 'dictate', on: true }, ['dictation', 'dictate', 'start dictation', 'start dictating', 'typing mode',
    'likhna shuru', 'likhna shuru karo', 'bol kar likho', 'لکھنا شروع کرو']],
  [{ type: 'dictate', on: false }, ['stop dictation', 'stop dictating', 'end dictation', 'stop typing',
    'likhna band', 'likhna band karo', 'لکھنا بند کرو']],
  [{ type: 'close' }, ['close', 'close it', 'close this', 'close dialog', 'close popup', 'close window',
    'close menu', 'escape', 'esc', 'hatao', 'band karo', 'بند کرو']],
  [{ type: 'where' }, ['where am i', 'which page', 'which page is this', 'what page is this', 'what page',
    'kahan hoon', 'kahan hun', 'main kahan hoon', 'ye kaun sa page hai', 'yeh konsa page hai', 'میں کہاں ہوں']],
  [{ type: 'uiLang', lang: 'ur' }, ['language urdu', 'change language to urdu', 'switch to urdu', 'urdu mein',
    'urdu language', 'زبان اردو']],
  [{ type: 'uiLang', lang: 'en' }, ['language english', 'change language to english', 'switch to english',
    'english mein', 'english language', 'زبان انگریزی']],
  [{ type: 'handsFree', on: true }, ['hands free', 'handsfree', 'hands free on', 'hands free mode',
    'keep listening', 'continuous mode', 'start hands free']],
  [{ type: 'handsFree', on: false }, ['hands free off', 'stop hands free', 'turn off hands free']],
  [{ type: 'yes' }, ['yes', 'yeah', 'yep', 'yup', 'confirm', 'confirmed', 'do it', 'go ahead', 'ok', 'okay',
    'haan', 'han', 'haa', 'ji haan', 'jee haan', 'ji', 'theek hai', 'thik hai', 'ہاں', 'جی ہاں', 'جی', 'ٹھیک ہے']],
  [{ type: 'no' }, ['no', 'nope', 'cancel', 'dont', 'do not', 'nahi', 'nahin', 'nai', 'mat karo', 'rehne do',
    'نہیں', 'رہنے دو']],
  [{ type: 'clear' }, ['clear', 'clear field', 'clear the field', 'clear text', 'clear box', 'clear search',
    'saaf karo', 'mita do', 'mitao', 'صاف کرو']],
  [{ type: 'field', step: 1 }, ['next field', 'next box', 'agla field', 'agli field', 'agla box']],
  [{ type: 'field', step: -1 }, ['previous field', 'pichla field', 'pichli field']],
  [{ type: 'search', query: '' }, ['search', 'find', 'search karo', 'talash', 'تلاش', 'تلاش کرو']],
];
const SYSTEM_MAP = new Map();
for (const [intent, phrases] of SYSTEM) for (const p of phrases) SYSTEM_MAP.set(normalize(p), intent);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/* Each verb as written and as normalised (Urdu hamza letters differ). */
const anyOf = (list) => [...new Set(list.flatMap((w) => [w, normalize(w)]))]
  .sort((a, b) => b.length - a.length).map(escape).join('|');
const before = (verbs) => `^(?:${anyOf(verbs)})\\s+(.+)$`;
const after = (verbs) => `^(.+?)\\s+(?:${anyOf(verbs)})$`;
const both = (src) => new RegExp(src, 'iu');

/* Commands that carry words: what to search, type, click or open. */
const SEARCH_BEFORE = ['search for', 'search', 'find', 'look for', 'look up', 'talash karo', 'talash', 'dhoondo',
  'dhundo', 'dhundho', 'تلاش کرو', 'ڈھونڈو'];
const SEARCH_AFTER = ['search karo', 'search kro', 'search karen', 'search', 'talash karo', 'ko talash karo',
  'ko dhoondo', 'dhoondo', 'dhundo', 'تلاش کرو', 'کو تلاش کرو', 'ڈھونڈو'];
/* A verb at the start is the strongest sign of what was meant ("click
   advanced search" is a click), so those come first, then verbs at the end. */
const FILL_IN = anyOf(['mein', 'me', 'main', 'میں']);
const FILL_VERB = anyOf(['likho', 'likhen', 'daalo', 'dalo', 'bharo', 'type karo', 'لکھو', 'ڈالو']);
const PAYLOAD = [
  [both('^(?:fill|set|enter|put|write)\\s+(.+?)\\s+(?:as|to|with|equals|equal to|is)\\s+(.+)$'),
    (m) => ({ type: 'fill', field: m[1], value: m[2] })],
  [both(before(SEARCH_BEFORE)), (m) => ({ type: 'search', query: m[1] })],
  [both(before(['type', 'write', 'likho', 'enter text', 'لکھو'])), (m) => ({ type: 'type', value: m[1] })],
  [both(before(['select', 'choose', 'chuno', 'pick', 'منتخب کرو'])), (m) => ({ type: 'select', target: m[1] })],
  [both(before(CLICK_BEFORE)), (m) => ({ type: 'click', target: m[1] })],
  [both(before(GO_BEFORE)), (m) => ({ type: 'go', target: m[1] })],
  [both(`^(.+?)\\s+(?:${FILL_IN})\\s+(.+?)\\s+(?:${FILL_VERB})$`),
    (m) => ({ type: 'fill', field: m[1], value: m[2] })],
  [both(after(SEARCH_AFTER)), (m) => ({ type: 'search', query: m[1] })],
  [both(after(['likho', 'type karo', 'لکھو'])), (m) => ({ type: 'type', value: m[1] })],
  [both(after(['select karo', 'select kro', 'select karen', 'chuno', 'منتخب کرو'])), (m) => ({ type: 'select', target: m[1] })],
  [both(after(CLICK_AFTER)), (m) => ({ type: 'click', target: m[1] })],
  [both(after(GO_AFTER)), (m) => ({ type: 'go', target: m[1] })],
  [both(after(ACT_AFTER)), (m) => ({ type: 'auto', target: m[1] })],
];

/* "please …", "zara … karo", "acha …", "… ji": nothing to act on. */
const POLITE_HEAD = new RegExp(`^(?:${anyOf(POLITE_BEFORE)})\\s+(?=\\S)`, 'iu');
const POLITE_TAIL = new RegExp(`(?<=\\S)\\s+(?:${anyOf(POLITE_AFTER)})$`, 'iu');
export function unpolite(text) {
  let t = String(text ?? '').trim();
  for (let prev = ''; prev !== t;) {
    prev = t;
    t = t.replace(POLITE_HEAD, '').replace(POLITE_TAIL, '').trim();
  }
  return t;
}

const NUMBERS = new Map(Object.entries(NUMBER_WORDS).map(([w, n]) => [normalize(w), n]));

/** "5", "five", "number 5", "twenty one", "paanch", "پانچ", "second" → a number. */
export function parseNumber(text) {
  const n = normalize(text).replace(/^(?:number|no|nambar|item|click|press|select|نمبر)\s+/, '');
  if (/^\d{1,3}$/.test(n)) return Number(n) || null;
  const words = n.split(' ').filter(Boolean);
  if (!words.length || words.length > 3) return null;
  let total = 0;
  for (const w of words) {
    const v = NUMBERS.get(w);
    if (v === undefined) return null;
    total += v;
  }
  return total || null;
}

const WAKE = /^(?:(?:hey|hi|ok|okay|hello)\s+)?(?:daffodils?|dafodils?|daffodil\s?erp|ilm\s?forge|ilmforge|film\s?forge|elm\s?forge|ill\s?forge|ilam\s?forge|علم\s?فورج|computer|کمپیوٹر)(?:\s+|$)/iu;

/** "IlmForge, open students" → { woke: true, rest: "open students" }. */
export function stripWake(text) {
  const t = String(text ?? '').replace(/[,،]/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(WAKE);
  return m ? { woke: true, rest: t.slice(m[0].length).trim() } : { woke: false, rest: t };
}

/**
 * What was said → what to do. `ctx.expectNumber` when numbers are on screen.
 * Every result carries `text`, the words as said.
 */
export function parseCommand(raw, ctx = {}) {
  const text = String(raw ?? '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[,،]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?۔؟]+$/u, '')
    .trim();
  let n = normalize(text);
  if (!n) return { type: 'none', text };
  const sysNow = SYSTEM_MAP.get(n);
  if (sysNow && !(ctx.expectNumber && parseNumber(n) != null)) return { ...sysNow, text };
  // "please scroll down", "acha save karo", "students kholo ji"
  const said = unpolite(text) || text;
  if (said !== text) n = normalize(said);
  if (ctx.expectNumber) {
    const num = parseNumber(n);
    if (num != null) return { type: 'pick', n: num, text };
  }
  const sys = SYSTEM_MAP.get(n);
  if (sys) return { ...sys, text };
  for (const [rx, make] of PAYLOAD) {
    const m = said.match(rx) || n.match(rx);
    if (!m) continue;
    const intent = make(m);
    for (const k of ['query', 'target', 'field', 'value']) if (k in intent) intent[k] = intent[k].trim();
    if (intent.target !== undefined && !prepare(intent.target).toks.length) continue;
    return { ...intent, text };
  }
  return { type: 'auto', target: said, text };
}

/** Dictated words → text: "comma" → ",", "new line" → line break. */
export function punctuate(text) {
  let s = String(text ?? '');
  for (const [rx, to] of PUNCTUATION) s = s.replace(rx, to);
  return s.replace(/[ \t]+([.,?!:])/g, '$1').trim();
}
