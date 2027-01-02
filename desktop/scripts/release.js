/**
 * Publish this version of Daffodils ERP Desktop on GitHub Releases, where the
 * app's "Check for updates" and the online app's download button find it.
 *
 *   npm run dist                      (makes dist/DaffodilsERP-Setup-<version>.exe)
 *   npm run release -- --dry-run      (checks everything, publishes nothing)
 *   GITHUB_TOKEN=… npm run release    (publishes)
 *
 * The release is tagged desktop-v<version> on the commit checked out now and
 * carries:
 *   DaffodilsERP-Setup-<version>.exe   the installer (what the app downloads)
 *   DaffodilsERP-Setup.exe             the same file under a fixed name, for
 *                                      .../releases/latest/download/DaffodilsERP-Setup.exe
 *   IlmForge-Setup-<version>.exe       the same file again under the old name:
 *   IlmForge-Setup.exe                 apps before 3.9.0 look only for that name
 *                                      when they check for updates, and older
 *                                      guides and links point to it
 *   IlmForge-Offline-Setup-Guide.pdf   the step-by-step guide (docs/)
 *   SHA256SUMS.txt                     checksums the app checks downloads against
 * Its text is this version's section of desktop/RELEASE-NOTES.md.
 *
 * The token is read from the environment only, never written anywhere.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const DESKTOP = path.resolve(__dirname, '..');
const ROOT = path.resolve(DESKTOP, '..');
const REPO = process.env.ILMFORGE_UPDATE_REPO || 'addboost9-hash/ilmforge-erp';
const dry = process.argv.includes('--dry-run');
const version = require(path.join(DESKTOP, 'package.json')).version;
const tag = `desktop-v${version}`;

const fail = (m) => { console.error(`\n✗ ${m}`); process.exit(1); };
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function notes() {
  const file = path.join(DESKTOP, 'RELEASE-NOTES.md');
  if (!fs.existsSync(file)) fail('desktop/RELEASE-NOTES.md is missing');
  const text = fs.readFileSync(file, 'utf8');
  const m = new RegExp(`^## ${version.replace(/\./g, '\\.')}\\b[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(text);
  if (!m || !m[1].trim()) fail(`desktop/RELEASE-NOTES.md has no section "## ${version}"`);
  return m[1].trim();
}

async function gh(method, url, { token, body, headers = {} } = {}) {
  const res = await fetch(url, {
    method,
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'DaffodilsERP-Release', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', ...headers },
    body,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, ok: res.ok, json, text };
}

(async () => {
  const installer = path.join(DESKTOP, 'dist', `DaffodilsERP-Setup-${version}.exe`);
  const guide = path.join(ROOT, 'docs', 'IlmForge-Offline-Setup-Guide.pdf');
  if (!fs.existsSync(installer)) fail(`${path.relative(ROOT, installer)} is missing: run npm run dist first`);
  if (!fs.existsSync(guide)) fail(`${path.relative(ROOT, guide)} is missing`);
  const out = path.join(DESKTOP, 'dist', 'release');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const files = [
    [installer, `DaffodilsERP-Setup-${version}.exe`],
    [installer, 'DaffodilsERP-Setup.exe'],
    [installer, `IlmForge-Setup-${version}.exe`],
    [installer, 'IlmForge-Setup.exe'],
    [guide, 'IlmForge-Offline-Setup-Guide.pdf'],
  ];
  for (const [from, name] of files) fs.copyFileSync(from, path.join(out, name));
  const sums = files.map(([, name]) => `${sha256(path.join(out, name))}  ${name}`).join('\n');
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), `${sums}\n`);
  const assets = [...files.map(([, name]) => name), 'SHA256SUMS.txt'];
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const body = notes();

  console.log(`Daffodils ERP Desktop ${version} → ${REPO}, tag ${tag} on ${commit.slice(0, 7)}`);
  for (const a of assets) console.log(`  ${a.padEnd(36)} ${(fs.statSync(path.join(out, a)).size / 1048576).toFixed(1)} MB`);
  console.log(`\n${sums}\n\n--- notes ---\n${body}\n`);
  if (dry) { console.log('Dry run: nothing published.'); return; }

  const token = process.env.GITHUB_TOKEN;
  if (!token) fail('Set GITHUB_TOKEN (for this command only) to publish.');
  const api = `https://api.github.com/repos/${REPO}`;
  const existing = await gh('GET', `${api}/releases/tags/${tag}`, { token });
  if (existing.status === 200) fail(`Release ${tag} already exists: ${existing.json.html_url}. Raise the version in desktop/package.json for a new release.`);
  const made = await gh('POST', `${api}/releases`, {
    token,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tag_name: tag, target_commitish: commit, name: `Daffodils ERP Desktop ${version}`, body, draft: true, prerelease: false }),
  });
  if (!made.ok) fail(`GitHub refused to create the release (${made.status}): ${made.text.slice(0, 300)}`);
  const uploadBase = made.json.upload_url.replace(/\{.*$/, '');
  for (const a of assets) {
    const data = fs.readFileSync(path.join(out, a));
    process.stdout.write(`  uploading ${a}… `);
    const r = await gh('POST', `${uploadBase}?name=${encodeURIComponent(a)}`, {
      token, body: data, headers: { 'content-type': a.endsWith('.txt') ? 'text/plain' : a.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream', 'content-length': String(data.length) },
    });
    if (!r.ok) fail(`upload of ${a} failed (${r.status}): ${r.text.slice(0, 300)}. The release is still a draft: ${made.json.html_url}`);
    console.log('done');
  }
  // Published only once every file is up, so nobody downloads half a release.
  const pub = await gh('PATCH', `${api}/releases/${made.json.id}`, { token, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: false, make_latest: 'true' }) });
  if (!pub.ok) fail(`The release was uploaded but could not be published (${pub.status}). Publish the draft by hand: ${made.json.html_url}`);
  console.log(`\n✓ Published: ${pub.json.html_url}`);
})().catch((e) => fail(e.stack || e.message));
