#!/usr/bin/env node
/**
 * The IlmForge app icon: an open book with the forge's flame rising from it,
 * on the brand's navy tile. No text and no small details: it has to read at
 * 16 pixels on a taskbar and at 48 on a desktop shortcut.
 *
 * Each size is drawn by Chromium from the SVG (the small sizes from a
 * simpler, heavier version), not shrunk from a big picture, so every size is
 * sharp. Writes:
 *   build/icon.svg   the design (512 x 512)
 *   build/icon.png   512 x 512, for electron-builder
 *   build/icon.ico   16-256, the Windows exe, installer and shortcut icon
 *   pages/icon.png   256 x 256, the splash / setup / licence pages
 *   pages/icon.ico   16-256, the window and taskbar icon on Windows
 *
 *   node scripts/make-icon.js
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
function svg({ small = false, tiny = false } = {}) {
  // Small sizes: the tile fills more of the square, the strokes are heavier,
  // and the details that turn to mud (inner flame, page tint) go.
  const m = tiny ? 0 : small ? 8 : 28;
  const r = tiny ? 96 : small ? 104 : 112;
  const s = 512 - 2 * m;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="#2A4BA8"/>
      <stop offset="0.55" stop-color="#1B2F6E"/>
      <stop offset="1" stop-color="#0E1A45"/>
    </linearGradient>
    <linearGradient id="flame" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFE48F"/>
      <stop offset="0.5" stop-color="#F7B814"/>
      <stop offset="1" stop-color="#E5780A"/>
    </linearGradient>
    <linearGradient id="pl" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="1" stop-color="${small ? '#FFFFFF' : '#E4EAF8'}"/>
    </linearGradient>
    <linearGradient id="pr" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${small ? '#E9EEFA' : '#F1F4FC'}"/>
      <stop offset="1" stop-color="${small ? '#E9EEFA' : '#CBD5EE'}"/>
    </linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.14"/>
      <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="${m}" y="${m}" width="${s}" height="${s}" rx="${r}" fill="url(#bg)"/>
  ${small ? '' : `<rect x="${m}" y="${m}" width="${s}" height="${s}" rx="${r}" fill="url(#shine)"/>
  <rect x="${m + 1.5}" y="${m + 1.5}" width="${s - 3}" height="${s - 3}" rx="${r - 1.5}" fill="none" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="3"/>`}

  <!-- the book's page edges, in gold -->
  <path d="M92 222 V380 C150 368 214 374 256 404 C298 374 362 368 420 380 V222"
        fill="none" stroke="#F2B21B" stroke-width="${small ? 22 : 14}" stroke-linejoin="round" stroke-linecap="round"/>
  <!-- the two pages -->
  <path d="M256 236 C214 206 156 196 100 204 V362 C156 354 214 362 256 390 Z" fill="url(#pl)"/>
  <path d="M256 236 C298 206 356 196 412 204 V362 C356 354 298 362 256 390 Z" fill="url(#pr)"/>
  ${small ? '' : `<path d="M256 236 V390" stroke="#1B2F6E" stroke-opacity="0.18" stroke-width="4"/>`}

  <!-- the flame -->
  <path d="M256 62 C292 104 322 136 322 180 C322 218 293 244 256 244 C219 244 190 218 190 180 C190 150 206 128 222 110 C224 134 234 150 248 156 C240 124 240 94 256 62 Z" fill="url(#flame)"/>
  ${small ? '' : `<path d="M256 140 C272 160 286 174 286 196 C286 216 273 230 256 230 C239 230 226 216 226 196 C226 176 242 162 256 140 Z" fill="#FFF3C4"/>`}
</svg>`;
}

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

/* An .ico of PNG images (Windows Vista and later read PNG entries). */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ deviceScaleFactor: 1 });
  const render = async (size) => {
    const variant = size <= 20 ? { small: true, tiny: true } : size <= 48 ? { small: true } : {};
    const markup = svg(variant).replace('width="512" height="512"', `width="${size}" height="${size}"`);
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${markup}</body></html>`);
    return page.locator('svg').screenshot({ omitBackground: true });
  };
  const pngs = [];
  for (const size of ICO_SIZES) pngs.push({ size, data: await render(size) });
  const big = await render(512);
  await b.close();

  const file = ico(pngs);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.svg'), svg());
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), big);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), file);
  fs.writeFileSync(path.join(ROOT, 'pages', 'icon.png'), pngs.find((p) => p.size === 256).data);
  fs.writeFileSync(path.join(ROOT, 'pages', 'icon.ico'), file);
  console.log(`icon: ${ICO_SIZES.join(', ')} px; build/icon.ico ${file.length} bytes`);
})().catch((e) => { console.error(e); process.exit(1); });
