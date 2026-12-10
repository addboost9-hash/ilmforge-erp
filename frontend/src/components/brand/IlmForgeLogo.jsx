import { IlmForgeIcon } from './Brand';
import { BRAND } from './mark.mjs';

/** The login and register pages' logo: the mark, the name and the tagline. */
export default function IlmForgeLogo({ size = 'md', light = false }) {
  const sizes = { sm: { font: 16, sub: 10 }, md: { font: 22, sub: 13 }, lg: { font: 30, sub: 16 } };
  const s = sizes[size] || sizes.md;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: Math.round(s.font * 0.5) }}>
      <IlmForgeIcon size={s.font * 2} light={light} />
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 2, fontWeight: 900, fontSize: s.font, color: light ? 'white' : BRAND.navy, lineHeight: 1.1, letterSpacing: -0.5 }}>
          ilm
          <span style={{
            fontFamily: "'Noto Nastaliq Urdu','Jameel Noori Nastaleeq',serif",
            fontWeight: 700,
            color: light ? BRAND.gold : '#D97706',
            letterSpacing: 0,
          }}>فورج</span>
        </div>
        <div style={{ fontSize: s.sub, color: light ? 'rgba(255,255,255,0.72)' : '#64748b', marginTop: 2, fontWeight: 500 }}>
          Ilm Ko Asaan Banaye
        </div>
      </div>
    </div>
  );
}
