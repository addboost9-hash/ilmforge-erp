/**
 * Voice control's listening: the browser's own speech recognition (Web
 * Speech API). It is built into Chrome, Edge and Safari and costs nothing:
 * no extension, no key, no IlmForge server. Chrome and Edge send the sound
 * to their own speech service and give back words; IlmForge never records
 * or stores audio.
 *
 * Modes:
 *   - press to talk (default): the mic or Alt+V, one command, then it stops;
 *     it listens once more only when it asked something ("which one?").
 *   - hands-free: keeps listening, one command per sentence.
 *   - dictation: everything said is typed until "stop dictation".
 */
import { useVoice } from './store';
import { handleSpeech, report, clearPending } from './commands';
import { tone, speak } from './feedback';

const ERRORS = {
  'not-allowed': ['Microphone is blocked', 'Click the lock icon left of the web address → Microphone → Allow. Then press the mic again.'],
  'service-not-allowed': ['Speech is not allowed here', 'This browser does not allow speech recognition on this page. Use Google Chrome or Microsoft Edge.'],
  'audio-capture': ['No microphone found', 'Plug in a microphone or headset and try again.'],
  network: ['Speech service could not be reached', 'Voice control uses the browser’s free speech service, which needs the internet.'],
};

export function createEngine() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const get = useVoice.getState;
  const set = useVoice.setState;

  let rec = null;
  let wanted = false; // the user wants us listening
  let again = false; // listen once more: we asked a question
  let holding = false; // paused while a reply is read aloud
  let startedAt = 0;
  let quickEnds = 0;
  let restartTimer = 0;
  let hiddenPause = false;

  const continuous = () => get().settings.handsFree || get().dictating;

  function begin(quiet) {
    clearTimeout(restartTimer);
    if (rec || holding) return;
    const r = new SR();
    r.lang = get().settings.lang;
    r.continuous = continuous();
    r.interimResults = true;
    r.maxAlternatives = 4;

    r.onstart = () => set({ status: 'listening' });
    r.onspeechstart = () => set({ speaking: true });
    r.onspeechend = () => set({ speaking: false });
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const res = e.results[i];
        if (!res.isFinal) {
          interim += res[0].transcript;
          continue;
        }
        const alts = Array.from(res, (a) => ({ text: a.transcript, confidence: a.confidence }));
        set({ interim: '' });
        const out = handleSpeech(alts) || {};
        if (out.stop) {
          stop();
          return;
        }
        again = !!out.followUp;
        if (out.say && get().settings.speak) hold(speak(out.say));
      }
      if (interim.trim()) set({ interim: interim.trim(), hud: true });
    };
    r.onerror = (e) => fail(e.error);
    r.onend = () => {
      if (rec !== r) return; // replaced or paused
      rec = null;
      set({ speaking: false, interim: '' });
      if (!wanted) {
        set({ status: 'idle' });
        return;
      }
      const keep = continuous() || again;
      again = false;
      if (!keep) {
        wanted = false;
        set({ status: 'idle' });
        return;
      }
      // Chrome ends a session after a pause or a minute; start the next one,
      // unless it keeps ending at once (another app holds the microphone).
      quickEnds = performance.now() - startedAt < 1500 ? quickEnds + 1 : 0;
      if (quickEnds > 4) {
        wanted = false;
        set({ status: 'idle' });
        report('error', 'The microphone keeps stopping', 'Close other apps using the microphone, then try again.');
        return;
      }
      restartTimer = setTimeout(() => { if (wanted) begin(true); }, quickEnds ? 500 : 150);
    };

    rec = r;
    startedAt = performance.now();
    set({ status: 'starting', hud: true });
    try {
      r.start();
      if (!quiet) tone('start');
    } catch {
      rec = null;
      wanted = false;
      set({ status: 'idle' });
      report('error', 'The microphone did not start', 'Press the mic again.');
    }
  }

  function fail(code) {
    if (code === 'aborted') return;
    if (code === 'no-speech') {
      if (continuous()) return; // the session restarts on its own
      wanted = false;
      clearPending();
      report('info', 'Didn’t hear anything', 'Press the mic (or Alt+V) and speak.');
      return;
    }
    if (code === 'language-not-supported' && get().settings.lang !== 'en-US') {
      report('warn', 'That language is not available here', 'Switched to English (US).');
      get().setSetting('lang', 'en-US');
      return;
    }
    wanted = false;
    again = false;
    const [title, detail] = ERRORS[code] || ['Voice control stopped', `The speech service said “${code}”. Press the mic to try again.`];
    report('error', title, detail);
    tone('fail');
  }

  /* Stop listening while a reply is read aloud, so we do not hear ourselves. */
  function hold(promise) {
    if (!promise || !rec) return;
    holding = true;
    const resume = again || continuous();
    const r = rec;
    rec = null;
    try { r.abort(); } catch { /* already stopped */ }
    promise.finally(() => {
      holding = false;
      if (wanted && resume) begin(true);
      else if (!rec) { wanted = false; set({ status: 'idle' }); }
    });
  }

  /* Language or mode changed while listening: start again with it. */
  function restart() {
    if (!wanted) return;
    const r = rec;
    rec = null;
    if (r) {
      r.onend = null;
      try { r.abort(); } catch { /* already stopped */ }
    }
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => { if (wanted) begin(true); }, 250);
  }

  function start() {
    wanted = true;
    again = false;
    quickEnds = 0;
    set({ hud: true, feedback: null, interim: '' });
    begin(false);
  }

  function stop({ quiet = false } = {}) {
    const was = wanted || !!rec;
    wanted = false;
    again = false;
    clearTimeout(restartTimer);
    const r = rec;
    rec = null;
    if (r) {
      r.onend = null;
      try { r.abort(); } catch { /* already stopped */ }
    }
    clearPending();
    set({ status: 'idle', interim: '', speaking: false, dictating: false });
    if (was && !quiet) {
      tone('stop');
      report('info', 'Voice control off', 'Press the mic or Alt+V to talk again.');
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (wanted || rec)) {
      hiddenPause = get().settings.handsFree;
      stop({ quiet: true });
    } else if (!document.hidden && hiddenPause) {
      hiddenPause = false;
      start();
    }
  });

  return {
    start,
    stop,
    toggle: () => (wanted || rec ? stop() : start()),
    settingsChanged(key) {
      if (key === 'lang' || key === 'handsFree' || key === 'dictating') restart();
      if (key === 'handsFree' && get().settings.handsFree && !wanted) start();
    },
    get listening() { return wanted; },
  };
}

