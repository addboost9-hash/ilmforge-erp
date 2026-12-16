/**
 * The microphone button. In the admin header it sits with the other header
 * buttons; on portal pages (no header) <VoiceControl/> shows it floating.
 * Hidden where the browser has no speech recognition.
 */
import React, { useEffect } from 'react';
import { Mic } from 'lucide-react';
import { useVoice, speechSupport, toggleVoice, openVoicePanel, loadEngine } from './store';
import './voice-button.css';

export default function VoiceMicButton({ floating = false }) {
  const status = useVoice((s) => s.status);
  const handsFree = useVoice((s) => s.settings.handsFree);
  const { ok } = speechSupport();

  // A header button replaces the floating one.
  useEffect(() => {
    if (floating || !ok) return undefined;
    useVoice.setState((s) => ({ anchors: s.anchors + 1 }));
    return () => useVoice.setState((s) => ({ anchors: s.anchors - 1 }));
  }, [floating, ok]);

  if (!ok) return null;
  const on = status !== 'idle';
  return (
    <button
      type="button"
      data-voice-ignore=""
      className={`ilm-mic${floating ? ' ilm-mic--float' : ''}${on ? ' is-on' : ''}`}
      // Fetch the engine while the pointer is on its way to a click.
      onPointerEnter={() => { loadEngine().catch(() => {}); }}
      // Keep the cursor in the box being filled: "type …" writes there.
      onMouseDown={(e) => e.preventDefault()}
      onClick={toggleVoice}
      onContextMenu={(e) => { e.preventDefault(); openVoicePanel('settings'); }}
      aria-pressed={on}
      aria-label={on ? 'Stop voice control' : 'Voice control'}
      title={on
        ? 'Listening. Click or press Esc to stop.'
        : 'Voice control: say a page, tab or button name (Alt+V). Right-click for settings.'}
    >
      <Mic size={floating ? 22 : 16} strokeWidth={2.2} aria-hidden="true" />
      {on && <span className="ilm-mic__ring" aria-hidden="true" />}
      {handsFree && <span className="ilm-mic__dot" aria-hidden="true" />}
    </button>
  );
}
