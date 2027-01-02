/**
 * The SQL Server copy (desktop app only).
 *
 * The app keeps working on its SQLite database, as always. When the school
 * gives it a SQL Server database, every record is copied there too and kept
 * up to date within about half a minute, so the school can:
 *   - look at its records with its own SQL queries (SQL Server Management
 *     Studio, Excel, Power BI);
 *   - bring the records back if this computer's database is lost or damaged
 *     (restoreFromCopy, run by the desktop app with the server stopped).
 *
 * How changes are found: triggers on every table of the SQLite database write
 * "table, id" into a small change list (_ilm_copy_log) whenever a record is
 * added, changed or removed. Every cycle reads that list, copies those
 * records as they are now (or removes them from the copy when they are gone)
 * and clears what it copied. When SQL Server cannot be reached the list just
 * grows, and the copy catches up when it can.
 *
 * When everything is copied again (a full copy): the first time; after an
 * update of IlmForge changes the tables; after a backup is restored; when
 * the school asks; when the change list was lost.
 *
 * The copy's tables are made from the app's schema by
 * scripts/sql-server-schema.js (prisma/mssql/).
 */
const fs = require('fs');
const path = require('path');

const LOG = '_ilm_copy_log';
const META = '_ilm_copy_meta';
const TRIGGER_PREFIX = '_ilm_copy_';
const PAGE = 500;
const TOO_MANY_CHANGES = 200000; // more than this waiting: copy everything instead
const EVERY = 20 * 1000;
const LONGEST_WAIT = 5 * 60 * 1000;
const DIR = path.join(__dirname, '..', '..', 'prisma', 'mssql');

const num = (v) => (v == null ? 0 : Number(v));
const quoteId = (name) => {
  if (!/^\w+$/.test(name)) throw new Error(`Unexpected table name ${name}`);
  return name;
};

/* ---------------------------------------------------------------- *
 *  This computer's database (SQLite): the change list and triggers  *
 * ---------------------------------------------------------------- */

async function hasChangeList(db) {
  const r = await db.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${LOG}'`);
  return r.length > 0;
}

async function getMeta(db, key) {
  if (!(await hasChangeList(db))) return null;
  const r = await db.$queryRawUnsafe(`SELECT v FROM "${META}" WHERE k = ?`, key);
  return r[0] ? r[0].v : null;
}
const setMeta = (db, key, value) => (value == null
  ? db.$executeRawUnsafe(`DELETE FROM "${META}" WHERE k = ?`, key)
  : db.$executeRawUnsafe(`INSERT INTO "${META}" (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, key, String(value)));

/* The change list and its triggers. Returns true when the list is new (so
   what changed before it existed is unknown: everything must be copied). */
async function attach(db, tables, { fresh: markFresh = true } = {}) {
  const fresh = !(await hasChangeList(db));
  const sql = [
    `CREATE TABLE IF NOT EXISTS "${LOG}" (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, rid INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS "${META}" (k TEXT PRIMARY KEY, v TEXT)`,
  ];
  if (fresh && markFresh) sql.push(`INSERT OR REPLACE INTO "${META}" (k, v) VALUES ('needFull', '1')`);
  for (const t of tables.map((x) => quoteId(x.name))) {
    const add = (row) => `INSERT INTO "${LOG}" (tbl, rid) VALUES ('${t}', ${row}."id");`;
    sql.push(
      `CREATE TRIGGER IF NOT EXISTS "${TRIGGER_PREFIX}${t}_i" AFTER INSERT ON "${t}" BEGIN ${add('NEW')} END`,
      `CREATE TRIGGER IF NOT EXISTS "${TRIGGER_PREFIX}${t}_u" AFTER UPDATE ON "${t}" BEGIN ${add('NEW')} INSERT INTO "${LOG}" (tbl, rid) SELECT '${t}', OLD."id" WHERE OLD."id" <> NEW."id"; END`,
      `CREATE TRIGGER IF NOT EXISTS "${TRIGGER_PREFIX}${t}_d" AFTER DELETE ON "${t}" BEGIN ${add('OLD')} END`,
    );
  }
  await db.$transaction(sql.map((s) => db.$executeRawUnsafe(s)));
  return fresh;
}

/* Take the triggers and the change list away (the copy is turned off, or
   the database is about to be changed by an update of Daffodils ERP). */
async function detach(db) {
  const triggers = await db.$queryRawUnsafe(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND substr(name, 1, ${TRIGGER_PREFIX.length}) = '${TRIGGER_PREFIX}'`);
  const sql = triggers.map((t) => `DROP TRIGGER IF EXISTS "${t.name.replace(/"/g, '""')}"`);
  sql.push(`DROP TABLE IF EXISTS "${LOG}"`, `DROP TABLE IF EXISTS "${META}"`);
  await db.$transaction(sql.map((s) => db.$executeRawUnsafe(s)));
  return triggers.length;
}

/* The number of the latest change ever written (it only goes up, so a
   smaller number than the copy has seen means an older database is back). */
async function lastChange(db) {
  const r = await db.$queryRawUnsafe(`SELECT seq FROM sqlite_sequence WHERE name = '${LOG}'`);
  return num(r[0] && r[0].seq);
}
async function waiting(db) {
  if (!(await hasChangeList(db))) return 0;
  const r = await db.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM "${LOG}"`);
  return num(r[0] && r[0].n);
}

/* ---------------------------------------------------------------- *
 *  The SQL Server side                                               *
 * ---------------------------------------------------------------- */

const sqlServer = (client) => ({
  async about() {
    const [r] = await client.$queryRawUnsafe(`SELECT
      CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(50)) AS version,
      CAST(SERVERPROPERTY('Edition') AS NVARCHAR(200)) AS edition,
      CAST(SERVERPROPERTY('ServerName') AS NVARCHAR(200)) AS serverName,
      DB_NAME() AS [database], SUSER_SNAME() AS login,
      IS_ROLEMEMBER('db_owner') AS owner,
      HAS_PERMS_BY_NAME(NULL, 'DATABASE', 'CREATE TABLE') AS canCreate`);
    return { ...r, owner: num(r.owner) === 1, canCreate: num(r.canCreate) === 1 };
  },
  async tables() {
    return (await client.$queryRawUnsafe("SELECT name FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo')")).map((r) => r.name);
  },
  async drop(names) {
    for (const n of names) await client.$executeRawUnsafe(`IF OBJECT_ID(N'[dbo].[${quoteId(n)}]', N'U') IS NOT NULL DROP TABLE [dbo].[${quoteId(n)}]`);
  },
  create: (sql) => client.$executeRawUnsafe(sql),
  empty: (name) => client.$executeRawUnsafe(`TRUNCATE TABLE [dbo].[${quoteId(name)}]`),
  async counts(names) {
    const out = {};
    for (let i = 0; i < names.length; i += 40) {
      const part = names.slice(i, i + 40);
      const rows = await client.$queryRawUnsafe(part.map((n) => `SELECT '${quoteId(n)}' AS t, COUNT_BIG(*) AS n FROM [dbo].[${quoteId(n)}]`).join(' UNION ALL '));
      for (const r of rows) out[r.t] = num(r.n);
    }
    return out;
  },
});

/* What went wrong, in words a school can act on. */
function explain(e, parts) {
  const raw = `${e && e.message ? e.message : e}`;
  const code = (e && (e.errorCode || e.code)) || '';
  const where = parts ? parts.server || '' : '';
  const db = parts ? parts.database || '' : '';
  const said = (re) => re.test(raw);
  if (e && e.friendly) return e;
  let kind = 'other';
  let message = raw.split('\n').filter(Boolean).slice(-1)[0] || 'SQL Server gave an error.';
  if (code === 'P1001' || said(/Can't reach database server|server is running at|ECONNREFUSED|No connection could be made|actively refused|getaddrinfo|ENOTFOUND|timed? ?out.*connect|Error opening a TCP connection/i)) {
    kind = 'unreachable';
    message = `SQL Server did not answer${where ? ` at ${where}` : ''}. Check that SQL Server is running, that TCP/IP is turned on for it (SQL Server Configuration Manager), and the server name and port.`;
  } else if (code === 'P1003' || said(/Cannot open database|database .* does not exist|Database `.*` does not exist/i)) {
    kind = 'no-database';
    message = `SQL Server has no database named ${db || 'that'} (or this login may not open it). Create it in SQL Server Management Studio, or press "Create the database".`;
  } else if (code === 'P1000' || said(/Login failed|Authentication failed|credentials .* not valid|untrusted domain/i)) {
    kind = 'login';
    message = parts && parts.signIn === 'windows'
      ? 'SQL Server did not accept this Windows account. Give it a login in SQL Server (see the guide), or use a SQL Server login.'
      : 'SQL Server did not accept the login: check the user name and password, and that SQL Server allows SQL Server logins ("SQL Server and Windows Authentication mode").';
  } else if (code === 'P1011' || said(/certificate|TLS|SSL|handshake/i)) {
    kind = 'certificate';
    message = 'The secure connection to SQL Server failed. Tick "Trust the server certificate" (normal for a SQL Server on this computer or the school network).';
  } else if (said(/permission|denied/i)) {
    kind = 'permission';
    message = `The login has no permission for this. It needs to own the database (db_owner). ${message}`;
  }
  return Object.assign(new Error(message), { friendly: true, kind, detail: raw.slice(0, 800) });
}

const friendly = (kind, message, extra = {}) => Object.assign(new Error(message), { friendly: true, kind, ...extra });

/* ---------------------------------------------------------------- *
 *  The copy                                                          *
 * ---------------------------------------------------------------- */

function loadFiles(dir = DIR) {
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'info.json'), 'utf8'));
  const createSql = fs.readFileSync(path.join(dir, 'create.sql'), 'utf8');
  return { info, createSql, Client: () => require(path.join(dir, 'client')).PrismaClient };
}

/**
 * source       the app's Prisma client (SQLite)
 * open(url)    → { client, side } for the copy (side: about/tables/drop/create/empty/counts)
 * info, createSql   from prisma/mssql
 * me           { sourceId, computer, appVersion }
 */
function createCopy({ source, open, info, createSql, me, log = console, every = EVERY }) {
  const tables = info.tables;
  const names = tables.map((t) => t.name);
  const byName = Object.fromEntries(tables.map((t) => [t.name, t]));
  let url = null;
  let parts = null;
  let target = null;
  let ready = false;
  let running = null;
  let timer = null;
  let on = false;
  let failures = 0;
  let wantFull = false;
  let takeOver = false;
  const state = {
    phase: 'off', // off | connecting | preparing | copying | live | waiting | needs-you
    target: null,
    lastSyncAt: null,
    lastFullCopyAt: null,
    progress: null,
    error: null,
    otherComputer: null,
    skipped: { count: 0, sample: [] },
    copiedRows: 0,
  };

  const now = () => new Date();
  const setError = (e) => {
    state.error = { kind: e.kind || 'other', message: e.message, detail: e.detail || null, at: now().toISOString() };
  };

  async function connect() {
    if (target) return target;
    state.phase = 'connecting';
    target = await open(url);
    return target;
  }
  async function disconnect() {
    const t = target;
    target = null;
    ready = false;
    if (t) await t.client.$disconnect().catch(() => {});
  }

  async function writeRelations(t) {
    if (!info.relations.length) return;
    await t.client.ilmForgeRelation.createMany({ data: info.relations.map(({ id, fromTable, fromColumn, toTable, toColumn, field }) => ({ id, fromTable, fromColumn, toTable, toColumn, field })) });
  }
  const copyRow = (lastSeq) => ({
    id: 1,
    sourceId: me.sourceId,
    computer: me.computer || '',
    appVersion: me.appVersion || '',
    schemaHash: info.hash,
    tables: JSON.stringify(names),
    lastSeq,
  });

  /* Make sure SQL Server has this version's tables, and that this computer
     is the one filling them. Returns whether everything must be copied. */
  async function prepare(t) {
    state.phase = 'preparing';
    const existing = await t.side.tables();
    const mine = existing.includes('_IlmForgeCopy') ? await t.client.ilmForgeCopy.findUnique({ where: { id: 1 } }) : null;
    if (!mine) {
      const clash = names.filter((n) => existing.includes(n));
      if (clash.length && !takeOver) {
        throw friendly('clash', `This database already has tables Daffodils ERP did not make (${clash.slice(0, 4).join(', ')}${clash.length > 4 ? '…' : ''}). Use an empty database made for Daffodils ERP, or choose "Replace those tables".`, { clash });
      }
      await t.side.drop([...clash, ...info.own.filter((n) => existing.includes(n))]);
      await t.side.create(createSql);
      await writeRelations(t);
      await t.client.ilmForgeCopy.create({ data: copyRow(0) });
      return true;
    }
    if (mine.sourceId !== me.sourceId && !takeOver) {
      state.otherComputer = { computer: mine.computer, syncedAt: mine.syncedAt };
      throw friendly('other-source', `This database is the copy of another computer's Daffodils ERP (${mine.computer || 'unknown computer'}). Use a separate database for each computer, or choose "Use it for this computer" to replace that copy with this computer's records.`);
    }
    state.otherComputer = null;
    if (mine.schemaHash !== info.hash) {
      // A new version of IlmForge: its tables are made again, then filled.
      let before = [];
      try { before = JSON.parse(mine.tables || '[]'); } catch { before = []; }
      const drop = [...new Set([...before, ...names, ...info.own])].filter((n) => existing.includes(n));
      await t.side.drop(drop);
      await t.side.create(createSql);
      await writeRelations(t);
      await t.client.ilmForgeCopy.create({ data: copyRow(0) });
      return true;
    }
    if (takeOver) {
      await t.client.ilmForgeCopy.update({ where: { id: 1 }, data: { sourceId: me.sourceId, computer: me.computer || '', appVersion: me.appVersion || '' } });
      return true;
    }
    if (await getMeta(source, 'needFull')) return true;
    // An older database is back (a backup was restored): copy it all.
    if ((await lastChange(source)) < num(mine.lastSeq)) return true;
    return false;
  }

  function skip(table, id, e) {
    const message = `${e.message || e}`.split('\n').filter(Boolean).slice(-1)[0].slice(0, 300);
    state.skipped.count += 1;
    if (state.skipped.sample.length < 20) state.skipped.sample.push({ table, id, message });
    log.error(`[sql-server] ${table} #${id} not copied: ${message}`);
  }

  /* Put these rows in (they are not there). One by one when the batch fails,
     so one bad record never holds the others back. */
  async function insert(t, table, rows) {
    const d = byName[table].delegate;
    const lost = (e) => explain(e).kind === 'unreachable';
    try {
      await t.client[d].createMany({ data: rows });
    } catch (e) {
      if (lost(e)) throw e;
      if (rows.length === 1) return skip(table, rows[0].id, e);
      for (const r of rows) {
        try { await t.client[d].createMany({ data: [r] }); } catch (e1) { if (lost(e1)) throw e1; skip(table, r.id, e1); }
      }
    }
  }

  async function fullCopy(t) {
    state.phase = 'copying';
    const upTo = await lastChange(source);
    state.skipped = { count: 0, sample: [] };
    state.progress = { table: null, tablesDone: 0, tables: tables.length, rows: 0 };
    for (const tb of tables) {
      if (!on) throw friendly('stopped', 'Stopped.');
      state.progress.table = tb.name;
      await t.side.empty(tb.name);
      let after = 0;
      for (;;) {
        const rows = await source[tb.delegate].findMany({ where: { id: { gt: after } }, orderBy: { id: 'asc' }, take: PAGE });
        if (!rows.length) break;
        await insert(t, tb.name, rows);
        after = rows[rows.length - 1].id;
        state.progress.rows += rows.length;
        if (!on) throw friendly('stopped', 'Stopped.');
      }
      state.progress.tablesDone += 1;
    }
    const at = now();
    await t.client.ilmForgeCopy.update({ where: { id: 1 }, data: { lastSeq: upTo, copiedAt: at, syncedAt: at, sourceId: me.sourceId, computer: me.computer || '', appVersion: me.appVersion || '' } });
    await source.$executeRawUnsafe(`DELETE FROM "${LOG}" WHERE seq <= ${upTo}`);
    await setMeta(source, 'needFull', null);
    state.copiedRows = state.progress.rows;
    state.progress = null;
    state.lastFullCopyAt = at.toISOString();
    state.lastSyncAt = at.toISOString();
    log.log(`[sql-server] everything copied: ${state.copiedRows} records${state.skipped.count ? `, ${state.skipped.count} could not be` : ''}`);
  }

  /* Copy what changed since the last cycle. */
  async function catchUp(t) {
    const upTo = await lastChange(source);
    const changed = await source.$queryRawUnsafe(`SELECT tbl, rid FROM "${LOG}" WHERE seq <= ${upTo} GROUP BY tbl, rid`);
    if (!changed.length) return 0;
    if (changed.length > TOO_MANY_CHANGES) { await fullCopy(t); return changed.length; }
    const ids = {};
    for (const c of changed) if (byName[c.tbl]) (ids[c.tbl] = ids[c.tbl] || []).push(num(c.rid));
    for (const [table, list] of Object.entries(ids)) {
      const d = byName[table].delegate;
      for (let i = 0; i < list.length; i += PAGE) {
        const part = list.slice(i, i + PAGE);
        const rows = await source[d].findMany({ where: { id: { in: part } } });
        try {
          await t.client.$transaction([
            t.client[d].deleteMany({ where: { id: { in: part } } }),
            ...(rows.length ? [t.client[d].createMany({ data: rows })] : []),
          ]);
        } catch (e) {
          if (explain(e).kind === 'unreachable') throw e;
          // One by one, so one bad record does not hold the others back.
          await t.client[d].deleteMany({ where: { id: { in: part } } });
          await insert(t, table, rows);
        }
      }
    }
    const at = now();
    await t.client.ilmForgeCopy.update({ where: { id: 1 }, data: { lastSeq: upTo, syncedAt: at } });
    await source.$executeRawUnsafe(`DELETE FROM "${LOG}" WHERE seq <= ${upTo}`);
    state.lastSyncAt = at.toISOString();
    return changed.length;
  }

  async function cycle() {
    if (!on) return;
    try {
      const t = await connect();
      if (!ready || wantFull) {
        const full = (await prepare(t)) || wantFull;
        if (full) await fullCopy(t);
        wantFull = false;
        takeOver = false;
        ready = true;
        if (!state.lastSyncAt) {
          const mine = await t.client.ilmForgeCopy.findUnique({ where: { id: 1 } });
          state.lastSyncAt = mine && mine.syncedAt ? mine.syncedAt.toISOString() : null;
          state.lastFullCopyAt = mine && mine.copiedAt ? mine.copiedAt.toISOString() : null;
        }
      }
      await catchUp(t);
      state.phase = 'live';
      state.error = null;
      failures = 0;
    } catch (e) {
      const err = explain(e, state.target);
      if (err.kind === 'stopped') return;
      failures += 1;
      setError(err);
      state.progress = null;
      if (err.kind === 'clash' || err.kind === 'other-source') {
        state.phase = 'needs-you';
      } else {
        state.phase = 'waiting';
        log.error(`[sql-server] ${err.message}${err.detail ? ` (${err.detail.split('\n').slice(-1)[0]})` : ''}`);
        await disconnect();
      }
    }
  }

  function schedule(ms) {
    clearTimeout(timer);
    if (!on) return;
    timer = setTimeout(() => { run().catch(() => {}); }, ms);
    if (timer.unref) timer.unref();
  }
  /* One cycle at a time; the next one after it. */
  function run() {
    if (!running) {
      running = cycle().finally(() => {
        running = null;
        const wait = state.phase === 'needs-you' ? LONGEST_WAIT : failures ? Math.min(every * 2 ** Math.min(failures, 6), LONGEST_WAIT) : every;
        schedule(wait);
      });
    }
    return running;
  }

  return {
    state,
    /* Start copying to this SQL Server (url: Prisma's form). */
    async start(newUrl, described, { replace = false } = {}) {
      await this.stop({ keepChanges: true });
      url = newUrl;
      state.target = described || null;
      state.error = null;
      state.otherComputer = null;
      takeOver = !!replace;
      on = true;
      await attach(source, tables);
      state.phase = 'connecting';
      run();
      return this.status();
    },
    /* Stop. keepChanges: leave the triggers and the change list (the app is
       closing; changes made while the server starts again are not lost). */
    async stop({ keepChanges = false } = {}) {
      on = false;
      clearTimeout(timer);
      if (running) await running.catch(() => {});
      await disconnect();
      if (!keepChanges) await detach(source).catch((e) => log.error(`[sql-server] detach: ${e.message}`));
      state.phase = 'off';
      state.progress = null;
      return this.status();
    },
    async syncNow() { if (!on) throw friendly('off', 'The SQL Server copy is off.'); await run(); return this.status(); },
    async copyAll() {
      if (!on) throw friendly('off', 'The SQL Server copy is off.');
      wantFull = true;
      if (running) await running.catch(() => {});
      run();
      return this.status();
    },
    async status() {
      let pending = 0;
      try { pending = await waiting(source); } catch { pending = 0; }
      return { ...state, on, pending, tables: tables.length, version: info.hash };
    },
    /* Records here and in the copy, table by table. */
    async compare() {
      const t = await connect();
      const there = await t.side.counts(names);
      const rows = [];
      for (const tb of tables) {
        const here = await source[tb.delegate].count();
        rows.push({ table: tb.name, here, there: there[tb.name] ?? null });
      }
      const pending = await waiting(source);
      return { rows, pending, same: rows.every((r) => r.here === r.there), at: now().toISOString() };
    },
    get on() { return on; },
  };
}

/* ---------------------------------------------------------------- *
 *  Things done with a connection string, before or apart from a copy *
 * ---------------------------------------------------------------- */

function openSqlServer(Client) {
  return async (url) => {
    const client = new (Client())({ datasources: { db: { url } }, log: ['error'] });
    await client.$connect();
    return { client, side: sqlServer(client) };
  };
}

/* Can IlmForge use this database? What is in it already? */
async function testConnection(open, url, parts, { info, sourceId } = {}) {
  let t = null;
  try {
    t = await open(url);
    const about = await t.side.about();
    const existing = await t.side.tables();
    const out = { ok: true, about, tables: existing.length, copy: null, clash: [] };
    if (existing.includes('_IlmForgeCopy')) {
      const mine = await t.client.ilmForgeCopy.findUnique({ where: { id: 1 } });
      if (mine) {
        out.copy = { computer: mine.computer, appVersion: mine.appVersion, syncedAt: mine.syncedAt, copiedAt: mine.copiedAt, thisComputer: !!sourceId && mine.sourceId === sourceId, sameVersion: !!info && mine.schemaHash === info.hash };
        if (existing.includes('School') && existing.includes('Student')) {
          const schools = await t.client.school.findMany({ where: { deletedAt: null }, select: { name: true }, take: 5 }).catch(() => []);
          const students = await t.client.student.count({ where: { deletedAt: null } }).catch(() => null);
          out.copy.schools = schools.map((s) => s.name);
          out.copy.students = students;
        }
      }
    } else if (info) {
      out.clash = info.tables.map((x) => x.name).filter((n) => existing.includes(n));
    }
    if (!about.owner && !about.canCreate) out.warning = `The login ${about.login} cannot make tables in ${about.database}. Make it the owner of the database (db_owner); the guide shows how.`;
    return out;
  } catch (e) {
    const err = explain(e, parts);
    return { ok: false, kind: err.kind, message: err.message, detail: err.detail };
  } finally {
    if (t) await t.client.$disconnect().catch(() => {});
  }
}

/* CREATE DATABASE, signed in to master with the same login. */
async function createDatabase(open, masterUrl, name, parts) {
  if (!/^[\w\- ]{1,100}$/.test(name || '')) throw friendly('name', 'Use letters, digits, spaces, - or _ for the database name.');
  let t = null;
  try {
    t = await open(masterUrl);
    const safe = name.replace(/]/g, ']]');
    await t.client.$executeRawUnsafe(`IF DB_ID(N'${name.replace(/'/g, "''")}') IS NULL CREATE DATABASE [${safe}]`);
    return { ok: true };
  } catch (e) {
    throw explain(e, { ...parts, database: 'master' });
  } finally {
    if (t) await t.client.$disconnect().catch(() => {});
  }
}

/* ---------------------------------------------------------------- *
 *  Bringing the records back from the copy (desktop app, server off) *
 * ---------------------------------------------------------------- */

/**
 * target: a Prisma client for a new, empty SQLite database of this version
 * (connection_limit=1, so the PRAGMA below holds for every statement).
 * Every record of the copy goes into it with its own id; then the change
 * list is set up, empty, so the copy and the database start out the same.
 */
async function restoreFromCopy({ target, copy, info, me, progress = () => {} }) {
  const mine = await copy.client.ilmForgeCopy.findUnique({ where: { id: 1 } });
  if (!mine) throw friendly('no-copy', 'This SQL Server database has no Daffodils ERP copy in it.');
  if (mine.schemaHash !== info.hash) {
    throw friendly('version', `The copy was made by a different version of Daffodils ERP (${mine.appVersion || 'unknown'}). Install that version, or let it copy everything once with this version first.`);
  }
  await target.$executeRawUnsafe('PRAGMA foreign_keys = OFF');
  const counts = {};
  let total = 0;
  for (let i = 0; i < info.tables.length; i++) {
    const tb = info.tables[i];
    let after = 0;
    counts[tb.name] = 0;
    for (;;) {
      const rows = await copy.client[tb.delegate].findMany({ where: { id: { gt: after } }, orderBy: { id: 'asc' }, take: PAGE });
      if (!rows.length) break;
      await target[tb.delegate].createMany({ data: rows });
      after = rows[rows.length - 1].id;
      counts[tb.name] += rows.length;
      total += rows.length;
      progress({ table: tb.name, tablesDone: i, tables: info.tables.length, rows: total });
    }
  }
  const broken = await target.$queryRawUnsafe('PRAGMA foreign_key_check');
  await target.$executeRawUnsafe('PRAGMA foreign_keys = ON');
  // The same numbers on both sides.
  const there = await copy.side.counts(info.tables.map((t) => t.name));
  const differ = info.tables.filter((t) => there[t.name] !== counts[t.name]).map((t) => t.name);
  if (differ.length) throw friendly('changed', `The copy changed while it was being read (${differ.slice(0, 3).join(', ')}). Try again.`);
  // Start the change list empty and tell the copy it is in step.
  await attach(target, info.tables, { fresh: false });
  await copy.client.ilmForgeCopy.update({ where: { id: 1 }, data: { lastSeq: 0, sourceId: me.sourceId, computer: me.computer || '', appVersion: me.appVersion || '', syncedAt: new Date() } });
  return { counts, total, brokenLinks: broken.length };
}

/* ---------------------------------------------------------------- *
 *  The one copy the desktop server runs                              *
 * ---------------------------------------------------------------- */

let the = null;
function service() {
  if (the) return the;
  const prisma = require('../config/prisma');
  const files = loadFiles();
  const me = {
    sourceId: process.env.ILMFORGE_COPY_SOURCE || 'this-computer',
    computer: process.env.ILMFORGE_COMPUTER || require('os').hostname(),
    appVersion: process.env.ILMFORGE_APP_VERSION || '',
  };
  const open = openSqlServer(files.Client);
  the = { files, me, open, copy: createCopy({ source: prisma, open, info: files.info, createSql: files.createSql, me }) };
  return the;
}
const available = () => fs.existsSync(path.join(DIR, 'info.json')) && fs.existsSync(path.join(DIR, 'client'));

/* At server start: copy when the app gave a SQL Server, otherwise make sure
   no triggers are left behind (a restored backup may have them). */
async function startFromEnv() {
  const url = process.env.ILMFORGE_SQLSERVER_URL;
  if (!url || !available()) {
    const prisma = require('../config/prisma');
    if (await hasChangeList(prisma).catch(() => false)) await detach(prisma).catch(() => {});
    return null;
  }
  let described = null;
  try { described = JSON.parse(process.env.ILMFORGE_SQLSERVER_SHOWN || 'null'); } catch { described = null; }
  return service().copy.start(url, described);
}

module.exports = {
  createCopy, attach, detach, lastChange, waiting, hasChangeList, explain, sqlServer, openSqlServer,
  testConnection, createDatabase, restoreFromCopy, loadFiles, service, available, startFromEnv, LOG, META,
};
