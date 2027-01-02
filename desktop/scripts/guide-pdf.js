/**
 * A guide in Markdown → a printable PDF in docs/.
 *
 *   node scripts/guide-pdf.js              OFFLINE_GUIDE.md → docs/IlmForge-Offline-Setup-Guide.pdf
 *                                          (the release page and the online app's "Setup guide (PDF)")
 *   node scripts/guide-pdf.js usb-reader   USB_READER_GUIDE.md → docs/IlmForge-USB-Fingerprint-Reader-Guide.pdf,
 *                                          also copied to frontend/public/guides/ (the reader panel's link)
 *   node scripts/guide-pdf.js connector    CONNECTOR_GUIDE.md → docs/IlmForge-Biometric-Connector-Guide.pdf,
 *                                          also copied to frontend/public/guides/ (Add machine → USB reader)
 *
 * The Markdown is the one source; this turns the few kinds of block it uses
 * (headings, paragraphs, lists, tables, code, quotes) into a printable page
 * and prints it with Chromium (Playwright, a dev dependency).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
// The PDF names stay IlmForge-*.pdf: installed apps and connectors open them
// by that name.
const GUIDES = {
  offline: {
    src: 'OFFLINE_GUIDE.md', pdf: 'IlmForge-Offline-Setup-Guide.pdf', short: 'setup guide',
    title: 'Setup guide: without internet, with SQL Server',
    sub: 'Download · install · activate · set up the school · other computers · backups · the SQL Server copy · updates',
  },
  'usb-reader': {
    src: 'USB_READER_GUIDE.md', pdf: 'IlmForge-USB-Fingerprint-Reader-Guide.pdf', short: 'USB fingerprint reader',
    title: 'USB fingerprint reader on Daffodils ERP Desktop (ZKTeco Live20R)',
    sub: "ZKTeco's driver · computer settings · connect · enrol fingers · every day · problems",
    copyTo: path.join('frontend', 'public', 'guides'),
  },
  connector: {
    src: 'CONNECTOR_GUIDE.md', pdf: 'IlmForge-Biometric-Connector-Guide.pdf', short: 'setup guide',
    title: 'USB fingerprint reader with Daffodils ERP online',
    sub: 'Which option · what to buy · driver · install · pair · enrol · every day · Visitor Desk · problems',
    copyTo: path.join('frontend', 'public', 'guides'),
    product: 'Daffodils Biometric Connector',
    // For every version from 1.1.0: the guide does not change with each release.
    version: () => '1.1.0 and later',
  },
};
const name = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'offline';
const G = GUIDES[name];
if (!G) { console.error(`No guide "${name}": use one of ${Object.keys(GUIDES).join(', ')}`); process.exit(2); }
const SRC = path.join(ROOT, G.src);
const OUT = path.join(ROOT, 'docs', G.pdf);
const version = G.version ? G.version() : require('../package.json').version;
const product = G.product || 'Daffodils ERP Desktop';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
function inline(s) {
  const codes = [];
  let t = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = esc(t)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, href) => `<a href="${href}">${text}</a>`);
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

function render(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  let i = 0;
  const rtl = (s) => (/[؀-ۿ]/.test(s) && !/[A-Za-z]{4,}.*[A-Za-z]{4,}.*[A-Za-z]{4,}/.test(s) ? ' dir="rtl" class="ur"' : /[؀-ۿ]/.test(s) ? ' class="mixed"' : '');
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,4}) (.*)$/.exec(line))) {
      const n = m[1].length;
      out.push(`<h${n} id="${slug(m[2])}"${rtl(m[2])}>${inline(m[2])}</h${n}>`);
      i++; continue;
    }
    if (/^---+$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (line.startsWith('```')) {
      const body = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push(`<table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (line.startsWith('>')) {
      const body = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(body.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\s*(\d+\.|-) /.test(line)) {
      // A list, with items continued on indented lines and lists inside.
      const items = [];
      const ordered = /^\s*\d+\./.test(line);
      while (i < lines.length && (/^(\d+\.|-) /.test(lines[i]) || (/^\s+\S/.test(lines[i]) && items.length))) {
        if (/^(\d+\.|-) /.test(lines[i])) items.push([lines[i].replace(/^(\d+\.|-) /, '')]);
        else items[items.length - 1].push(lines[i]);
        i++;
      }
      const li = items.map((parts) => {
        const [first, ...rest] = parts;
        // A line under a list inside continues that inner item when indented as far as its text.
        const nested = [];
        const cont = [];
        let depth = 0;
        for (const r of rest) {
          const m = /^(\s+)(\d+\.|-) /.exec(r);
          if (m) { nested.push(r); depth = m[0].length; } else if (nested.length && /^\s*/.exec(r)[0].length >= depth) nested[nested.length - 1] += ` ${r.trim()}`;
          else cont.push(r.trim());
        }
        let html = inline([first, ...cont].join(' '));
        if (nested.length) {
          const nOrdered = /^\s+\d+\./.test(nested[0]);
          html += `<${nOrdered ? 'ol' : 'ul'}>${nested.map((n) => `<li>${inline(n.replace(/^\s+(\d+\.|-) /, ''))}</li>`).join('')}</${nOrdered ? 'ol' : 'ul'}>`;
        }
        return `<li>${html}</li>`;
      });
      out.push(`<${ordered ? 'ol' : 'ul'}>${li.join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4} |```|\||>|---+$|\s*(\d+\.|-) )/.test(lines[i])) para.push(lines[i++]);
    const text = para.join(' ');
    out.push(`<p${rtl(text)}>${inline(text)}</p>`);
  }
  return out.join('\n');
}

const CSS = `
@page { size: A4; margin: 16mm 15mm 18mm; }
* { box-sizing: border-box; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1e293b; }
.cover { background: #12306f; color: #fff; border-radius: 10px; padding: 26px 28px; margin-bottom: 18px; }
.cover .tag { color: #f7c744; font-size: 9pt; letter-spacing: .12em; text-transform: uppercase; font-weight: 700; }
.cover h1 { font-size: 22pt; margin: 6px 0 2px; color: #fff; border: 0; }
.cover p { margin: 0; color: #cbd5e1; }
h1 { font-size: 18pt; color: #12306f; margin: 0 0 6px; }
h2 { font-size: 14pt; color: #12306f; border-bottom: 2px solid #1d45a0; padding-bottom: 3px; margin: 20px 0 8px; break-after: avoid; }
h3 { font-size: 11.5pt; color: #1d45a0; margin: 14px 0 6px; break-after: avoid; }
h4 { font-size: 10.5pt; margin: 10px 0 4px; }
p { margin: 0 0 8px; }
.ur, .mixed { font-family: 'Segoe UI', 'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', Arial, sans-serif; }
.ur { text-align: right; font-size: 12pt; line-height: 1.9; }
ul, ol { margin: 0 0 8px; padding-left: 20px; }
li { margin: 2px 0; }
table { border-collapse: collapse; width: 100%; margin: 6px 0 10px; font-size: 9.5pt; break-inside: auto; }
tr { break-inside: avoid; }
th { background: #eef3fc; color: #1d45a0; text-align: left; }
th, td { border: 1px solid #cbd5e1; padding: 5px 7px; vertical-align: top; }
code { font-family: Consolas, 'Cascadia Mono', monospace; font-size: 9pt; background: #f1f5f9; padding: 0 3px; border-radius: 3px; }
pre { background: #0f172a; color: #e2e8f0; border-radius: 6px; padding: 10px 12px; font-size: 8.6pt; line-height: 1.45; white-space: pre-wrap; word-break: break-all; break-inside: avoid; }
pre code { background: none; color: inherit; padding: 0; }
blockquote { margin: 8px 0; padding: 8px 12px; background: #fffbeb; border-left: 4px solid #f59e0b; color: #78350f; break-inside: avoid; }
hr { border: 0; border-top: 1px solid #e2e8f0; margin: 14px 0; }
a { color: #1d45a0; }
`;

(async () => {
  const md = fs.readFileSync(SRC, 'utf8');
  const body = render(md.replace(/^# .*\n/, '')); // the cover has the title
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(product)}: ${esc(G.short)}</title><style>${CSS}</style></head><body>
<div class="cover"><div class="tag">${esc(product)} ${version}</div><h1>${esc(G.title)}</h1><p>${esc(G.sub)}</p></div>
${body}</body></html>`;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await page.pdf({
    path: OUT, format: 'A4', printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: `<div style="font-size:8px;color:#64748b;width:100%;padding:0 15mm;display:flex;justify-content:space-between"><span>${esc(product)} ${version} — ${esc(G.short)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    margin: { top: '16mm', bottom: '18mm', left: '15mm', right: '15mm' },
  });
  if (process.argv.includes('--html')) fs.writeFileSync(OUT.replace(/\.pdf$/, '.html'), html);
  await browser.close();
  console.log(`${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
  if (G.copyTo) {
    const copy = path.join(ROOT, G.copyTo, G.pdf);
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.copyFileSync(OUT, copy);
    console.log(`copied to ${path.relative(ROOT, copy)}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
