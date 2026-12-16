/**
 * Voice control's sounds and spoken replies.
 *
 * Tones are made on the spot with the Web Audio API (no sound files to
 * download). Spoken replies use the browser's own voices; they are off
 * unless chosen in voice settings.
 */
import { useVoice } from './store';

let audio;
const NOTES = {
  start: [[660, 0], [880, 0.07]],
  ok: [[880, 0], [1175, 0.06]],
  fail: [[330, 0], [262, 0.09]],
  stop: [[700, 0], [470, 0.07]],
};

export function tone(kind) {
  if (!useVoice.getState().settings.sounds) return;
  const notes = NOTES[kind];
  if (!notes) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    if (audio.state === 'suspended') audio.resume();
    const t0 = audio.currentTime + 0.01;
    for (const [freq, at] of notes) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(0.07, t0 + at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.11);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + 0.12);
    }
  } catch { /* no audio: silent */ }
}

/** Read `text` aloud when spoken replies are on. Resolves when finished. */
export function speak(text) {
  const { settings } = useVoice.getState();
  const synth = window.speechSynthesis;
  if (!settings.speak || !synth || !text) return null;
  const clean = String(text).replace(/[“”"]/g, '');
  return new Promise((resolve) => {
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      const urdu = /[؀-ۿ]/.test(clean) || settings.lang.startsWith('ur');
      const want = urdu ? 'ur' : settings.lang;
      const voices = synth.getVoices();
      u.voice = voices.find((v) => v.lang === want) || voices.find((v) => v.lang.startsWith(want.slice(0, 2))) || null;
      u.lang = u.voice?.lang || want;
      u.rate = 1.05;
      u.onend = resolve;
      u.onerror = resolve;
      synth.speak(u);
      setTimeout(resolve, 6000); // never wait for ever
    } catch {
      resolve();
    }
  });
}
