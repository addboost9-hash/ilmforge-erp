/**
 * "A new version of IlmForge is ready": shown when a new release has taken
 * over a page that was already open with something typed in it (see
 * utils/appUpdate.js). The page never reloads by itself then, so nothing
 * typed is lost: Refresh when ready. Later hides it for 30 minutes.
 */
import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { updateReady, onUpdateReady, reloadNow } from '../utils/appUpdate';

const LATER = 30 * 60 * 1000;

const bar = {
  // Centred with left/right and auto margins: with left 50% and a transform
  // a phone gave it only half the screen's width.
  position: 'fixed', left: 12, right: 12, marginInline: 'auto', width: 'fit-content', maxWidth: 620,
  top: 'calc(64px + env(safe-area-inset-top, 0px))', zIndex: 9999,
  display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center',
  padding: '9px 10px 9px 14px', borderRadius: 14,
  background: '#1E3A5F', color: '#fff', fontSize: 13, fontWeight: 600, lineHeight: 1.4,
  boxShadow: '0 10px 28px rgba(15,23,42,.30)', textAlign: 'left',
};
const btn = {
  border: 'none', borderRadius: 9, padding: '6px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 6,
};

export default function UpdateBanner() {
  const [show, setShow] = useState(updateReady);
  const timer = useRef(null);
  useEffect(() => {
    const off = onUpdateReady(() => setShow(true));
    return () => { off(); clearTimeout(timer.current); };
  }, []);
  if (!show) return null;
  const later = () => {
    setShow(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShow(true), LATER);
  };
  return (
    <div role="status" aria-live="polite" style={bar}>
      <RefreshCw size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span style={{ flex: '1 1 220px', minWidth: 0 }}>
        A new version of Daffodils ERP is ready. Save what you are typing, then refresh.
      </span>
      <span style={{ display: 'flex', gap: 6 }}>
        <button type="button" onClick={reloadNow} style={{ ...btn, background: '#fff', color: '#1E3A5F' }}>
          <RefreshCw size={13} aria-hidden="true" /> Refresh
        </button>
        <button type="button" onClick={later} aria-label="Later: remind me in 30 minutes" style={{ ...btn, background: 'rgba(255,255,255,.14)', color: '#fff' }}>
          Later <X size={13} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
