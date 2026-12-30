/**
 * Voice control state, shared by the mic button, the on-screen panel and the
 * speech engine.
 *
 * This file is in the main bundle, so it stays small: the engine, the
 * matcher and the panel are downloaded the first time the mic is used.
 */
import { create } from 'zustand';

const KEY = 'ilmforge:voice';

export const VOICE_LANGS = [
  { code: 'en-IN', label: 'English', note: 'Pakistani & Indian accent' },
  { code: 'en-US', label: 'English (US)', note: 'American accent' },
  { code: 'en-GB', label: 'English (UK)', note: 'British accent' },
  { code: 'ur-PK', label: 'اردو', note: 'Urdu' },
];

const DEFAULTS = {
  lang: 'en-IN',
  handsFree: false, // keep listening after each command
  wakeWord: false, // in hands-free, act only on "Daffodils ERP …"
  speak: false, // read replies aloud
  sounds: true, // short tones on start, done, not understood
};

const loadSettings = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const s = { ...DEFAULTS, ...saved };
    if (!VOICE_LANGS.some((l) => l.code === s.lang)) s.lang = DEFAULTS.lang;
    return s;
  } catch {
    return { ...DEFAULTS };
  }
};

let support;
/**
 * Whether this browser can do voice control. Chrome, Edge, Safari and
 * Chrome on Android can (built in and free, no extension). Firefox cannot.
 * The microphone needs a secure page (https or localhost). The desktop app's
 * built-in browser has no speech service.
 */
export function speechSupport() {
  if (support) return support;
  if (typeof window === 'undefined') return { ok: false, reason: 'server' };
  if (window.ilmDesktop?.isDesktop) support = { ok: false, reason: 'desktop' };
  else if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) support = { ok: false, reason: 'browser' };
  else if (!window.isSecureContext) support = { ok: false, reason: 'insecure' };
  else support = { ok: true };
  return support;
}

export const useVoice = create((set, get) => ({
  settings: loadSettings(),
  status: 'idle', // idle | starting | listening
  ready: false, // the microphone is on: speak now
  speaking: false, // the microphone hears speech right now
  interim: '', // words being heard, not final yet
  feedback: null, // { tone: ok|info|warn|error, title, detail?, chips?: [{ label, run }] }
  hud: false, // the listening panel is on screen
  panel: null, // 'help' | 'settings'
  dictating: false,
  numbers: false, // numbered badges are on screen
  pending: null, // waiting for "yes" or a number
  history: [], // recent commands: { said, ok, at }
  anchors: 0, // mic buttons placed in a header (no floating button then)

  setSetting: (k, v) => {
    const settings = { ...get().settings, [k]: v };
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
    set({ settings });
    runtime.engine?.settingsChanged?.(k);
  },
  openPanel: (panel) => set({ panel }),
  closePanel: () => set({ panel: null }),
}));

/* What the engine needs from React (set by <VoiceControl/>), and the engine
   once it is loaded. */
export const runtime = {
  navigate: null,
  queryClient: null,
  lastField: null, // the last text box the user was in, for "type …"
  engine: null,
  loading: null,
};

export function loadEngine() {
  if (!runtime.loading) {
    runtime.loading = import('./engine')
      .then((m) => { runtime.engine = m.createEngine(); return runtime.engine; })
      .catch((err) => { runtime.loading = null; throw err; });
  }
  return runtime.loading;
}

/** Mic button and Alt+V: start listening, or stop. */
export async function toggleVoice() {
  try {
    const engine = await loadEngine();
    engine.toggle();
  } catch {
    useVoice.setState({
      hud: true,
      feedback: { tone: 'error', title: 'Voice control could not load', detail: 'Check the internet and try again.' },
    });
  }
}

export async function openVoicePanel(panel) {
  useVoice.setState({ panel });
  loadEngine().catch(() => {});
}
