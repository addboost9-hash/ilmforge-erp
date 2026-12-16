import { IlmForgeIcon } from './brand/Brand';

/**
 * Shown while a page's code downloads. `full` covers the screen (first
 * load, portals); otherwise it sits in the content area so the sidebar
 * and header stay put.
 */
export default function PageLoader({ full = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: full ? '100vh' : 320,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14,
        background: full ? '#F6F8FB' : 'transparent',
      }}
    >
      <style>{'@keyframes ifm-breathe{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(.92);opacity:.7}}'}</style>
      <IlmForgeIcon size={full ? 56 : 40} style={{ animation: 'ifm-breathe 1.4s ease-in-out infinite' }} />
      <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>Loading…</span>
    </div>
  );
}
