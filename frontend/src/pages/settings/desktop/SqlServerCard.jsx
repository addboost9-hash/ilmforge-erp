/**
 * The SQL Server copy, on "This computer" (desktop app only).
 *
 * The app keeps its records in SQLite on this computer; with a SQL Server
 * database given here, every record is copied there too and kept up to
 * date, for the school's own SQL queries and as a second place the records
 * live. The connection string (with its password) stays in the desktop app,
 * sealed; this page only ever sees it without the password.
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Database, PlugZap, Play, Square, RefreshCw, CopyCheck, Scale, Wrench, AlertTriangle, CheckCircle2, Loader2, RotateCcw, BookOpen,
} from 'lucide-react';
import { desktop } from '../../../utils/desktop';

const btn = 'inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-lg transition disabled:opacity-50';
const primary = `${btn} bg-teal-600 hover:bg-teal-700 text-white`;
const ghost = `${btn} bg-white border border-slate-300 hover:bg-slate-50 text-slate-700`;
const danger = `${btn} bg-white border border-red-300 hover:bg-red-50 text-red-700`;
const input = 'w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500';
const label = 'block text-xs font-semibold text-slate-700 mb-1';

const ago = (iso) => {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

const PHASES = {
  off: { text: 'Off', tone: 'bg-slate-100 text-slate-600' },
  connecting: { text: 'Connecting…', tone: 'bg-sky-50 text-sky-700', spin: true },
  preparing: { text: 'Making the tables…', tone: 'bg-sky-50 text-sky-700', spin: true },
  copying: { text: 'Copying everything…', tone: 'bg-sky-50 text-sky-700', spin: true },
  live: { text: 'Up to date', tone: 'bg-emerald-50 text-emerald-700' },
  waiting: { text: 'Cannot reach SQL Server', tone: 'bg-amber-50 text-amber-800' },
  'needs-you': { text: 'Needs your decision', tone: 'bg-red-50 text-red-700' },
};

function Pill({ phase }) {
  const p = PHASES[phase] || PHASES.off;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold rounded-full px-2.5 py-1 ${p.tone}`}>
      {p.spin && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}{p.text}
    </span>
  );
}

/* The connection: filled in, or a pasted connection string. */
function ConnectionForm({ status, onStarted, onCancel }) {
  const [mode, setMode] = useState('form');
  const [form, setForm] = useState({ server: status?.shown?.server || 'localhost\\SQLEXPRESS', database: status?.shown?.database || 'IlmForge', signIn: status?.shown?.signIn || 'windows', user: status?.shown?.user || '', password: '', trustServerCertificate: true });
  const [text, setText] = useState('');
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState('');
  const [replace, setReplace] = useState(false);
  const [helper, setHelper] = useState({ open: false, database: 'IlmForge', sqlLogin: false, firewall: false, result: null });
  const value = () => (mode === 'paste' ? { text } : { form });
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setTest(null); setReplace(false); };

  const doTest = async () => {
    setBusy('test');
    setTest(await desktop.sqlServer.test(value()));
    setBusy('');
  };
  const createDb = async () => {
    setBusy('create');
    const r = await desktop.sqlServer.createDatabase(value());
    setBusy('');
    if (r.ok) toast.success('The database was created');
    setTest(r);
  };
  const start = async () => {
    setBusy('start');
    const r = await desktop.sqlServer.start(value(), { replace });
    setBusy('');
    if (!r.ok) { toast.error(r.message); return; }
    toast.success('Copying to SQL Server');
    onStarted();
  };
  const prepare = async () => {
    setBusy('helper');
    const r = await desktop.sqlServer.prepareComputer({ database: helper.database, sqlLogin: helper.sqlLogin ? 'ilmforge' : '', openFirewall: helper.firewall });
    setBusy('');
    setHelper((h) => ({ ...h, result: r }));
    if (r.ok) {
      setMode('form');
      setForm((f) => ({ ...f, server: r.server, database: r.database, signIn: 'windows', user: '', password: '' }));
      setTest(null);
    }
  };

  const otherComputer = test?.ok && test.copy && !test.copy.thisComputer;
  const clash = test?.ok && !test.copy && test.clash?.length > 0;
  const canStart = test?.ok && (!otherComputer || replace) && (!clash || replace);

  return (
    <div className="space-y-4">
      <div className="flex gap-1 bg-slate-100 rounded-lg p-1 w-fit" role="tablist" aria-label="How to give the connection">
        {[['form', 'Fill in'], ['paste', 'Paste a connection string']].map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setTest(null); }}
            className={`text-xs font-bold px-3 py-1.5 rounded-md ${mode === k ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500 hover:text-slate-700'}`}>{t}</button>
        ))}
      </div>

      {mode === 'form' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="sq-server">Server</label>
            <input id="sq-server" className={`${input} font-mono`} value={form.server} onChange={(e) => set('server', e.target.value)} spellCheck={false} />
            <p className="text-[11px] text-slate-500 mt-1">On this computer: <code>localhost\SQLEXPRESS</code> or <code>localhost,1433</code>. Another computer: its name or IP, e.g. <code>192.168.1.10,1433</code></p>
          </div>
          <div>
            <label className={label} htmlFor="sq-db">Database</label>
            <input id="sq-db" className={`${input} font-mono`} value={form.database} onChange={(e) => set('database', e.target.value)} spellCheck={false} />
            <p className="text-[11px] text-slate-500 mt-1">An empty database made for IlmForge.</p>
          </div>
          <fieldset className="sm:col-span-2">
            <legend className={label}>Sign in to SQL Server with</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="inline-flex items-center gap-2"><input type="radio" name="sq-signin" checked={form.signIn === 'windows'} onChange={() => set('signIn', 'windows')} /> This Windows account <span className="text-xs text-slate-500 font-mono">({status?.windowsUser})</span></label>
              <label className="inline-flex items-center gap-2"><input type="radio" name="sq-signin" checked={form.signIn === 'sql'} onChange={() => set('signIn', 'sql')} /> A SQL Server login</label>
            </div>
          </fieldset>
          {form.signIn === 'sql' && (
            <>
              <div><label className={label} htmlFor="sq-user">Login name</label><input id="sq-user" className={input} value={form.user} onChange={(e) => set('user', e.target.value)} autoComplete="off" spellCheck={false} /></div>
              <div><label className={label} htmlFor="sq-pass">Password</label><input id="sq-pass" type="password" className={input} value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" /></div>
            </>
          )}
          <label className="sm:col-span-2 inline-flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={form.trustServerCertificate} onChange={(e) => set('trustServerCertificate', e.target.checked)} />
            Trust the server's certificate <span className="text-xs text-slate-500">(normal for a SQL Server in the school)</span>
          </label>
        </div>
      ) : (
        <div>
          <label className={label} htmlFor="sq-text">Connection string</label>
          <textarea id="sq-text" rows={3} className={`${input} font-mono text-xs`} value={text} onChange={(e) => { setText(e.target.value); setTest(null); }} spellCheck={false}
            placeholder="Server=localhost\SQLEXPRESS;Database=IlmForge;Trusted_Connection=True;TrustServerCertificate=True" />
          <p className="text-[11px] text-slate-500 mt-1">As SQL Server Management Studio or Visual Studio gives it (Server=…;Database=…;User ID=…;Password=…), or Prisma's form (sqlserver://…).</p>
        </div>
      )}

      {test && (
        <div role="status" className={`rounded-xl p-3 text-xs space-y-2 ${test.ok ? (otherComputer || clash ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900') : 'bg-red-50 text-red-800'}`}>
          {test.ok ? (
            <>
              <p className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Connected to <b>{test.about?.serverName}</b> (SQL Server {test.about?.version}, {test.about?.edition}) as <b>{test.about?.login}</b>, database <b>{test.about?.database}</b>, {test.tables} table{test.tables === 1 ? '' : 's'} in it.</span></p>
              {test.warning && <p className="font-semibold">{test.warning}</p>}
              {test.copy?.thisComputer && <p>This database already has this computer's copy (last updated {ago(test.copy.syncedAt)}). Copying carries on from there.</p>}
              {otherComputer && (
                <>
                  <p className="font-semibold">This database is the copy of another computer ({test.copy.computer}, last updated {ago(test.copy.syncedAt)}{test.copy.schools?.length ? `, ${test.copy.schools.join(', ')}` : ''}).</p>
                  <label className="inline-flex items-center gap-2"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Use it for this computer: replace that copy with this computer's records</label>
                </>
              )}
              {clash && (
                <>
                  <p className="font-semibold">It already has tables with Daffodils ERP's names that Daffodils ERP did not make: {test.clash.slice(0, 6).join(', ')}{test.clash.length > 6 ? '…' : ''}. Better: use an empty database.</p>
                  <label className="inline-flex items-center gap-2"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace those tables (their rows are deleted)</label>
                </>
              )}
            </>
          ) : (
            <>
              <p className="flex items-start gap-2"><AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{test.message}</span></p>
              {test.kind === 'no-database' && <button type="button" className={ghost} disabled={!!busy} onClick={createDb}>{busy === 'create' ? 'Creating…' : 'Create the database'}</button>}
              {test.detail && <details><summary className="cursor-pointer">Details</summary><pre className="whitespace-pre-wrap break-all mt-1 text-[11px]">{test.detail}</pre></details>}
            </>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={ghost} disabled={!!busy} onClick={doTest}><PlugZap className="w-3.5 h-3.5" /> {busy === 'test' ? 'Testing…' : 'Test the connection'}</button>
        <button type="button" className={primary} disabled={!!busy || !canStart} onClick={start}><Play className="w-3.5 h-3.5" /> {busy === 'start' ? 'Starting…' : 'Start copying'}</button>
        {onCancel && <button type="button" className={ghost} disabled={!!busy} onClick={onCancel}>Cancel</button>}
      </div>

      {status?.helper && (
        <div className="border-t border-slate-100 pt-4">
          <button type="button" className="text-xs font-bold text-teal-700 hover:underline inline-flex items-center gap-1.5" onClick={() => setHelper((h) => ({ ...h, open: !h.open }))} aria-expanded={helper.open}>
            <Wrench className="w-3.5 h-3.5" /> SQL Server is installed on this computer? Get it ready for Daffodils ERP
          </button>
          {helper.open && (
            <div className="mt-3 bg-slate-50 rounded-xl p-4 space-y-3 text-xs text-slate-700">
              <p>Windows asks for administrator permission, then Daffodils ERP: turns TCP/IP on for SQL Server, creates the database, and gives <b className="font-mono">{status.windowsUser}</b> a login that owns it (no password stored). The person who installed SQL Server must approve it.</p>
              <div className="flex flex-wrap items-end gap-4">
                <div><label className={label} htmlFor="sq-hdb">Database name</label><input id="sq-hdb" className={`${input} w-48 font-mono`} value={helper.database} onChange={(e) => setHelper((h) => ({ ...h, database: e.target.value }))} /></div>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={helper.sqlLogin} onChange={(e) => setHelper((h) => ({ ...h, sqlLogin: e.target.checked }))} /> Also make a SQL Server login <code>ilmforge</code> with a password</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={helper.firewall} onChange={(e) => setHelper((h) => ({ ...h, firewall: e.target.checked }))} /> Let other computers reach it (firewall)</label>
              </div>
              <button type="button" className={primary} disabled={!!busy} onClick={prepare}><Wrench className="w-3.5 h-3.5" /> {busy === 'helper' ? 'Waiting for Windows…' : 'Get SQL Server ready'}</button>
              {helper.result && (
                <div className={`rounded-lg p-3 ${helper.result.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`} role="status">
                  <p className="font-semibold">{helper.result.message}</p>
                  {!!helper.result.steps?.length && <ul className="list-disc pl-5 mt-1 space-y-0.5">{helper.result.steps.map((s) => <li key={s}>{s}</li>)}</ul>}
                  {helper.result.sqlPassword && (
                    <p className="mt-2">SQL Server login <b>{helper.result.sqlLogin}</b>, password <code className="bg-white px-1.5 py-0.5 rounded font-mono">{helper.result.sqlPassword}</code>
                      {' '}<button type="button" className="underline" onClick={() => desktop.copyText(helper.result.sqlPassword).then(() => toast.success('Copied'))}>Copy</button>
                      {' '}— write it down now: Daffodils ERP does not keep it.</p>
                  )}
                  {helper.result.ok && <p className="mt-2">The form above is filled in. Press <b>Test the connection</b>, then <b>Start copying</b>.</p>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Compare({ data }) {
  const differ = data.rows.filter((r) => r.here !== r.there);
  const total = (k) => data.rows.reduce((s, r) => s + (r[k] || 0), 0);
  return (
    <div className={`rounded-xl p-3 text-xs ${data.same ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`} role="status">
      <p className="font-semibold">
        {data.same ? `Every table matches: ${total('here').toLocaleString()} records here and in SQL Server.` : `${differ.length} table${differ.length === 1 ? '' : 's'} differ${differ.length === 1 ? 's' : ''}.`}
        {data.pending ? ` ${data.pending} change${data.pending === 1 ? ' is' : 's are'} still waiting to be copied.` : ''}
      </p>
      {!data.same && (
        <table className="mt-2 text-left">
          <thead><tr><th className="pr-6 font-semibold">Table</th><th className="pr-6 font-semibold text-right">Here</th><th className="font-semibold text-right">SQL Server</th></tr></thead>
          <tbody>{differ.slice(0, 15).map((r) => <tr key={r.table}><td className="pr-6 font-mono">{r.table}</td><td className="pr-6 text-right tabular-nums">{r.here}</td><td className="text-right tabular-nums">{r.there ?? '—'}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

export default function SqlServerCard() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState('');
  const [compare, setCompare] = useState(null);
  const [restore, setRestore] = useState({ armed: false, step: '' });
  const q = useQuery({
    queryKey: ['desktop-sql-server'],
    queryFn: () => desktop.sqlServer.status(),
    refetchInterval: (query) => (['connecting', 'preparing', 'copying'].includes(query.state.data?.phase) ? 1500 : 5000),
  });
  useEffect(() => desktop.sqlServer.onProgress((p) => setRestore((r) => ({ ...r, step: p?.step || r.step }))), []);
  const s = q.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ['desktop-sql-server'] });
  const act = async (key, fn, done) => {
    setBusy(key);
    const r = await fn();
    setBusy('');
    if (r && r.ok === false) toast.error(r.message); else if (done) toast.success(done);
    refresh();
    return r;
  };
  const on = s?.enabled;

  const doRestore = async () => {
    if (!restore.armed) { setRestore({ armed: true, step: '' }); return; }
    setBusy('restore');
    const r = await desktop.sqlServer.restore({ saved: true });
    setBusy('');
    setRestore({ armed: false, step: '' });
    if (!r.ok) toast.error(r.message);
    // On success the app reopens IlmForge at the sign-in page.
  };

  return (
    <section id="sql-server" className="bg-white rounded-2xl border border-slate-200 p-5 scroll-mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800"><Database className="w-4 h-4 text-teal-600" aria-hidden="true" />SQL Server copy</h2>
        <div className="flex items-center gap-3">
          <Link to="/manual#sql-server" className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> Step-by-step guide</Link>
          {s && <Pill phase={on ? s.phase : 'off'} />}
        </div>
      </div>
      <p className="text-xs text-slate-600 mb-4">
        Daffodils ERP works on this computer's own database. Give it a SQL Server database as well, and every record (students, fees, attendance, results, staff, everything) is copied there and kept up to date within about half a minute:
        to look at with your own SQL queries (SQL Server Management Studio, Excel, Power BI), and as a second place the records are kept, to bring them back from if this computer's database is ever lost.
      </p>

      {s?.available === false && <p className="text-xs text-red-700 bg-red-50 rounded-lg p-3 mb-3">{s.error?.message || 'This copy of Daffodils ERP was built without SQL Server support.'}</p>}

      {(!on || editing) ? (
        <ConnectionForm status={s} onStarted={() => { setEditing(false); refresh(); }} onCancel={editing ? () => setEditing(false) : null} />
      ) : (
        <div className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-4 text-xs">
            <div className="sm:col-span-2"><dt className="text-slate-400 font-semibold uppercase tracking-wide text-[10px]">Copying to</dt><dd className="text-slate-800 font-mono mt-0.5 break-all">{s.shown?.text}</dd></div>
            <div><dt className="text-slate-400 font-semibold uppercase tracking-wide text-[10px]">Last update</dt><dd className="text-slate-800 font-bold text-sm mt-0.5">{ago(s.lastSyncAt)}</dd></div>
            <div><dt className="text-slate-400 font-semibold uppercase tracking-wide text-[10px]">Changes waiting</dt><dd className="text-slate-800 font-bold text-sm mt-0.5 tabular-nums">{(s.pending || 0).toLocaleString()}</dd></div>
          </dl>

          {s.phase === 'copying' && s.progress && (
            <div className="text-xs text-slate-600" role="status">
              <div className="flex justify-between mb-1"><span>Copying {s.progress.table}…</span><span className="tabular-nums">{s.progress.rows.toLocaleString()} records</span></div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-teal-500 transition-all" style={{ width: `${Math.round((100 * s.progress.tablesDone) / s.progress.tables)}%` }} /></div>
            </div>
          )}

          {s.error && (
            <div className={`rounded-xl p-3 text-xs ${s.phase === 'needs-you' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`} role="alert">
              <p className="flex items-start gap-2"><AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{s.error.message}{s.phase === 'waiting' ? ' Daffodils ERP keeps working; the changes are kept and copied when SQL Server answers again.' : ''}</span></p>
              {s.phase === 'needs-you' && (
                <div className="flex flex-wrap gap-2 mt-2">
                  <button type="button" className={danger} disabled={!!busy} onClick={() => act('replace', () => desktop.sqlServer.start({ saved: true }, { replace: true }), 'Copying this computer\'s records')}>
                    {s.error.kind === 'clash' ? 'Replace those tables' : 'Use it for this computer'}
                  </button>
                  <button type="button" className={ghost} onClick={() => setEditing(true)}>Use another database</button>
                </div>
              )}
            </div>
          )}

          {s.skipped?.count > 0 && (
            <details className="text-xs bg-amber-50 text-amber-900 rounded-xl p-3">
              <summary className="cursor-pointer font-semibold">{s.skipped.count} record{s.skipped.count === 1 ? '' : 's'} could not be copied</summary>
              <ul className="mt-2 space-y-1">{s.skipped.sample.map((x) => <li key={`${x.table}-${x.id}`}><span className="font-mono">{x.table} #{x.id}</span>: {x.message}</li>)}</ul>
              <p className="mt-2">They stay safe here, and are tried again when they change or with "Copy everything again".</p>
            </details>
          )}

          {compare && <Compare data={compare} />}

          <div className="flex flex-wrap gap-2">
            <button type="button" className={ghost} disabled={!!busy} onClick={() => act('sync', () => desktop.sqlServer.syncNow(), 'Copied')}><RefreshCw className={`w-3.5 h-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} /> Copy changes now</button>
            <button type="button" className={ghost} disabled={!!busy} onClick={async () => { const r = await act('compare', () => desktop.sqlServer.compare()); if (r?.ok) setCompare(r); }}><Scale className="w-3.5 h-3.5" /> {busy === 'compare' ? 'Counting…' : 'Compare record counts'}</button>
            <button type="button" className={ghost} disabled={!!busy} onClick={() => act('all', () => desktop.sqlServer.copyAll(), 'Copying everything again')}><CopyCheck className="w-3.5 h-3.5" /> Copy everything again</button>
            <button type="button" className={ghost} disabled={!!busy} onClick={() => setEditing(true)}><PlugZap className="w-3.5 h-3.5" /> Change the connection</button>
            <button type="button" className={ghost} disabled={!!busy} onClick={() => act('stop', () => desktop.sqlServer.stop(), 'The SQL Server copy is off')}><Square className="w-3.5 h-3.5" /> Turn off</button>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">If this computer's database is damaged</div>
            <p className="text-xs text-slate-600 mb-2">Make this computer's database again from the SQL Server copy. Everything comes back as it was at the copy's last update; the database here now is kept in the backups folder.</p>
            {restore.armed && <p className="text-xs font-semibold text-red-700 mb-2" role="alert">Everyone is signed out, and anything not yet copied (changes waiting: {s.pending || 0}) is replaced. Press again to go ahead.</p>}
            {busy === 'restore' && <p className="text-xs text-slate-600 mb-2 inline-flex items-center gap-2" role="status"><Loader2 className="w-3.5 h-3.5 animate-spin" />{restore.step || 'Working…'}</p>}
            <div className="flex gap-2">
              <button type="button" className={danger} disabled={!!busy || s.phase === 'copying'} onClick={doRestore}><RotateCcw className="w-3.5 h-3.5" /> {restore.armed ? 'Yes, bring the records back from SQL Server' : 'Bring the records back from SQL Server'}</button>
              {restore.armed && busy !== 'restore' && <button type="button" className={ghost} onClick={() => setRestore({ armed: false, step: '' })}>Cancel</button>}
            </div>
          </div>
          {s.shown && <p className="text-[11px] text-slate-500">In SQL Server Management Studio: connect to <code className="font-mono">{s.shown.server}</code>, open the database <code className="font-mono">{s.shown.database}</code>, then New Query. The guide has ready-made queries.</p>}
        </div>
      )}
    </section>
  );
}
