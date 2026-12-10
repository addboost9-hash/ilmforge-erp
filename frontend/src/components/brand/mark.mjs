/**
 * The IlmForge mark: an open book with the forge's flame rising from it,
 * and at the flame's heart the nib of a qalam. Knowledge (the book, the
 * pen) made in a forge.
 *
 * One drawing for every place the mark appears: the app's logo (Brand.jsx),
 * the browser tab and installed-app icons (frontend/public/icons), and the
 * desktop app's exe, shortcut and window icons. All of them are made from
 * this file by desktop/scripts/make-icon.js.
 *
 *   markSvg({ detail, tile, size })
 *     detail  'full'  every detail (64 px and up)
 *             'mid'   no shine or spine line; the nib without its slit (24-48 px)
 *             'tiny'  the book and the flame only, heavier (16-20 px)
 *     tile    'round'  the navy rounded tile (app icons, the logo)
 *             'square' navy to the edges, the mark inside the safe zone
 *                      (Android "maskable" icons, which the phone crops)
 *     size    the width and height written on the <svg> (default 512)
 *     uid     added to the gradient ids, so two marks on one page never
 *             share an id (a hidden copy would otherwise blank the other)
 *
 * Plain JavaScript with no imports, so Node (the icon script) and Vite (the
 * app) both load it.
 */

export const BRAND = {
  navy: '#1B2F6E',
  navyTop: '#2A4BA8',
  navyDeep: '#0E1A45',
  gold: '#F7B814',
  goldLight: '#FFE48F',
  goldDeep: '#E5780A',
  cream: '#FFF3C4',
};

/** The detail level that reads best at a given size in pixels. */
export function detailFor(size) {
  return size <= 20 ? 'tiny' : size <= 48 ? 'mid' : 'full';
}

export function markSvg({ detail = 'full', tile = 'round', size = 512, uid = '' } = {}) {
  const full = detail === 'full';
  const tiny = detail === 'tiny';
  const id = (n) => `ifm-${uid ? `${uid}-` : ''}${detail}-${tile}-${n}`;
  // The tile: a small margin at full size, edge to edge when small.
  const m = tile === 'square' ? 0 : tiny ? 0 : full ? 28 : 8;
  const r = tile === 'square' ? 0 : tiny ? 96 : full ? 112 : 104;
  const s = 512 - 2 * m;
  // A maskable icon is cropped to a circle by some phones: the mark keeps to
  // the middle 80%.
  const art = tile === 'square' ? 'translate(51.2 51.2) scale(0.8)' : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" role="img" aria-label="IlmForge">
  <defs>
    <linearGradient id="${id('bg')}" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="${BRAND.navyTop}"/>
      <stop offset="0.55" stop-color="${BRAND.navy}"/>
      <stop offset="1" stop-color="${BRAND.navyDeep}"/>
    </linearGradient>
    <linearGradient id="${id('flame')}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${BRAND.goldLight}"/>
      <stop offset="0.5" stop-color="${BRAND.gold}"/>
      <stop offset="1" stop-color="${BRAND.goldDeep}"/>
    </linearGradient>
    <linearGradient id="${id('pl')}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="1" stop-color="${full ? '#E4EAF8' : '#FFFFFF'}"/>
    </linearGradient>
    <linearGradient id="${id('pr')}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${full ? '#F1F4FC' : '#E9EEFA'}"/>
      <stop offset="1" stop-color="${full ? '#CBD5EE' : '#E9EEFA'}"/>
    </linearGradient>
    <linearGradient id="${id('shine')}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.14"/>
      <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="${m}" y="${m}" width="${s}" height="${s}" rx="${r}" fill="url(#${id('bg')})"/>
  ${full && tile === 'round' ? `<rect x="${m}" y="${m}" width="${s}" height="${s}" rx="${r}" fill="url(#${id('shine')})"/>
  <rect x="${m + 1.5}" y="${m + 1.5}" width="${s - 3}" height="${s - 3}" rx="${r - 1.5}" fill="none" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="3"/>` : ''}
  <g${art ? ` transform="${art}"` : ''}>
    <path d="M92 222 V380 C150 368 214 374 256 404 C298 374 362 368 420 380 V222" fill="none" stroke="${BRAND.gold}" stroke-width="${full ? 14 : 22}" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M256 236 C214 206 156 196 100 204 V362 C156 354 214 362 256 390 Z" fill="url(#${id('pl')})"/>
    <path d="M256 236 C298 206 356 196 412 204 V362 C356 354 298 362 256 390 Z" fill="url(#${id('pr')})"/>
    ${full ? `<path d="M256 236 V390" stroke="${BRAND.navy}" stroke-opacity="0.18" stroke-width="4"/>` : ''}
    <path d="M256 58 C294 102 326 136 326 182 C326 222 295 250 256 250 C217 250 186 222 186 182 C186 150 203 127 220 108 C222 133 233 150 248 156 C240 122 240 92 256 58 Z" fill="url(#${id('flame')})"/>
    ${tiny ? '' : `<path d="M256 122 C264 142 284 166 284 192 L274 236 H238 L228 192 C228 166 248 142 256 122 Z" fill="${BRAND.cream}"/>`}
    ${full ? `<path d="M256 136 V188" stroke="${BRAND.goldDeep}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="256" cy="198" r="9" fill="${BRAND.goldDeep}"/>` : ''}
  </g>
</svg>`;
}
