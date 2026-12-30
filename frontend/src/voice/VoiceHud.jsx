/**
 * Voice control's panel: what is being heard, what was done, "did you mean"
 * choices; plus the help and settings windows.
 */
import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { Mic, Square, X, HelpCircle, Settings2, Compass, MousePointerClick, Keyboard, MoveVertical, AudioLines } from 'lucide-react';
import { useVoice, runtime, toggleVoice, VOICE_LANGS } from './store';
import { helpPages } from './commands';
import './voice.css';

const TONE_LABEL = { ok: 'Done', info: 'Voice', warn: 'Not sure', error: 'Problem' };

function Bars() {
  return <span className="ilm-vbars" aria-hidden="true"><i /><i /><i /><i /><i /></span>;
}

function Hud() {
  const {
    status, ready, speaking, interim, feedback, dictating, handsFree, lang, pending, panel,
  } = useVoice(useShallow((s) => ({
    status: s.status, ready: s.ready, speaking: s.speaking, interim: s.interim, feedback: s.feedback, dictating: s.dictating,
    handsFree: s.settings.handsFree, lang: s.settings.lang, pending: s.pending, panel: s.panel,
  })));
  const live = status !== 'idle';

  // Out of the way a moment after it has said what happened.
  useEffect(() => {
    if (live || pending || panel) return undefined;
    const ms = !feedback ? 1200 : feedback.tone === 'error' ? 8000 : feedback.tone === 'warn' ? 5500 : 2600;
    const t = setTimeout(() => useVoice.setState({ hud: false }), ms);
    return () => clearTimeout(t);
  }, [live, feedback, pending, panel]);

  const tone = live && !feedback ? 'live' : feedback?.tone || 'info';
  const langLabel = lang.startsWith('ur') ? 'اردو' : 'EN';
  const meta = status === 'starting' ? 'Starting microphone…'
    : live ? `${dictating ? 'Dictating' : handsFree ? 'Hands-free' : 'Listening'} · ${langLabel}`
      : TONE_LABEL[feedback?.tone] || 'Voice';
  const title = interim
    ? <em>{interim}</em>
    : feedback?.title || (live ? (ready ? 'Speak now…' : 'Starting microphone…') : 'Voice control');
  const detail = interim ? null
    : feedback?.detail || (live && !feedback
      ? (ready ? 'Say a page, tab or button: “students”, “fee kholo”, “save dabao”, “Ali ka edit”, “help”.' : 'One moment…')
      : null);
  const chips = !interim && feedback?.chips;

  const close = () => {
    runtime.engine?.stop({ quiet: true });
    useVoice.setState({ hud: false, feedback: null });
  };

  return (
    <div className={`ilm-vhud ilm-vhud--${tone}`} role="status" aria-live="polite">
      <button
        type="button"
        className={`ilm-vorb${live ? ' is-live' : ''}${speaking ? ' is-speech' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleVoice}
        aria-label={live ? 'Stop listening' : 'Listen'}
        title={live ? 'Stop listening (Esc)' : 'Listen (Alt+V)'}
      >
        {live ? <Bars /> : <Mic size={18} aria-hidden="true" />}
      </button>
      <div className="ilm-vhud__body">
        <div className="ilm-vhud__meta">{meta}</div>
        <div className="ilm-vhud__text">{title}</div>
        {detail && <div className="ilm-vhud__detail">{detail}</div>}
        {chips && chips.length > 0 && (
          <div className="ilm-vchips">
            {chips.map((c, i) => (
              <button key={c.label + i} type="button" className="ilm-vchip" onMouseDown={(e) => e.preventDefault()} onClick={() => c.run()}>
                {!c.plain && <b>{i + 1}</b>}{c.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="ilm-vhud__actions">
        <button type="button" className="ilm-vbtn" onClick={() => useVoice.setState({ panel: 'help' })} aria-label="What can I say?" title="What can I say? (say “help”)">
          <HelpCircle size={17} aria-hidden="true" />
        </button>
        <button type="button" className="ilm-vbtn" onClick={() => useVoice.setState({ panel: 'settings' })} aria-label="Voice settings" title="Voice settings">
          <Settings2 size={17} aria-hidden="true" />
        </button>
        {live && (
          <button type="button" className="ilm-vbtn" onClick={toggleVoice} aria-label="Stop listening" title="Stop listening (Esc)">
            <Square size={15} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="ilm-vbtn" onClick={close} aria-label="Close" title="Close">
          <X size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/* A window over the page: Esc or the backdrop closes it. */
function Sheet({ title, subtitle, icon, onClose, children, wide }) {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ilm-vback" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ilm-vsheet${wide ? ' ilm-vsheet--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="ilm-vsheet-title">
        <div className="ilm-vsheet__head">
          <span className="ilm-vsheet__icon" aria-hidden="true">{icon}</span>
          <div className="ilm-vsheet__titles">
            <h2 id="ilm-vsheet-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button ref={closeRef} type="button" className="ilm-vbtn ilm-vbtn--head" onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const Say = ({ items }) => (
  <div className="ilm-vsay">
    {items.map((t) => <span key={t} dir={/[؀-ۿ]/.test(t) ? 'rtl' : undefined}>{t}</span>)}
  </div>
);

function Help({ onClose }) {
  const navigate = useNavigate();
  const history = useVoice((s) => s.history);
  const pages = helpPages();
  const go = (path) => { onClose(); navigate(path); };
  return (
    <Sheet
      wide
      onClose={onClose}
      icon={<AudioLines size={20} />}
      title="Voice control"
      subtitle="Speak English, Roman Urdu or Urdu. Free: it uses your browser’s built-in speech (Chrome, Edge). No extension needed."
    >
      <div className="ilm-vgrid">
        <section className="ilm-vcard">
          <h3><Compass size={15} aria-hidden="true" /> Open any page</h3>
          <p>Say its name, with or without “open”, “kholo”, “دکھاؤ”.</p>
          <Say items={['Students', 'Fee kholo', 'Open payroll', 'Go to accounts', 'Attendance dikhao', 'حاضری کھولو', 'Fingerprint']} />
        </section>
        <section className="ilm-vcard">
          <h3><MousePointerClick size={15} aria-hidden="true" /> On this page</h3>
          <p>Say what is written on a tab, button or link.</p>
          <Say items={['Register tab', 'Click save', 'Save dabao', 'Print karo', 'Ali ka edit', 'Edit 2', 'Select class 5', 'Show numbers → “7”', 'Close']} />
        </section>
        <section className="ilm-vcard">
          <h3><Keyboard size={15} aria-hidden="true" /> Type & search</h3>
          <p>Fills the box you are in, or the one you name.</p>
          <Say items={['Search Ali', 'Ali search karo', 'Fill name with Ali Khan', 'Name mein Ali likho', 'Type …', 'Dictation', 'Stop dictation']} />
        </section>
        <section className="ilm-vcard">
          <h3><MoveVertical size={15} aria-hidden="true" /> Move around</h3>
          <p>Scroll, go back, fresh data.</p>
          <Say items={['Scroll down', 'Neeche', 'Upar', 'Top', 'Bottom', 'Back / wapas', 'Refresh', 'Where am I']} />
        </section>
        <section className="ilm-vcard">
          <h3><Mic size={15} aria-hidden="true" /> Listening</h3>
          <p><kbd>Alt</kbd> + <kbd>V</kbd> starts and stops. <kbd>Esc</kbd> stops. In a noisy room, hold the mic button while you speak and let go. Right-click the mic for settings.</p>
          <Say items={['Hands free', 'Stop / bas', 'Help', 'Voice settings', 'Change language to Urdu']} />
        </section>
        {history.length > 0 && (
          <section className="ilm-vcard">
            <h3><AudioLines size={15} aria-hidden="true" /> You said</h3>
            <ul className="ilm-vhistory">
              {history.map((h) => (
                <li key={h.at} className={h.ok ? '' : 'is-miss'} dir="auto">{h.said}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {pages.length > 0 && (
        <div className="ilm-vpages">
          <h3>Pages you can open by name</h3>
          <div>
            {pages.map((p) => (
              <button key={p.path} type="button" onClick={() => go(p.path)}>{p.label}</button>
            ))}
          </div>
        </div>
      )}
      <p className="ilm-vnote">
        Destructive buttons (Delete, Void, Refund…) ask you to say “yes” first. Passwords are never typed by voice.
      </p>
    </Sheet>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="ilm-vtoggle">
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}

function Settings({ onClose }) {
  const settings = useVoice((s) => s.settings);
  const setSetting = useVoice((s) => s.setSetting);
  return (
    <Sheet onClose={onClose} icon={<Settings2 size={20} />} title="Voice settings" subtitle="Saved in this browser.">
      <div className="ilm-vsettings">
        <fieldset className="ilm-vlangs">
          <legend>I will speak in</legend>
          {VOICE_LANGS.map((l) => (
            <label key={l.code} className={settings.lang === l.code ? 'is-on' : ''}>
              <input type="radio" name="ilm-voice-lang" value={l.code} checked={settings.lang === l.code} onChange={() => setSetting('lang', l.code)} />
              <strong dir="auto">{l.label}</strong>
              <small>{l.note}</small>
            </label>
          ))}
        </fieldset>
        <Toggle label="Hands-free" hint="Keep listening after each command. Say “stop” to end." checked={settings.handsFree} onChange={(v) => setSetting('handsFree', v)} />
        <Toggle label="Wake word" hint="In hands-free, act only on sentences that start with “Daffodils ERP” or “Computer”. Useful in a busy office." checked={settings.wakeWord} onChange={(v) => setSetting('wakeWord', v)} />
        <Toggle label="Spoken replies" hint="Read what was done aloud." checked={settings.speak} onChange={(v) => setSetting('speak', v)} />
        <Toggle label="Sounds" hint="A short tone when listening starts, a command works, or is not understood." checked={settings.sounds} onChange={(v) => setSetting('sounds', v)} />
      </div>
      <p className="ilm-vnote">
        Your words are turned into text by the browser’s speech service (Google in Chrome, Microsoft in Edge).
        Daffodils ERP does not record or keep any audio.
      </p>
    </Sheet>
  );
}

export default function VoiceHud() {
  const { hud, panel } = useVoice(useShallow((s) => ({ hud: s.hud, panel: s.panel })));
  const closePanel = useVoice((s) => s.closePanel);
  return (
    <div className="ilm-voice" data-voice-ignore="">
      {hud && <Hud />}
      {panel === 'help' && <Help onClose={closePanel} />}
      {panel === 'settings' && <Settings onClose={closePanel} />}
    </div>
  );
}
