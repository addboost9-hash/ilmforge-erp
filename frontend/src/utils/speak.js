/**
 * The Visitor Desk's spoken greeting after a check-in ("Nadia Bibi, welcome
 * to … Thank you."), with the voices installed on the computer (Windows'
 * own): the name is not sent anywhere and no internet is needed. The
 * browser's online voices (Edge's "Online (Natural)", Google's) are left
 * out on purpose, as they send the words to Microsoft or Google to speak.
 *
 * The choice (English, Urdu or off) is kept on this computer. Urdu needs an
 * Urdu voice on the computer (Windows: Settings → Time & language → Speech →
 * Add voices → Urdu); without one, the greeting is spoken in English.
 */
const KEY = 'ilmforge.visitorDesk.voice';

export const VOICE_CHOICES = { en: 'English', ur: 'اردو (Urdu)', off: 'Off' };

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';

export function voiceChoice() {
  try {
    const v = localStorage.getItem(KEY);
    return v && Object.prototype.hasOwnProperty.call(VOICE_CHOICES, v) ? v : 'en';
  } catch { return 'en'; }
}

export function setVoiceChoice(v) {
  try { localStorage.setItem(KEY, v); } catch { /* private window: this visit only */ }
}

let known = [];
/** The voices the browser has (they can arrive a moment after the page opens). */
export function voices() {
  if (!canSpeak()) return [];
  const list = window.speechSynthesis.getVoices() || [];
  if (list.length) known = list;
  return known;
}

/** The voices on the computer itself (an online voice sends the words away to be spoken). */
const onComputer = () => voices().filter((v) => v.localService !== false && !/online/i.test(v.name || ''));

/** The clearest voice on the computer for the language: British or South Asian English first, or an Urdu one. */
export function pickVoice(lang) {
  const list = onComputer();
  const first = (re) => list.find((v) => re.test(v.lang || ''));
  if (lang === 'ur') return first(/^ur/i) || null;
  return first(/^en-GB/i) || first(/^en-(IN|PK)/i) || first(/^en-US/i) || first(/^en/i) || null;
}

export const hasUrduVoice = () => !!pickVoice('ur');

/* A name as typed, safe to read out: letters, spaces and . ' - only. */
const clean = (s, max = 60) => String(s || '').replace(/[^\p{L}\p{M}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The words: welcome (or welcome back), the check-in is done, thank you. */
export function greetingText({ name, school, lang = 'en', returning = false }) {
  const who = clean(name);
  const where = clean(school, 80);
  if (lang === 'ur') {
    const place = where ? `${where} میں` : '';
    const hello = returning ? `${place} دوبارہ خوش آمدید` : `${place} خوش آمدید`;
    return `${who ? `${who}، ` : ''}${hello.trim()}۔ آپ کا اندراج مکمل ہو گیا ہے۔ شکریہ۔`;
  }
  const place = where ? ` to ${where}` : '';
  const hello = returning ? `welcome back${place}` : `welcome${place}`;
  return `${who ? `${who}, ${hello}` : hello.charAt(0).toUpperCase() + hello.slice(1)}. Your check-in is complete. Thank you.`;
}

/**
 * Say the greeting now (any greeting still being spoken stops first).
 * Returns what is said, or '' when the voice is off or the browser cannot speak.
 */
export function speakGreeting({ name, school, returning = false, lang = voiceChoice() }) {
  if (lang === 'off' || !canSpeak()) return '';
  const ur = lang === 'ur' && hasUrduVoice();
  const text = greetingText({ name, school, returning, lang: ur ? 'ur' : 'en' });
  try {
    const u = new window.SpeechSynthesisUtterance(text);
    const v = pickVoice(ur ? 'ur' : 'en');
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB'; // the computer's own default voice
    u.rate = 0.95; // a little slower than usual: clear, unhurried
    u.pitch = 1;
    u.volume = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    return text;
  } catch { return ''; }
}
