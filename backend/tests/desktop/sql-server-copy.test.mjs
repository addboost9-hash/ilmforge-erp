/**
 * The SQL Server copy (desktop): reading the connection strings people paste
 * or fill in, and making the copy's tables from the app's schema. (The copy
 * itself is exercised against a real database by hand: it needs one.)
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import urlMod from '../../src/utils/sqlServerUrl.js';
import schemaMod from '../../scripts/sql-server-schema.js';
import copyMod from '../../src/services/sqlServerCopy.service.js';

const { parse, fromForm, toUrl, describe: shown } = urlMod;
const here = path.dirname(fileURLToPath(import.meta.url));

describe('connection strings', () => {
  it('reads what SQL Server Management Studio gives, with Windows sign-in', () => {
    const p = parse('Server=.\\SQLEXPRESS;Database=IlmForge;Trusted_Connection=True;');
    expect(p).toMatchObject({ host: 'localhost', instance: 'SQLEXPRESS', port: null, database: 'IlmForge', windows: true, user: null, password: null });
    expect(toUrl(p)).toBe('sqlserver://localhost\\SQLEXPRESS;database=IlmForge;integratedSecurity=true;encrypt=true;trustServerCertificate=true;connectTimeout=15;connectionLimit=4;poolTimeout=60');
  });

  it('reads a SQL login with Data Source, Initial Catalog and a port', () => {
    const p = parse('Data Source=tcp:192.168.1.10,1433;Initial Catalog=School DB;User ID=ilm;Password=p@ss;TrustServerCertificate=False;Encrypt=True');
    expect(p).toMatchObject({ host: '192.168.1.10', port: 1433, database: 'School DB', user: 'ilm', password: 'p@ss', windows: false, trustServerCertificate: false, encrypt: true });
    expect(toUrl(p)).toContain('sqlserver://192.168.1.10:1433;database={School DB};user=ilm;password=p@ss;encrypt=true;');
    expect(toUrl(p)).not.toContain('trustServerCertificate');
  });

  it('keeps passwords with ; = { } and quotes intact, and reads them back the same', () => {
    for (const pw of ['a;b', 'x=y', 'br{ace}s', "it's", 'sp ace', '}}', '']) {
      const p = fromForm({ server: 'PC1,1433', database: 'IlmForge', signIn: 'sql', user: 'u', password: pw });
      const again = parse(toUrl(p));
      expect(again.password).toBe(pw);
      expect(again.user).toBe('u');
      expect(again.host).toBe('PC1');
      expect(again.port).toBe(1433);
    }
    expect(parse('Server=PC1;Database=D;User ID=u;Password={a;b}};c}').password).toBe('a;b};c');
    expect(parse('Server=PC1;Database=D;User ID=u;Password="x;y"').password).toBe('x;y');
  });

  it("reads Prisma's own form back", () => {
    const url = 'sqlserver://PC1\\SQLEXPRESS:1500;database=IlmForge;user=sa;password={a;b};trustServerCertificate=true';
    expect(parse(url)).toMatchObject({ host: 'PC1', instance: 'SQLEXPRESS', port: 1500, database: 'IlmForge', user: 'sa', password: 'a;b' });
  });

  it('says what is missing or cannot work, in words', () => {
    expect(() => parse('')).toThrow(/empty/);
    expect(() => parse('Server=PC1;User ID=u;Password=x')).toThrow(/which database/);
    expect(() => parse('Database=D;Trusted_Connection=yes')).toThrow(/which server/);
    expect(() => parse('Server=PC1;Database=D')).toThrow(/how to sign in/);
    expect(() => parse('Server=(localdb)\\MSSQLLocalDB;Database=D;Trusted_Connection=yes')).toThrow(/LocalDB/);
    expect(() => parse('Server=np:\\\\.\\pipe\\sql;Database=D;Trusted_Connection=yes')).toThrow(/Named pipes/);
    expect(() => parse('Server=PC1;Database=D;Password={open;Trusted_Connection=yes')).toThrow(/never closes/);
    expect(() => parse('Server=PC1,99999;Database=D;Trusted_Connection=yes')).toThrow(/port/);
  });

  it('lists the parts it did not use, and never shows the password', () => {
    const p = parse('Server=PC1;Database=D;User ID=u;Password=secret;MultipleActiveResultSets=True;App=EF');
    expect(p.ignored).toEqual(['MultipleActiveResultSets', 'App']);
    const s = shown(p);
    expect(JSON.stringify(s)).not.toContain('secret');
    expect(s).toMatchObject({ server: 'PC1', database: 'D', signIn: 'sql', user: 'u', text: 'PC1 / D (SQL login u)' });
  });

  it('builds the master database address for "Create the database"', () => {
    const p = fromForm({ server: 'localhost\\SQLEXPRESS', database: 'IlmForge', signIn: 'windows' });
    expect(toUrl(p, { database: 'master' })).toMatch(/^sqlserver:\/\/localhost\\SQLEXPRESS;database=master;integratedSecurity=true;/);
  });
});

describe("the copy's tables", () => {
  const schema = fs.readFileSync(path.join(here, '..', '..', 'prisma', 'schema.prisma'), 'utf8');
  const { schema: out, info } = schemaMod.build(schema);

  it('has every model of the app, with every column and no relations', () => {
    const models = [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]);
    expect(info.tables.map((t) => t.name)).toEqual(models);
    expect(out).toContain('provider = "sqlserver"');
    expect(out).not.toMatch(/@relation|@updatedAt|autoincrement\(\)|@unique/);
    const student = info.tables.find((t) => t.name === 'Student');
    expect(student.columns).toContain('photoUrl');
    expect(student.delegate).toBe('student');
  });

  it('gives long text NVARCHAR(MAX) and indexed text a length SQL Server can index', () => {
    expect(out).toMatch(/photoUrl String\? @db\.NVarChar\(Max\)/);
    const school = out.slice(out.indexOf('model School {'), out.indexOf('}', out.indexOf('model School {')));
    expect(school).toMatch(/slug String @db\.NVarChar\(400\)/);
    expect(school).toMatch(/@@index\(\[slug\]\)/);
    // Every index key fits in 1700 bytes.
    for (const block of out.split(/^model /m).slice(1)) {
      const len = Object.fromEntries([...block.matchAll(/^ {2}(\w+) (\w+)\??(.*)$/gm)].map(([, n, t, rest]) => {
        const m = /NVarChar\((\d+)\)/.exec(rest);
        return [n, t === 'String' ? (m ? 2 * Number(m[1]) : Infinity) : 8];
      }));
      for (const m of block.matchAll(/@@index\(\[([^\]]+)\]\)/g)) {
        const bytes = m[1].split(',').map((c) => len[c.trim()]).reduce((a, b) => a + b, 0);
        expect(bytes).toBeLessThanOrEqual(1700);
      }
    }
  });

  it('lists the links between tables for JOINs', () => {
    expect(info.relations).toContainEqual(expect.objectContaining({ fromTable: 'Student', fromColumn: 'classId', toTable: 'Class', toColumn: 'id' }));
    expect(new Set(info.relations.map((r) => r.id)).size).toBe(info.relations.length);
  });

  it('refuses what it cannot copy faithfully', () => {
    expect(() => schemaMod.build('model A {\n  id String @id\n}\n')).toThrow(/single Int id/);
    expect(() => schemaMod.build('enum Kind {\n  A\n}\n')).toThrow(/enum/);
    expect(() => schemaMod.build('model A {\n  id Int @id\n  data Json\n}\n')).toThrow(/Json/);
  });

  it('changes its version when the tables change', () => {
    const more = schema.replace(/^model Student \{/m, 'model Student {\n  extraForTest String?');
    expect(schemaMod.build(more).info.hash).not.toBe(info.hash);
    expect(schemaMod.build(schema).info.hash).toBe(info.hash);
  });
});

describe('what went wrong, in words', () => {
  const { explain } = copyMod;
  const shownParts = { server: 'PC1\\SQLEXPRESS', database: 'IlmForge', signIn: 'sql' };
  it.each([
    ["Can't reach database server at `PC1:1433`", 'unreachable', /did not answer at PC1/],
    ["Login failed for user 'ilm'.", 'login', /did not accept the login/],
    ['Cannot open database "IlmForge" requested by the login.', 'no-database', /no database named IlmForge/],
    ['Error opening a TLS connection: certificate verify failed', 'certificate', /Trust the server certificate/],
    ['The CREATE TABLE permission was denied in the database', 'permission', /db_owner/],
  ])('%s', (raw, kind, says) => {
    const e = explain(new Error(raw), shownParts);
    expect(e.kind).toBe(kind);
    expect(e.message).toMatch(says);
  });
});
