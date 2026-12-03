/**
 * Text from photos of typed or printed pages (OCR), read on this device with
 * Tesseract: free, no AI key, nothing sent to a server. Best for papers typed
 * in Word or InPage and printed, and for book pages; handwriting needs the AI.
 *
 *   readPages([{ dataUrl }], { lang: 'eng' | 'urd' | 'eng+urd', onProgress })
 *     -> [text of each page]
 *
 * Tesseract is loaded only when used. Its program and the language's data
 * (a few MB, more for Urdu) come from the jsDelivr CDN the first time and
 * are kept by the browser after that. Each photo is first evened out (the
 * paper made white, shade and dim corners taken off), which phone photos
 * need for a clean reading.
 */

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('A page could not be opened. Use a JPG or PNG photo.'));
  img.src = src;
});

/* The photo in grey with the light evened out: each pixel against the paper around it. */
export async function evenOut(dataUrl) {
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth; const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  // The paper's own light: the photo shrunk (which averages it) and grown back smooth.
  const sw = Math.max(1, Math.round(w / 28)); const sh = Math.max(1, Math.round(h / 28));
  const small = document.createElement('canvas');
  small.width = sw; small.height = sh;
  const sctx = small.getContext('2d');
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, 0, 0, sw, sh);
  const bg = document.createElement('canvas');
  bg.width = w; bg.height = h;
  const bctx = bg.getContext('2d', { willReadFrequently: true });
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(small, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  const light = bctx.getImageData(0, 0, w, h).data;
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    const b = light[i] * 0.299 + light[i + 1] * 0.587 + light[i + 2] * 0.114;
    const v = Math.max(0, Math.min(255, (g / Math.max(b, 1)) * 255 * 1.08));
    d[i] = v; d[i + 1] = v; d[i + 2] = v;
  }
  ctx.putImageData(px, 0, 0);
  return canvas;
}

export async function readPages(pages, { lang = 'eng', onProgress } = {}) {
  let createWorker;
  try {
    ({ createWorker } = await import('tesseract.js'));
  } catch {
    throw new Error('The text reader could not be loaded. Check the internet connection and try again.');
  }
  let page = 0;
  let worker;
  try {
    worker = await createWorker(lang, 1, {
      logger: (m) => { if (onProgress && m?.status) onProgress({ page, pages: pages.length, status: m.status, progress: m.progress || 0 }); },
    });
  } catch {
    throw new Error('The text reader could not get its language files. It needs the internet the first time: check the connection and try again.');
  }
  try {
    // Several spaces between options stay, so "a) …   b) …" is split right.
    await worker.setParameters({ preserve_interword_spaces: '1' });
    const out = [];
    for (let i = 0; i < pages.length; i += 1) {
      page = i;
      const { data } = await worker.recognize(await evenOut(pages[i].dataUrl));
      out.push(String(data?.text || '').trim());
    }
    return out;
  } finally {
    await worker.terminate().catch(() => {});
  }
}

/* The reader's stage in words, for the progress line. */
export function progressWords({ page, pages, status, progress }) {
  const pct = Math.round((progress || 0) * 100);
  if (/recogniz/i.test(status)) return `Reading page ${page + 1} of ${pages}… ${pct}%`;
  if (/traineddata|language/i.test(status)) return `Getting the language file (the first time only)… ${pct}%`;
  return 'Getting the text reader ready…';
}
