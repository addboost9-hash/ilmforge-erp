import { IlmForgeIcon } from './Brand';
import { BRAND } from './mark.mjs';

/** The login and register pages' logo: the mark, the name and "ERP SYSTEM · tagline". */
export default function IlmForgeLogo({ size = 'md', light = false }) {
  const sizes = { sm: { font: 16, sub: 9 }, md: { font: 22, sub: 11 }, lg: { font: 28, sub: 12.5 } };
  const s = sizes[size] || sizes.md;
  const sub = light ? BRAND.yellow : BRAND.red;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: Math.round(s.font * 0.55) }}>
      <IlmForgeIcon size={s.font * 2.1} light={light} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: s.font, color: light ? 'white' : BRAND.blue, lineHeight: 1.1, letterSpacing: '-0.02em', fontFamily: "'Poppins','Montserrat',sans-serif" }}>
          Daffodils Foundation
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: s.sub, color: sub, marginTop: 6, fontWeight: 700, letterSpacing: '0.28em', textTransform: 'uppercase', fontFamily: "'Inter',sans-serif" }}>
          <span aria-hidden="true" style={{ width: s.font * 0.9, height: 2, borderRadius: 2, background: sub, flexShrink: 0 }} />
          ERP System
        </div>
        <div style={{ fontSize: s.sub + 1, color: light ? 'rgba(255,255,255,0.72)' : '#64748b', marginTop: 6, fontWeight: 500, fontStyle: 'italic' }}>
          {BRAND.tagline}
        </div>
      </div>
    </div>
  );
}
