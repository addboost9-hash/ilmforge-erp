/**
 * Mark the student's photo on a picture of a filled form, when the photo
 * found by itself is not quite right (or none was found): a frame over the
 * picture, moved by dragging inside it and sized from its corners (mouse,
 * finger or pen). Arrow keys move it; Shift + arrow keys size it.
 *
 *   <PhotoCropper src={dataUrl} rect={{ x, y, w, h } | null} onDone={(rect) => …} onCancel={…} />
 *
 * rect is in the picture's own pixels, in and out. Drawn on the page's body
 * (a portal), so a moved or animated part of the page cannot carry it off screen.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crop, X } from 'lucide-react';

const MIN = 12;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fit = (b, W, H) => {
  const w = clamp(b.w, MIN, W); const h = clamp(b.h, MIN, H);
  return { x: clamp(b.x, 0, W - w), y: clamp(b.y, 0, H - h), w, h };
};
const CORNERS = [['nw', 0, 0, 'nwse-resize'], ['ne', 1, 0, 'nesw-resize'], ['sw', 0, 1, 'nesw-resize'], ['se', 1, 1, 'nwse-resize']];

export default function PhotoCropper({ src, rect, onDone, onCancel }) {
  const [nat, setNat] = useState(null);
  const [box, setBox] = useState(null);
  const wrapRef = useRef(null);
  const frameRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const onLoad = (e) => {
    const W = e.currentTarget.naturalWidth; const H = e.currentTarget.naturalHeight;
    setNat({ W, H });
    // No photo found: a frame of passport shape in the upper part, to drag onto it.
    setBox(fit(rect || { x: W * 0.4, y: H * 0.12, w: W * 0.18, h: W * 0.18 * (45 / 35) }, W, H));
    setTimeout(() => frameRef.current?.focus(), 0);
  };

  const start = (mode) => (e) => {
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const k = nat.W / wrapRef.current.getBoundingClientRect().width;
    drag.current = { mode, x: e.clientX, y: e.clientY, b: box, k };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) * d.k; const dy = (e.clientY - d.y) * d.k;
    let { x, y, w, h } = d.b;
    if (d.mode === 'move') { x += dx; y += dy; } else {
      if (d.mode.includes('w')) { const nx = clamp(x + dx, 0, x + w - MIN); w += x - nx; x = nx; }
      if (d.mode.includes('e')) w = clamp(w + dx, MIN, nat.W - x);
      if (d.mode.includes('n')) { const ny = clamp(y + dy, 0, y + h - MIN); h += y - ny; y = ny; }
      if (d.mode.includes('s')) h = clamp(h + dy, MIN, nat.H - y);
    }
    setBox(fit({ x, y, w, h }, nat.W, nat.H));
  };
  const end = () => { drag.current = null; };
  const onKeyDown = (e) => {
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!k || !box) return;
    e.preventDefault();
    const step = Math.max(1, Math.round(nat.W * 0.005));
    setBox((b) => fit(e.shiftKey ? { ...b, w: b.w + k[0] * step, h: b.h + k[1] * step } : { ...b, x: b.x + k[0] * step, y: b.y + k[1] * step }, nat.W, nat.H));
  };

  const pct = (v, of) => `${(v / of) * 100}%`;
  const PW = 104;
  const s = box ? PW / box.w : 1;
  const PH = box ? Math.min(150, Math.round(box.h * s)) : 130;

  return createPortal((
    <div role="dialog" aria-modal="true" aria-label="Mark the student's photo" style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(15,23,42,.62)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 14, padding: 14, width: 'min(820px, 100%)', maxHeight: '100%', overflow: 'auto', display: 'grid', gap: 10, boxShadow: '0 20px 50px rgba(0,0,0,.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Crop size={17} color="#0F3D33" />
          <b style={{ flex: 1, fontSize: 15 }}>Mark the student's photo</b>
          <button type="button" className="btn btn-outline btn-sm" aria-label="Close" onClick={onCancel}><X size={14} /></button>
        </div>
        <div style={{ fontSize: 12.5, color: '#64748B' }}>Drag the green frame onto the photo, and its corners to the photo's edges.</div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div ref={wrapRef} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            style={{ position: 'relative', flex: '1 1 300px', minWidth: 0, maxWidth: nat ? `min(100%, calc(64vh * ${nat.W / nat.H}))` : '100%', overflow: 'hidden', borderRadius: 8, touchAction: 'none', userSelect: 'none', background: '#F1F5F9' }}>
            <img src={src} alt="The form" onLoad={onLoad} draggable={false} style={{ display: 'block', width: '100%', height: 'auto' }} />
            {nat && box && (
              <div ref={frameRef} tabIndex={0} role="slider" aria-label="Photo frame: drag it, or use the arrow keys (Shift and arrows to size it)"
                aria-valuetext={`${Math.round(box.w)} by ${Math.round(box.h)} pixels`} onKeyDown={onKeyDown} onPointerDown={start('move')}
                style={{ position: 'absolute', left: pct(box.x, nat.W), top: pct(box.y, nat.H), width: pct(box.w, nat.W), height: pct(box.h, nat.H), border: '2px solid #22C55E', boxShadow: '0 0 0 9999px rgba(15,23,42,.45)', cursor: 'move', outline: 'none', touchAction: 'none' }}>
                {CORNERS.map(([m, cx, cy, cursor]) => (
                  <span key={m} onPointerDown={start(m)} aria-hidden="true"
                    style={{ position: 'absolute', left: `${cx * 100}%`, top: `${cy * 100}%`, width: 20, height: 20, transform: 'translate(-50%, -50%)', background: '#fff', border: '2px solid #16A34A', borderRadius: 5, cursor, touchAction: 'none' }} />
                ))}
              </div>
            )}
          </div>
          <div style={{ display: 'grid', gap: 8, justifyItems: 'center', width: 130 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>The photo</div>
            <div aria-label="What will be cut" style={{ width: PW, height: PH, borderRadius: 8, border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', backgroundRepeat: 'no-repeat', ...(nat && box ? { backgroundImage: `url(${src})`, backgroundSize: `${nat.W * s}px ${nat.H * s}px`, backgroundPosition: `${-box.x * s}px ${-box.y * s}px` } : {}) }} />
            <button type="button" className="btn btn-primary btn-sm" disabled={!box} onClick={() => onDone({ x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) })}>Use this photo</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  ), document.body);
}
