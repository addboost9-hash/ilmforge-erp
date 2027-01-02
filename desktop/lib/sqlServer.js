/**
 * The SQL Server copy, from the desktop app's side.
 *
 * The server (backend/src/services/sqlServerCopy.service.js) does the
 * copying; this file keeps the school's choice and its connection string,
 * sealed with Windows' own protection for this Windows user (DPAPI) so the
 * password is never stored as plain text, and runs the jobs that need the
 * server stopped:
 *   - before an update changes the database's tables, take the copy's
 *     triggers out (the update would otherwise refuse);
 *   - bring every record back from SQL Server into a new database when this
 *     computer's database is lost or damaged.
 * It also runs the helper that gets a SQL Server on this computer ready
 * (TCP/IP on, a database, a login for this Windows user), with the
 * administrator permission Windows asks for.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app, safeStorage } = require('electron');
const paths = require('./paths');
const config = require('./config');
const log = require('./log');

const seal = (text) => {
  if (safeStorage.isEncryptionAvailable()) return `dpapi:${safeStorage.encryptString(text).toString('base64')}`;
  return `plain:${Buffer.from(text, 'utf8').toString('base64')}`;
};
const unseal = (stored) => {
  if (!stored) return null;
  try {
    if (stored.startsWith('dpapi:')) return safeStorage.decryptString(Buffer.from(stored.slice(6), 'base64'));
    if (stored.startsWith('plain:')) return Buffer.from(stored.slice(6), 'base64').toString('utf8');
  } catch (e) { log.app(`sql server: the saved connection could not be opened (${e.message})`); }
  return null;
};

function settings() {
  const cfg = config.load();
  let sourceId = cfg.copySourceId;
  if (!sourceId) { sourceId = crypto.randomBytes(12).toString('hex'); config.save({ copySourceId: sourceId }); }
  const s = cfg.sqlServer || {};
  return { enabled: !!s.enabled, shown: s.shown || null, hasSaved: !!s.url, since: s.since || null, sourceId };
}

function remember({ url, shown, enabled }) {
  const s = config.load().sqlServer || {};
  config.save({ sqlServer: { ...s, ...(url ? { url: seal(url) } : {}), ...(shown ? { shown } : {}), enabled: !!enabled, since: enabled ? (s.since || new Date().toISOString()) : s.since || null } });
}
function forget() { config.save({ sqlServer: null }); }
const savedUrl = () => unseal((config.load().sqlServer || {}).url);

/* What the server needs to know at start. */
function env() {
  const s = settings();
  const base = { ILMFORGE_COPY_SOURCE: s.sourceId, ILMFORGE_COMPUTER: os.hostname(), ILMFORGE_APP_VERSION: app.getVersion() };
  if (!s.enabled) return base;
  const url = savedUrl();
  if (!url) return base;
  return { ...base, ILMFORGE_SQLSERVER_URL: url, ILMFORGE_SQLSERVER_SHOWN: JSON.stringify(s.shown || null) };
}

/* A job of backend/src/sqlServerCopy.cli.js (with the app's own Node). */
function runJob(job, extraEnv, onProgress = () => {}) {
  return new Promise((resolve) => {
    const childEnv = { ...process.env, ...extraEnv, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production', PRISMA_HIDE_UPDATE_MESSAGE: '1', CHECKPOINT_DISABLE: '1' };
    if (fs.existsSync(paths.queryEngine)) childEnv.PRISMA_QUERY_ENGINE_LIBRARY = paths.queryEngine;
    delete childEnv.NODE_OPTIONS;
    const p = spawn(process.execPath, [paths.copyCli, job], { env: childEnv, cwd: paths.backendDir, windowsHide: true });
    let out = '';
    let result = null;
    let failed = null;
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const m = /^(PROGRESS|RESULT|FAILED) (.*)$/.exec(line);
        if (!m) { out += `${line}\n`; continue; }
        let data = null;
        try { data = JSON.parse(m[2]); } catch { data = null; }
        if (m[1] === 'PROGRESS') onProgress(data);
        else if (m[1] === 'RESULT') result = data;
        else failed = data;
      }
    });
    p.stderr.on('data', (d) => { out += d.toString(); log.write('db', d.toString()); });
    p.on('error', (e) => resolve({ ok: false, message: e.message }));
    p.on('close', (code) => {
      if (code === 0 && result) resolve({ ok: true, result });
      else resolve({ ok: false, message: (failed && failed.message) || out.trim().split('\n').slice(-1)[0] || `stopped (code ${code})`, kind: failed && failed.kind, detail: (failed && failed.detail) || out.slice(-1500) });
    });
  });
}

const fileUrl = (f) => `file:${f.replace(/\\/g, '/')}`;

/* Before `prisma db push` changes the tables: no triggers in the way. */
async function detachForUpdate() {
  const r = await runJob('detach', { DATABASE_URL: fileUrl(paths.dbFile) });
  if (!r.ok) throw new Error(`The SQL Server copy's change list could not be taken out of the database before the update: ${r.message}`);
  if (r.result.triggers) log.app(`sql server: took ${r.result.triggers} change triggers out before the update`);
  return r.result;
}

/**
 * Every record back from SQL Server, into a new database file. The caller
 * stops the server first and starts it again after. Returns the counts; the
 * current database (if any) is kept beside it, renamed.
 *   url: the connection (Prisma's form)
 *   pushSchema(file): makes an empty database of this version at file
 */
async function restoreInto({ url, pushSchema, onProgress = () => {}, copyDb }) {
  const s = settings();
  const fresh = path.join(paths.dataDir, 'ilmforge.from-sql-server.db');
  for (const ext of ['', '-wal', '-shm', '-journal']) fs.rmSync(fresh + ext, { force: true });
  onProgress({ step: 'Making an empty database for this version…' });
  await pushSchema(fresh);
  onProgress({ step: 'Reading every record from SQL Server…' });
  const r = await runJob('restore', {
    DATABASE_URL: fileUrl(fresh),
    ILMFORGE_SQLSERVER_URL: url,
    ILMFORGE_COPY_SOURCE: s.sourceId,
    ILMFORGE_COMPUTER: os.hostname(),
    ILMFORGE_APP_VERSION: app.getVersion(),
  }, (p) => onProgress({ step: `Bringing back ${p.table}… ${p.rows.toLocaleString()} records so far`, ...p }));
  if (!r.ok) {
    for (const ext of ['', '-wal', '-shm', '-journal']) fs.rmSync(fresh + ext, { force: true });
    throw Object.assign(new Error(r.message), { kind: r.kind, detail: r.detail });
  }
  // The database there now (damaged or not) is kept, renamed, never deleted.
  let kept = null;
  if (fs.existsSync(paths.dbFile)) {
    kept = path.join(paths.backupsDir, `replaced-by-sql-server-copy-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.ilmbackup`);
    try { copyDb(paths.dbFile, kept); } catch (e) { log.app(`sql server: could not keep the old database (${e.message})`); kept = null; }
  }
  for (const ext of ['-wal', '-shm', '-journal']) fs.rmSync(paths.dbFile + ext, { force: true });
  fs.copyFileSync(fresh, paths.dbFile);
  for (const ext of ['', '-wal', '-shm', '-journal']) fs.rmSync(fresh + ext, { force: true });
  log.app(`sql server: ${r.result.total} records brought back from the copy`);
  return { ...r.result, kept };
}

/**
 * The helper that gets SQL Server on this computer ready for Daffodils ERP. It
 * runs as administrator (Windows asks), turns TCP/IP on at a fixed port,
 * creates the database and gives this Windows user a login that owns it.
 * Its result comes back in a small file (no passwords in it).
 */
function prepareThisComputer({ instance = '', port = 1433, database = 'IlmForge', openFirewall = false, sqlLogin = '' } = {}) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ ok: false, message: 'Only on Windows.' });
    if (!fs.existsSync(paths.sqlServerHelper)) return resolve({ ok: false, message: 'The SQL Server helper is missing from this installation.' });
    const resultFile = path.join(os.tmpdir(), `ilmforge-sqlserver-${crypto.randomBytes(6).toString('hex')}.json`);
    const who = `${process.env.USERDOMAIN || os.hostname()}\\${process.env.USERNAME || os.userInfo().username}`;
    const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
    const args = [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', `"${paths.sqlServerHelper}"`,
      '-AppUser', `"${who}"`, '-Database', `"${database}"`, '-Port', String(Number(port) || 1433), '-ResultFile', `"${resultFile}"`,
      ...(instance ? ['-Instance', `"${instance}"`] : []),
      ...(openFirewall ? ['-OpenFirewall'] : []),
      ...(sqlLogin ? ['-SqlLogin', `"${sqlLogin}"`] : []),
    ];
    // Start-Process -Verb RunAs: Windows shows its "allow changes?" box.
    const command = `try { $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList ${q(args.join(' '))}; exit $p.ExitCode } catch { Write-Output $_.Exception.Message; exit 1223 }`;
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => { out += d.toString(); });
    p.stderr.on('data', (d) => { out += d.toString(); });
    p.on('close', (code) => {
      let result = null;
      try { result = JSON.parse(fs.readFileSync(resultFile, 'utf8').replace(/^﻿/, '')); } catch { result = null; }
      fs.rmSync(resultFile, { force: true });
      log.app(`sql server helper: exit ${code} ${result ? JSON.stringify({ ok: result.ok, message: result.message, server: result.server, steps: (result.steps || []).length }) : out.trim().slice(0, 300)}`);
      if (result) return resolve(result);
      if (code === 1223 || /canceled by the user|cancelled/i.test(out)) return resolve({ ok: false, message: 'Windows did not get permission (the administrator box was closed or refused). Nothing was changed.' });
      resolve({ ok: false, message: out.trim().split('\n').slice(-1)[0] || `The helper stopped (code ${code}).` });
    });
  });
}

module.exports = { settings, remember, forget, savedUrl, env, detachForUpdate, restoreInto, prepareThisComputer, seal, unseal };
