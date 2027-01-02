/**
 * New versions of Daffodils ERP.
 *
 * Each version is published on GitHub (Releases of the Daffodils ERP repository,
 * tag desktop-v<version>) with its installer and a SHA256SUMS.txt file. The
 * app asks GitHub for the newest one, downloads the installer, checks it
 * against SHA256SUMS.txt, makes a backup, starts the installer and closes so
 * the installer can replace it. The school's data folder is never touched by
 * installing (the database is brought up to the new version, with a backup
 * first, when the new version starts).
 *
 * With no internet: copy DaffodilsERP-Setup-<version>.exe to this computer (a USB
 * drive) and choose "Install an update from a file".
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app } = require('electron');
const paths = require('./paths');
const log = require('./log');

const REPO = process.env.ILMFORGE_UPDATE_REPO || 'addboost9-hash/ilmforge-erp';
const API = process.env.ILMFORGE_UPDATE_API || 'https://api.github.com';
const TAG = 'desktop-v';
// DaffodilsERP-Setup-3.9.0.exe; versions before 3.9.0 were IlmForge-Setup-….exe
// (and each release still carries that name too, for the older apps).
// A browser saves a second copy as "… (1).exe": that is the same installer.
const INSTALLER = /^(?:DaffodilsERP|IlmForge)-Setup-(\d+\.\d+\.\d+)(?: ?\(\d+\))?\.exe$/i;
const HEADERS = { accept: 'application/vnd.github+json', 'user-agent': 'DaffodilsERP-Desktop' };

/* 3.10.0 > 3.9.2 */
function compare(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
}

async function getJson(url) {
  let res;
  try {
    res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw Object.assign(new Error('Could not reach GitHub to check for updates. Check the internet connection, or install an update from a file.'), { offline: true, detail: e.message });
  }
  if (res.status === 403 || res.status === 429) throw new Error('GitHub asked to wait before checking again (too many checks from this network). Try again in an hour.');
  if (!res.ok) throw new Error(`GitHub answered ${res.status} while checking for updates.`);
  return res.json();
}

/* The newest published version, and whether it is newer than this one. */
async function check() {
  const list = await getJson(`${API}/repos/${REPO}/releases?per_page=30`);
  const releases = (Array.isArray(list) ? list : [])
    .filter((r) => !r.draft && !r.prerelease && typeof r.tag_name === 'string' && r.tag_name.startsWith(TAG))
    .map((r) => {
      const version = r.tag_name.slice(TAG.length);
      const named = (r.assets || []).filter((a) => INSTALLER.test(a.name) && INSTALLER.exec(a.name)[1] === version);
      const installer = named.find((a) => /^DaffodilsERP-/i.test(a.name)) || named[0];
      const sums = (r.assets || []).find((a) => a.name === 'SHA256SUMS.txt');
      const guide = (r.assets || []).find((a) => /guide.*\.pdf$/i.test(a.name));
      return {
        version,
        name: r.name || `Daffodils ERP ${version}`,
        notes: (r.body || '').slice(0, 6000),
        publishedAt: r.published_at,
        page: r.html_url,
        installer: installer ? { name: installer.name, size: installer.size, url: installer.browser_download_url } : null,
        sums: sums ? sums.browser_download_url : null,
        guide: guide ? guide.browser_download_url : null,
      };
    })
    .filter((r) => /^\d+\.\d+\.\d+$/.test(r.version) && r.installer);
  releases.sort((a, b) => compare(b.version, a.version));
  const latest = releases[0] || null;
  const current = app.getVersion();
  return { current, latest, newer: !!latest && compare(latest.version, current) > 0, checkedAt: new Date().toISOString() };
}

const sha256 = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

/* Download a release's installer, checked against its SHA256SUMS.txt. */
async function download(release, onProgress = () => {}) {
  if (!release || !release.installer) throw new Error('This version has no installer to download.');
  if (!release.sums) throw new Error('This version has no SHA256SUMS.txt, so its installer cannot be checked. Download it from the release page instead.');
  fs.mkdirSync(paths.updatesDir, { recursive: true });
  const target = path.join(paths.updatesDir, release.installer.name);
  const sumsText = await (await fetch(release.sums, { headers: { 'user-agent': HEADERS['user-agent'] }, signal: AbortSignal.timeout(20000) })).text();
  const line = sumsText.split(/\r?\n/).find((l) => l.trim().endsWith(release.installer.name));
  const expected = line ? line.trim().split(/\s+/)[0].toLowerCase() : null;
  if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('SHA256SUMS.txt does not list this installer.');
  if (fs.existsSync(target) && (await sha256(target)) === expected) return target;

  const res = await fetch(release.installer.url, { headers: { 'user-agent': HEADERS['user-agent'] } });
  if (!res.ok || !res.body) throw new Error(`The download failed (GitHub answered ${res.status}).`);
  const total = Number(res.headers.get('content-length')) || release.installer.size || 0;
  const part = `${target}.part`;
  const out = fs.createWriteStream(part);
  let got = 0;
  let last = 0;
  try {
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (Date.now() - last > 250) { last = Date.now(); onProgress({ got, total }); }
    }
    await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
  } catch (e) {
    out.destroy();
    fs.rmSync(part, { force: true });
    throw new Error(`The download stopped: ${e.message}`);
  }
  onProgress({ got, total });
  const actual = await sha256(part);
  if (actual !== expected) {
    fs.rmSync(part, { force: true });
    throw new Error('The downloaded installer is not the one published (its checksum differs). It was deleted; try again.');
  }
  fs.renameSync(part, target);
  // Older downloads are not needed any more.
  for (const f of fs.readdirSync(paths.updatesDir)) if (f !== path.basename(target)) fs.rmSync(path.join(paths.updatesDir, f), { force: true });
  log.app(`update downloaded: ${target}`);
  return target;
}

/* An installer file chosen by the school (from a USB drive). */
function readInstaller(file) {
  const name = path.basename(file);
  const m = INSTALLER.exec(name);
  if (!m) throw new Error(`"${name}" is not a Daffodils ERP installer. Its name looks like DaffodilsERP-Setup-3.9.0.exe.`);
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(2);
  fs.readSync(fd, head, 0, 2, 0);
  fs.closeSync(fd);
  if (head.toString('latin1') !== 'MZ') throw new Error(`"${name}" is not a Windows program; it may be damaged. Copy it again.`);
  const size = fs.statSync(file).size;
  if (size < 30 * 1024 * 1024) throw new Error(`"${name}" is too small to be the whole installer (${Math.round(size / 1048576)} MB); it may not have finished copying.`);
  return { version: m[1], name, size, newer: compare(m[1], app.getVersion()) > 0, same: compare(m[1], app.getVersion()) === 0 };
}

/* Start the installer as an update (--updated: it skips the licence and
   folder pages and keeps the installed folder). Resolves once it has really
   started, so the caller closes the app only then; rejects with a plain
   reason otherwise (an antivirus may have removed the file). */
function launch(file) {
  log.app(`starting the installer ${file}`);
  return new Promise((resolve, reject) => {
    let p;
    try {
      p = spawn(file, ['--updated'], { detached: true, stdio: 'ignore', windowsHide: false });
    } catch (e) {
      reject(new Error(`The installer could not be started (${e.message}). Run it yourself: ${file}`));
      return;
    }
    p.once('error', (e) => {
      log.app(`the installer did not start: ${e.message}`);
      reject(new Error(`The installer could not be started (${e.code || e.message}): an antivirus may have blocked or removed it. Run it yourself from ${file}, or download it again.`));
    });
    p.once('spawn', () => { p.unref(); resolve(); });
  });
}

module.exports = { check, download, readInstaller, launch, compare, REPO };
