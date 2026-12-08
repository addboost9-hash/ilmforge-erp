/**
 * SQL Server connection strings, as people have them and as Prisma needs them.
 *
 * People paste what SQL Server Management Studio, Visual Studio or a
 * colleague gave them:
 *   Server=.\SQLEXPRESS;Database=IlmForge;Trusted_Connection=True;
 *   Data Source=PC1,1433;Initial Catalog=IlmForge;User ID=ilm;Password=x;TrustServerCertificate=True
 * or fill in a form (server, database, how to sign in). Prisma wants:
 *   sqlserver://PC1:1433;database=IlmForge;user=ilm;password=x;trustServerCertificate=true
 *
 * parse() reads either form into parts, toUrl() writes Prisma's, describe()
 * gives the parts without the password for showing on screen.
 */

const truthy = (v) => /^(true|yes|sspi|1)$/i.test(String(v || '').trim());

const KEYS = {
  server: ['server', 'data source', 'address', 'addr', 'network address', 'host'],
  port: ['port'],
  database: ['database', 'initial catalog'],
  user: ['user id', 'userid', 'uid', 'user', 'username', 'user name'],
  password: ['password', 'pwd'],
  windows: ['integrated security', 'trusted_connection', 'trusted connection', 'integratedsecurity'],
  trust: ['trustservercertificate', 'trust server certificate'],
  encrypt: ['encrypt'],
  timeout: ['connect timeout', 'connection timeout', 'timeout', 'connecttimeout', 'logintimeout'],
};
const keyOf = (k) => {
  const n = k.trim().toLowerCase().replace(/\s+/g, ' ');
  return Object.keys(KEYS).find((name) => KEYS[name].includes(n)) || null;
};

/* "a=1;b={x;y};c='z'" → [['a','1'], ['b','x;y'], ['c','z']] */
function pairs(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    while (text[i] === ';' || text[i] === ' ') i++;
    if (i >= text.length) break;
    const eq = text.indexOf('=', i);
    if (eq < 0) throw new Error(`"${text.slice(i).trim()}" has no "=" (every part is name=value, separated by ";")`);
    const key = text.slice(i, eq).trim();
    i = eq + 1;
    while (text[i] === ' ') i++;
    let value = '';
    const open = text[i];
    if (open === '{' || open === '"' || open === "'") {
      const close = open === '{' ? '}' : open;
      i++;
      for (;;) {
        if (i >= text.length) throw new Error(`The value of "${key}" opens with ${open} but never closes`);
        if (text[i] === close) {
          if (text[i + 1] === close) { value += close; i += 2; continue; }
          i++;
          break;
        }
        value += text[i++];
      }
      while (i < text.length && text[i] !== ';') i++;
    } else {
      const end = text.indexOf(';', i);
      value = (end < 0 ? text.slice(i) : text.slice(i, end)).trim();
      i = end < 0 ? text.length : end;
    }
    out.push([key, value]);
  }
  return out;
}

/* "tcp:PC1\SQLEXPRESS,1433" → { host: 'PC1', instance: 'SQLEXPRESS', port: 1433 } */
function readServer(value) {
  let v = String(value || '').trim();
  if (/^np:/i.test(v)) throw new Error('Named pipes (np:) cannot be used. Turn on TCP/IP for SQL Server and use the computer name, e.g. Server=localhost,1433');
  if (/^\(localdb\)/i.test(v)) throw new Error('LocalDB cannot be used: it only listens on named pipes. Install SQL Server Express (free) and use Server=localhost\\SQLEXPRESS');
  v = v.replace(/^tcp:/i, '');
  let port = null;
  const comma = v.lastIndexOf(',');
  if (comma > 0) { port = v.slice(comma + 1).trim(); v = v.slice(0, comma).trim(); }
  // host:port and host\instance:port (the URL form)
  const colon = /^(.+):(\d+)$/.exec(v);
  if (colon && (v.match(/:/g) || []).length === 1) { v = colon[1]; port = port || colon[2]; }
  let instance = null;
  const slash = v.indexOf('\\');
  if (slash >= 0) { instance = v.slice(slash + 1).trim() || null; v = v.slice(0, slash).trim(); }
  let host = v;
  if (!host || host === '.' || /^\(local\)$/i.test(host)) host = 'localhost';
  return { host, instance, port: port ? Number(port) : null };
}

function parse(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('The connection string is empty.');
  const parts = { host: null, instance: null, port: null, database: null, user: null, password: null, windows: false, trustServerCertificate: true, encrypt: true, timeout: null };
  let rest = text;
  const url = /^(sqlserver|mssql|jdbc:sqlserver):\/\/([^;]*)(;|$)/i.exec(text);
  if (url) {
    Object.assign(parts, readServer(url[2]));
    rest = text.slice(url[0].length);
  }
  const unknown = [];
  for (const [k, v] of pairs(rest)) {
    const key = keyOf(k);
    if (!key) { unknown.push(k); continue; }
    if (key === 'server') Object.assign(parts, readServer(v));
    else if (key === 'port') parts.port = Number(v) || null;
    else if (key === 'windows') parts.windows = truthy(v);
    else if (key === 'trust') parts.trustServerCertificate = truthy(v);
    else if (key === 'encrypt') parts.encrypt = !/^(false|no|0|optional|danger_plaintext)$/i.test(v.trim());
    else if (key === 'timeout') parts.timeout = Number(v) || null;
    else parts[key] = v;
  }
  return check(parts, unknown);
}

function check(parts, unknown = []) {
  if (!parts.host) throw new Error('The connection string does not say which server (Server=...).');
  if (!parts.database) throw new Error('The connection string does not say which database (Database=...).');
  if (parts.port != null && !(Number.isInteger(parts.port) && parts.port > 0 && parts.port < 65536)) throw new Error('The port must be a number from 1 to 65535.');
  if (parts.user && !parts.windows && parts.password == null) parts.password = '';
  if (!parts.windows && !parts.user) throw new Error('Say how to sign in: a SQL Server login (User ID and Password), or Windows sign-in (Trusted_Connection=True).');
  if (parts.windows) { parts.user = null; parts.password = null; }
  return { ...parts, ignored: unknown };
}

/* Form fields → parts (the "fill in" way). */
function fromForm(f = {}) {
  const server = readServer(f.server);
  return check({
    ...server,
    port: f.port ? Number(f.port) : server.port,
    database: (f.database || '').trim() || null,
    windows: f.signIn === 'windows',
    user: f.signIn === 'windows' ? null : (f.user || '').trim() || null,
    password: f.signIn === 'windows' ? null : (f.password ?? ''),
    trustServerCertificate: f.trustServerCertificate !== false,
    encrypt: f.encrypt !== false,
    timeout: null,
  });
}

// Prisma reads values in {braces} literally; a } inside is written twice.
const esc = (v) => (/[:\\=;/[\]{}\s'"]/.test(v) || v === '' ? `{${String(v).replace(/}/g, '}}')}}` : String(v));

function toUrl(parts, { database } = {}) {
  const p = parts;
  let server = p.host;
  if (p.instance) server += `\\${p.instance}`;
  if (p.port) server += `:${p.port}`;
  const args = [`database=${esc(database || p.database)}`];
  if (p.windows) args.push('integratedSecurity=true');
  else args.push(`user=${esc(p.user)}`, `password=${esc(p.password || '')}`);
  args.push(`encrypt=${p.encrypt === false ? 'false' : 'true'}`);
  if (p.trustServerCertificate) args.push('trustServerCertificate=true');
  args.push(`connectTimeout=${p.timeout || 15}`, 'connectionLimit=4', 'poolTimeout=60');
  return `sqlserver://${server};${args.join(';')}`;
}

/* For the screen and the logs: never the password. */
function describe(parts) {
  const server = `${parts.host}${parts.instance ? `\\${parts.instance}` : ''}${parts.port ? `,${parts.port}` : ''}`;
  return {
    server,
    database: parts.database,
    signIn: parts.windows ? 'windows' : 'sql',
    user: parts.windows ? null : parts.user,
    trustServerCertificate: !!parts.trustServerCertificate,
    text: `${server} / ${parts.database} (${parts.windows ? 'Windows sign-in' : `SQL login ${parts.user}`})`,
  };
}

module.exports = { parse, fromForm, toUrl, describe, readServer, pairs };
