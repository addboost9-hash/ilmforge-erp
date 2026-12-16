/**
 * The microphone button. In the admin header it sits with the other header
 * buttons; on portal pages (no header) <VoiceControl/> shows it floating.
 * Hidden where the browser has no speech recognition.
 *
 * Click: listen for one command (click again to stop). Hold: listen while
 * held, and act the moment it is let go (best in a noisy room, where the
 * browser cannot tell when the sentence ended).
 */
import React, { useEffect, useRef } from 'react';
import { Mic } from 'lucide-react';
import { useVoice, speechSupport, toggleVoice, openVoicePanel, loadEngine, runtime } from './store';
import './voice-button.css';

const HOLD_MS = 380;

export default function VoiceMicButton({ floating = false }) {
  const status = useVoice((s) => s.status);
  const handsFree = useVoice((s) => s.settings.handsFree);
  const { ok } = speechSupport();
  const press = useRef({ timer: 0, held: false });

  // A header button replaces the floating one.
  useEffect(() => {
    if (floating || !ok) return undefined;
    useVoice.setState((s) => ({ anchors: s.anchors + 1 }));
    return () => useVoice.setState((s) => ({ anchors: s.anchors - 1 }));
  }, [floating, ok]);

  useEffect(() => () => clearTimeout(press.current.timer), []);

  if (!ok) return null;
  const on = status !== 'idle';

  const down = (e) => {
    if (e.button !== 0) return;
    const p = press.current;
    p.held = false;
    clearTimeout(p.timer);
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* not supported */ }
    p.timer = setTimeout(async () => {
      p.held = true;
      try {
        const engine = await loadEngine();
        if (!engine.listening) engine.start();
      } catch { /* toggleVoice on click explains */ }
    }, HOLD_MS);
  };
  const up = () => {
    const p = press.current;
    clearTimeout(p.timer);
    if (p.held) runtime.engine?.finish();
  };
  const click = () => {
    const p = press.current;
    if (p.held) { p.held = false; return; } // a hold, already handled on release
    toggleVoice();
  };

  return (
    <button
      type="button"
      data-voice-ignore=""
      className={`ilm-mic${floating ? ' ilm-mic--float' : ''}${on ? ' is-on' : ''}`}
      // Fetch the engine while the pointer is on its way to a click.
      onPointerEnter={() => { loadEngine().catch(() => {}); }}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      // Keep the cursor in the box being filled: "type …" writes there.
      onMouseDown={(e) => e.preventDefault()}
      onClick={click}
      onContextMenu={(e) => { e.preventDefault(); clearTimeout(press.current.timer); openVoicePanel('settings'); }}
      aria-pressed={on}
      aria-label={on ? 'Stop voice control' : 'Voice control'}
      title={on
        ? 'Listening. Click or press Esc to stop.'
        : 'Voice control (Alt+V): click and say a page, tab or button. Or hold while you speak. Right-click for settings.'}
    >
      <Mic size={floating ? 22 : 16} strokeWidth={2.2} aria-hidden="true" />
      {on && <span className="ilm-mic__ring" aria-hidden="true" />}
      {handsFree && <span className="ilm-mic__dot" aria-hidden="true" />}
    </button>
  );
}
