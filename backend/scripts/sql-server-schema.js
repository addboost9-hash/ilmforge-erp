#!/usr/bin/env node
/**
 * The SQL Server copy's tables, made from IlmForge's own schema.
 *
 * The desktop app keeps the school's records in SQLite and can copy every
 * one of them to a SQL Server database the school runs itself (see
 * src/services/sqlServerCopy.service.js). This script writes what that copy
 * needs, in prisma/mssql/:
 *
 *   schema.prisma   the same tables and columns for SQL Server
 *   create.sql      the CREATE TABLE / CREATE INDEX script for those tables
 *   info.json       the table list, the links between tables, a version hash
 *   client/         a Prisma client for those tables (with --generate)
 *
 * The copy holds the records exactly as the app has them: the same ids, the
 * same columns. What differs from the app's own schema, and why:
 *   - no relations: the ids that link records stay as plain columns (with
 *     their links listed in the _IlmForgeRelations table) so records can be
 *     copied in any order and a half-finished copy never breaks a constraint;
 *   - no unique rules: the app enforces them; in the copy they are ordinary
 *     indexes (SQL Server would also allow only one NULL in a unique column);
 *   - ids are plain INT keys: the app makes them, the copy keeps them;
 *   - text is NVARCHAR(MAX) (photos and notes are long), except columns in an
 *     index, which SQL Server needs to be shorter: NVARCHAR(400) or less.
 *
 *   node scripts/sql-server-schema.js [--schema prisma/schema.prisma] [--out prisma/mssql] [--generate]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const SCALARS = { Int: 4, Float: 8, Boolean: 1, DateTime: 8, String: null };
const MAX_KEY_BYTES = 1700; // SQL Server's limit for a nonclustered index key
const MAX_TEXT_IN_INDEX = 400;
const INFO_MODEL = 'IlmForgeCopy';
const RELATIONS_MODEL = 'IlmForgeRelation';

/* "@default("a(b)") @db.Text" → [{ name: 'default', args: '"a(b)"' }, { name: 'db.Text', args: null }] */
function attributes(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '@') { i++; continue; }
    const m = /^@([\w.]+)/.exec(text.slice(i));
    if (!m) { i++; continue; }
    i += m[0].length;
    let args = null;
    if (text[i] === '(') {
      let depth = 0;
      let quote = null;
      const start = i;
      for (; i < text.length; i++) {
        const c = text[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
        if (c === '"') quote = c;
        else if (c === '(') depth++;
        else if (c === ')') { depth--; if (depth === 0) { i++; break; } }
      }
      args = text.slice(start + 1, i - 1);
    }
    out.push({ name: m[1], args });
  }
  return out;
}

const stripComment = (line) => {
  let quote = false;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === '"' && line[i - 1] !== '\\') quote = !quote;
    if (!quote && line[i] === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
};

const fieldList = (args) => {
  const m = /^\s*\[([^\]]*)\]/.exec(args || '');
  if (!m) throw new Error(`Could not read the fields of an index: ${args}`);
  return m[1].split(',').map((s) => s.trim().replace(/\(.*$/, '')).filter(Boolean);
};

/* The app's schema → [{ name, fields: [{ name, type, optional, list, attrs }], blocks: [{ name, args }] }] */
function parseSchema(text) {
  const models = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim();
    if (!line) continue;
    if (!cur) {
      const m = /^model\s+(\w+)\s*\{$/.exec(line);
      if (m) cur = { name: m[1], fields: [], blocks: [] };
      else if (/^(enum|type|view)\s+\w+\s*\{/.test(line)) throw new Error(`The schema has a ${line.split(/\s/)[0]}; the SQL Server copy does not handle it yet.`);
      continue;
    }
    if (line === '}') { models.push(cur); cur = null; continue; }
    if (line.startsWith('@@')) { cur.blocks.push(...attributes(line.replace(/^@/, ''))); continue; }
    const m = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(line);
    if (!m) throw new Error(`Could not read this line of model ${cur.name}: ${line}`);
    cur.fields.push({ name: m[1], type: m[2], list: !!m[3], optional: !!m[4], attrs: attributes(m[5]) });
  }
  if (cur) throw new Error(`Model ${cur.name} is not closed`);
  return models;
}

function build(schemaText) {
  const models = parseSchema(schemaText);
  const names = new Set(models.map((m) => m.name));
  for (const reserved of [INFO_MODEL, RELATIONS_MODEL]) if (names.has(reserved)) throw new Error(`The app has a model named ${reserved}; rename the copy's own table.`);

  const tables = [];
  const relations = [];
  for (const m of models) {
    const scalars = [];
    for (const f of m.fields) {
      if (names.has(f.type)) {
        const rel = f.attrs.find((a) => a.name === 'relation');
        const fm = rel && /fields:\s*\[([^\]]*)\]/.exec(rel.args || '');
        const rm = rel && /references:\s*\[([^\]]*)\]/.exec(rel.args || '');
        if (fm && rm) {
          const from = fm[1].split(',').map((s) => s.trim());
          const to = rm[1].split(',').map((s) => s.trim());
          from.forEach((c, i) => relations.push({ fromTable: m.name, fromColumn: c, toTable: f.type, toColumn: to[i], field: f.name }));
        }
        continue;
      }
      if (!(f.type in SCALARS)) throw new Error(`${m.name}.${f.name} is a ${f.type}; the SQL Server copy does not handle that type yet.`);
      if (f.list) throw new Error(`${m.name}.${f.name} is a list; the SQL Server copy does not handle lists.`);
      scalars.push(f);
    }
    const id = scalars.filter((f) => f.attrs.some((a) => a.name === 'id'));
    if (id.length !== 1 || id[0].name !== 'id' || id[0].type !== 'Int') throw new Error(`${m.name} needs a single Int id named "id" for the SQL Server copy.`);
    if (m.blocks.some((b) => b.name === 'id' || b.name === 'map')) throw new Error(`${m.name} has a compound id or a mapped name; the SQL Server copy does not handle that yet.`);
    if (m.fields.some((f) => f.attrs.some((a) => a.name === 'map'))) throw new Error(`${m.name} has a mapped column name; the SQL Server copy does not handle that yet.`);

    // Indexes: the app's own, and its unique rules as plain indexes.
    const indexes = [];
    const seen = new Set();
    const addIndex = (cols) => {
      const key = cols.join(',');
      if (seen.has(key) || key === 'id') return;
      seen.add(key);
      indexes.push(cols);
    };
    for (const f of scalars) if (f.attrs.some((a) => a.name === 'unique')) addIndex([f.name]);
    for (const b of m.blocks) if (b.name === 'unique' || b.name === 'index') addIndex(fieldList(b.args));
    for (const cols of indexes) {
      for (const c of cols) if (!scalars.some((f) => f.name === c)) throw new Error(`${m.name}: an index names ${c}, which is not a column`);
    }
    tables.push({ name: m.name, scalars, indexes });
  }

  // How long a text column in an index may be: the key must fit SQL Server's limit.
  for (const t of tables) {
    t.textLength = {};
    for (const cols of t.indexes) {
      const fields = cols.map((c) => t.scalars.find((f) => f.name === c));
      const texts = fields.filter((f) => f.type === 'String');
      if (!texts.length) continue;
      const fixed = fields.filter((f) => f.type !== 'String').reduce((s, f) => s + SCALARS[f.type], 0);
      const each = Math.min(MAX_TEXT_IN_INDEX, Math.floor((MAX_KEY_BYTES - fixed) / (2 * texts.length)));
      if (each < 50) throw new Error(`${t.name}: the index on ${cols.join(', ')} leaves too little room for its text columns`);
      for (const f of texts) t.textLength[f.name] = Math.min(t.textLength[f.name] || Infinity, each);
    }
  }

  const keep = new Set(['id', 'default']);
  const out = [
    '// Made by scripts/sql-server-schema.js from prisma/schema.prisma. Do not edit:',
    '// run `npm run db:sqlserver` again instead.',
    'generator client {',
    '  provider = "prisma-client-js"',
    '  output   = "./client"',
    '}',
    '',
    'datasource db {',
    '  provider = "sqlserver"',
    '  url      = env("ILMFORGE_SQLSERVER_URL")',
    '}',
    '',
  ];
  for (const t of tables) {
    out.push(`model ${t.name} {`);
    for (const f of t.scalars) {
      const attrs = f.attrs
        .filter((a) => keep.has(a.name))
        .filter((a) => !(a.name === 'default' && /^(autoincrement|cuid|uuid|nanoid|dbgenerated)\(/.test(a.args || '')))
        .map((a) => (a.args == null ? `@${a.name}` : `@${a.name}(${a.args})`));
      if (f.type === 'String') attrs.push(t.textLength[f.name] ? `@db.NVarChar(${t.textLength[f.name]})` : '@db.NVarChar(Max)');
      if (f.type === 'DateTime') attrs.push('@db.DateTime2');
      out.push(`  ${f.name} ${f.type}${f.optional ? '?' : ''}${attrs.length ? ` ${attrs.join(' ')}` : ''}`);
    }
    if (t.indexes.length) out.push('');
    for (const cols of t.indexes) out.push(`  @@index([${cols.join(', ')}])`);
    out.push('}', '');
  }
  out.push(
    '/// What IlmForge knows about this copy: which computer fills it, and how far it got.',
    `model ${INFO_MODEL} {`,
    '  id         Int      @id',
    '  sourceId   String   @db.NVarChar(100)',
    '  computer   String   @db.NVarChar(200)',
    '  appVersion String   @db.NVarChar(50)',
    '  schemaHash String   @db.NVarChar(64)',
    '  tables     String   @db.NVarChar(Max)',
    '  lastSeq    Int',
    '  copiedAt   DateTime? @db.DateTime2',
    '  syncedAt   DateTime? @db.DateTime2',
    '',
    '  @@map("_IlmForgeCopy")',
    '}',
    '',
    '/// Which column of which table holds the id of a record in another table (for JOINs).',
    `model ${RELATIONS_MODEL} {`,
    '  id         Int    @id',
    '  fromTable  String @db.NVarChar(128)',
    '  fromColumn String @db.NVarChar(128)',
    '  toTable    String @db.NVarChar(128)',
    '  toColumn   String @db.NVarChar(128)',
    '  field      String @db.NVarChar(128)',
    '',
    '  @@map("_IlmForgeRelations")',
    '}',
    '',
  );
  const schema = out.join('\n');
  const hash = crypto.createHash('sha256').update(schema).digest('hex').slice(0, 16);
  const info = {
    hash,
    tables: tables.map((t) => ({ name: t.name, delegate: t.name[0].toLowerCase() + t.name.slice(1), columns: t.scalars.map((f) => f.name) })),
    own: ['_IlmForgeCopy', '_IlmForgeRelations'],
    relations: relations.map((r, i) => ({ id: i + 1, ...r })),
  };
  return { schema, info };
}

function main() {
  const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
  const root = path.join(__dirname, '..');
  const schemaFile = path.resolve(arg('--schema', path.join(root, 'prisma', 'schema.prisma')));
  const outDir = path.resolve(arg('--out', path.join(root, 'prisma', 'mssql')));
  const prismaCli = path.resolve(arg('--prisma', path.join(root, 'node_modules', 'prisma', 'build', 'index.js')));
  const { schema, info } = build(fs.readFileSync(schemaFile, 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const schemaOut = path.join(outDir, 'schema.prisma');
  fs.writeFileSync(schemaOut, schema);
  fs.writeFileSync(path.join(outDir, 'info.json'), `${JSON.stringify(info, null, 1)}\n`);

  const env = { ...process.env, ILMFORGE_SQLSERVER_URL: 'sqlserver://localhost:1433;database=x', PRISMA_HIDE_UPDATE_MESSAGE: '1', CHECKPOINT_DISABLE: '1' };
  const prisma = (args) => {
    const r = spawnSync(process.execPath, [prismaCli, ...args], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`prisma ${args[0]} failed:\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  const sql = prisma(['migrate', 'diff', '--from-empty', '--to-schema-datamodel', schemaOut, '--script']);
  if (!/CREATE TABLE \[dbo\]\.\[School\]/.test(sql)) throw new Error('The SQL Server script does not look right (no School table)');
  fs.writeFileSync(path.join(outDir, 'create.sql'), sql);
  if (process.argv.includes('--generate')) prisma(['generate', '--schema', schemaOut]);
  console.log(`SQL Server copy: ${info.tables.length} tables, ${info.relations.length} links, version ${info.hash} → ${path.relative(process.cwd(), outDir) || '.'}`);
}

if (require.main === module) {
  try { main(); } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { build, parseSchema, attributes };
