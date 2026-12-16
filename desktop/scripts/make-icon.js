#!/usr/bin/env node
/**
 * Every IlmForge icon, made from the one drawing in
 * frontend/src/components/brand/mark.mjs (an open book, the forge's flame,
 * a qalam's nib at its heart).
 *
 * Each size is drawn by Chromium from the drawing (the small sizes from its
 * simpler, heavier versions), not shrunk from a big picture, so every size
 * is sharp. Writes:
 *
 *   desktop/build/icon.svg   the design (512 x 512)
 *   desktop/build/icon.png   512 x 512, for electron-builder
 *   desktop/build/icon.ico   16-256: the exe, the installer, the shortcut
 *   desktop/pages/icon.png   256 x 256: the splash, setup and licence pages
 *   desktop/pages/icon.ico   16-256: the window and the taskbar
 *
 *   frontend/public/favicon.ico            16, 32, 48: the browser tab
 *   frontend/public/icons/icon.svg         the mark at any size (512 x 512)
 *   frontend/public/icons/icon-NxN.png     the installed app (72-512)
 *   frontend/public/icons/maskable-NxN.png Android, which crops its own shape
 *   frontend/public/apple-touch-icon.png   iPhone / iPad home screen (180)
 *   frontend/public/og-image.jpg           1200 x 630: the picture a shared
 *                                          link shows (WhatsApp, Facebook, X)
 *
 *   node scripts/make-icon.js        (npm run icon)
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const DESKTOP = path.join(__dirname, '..');
const PUBLIC = path.join(DESKTOP, '..', 'frontend', 'public');
const MARK = path.join(DESKTOP, '..', 'frontend', 'src', 'components', 'brand', 'mark.mjs');

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const FAVICON_SIZES = [16, 32, 48];
const PWA_SIZES = [72, 96, 128, 144, 152, 192, 384, 512];
const MASKABLE_SIZES = [192, 512];

/* An .ico of PNG images (Windows Vista and later, and every browser, read them). */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

// The card a shared link shows: the mark, the name, what it does.
const ogCard = (mark) => `<html><body style="margin:0">
<div style="width:1200px;height:630px;box-sizing:border-box;padding:0 84px;display:flex;align-items:center;gap:64px;
  font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#fff;
  background:radial-gradient(circle at 18% 30%,#2A4BA8 0,transparent 55%),linear-gradient(135deg,#1B2F6E,#0E1A45)">
  <div style="flex-shrink:0;filter:drop-shadow(0 24px 48px rgba(0,0,0,.35))">${mark}</div>
  <div>
    <div style="font-size:92px;font-weight:800;letter-spacing:-2px;line-height:1">IlmForge</div>
    <div style="font-size:34px;font-weight:600;color:#F7B814;margin:18px 0 30px">School management for Pakistan</div>
    <div style="font-size:24px;line-height:1.55;color:rgba(255,255,255,.82)">Admissions · Fee vouchers &amp; online payments<br>Fingerprint attendance · Exams · Payroll<br>Parent, teacher &amp; student portals</div>
    <div style="font-size:20px;margin-top:30px;color:rgba(255,255,255,.55);letter-spacing:.5px">Ilm Ko Asaan Banaye</div>
  </div>
</div></body></html>`;

(async () => {
  const { markSvg, detailFor } = await import(pathToFileURL(MARK).href);
  const b = await chromium.launch();
  const page = await b.newPage({ deviceScaleFactor: 1 });
  const cache = new Map();
  const render = async (size, tile = 'round') => {
    const key = `${size}-${tile}`;
    if (!cache.has(key)) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<html><body style="margin:0;background:transparent">${markSvg({ detail: detailFor(size), tile, size })}</body></html>`);
      cache.set(key, await page.locator('svg').screenshot({ omitBackground: tile === 'round' }));
    }
    return cache.get(key);
  };
  const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };

  // Desktop
  // One page draws one size at a time.
  const sizes = [];
  for (const size of ICO_SIZES) sizes.push({ size, data: await render(size) });
  const icoFile = ico(sizes);
  write(path.join(DESKTOP, 'build', 'icon.svg'), markSvg());
  write(path.join(DESKTOP, 'build', 'icon.png'), await render(512));
  write(path.join(DESKTOP, 'build', 'icon.ico'), icoFile);
  write(path.join(DESKTOP, 'pages', 'icon.png'), await render(256));
  write(path.join(DESKTOP, 'pages', 'icon.ico'), icoFile);

  // Web
  const fav = [];
  for (const size of FAVICON_SIZES) fav.push({ size, data: await render(size) });
  write(path.join(PUBLIC, 'favicon.ico'), ico(fav));
  write(path.join(PUBLIC, 'icons', 'icon.svg'), markSvg());
  for (const size of PWA_SIZES) write(path.join(PUBLIC, 'icons', `icon-${size}x${size}.png`), await render(size));
  for (const size of MASKABLE_SIZES) write(path.join(PUBLIC, 'icons', `maskable-${size}x${size}.png`), await render(size, 'square'));
  write(path.join(PUBLIC, 'apple-touch-icon.png'), await render(180, 'square'));

  // The link preview card.
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(ogCard(markSvg({ size: 300 })));
  write(path.join(PUBLIC, 'og-image.jpg'), await page.screenshot({ type: 'jpeg', quality: 90 }));

  await b.close();
  console.log(`icons: desktop ${ICO_SIZES.join('/')} px; web favicon, ${PWA_SIZES.length} app sizes, ${MASKABLE_SIZES.length} maskable, apple-touch`);
})().catch((e) => { console.error(e); process.exit(1); });
