/**
 * The SQL Server copy's jobs the desktop app runs while its server is stopped
 * (desktop/lib/sqlServer.js runs this file with the app's own Node):
 *
 *   detach    take the change triggers out of the database (DATABASE_URL),
 *             before an update of IlmForge changes its tables
 *   restore   fill a new, empty database (DATABASE_URL) with every record of
 *             the SQL Server copy (ILMFORGE_SQLSERVER_URL)
 *
 * It prints "PROGRESS {json}" lines while it works and one "RESULT {json}"
 * line at the end (exit code 0), or "FAILED {json}" (exit code 1).
 */
const { PrismaClient } = require('@prisma/client');
const copy = require('./services/sqlServerCopy.service');

const say = (kind, data) => process.stdout.write(`${kind} ${JSON.stringify(data)}\n`);

async function main(job) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (job === 'detach') {
    const db = new PrismaClient({ datasources: { db: { url } } });
    try { return { triggers: await copy.detach(db) }; } finally { await db.$disconnect(); }
  }
  if (job === 'restore') {
    const files = copy.loadFiles();
    const target = new PrismaClient({ datasources: { db: { url: `${url}${url.includes('?') ? '&' : '?'}connection_limit=1` } } });
    const side = await copy.openSqlServer(files.Client)(process.env.ILMFORGE_SQLSERVER_URL);
    let last = 0;
    try {
      return await copy.restoreFromCopy({
        target,
        copy: side,
        info: files.info,
        me: { sourceId: process.env.ILMFORGE_COPY_SOURCE || 'this-computer', computer: process.env.ILMFORGE_COMPUTER || '', appVersion: process.env.ILMFORGE_APP_VERSION || '' },
        progress: (p) => { if (Date.now() - last > 300) { last = Date.now(); say('PROGRESS', p); } },
      });
    } finally {
      await target.$disconnect().catch(() => {});
      await side.client.$disconnect().catch(() => {});
    }
  }
  throw new Error(`Unknown job: ${job}`);
}

main(process.argv[2]).then(
  (r) => { say('RESULT', r); process.exit(0); },
  (e) => {
    const err = copy.explain(e);
    say('FAILED', { message: err.message, kind: err.kind, detail: err.detail });
    process.exit(1);
  },
);
