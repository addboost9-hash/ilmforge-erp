/**
 * The Daffodils Foundation mark: the school's DD monogram (a D and a mirrored
 * D sharing their top and bottom bars, the two bowls crossing into an oval)
 * in royal blue on a daffodil-yellow tile, between two crimson laurel
 * branches, as on the school's crest.
 *
 * One drawing for every place the mark appears: the app's logo (Brand.jsx)
 * and the browser tab and installed-app icons (frontend/public/icons, made
 * from this file by desktop/scripts/make-icon.js). The full crest, with the
 * school's name and its "ERP System" ribbon, is frontend/public/brand/daffodils-crest.svg
 * (pictures of it: daffodils-crest-320.png and -640.png).
 *
 *   markSvg({ detail, tile, size })
 *     detail  'full'  the monogram and both laurels (64 px and up)
 *             'mid'   fewer, bigger leaves (24-48 px)
 *             'tiny'  the monogram only, heavier (16-20 px)
 *     tile    'round'  the yellow rounded tile (app icons, the logo)
 *             'square' yellow to the edges, the mark inside the safe zone
 *                      (Android "maskable" icons, which the phone crops)
 *     size    the width and height written on the <svg> (default 512)
 *     uid     added to the gradient ids, so two marks on one page never
 *             share an id (a hidden copy would otherwise blank the other)
 *
 * Plain JavaScript with no imports, so Node (the icon script) and Vite (the
 * app) both load it.
 */

export const BRAND = {
  name: 'Daffodils Foundation ERP',
  short: 'Daffodils ERP',
  school: 'Daffodils Foundation School',
  tagline: 'Learning for Life',
  motto: 'Non scholae sed vitae discimus',
  // The crest's colours
  blue: '#1D45A0',
  blueDeep: '#12306F',
  yellow: '#F7C744',
  yellowLight: '#FBD96E',
  yellowDeep: '#EDB320',
  red: '#B8143F',
  // The app's own theme (kept: it already matches the crest)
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

const f1 = (n) => Number(n.toFixed(1));

/* The DD monogram, centred on (cx, cy), w × h outside, stroke s. */
function monogram({ cx, cy, w, h, s, color }) {
  const x0 = cx - w / 2 + s / 2, x1 = cx + w / 2 - s / 2;
  const y0 = cy - h / 2 + s / 2, y1 = cy + h / 2 - s / 2;
  const rx = f1(w * 0.30), ry = f1((y1 - y0) / 2), off = w * 0.09;
  const a = f1(cx - off), b = f1(cx + off);
  return `<g fill="none" stroke="${color}" stroke-width="${f1(s)}" stroke-linejoin="miter">
    <path d="M${a},${f1(y0)} H${f1(x0)} V${f1(y1)} H${a}"/>
    <path d="M${b},${f1(y0)} H${f1(x1)} V${f1(y1)} H${b}"/>
    <path d="M${f1(a - s / 2)},${f1(y0)} H${a} A${rx},${ry} 0 0 1 ${a},${f1(y1)} H${f1(a - s / 2)}"/>
    <path d="M${f1(b + s / 2)},${f1(y0)} H${b} A${rx},${ry} 0 0 0 ${b},${f1(y1)} H${f1(b + s / 2)}"/>
  </g>`;
}

/* A laurel branch along a circle from angle a0 to a1 (degrees, 0 = right,
   90 = down), leaves on both sides, smaller towards the tip. */
function laurel({ cx, cy, R, a0, a1, n, leaf, stem, color }) {
  const rad = (d) => (d * Math.PI) / 180;
  const pt = (a, r = R) => [cx + r * Math.cos(rad(a)), cy + r * Math.sin(rad(a))];
  const [sx, sy] = pt(a0), [ex, ey] = pt(a1);
  const dir = a1 > a0 ? 1 : -1;
  let g = `<path d="M${f1(sx)},${f1(sy)} A${R},${R} 0 0 ${dir > 0 ? 1 : 0} ${f1(ex)},${f1(ey)}" fill="none" stroke="${color}" stroke-width="${stem}" stroke-linecap="round"/>`;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.6) / n;
    const a = a0 + (a1 - a0) * t;
    const size = leaf * (1 - 0.42 * t);
    const tangent = a + 90 * dir;
    for (const side of [-1, 1]) {
      const [px, py] = pt(a, R + side * size * 0.55);
      g += `<ellipse cx="${f1(px)}" cy="${f1(py)}" rx="${f1(size)}" ry="${f1(size * 0.36)}" transform="rotate(${f1(tangent - side * 38 * dir)} ${f1(px)} ${f1(py)})" fill="${color}"/>`;
    }
  }
  return g;
}

export function markSvg({ detail = 'full', tile = 'round', size = 512, uid = '' } = {}) {
  const full = detail === 'full';
  const tiny = detail === 'tiny';
  const id = (n) => `dfm-${uid ? `${uid}-` : ''}${detail}-${tile}-${n}`;
  // The tile: a small margin at full size, edge to edge when small.
  const m = tile === 'square' ? 0 : tiny ? 0 : full ? 24 : 8;
  const r = tile === 'square' ? 0 : tiny ? 96 : full ? 116 : 106;
  const s = 512 - 2 * m;
  // A maskable icon is cropped to a circle by some phones: the mark keeps to
  // the middle 80%.
  const art = tile === 'square' ? 'translate(51.2 51.2) scale(0.8)' : '';
  const leaves = tiny ? '' : [
    laurel({ cx: 256, cy: 262, R: 176, a0: 122, a1: 220, n: full ? 6 : 4, leaf: full ? 25 : 31, stem: full ? 5 : 7, color: BRAND.red }),
    laurel({ cx: 256, cy: 262, R: 176, a0: 58, a1: -40, n: full ? 6 : 4, leaf: full ? 25 : 31, stem: full ? 5 : 7, color: BRAND.red }),
  ].join('');
  const dd = tiny
    ? monogram({ cx: 256, cy: 256, w: 372, h: 320, s: 62, color: BRAND.blue })
    : full
      ? monogram({ cx: 256, cy: 258, w: 236, h: 202, s: 31, color: BRAND.blue })
      : monogram({ cx: 256, cy: 258, w: 250, h: 214, s: 38, color: BRAND.blue });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" role="img" aria-label="${BRAND.name}">
  <defs>
    <linearGradient id="${id('bg')}" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="${BRAND.yellowLight}"/>
      <stop offset="0.55" stop-color="${BRAND.yellow}"/>
      <stop offset="1" stop-color="${BRAND.yellowDeep}"/>
    </linearGradient>
    <linearGradient id="${id('shine')}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.28"/>
      <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="${m}" y="${m}" width="${s}" height="${s}" rx="${r}" fill="url(#${id('bg')})"/>
  ${full && tile === 'round' ? `<rect x="${m}" y="${m}" width="${s}" height="${s}" rx="${r}" fill="url(#${id('shine')})"/>
  <rect x="${m + 2}" y="${m + 2}" width="${s - 4}" height="${s - 4}" rx="${r - 2}" fill="none" stroke="${BRAND.blueDeep}" stroke-opacity="0.16" stroke-width="4"/>` : ''}
  <g${art ? ` transform="${art}"` : ''}>
    ${leaves}
    ${dd}
  </g>
</svg>`;
}
