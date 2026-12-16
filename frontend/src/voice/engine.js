/**
 * Voice control's listening: the browser's own speech recognition (Web
 * Speech API). It is built into Chrome, Edge and Safari and costs nothing:
 * no extension, no key, no IlmForge server. Chrome and Edge send the sound
 * to their own speech service and give back words; IlmForge never records
 * or stores audio.
 *
 * Modes:
 *   - press to talk (default): the mic or Alt+V, one command, then it stops;
 *     it listens once more when it asked something ("which one?") or did
 *     not understand. Holding the mic button and letting go also works.
 *   - hands-free: keeps listening, one command per sentence.
 *   - dictation: everything said is typed until "stop dictation".
 *
 * The browser's recogniser does not always behave, and voice control must
 * never look stuck because of it. Each listening session has its own
 * timers, so that:
 *   - words heard but never confirmed are acted on (Chrome sometimes ends,
 *     or keeps waiting in a noisy room, without a final result);
 *   - a microphone that does not start, or a recogniser that ignores stop,
 *     is given up on and cleaned away, and the next press works;
 *   - a session cut at once (another tab, a quick double press) or one
 *     network hiccup is retried quietly.
 */
import { useVoice } from './store';
import { handleSpeech, report, clearPending } from './commands';
import { tone, speak } from './feedback';

const ERRORS = {
  'not-allowed': ['Microphone is blocked', 'Click the lock icon left of the web address → Microphone → Allow. Then press the mic again.'],
  'service-not-allowed': ['Speech is not allowed here', 'This browser does not allow speech recognition on this page. Use Google Chrome or Microsoft Edge.'],
  'audio-capture': ['No microphone found', 'Plug in a microphone or headset (or pick it in Windows sound settings), then press the mic again.'],
  network: ['Speech service could not be reached', 'Voice control uses the browser’s free speech service, which needs the internet. Check the connection and press the mic again.'],
};

const SETTLE_MS = 1100; // the words stopped changing: the sentence is over
const SETTLE_DICTATING_MS = 2200; // people pause while dictating
const AFTER_SPEECH_MS = 450; // the recogniser says speech ended
const FINAL_WAIT_MS = 900; // after asking for the final words
const END_WAIT_MS = 1500; // after stop/abort, for the session to end
const START_WAIT_MS = 5000; // the microphone should be on by then
const PERMISSION_WAIT_MS = 30000; // while the browser asks to allow it
const SILENCE_MS = 9000; // one command, nothing heard
const LONGEST_COMMAND_MS = 15000;

async function micPermission() {
  try {
    const p = await navigator.permissions?.query({ name: 'microphone' });
    return p?.state || null;
  } catch {
    return null;
  }
}

export function createEngine() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const get = useVoice.getState;
  const set = useVoice.setState;

  let session = null; // the recogniser now and its timers
  let wanted = false; // the user wants us listening
  let again = false; // listen once more: we asked something, or did not understand
  let holding = false; // paused while a reply is read aloud
  let restartTimer = 0;
  let hiddenPause = false;
  let quickEnds = 0;
  let missRetry = true; // one more listen after a command that was not understood
  let nextAfterMiss = false; // the next session is that one more listen
  let tries = { start: 0, abort: 0, network: 0 };

  const continuous = () => get().settings.handsFree || get().dictating;

  const timer = (s, name, ms, fn) => {
    clearTimeout(s.t[name]);
    s.t[name] = setTimeout(() => { if (session === s && !s.over) fn(); }, ms);
  };
  const clearTimers = (s) => { Object.values(s.t).forEach(clearTimeout); s.t = {}; };

  function idle() {
    wanted = false;
    again = false;
    set({ status: 'idle', ready: false, speaking: false, interim: '' });
  }

  /* Forget a recogniser: nothing it does later counts. */
  function drop(s) {
    s.over = true;
    clearTimers(s);
    if (session === s) session = null;
    const r = s.r;
    r.onstart = null; r.onaudiostart = null; r.onspeechstart = null; r.onspeechend = null;
    r.onresult = null; r.onerror = null; r.onend = null;
    try { r.abort(); } catch { /* already stopped */ }
    set({ speaking: false, interim: '' });
  }

  function giveUp(title, detail) {
    if (session) drop(session);
    idle();
    clearPending();
    report('error', title, detail);
    tone('fail');
  }

  function begin(quiet) {
    clearTimeout(restartTimer);
    if (session || holding || !wanted) return;
    let r;
    try {
      r = new SR();
    } catch {
      giveUp('Voice control could not start', 'Reload the page and press the mic again.');
      return;
    }
    r.lang = get().settings.lang;
    r.continuous = continuous();
    r.interimResults = true;
    r.maxAlternatives = 5;
    const s = { r, t: {}, quiet, startedAt: performance.now(), live: false, heard: null, handled: false, stopping: false, over: false, error: null, afterMiss: nextAfterMiss };
    nextAfterMiss = false;
    session = s;
    const mine = (fn) => (e) => { if (session === s && !s.over) fn(e); };
    r.onstart = mine(() => live(s));
    r.onaudiostart = mine(() => live(s));
    r.onspeechstart = mine(() => set({ speaking: true }));
    r.onspeechend = mine(() => {
      set({ speaking: false });
      if (s.heard && !continuous()) timer(s, 'settle', AFTER_SPEECH_MS, () => finish(s));
    });
    r.onresult = mine((e) => results(s, e));
    r.onerror = mine((e) => failed(s, e.error));
    r.onend = mine(() => ended(s));

    set({ status: 'starting', ready: false, hud: true });
    try {
      r.start();
    } catch {
      // The last recogniser has not let go of the microphone yet.
      s.over = true;
      session = null;
      if (tries.start < 4) {
        tries.start += 1;
        restartTimer = setTimeout(() => begin(quiet), 250 * tries.start);
        return;
      }
      giveUp('The microphone did not start', 'Press the mic again.');
      return;
    }
    timer(s, 'start', START_WAIT_MS, () => notStarted(s));
  }

  /* The microphone is on. */
  function live(s) {
    if (s.live) return;
    s.live = true;
    tries.start = 0;
    tries.abort = 0;
    clearTimeout(s.t.start);
    set({ status: 'listening', ready: true });
    if (!s.quiet) tone('start');
    if (!continuous()) {
      timer(s, 'silence', SILENCE_MS, () => (s.heard ? finish(s) : silent(s)));
      timer(s, 'longest', LONGEST_COMMAND_MS, () => finish(s));
    }
  }

  /* No sign of the microphone after a few seconds. */
  async function notStarted(s) {
    const permission = await micPermission();
    if (session !== s || s.over || s.live) return;
    if (permission === 'prompt' && !s.asked) {
      // The browser is asking whether to allow it: wait for the answer.
      s.asked = true;
      report('info', 'Allow the microphone', 'Your browser is asking: click “Allow” near the top of the window.');
      timer(s, 'start', PERMISSION_WAIT_MS, () => notStarted(s));
      return;
    }
    if (permission === 'denied') {
      giveUp(...ERRORS['not-allowed']);
      return;
    }
    drop(s);
    if (tries.start < 1 && wanted) {
      tries.start += 1;
      restartTimer = setTimeout(() => begin(true), 300);
      return;
    }
    giveUp('The microphone did not start', 'Another app (Zoom, WhatsApp, Teams) may be using it. Close it and press the mic again, or reload the page.');
  }

  function results(s, e) {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      const res = e.results[i];
      if (!res.isFinal) {
        interim += res[0].transcript;
        continue;
      }
      const alts = Array.from(res, (a) => ({ text: a.transcript, confidence: a.confidence }));
      if (s.echo && sameWords(alts[0].text, s.echo)) {
        // The final words of a sentence already acted on.
        s.echo = null;
        continue;
      }
      s.heard = null;
      clearTimeout(s.t.settle);
      deliver(s, alts);
      if (session !== s || s.over) return;
      if (!continuous()) { closeAfterCommand(s); return; }
    }
    interim = interim.trim();
    if (!interim) return;
    s.heard = [{ text: interim }];
    set({ interim, hud: true });
    clearTimeout(s.t.silence);
    timer(s, 'settle', get().dictating ? SETTLE_DICTATING_MS : SETTLE_MS, () => finish(s));
  }

  const sameWords = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

  /* Act on what was said. */
  function deliver(s, alts, { guessed = false } = {}) {
    if (!continuous()) s.handled = true;
    if (guessed) s.echo = alts[0].text; // Chrome may still send the same words as final
    set({ interim: '' });
    tries.network = 0;
    const out = handleSpeech(alts) || {};
    if (out.stop) {
      stop();
      return;
    }
    again = !!out.followUp;
    if (out.failed && !again && !continuous() && missRetry) {
      // Not understood: listen once more, so it can simply be said again.
      again = true;
      missRetry = false;
      nextAfterMiss = true;
    } else if (!out.failed) {
      missRetry = true;
    }
    if (out.say && get().settings.speak) hold(speak(out.say));
  }

  /* One command per press: done with this recogniser. */
  function closeAfterCommand(s) {
    if (s.stopping) return;
    s.stopping = true;
    try { s.r.stop(); } catch { /* already stopped */ }
    timer(s, 'end', END_WAIT_MS, () => { drop(s); afterEnd(s); });
  }

  /* The sentence is over: ask for the final words, and if they do not come,
     use what was heard. */
  function finish(s) {
    if (session !== s || s.over || s.stopping) return;
    s.stopping = true;
    clearTimeout(s.t.settle);
    clearTimeout(s.t.silence);
    try { s.r.stop(); } catch { /* already stopped */ }
    timer(s, 'final', s.heard ? FINAL_WAIT_MS : END_WAIT_MS, () => {
      if (s.heard && !s.handled) {
        const h = s.heard;
        s.heard = null;
        deliver(s, h, { guessed: true });
      }
      if (session === s && !s.over) { drop(s); afterEnd(s); }
    });
  }

  /* One command, and nothing was said. After a command that was not
     understood, the message about it stays. */
  function silent(s) {
    drop(s);
    if (s.afterMiss) { idle(); clearPending(); return; }
    nothingHeard();
  }

  function nothingHeard() {
    idle();
    clearPending();
    report('info', 'Didn’t hear anything', 'Press the mic (or Alt+V) and speak. In a noisy room, hold the mic button while you speak.');
  }

  function failed(s, code) {
    s.error = code;
    if (code === 'aborted') {
      // Not asked for: the browser cut it at once. Try again quietly.
      if (!s.live && tries.abort < 2) { tries.abort += 1; s.retry = true; }
    } else if (code === 'no-speech') {
      if (!continuous()) s.noSpeech = true;
    } else if (code === 'network' && tries.network < 1) {
      tries.network += 1;
      s.retry = true;
    } else if (code === 'language-not-supported' && get().settings.lang !== 'en-US') {
      report('warn', 'That language is not available here', 'Switched to English (US).');
      s.retry = true;
      setTimeout(() => get().setSetting('lang', 'en-US'), 0);
    } else {
      s.fatal = code;
    }
    // The end should follow; if it does not, end it ourselves.
    timer(s, 'end', END_WAIT_MS, () => { drop(s); settleEnd(s); });
  }

  function ended(s) {
    if (session !== s || s.over) return;
    // Words heard but never confirmed: act on them.
    if (s.heard && !s.handled && !s.fatal) {
      const h = s.heard;
      s.heard = null;
      deliver(s, h, { guessed: true });
      if (session !== s || s.over) return;
    }
    s.over = true;
    clearTimers(s);
    session = null;
    set({ speaking: false, interim: '' });
    settleEnd(s);
  }

  /* After a session ended on its own or with an error. */
  function settleEnd(s) {
    if (s.fatal) {
      const [title, detail] = ERRORS[s.fatal] || ['Voice control stopped', `The speech service said “${s.fatal}”. Press the mic to try again.`];
      giveUp(title, detail);
      return;
    }
    if (s.retry && wanted) {
      restartTimer = setTimeout(() => { if (wanted) begin(true); }, s.error === 'network' ? 700 : 300);
      return;
    }
    if (s.noSpeech && !s.handled && wanted && !again) {
      if (s.afterMiss) { idle(); clearPending(); } else nothingHeard();
      return;
    }
    afterEnd(s);
  }

  /* Listen again, or stop. */
  function afterEnd(s) {
    if (!wanted) { idle(); return; }
    if (holding) return; // the reply being read aloud resumes it
    const keep = continuous() || again;
    again = false;
    if (!keep) { idle(); return; }
    // Chrome ends a session after a pause or a minute; start the next one,
    // unless it keeps ending at once (another app holds the microphone).
    quickEnds = !s.live && performance.now() - s.startedAt < 1500 ? quickEnds + 1 : 0;
    if (quickEnds > 4) {
      giveUp('The microphone keeps stopping', 'Close other apps using the microphone, then try again.');
      return;
    }
    restartTimer = setTimeout(() => { if (wanted) begin(true); }, quickEnds ? 500 : 150);
  }

  /* Stop listening while a reply is read aloud, so we do not hear ourselves. */
  function hold(promise) {
    if (!promise) return;
    holding = true;
    const resume = again || continuous();
    if (session) drop(session);
    promise.finally(() => {
      holding = false;
      if (wanted && resume) { again = false; begin(true); } else if (!session) idle();
    });
  }

  /* Language or mode changed while listening: start again with it. */
  function restart() {
    if (!wanted) return;
    if (session) drop(session);
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => { if (wanted) begin(true); }, 250);
  }

  function start() {
    wanted = true;
    again = false;
    quickEnds = 0;
    missRetry = true;
    nextAfterMiss = false;
    tries = { start: 0, abort: 0, network: 0 };
    set({ hud: true, feedback: null, interim: '' });
    if (!session) begin(false);
  }

  function stop({ quiet = false } = {}) {
    const was = wanted || !!session;
    clearTimeout(restartTimer);
    if (session) drop(session);
    idle();
    clearPending();
    set({ dictating: false });
    if (was && !quiet) {
      tone('stop');
      report('info', 'Voice control off', 'Press the mic or Alt+V to talk again.');
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (wanted || session)) {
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
    toggle: () => (wanted || session ? stop() : start()),
    /** Done speaking (the mic button let go): act on what was said now. */
    finish() {
      if (session) finish(session);
    },
    settingsChanged(key) {
      if (key === 'lang' || key === 'handsFree' || key === 'dictating') restart();
      if (key === 'handsFree' && get().settings.handsFree && !wanted) start();
    },
    get listening() { return wanted; },
  };
}
