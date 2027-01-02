/**
 * One machine: is it connected, what it holds, the work going to it, and
 * everything the office can ask of it. A ZKTeco in Cloud Server mode can be
 * sent work; a Hikvision or other make sends to its link; a file machine's
 * log is uploaded. Any of them can have a log file uploaded.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../../api/client';
import {
  Wifi, WifiOff, Send, Fingerprint, History, UserMinus, Clock, Info, RotateCcw, ScrollText, Power, Trash2, AlertTriangle, ChevronDown, ChevronUp, Square,
  Upload, Link2, KeyRound, Hourglass, FileText, Network, RefreshCw, Search, Usb,
} from 'lucide-react';
import { ago, dayTimeOf, timeOf, num, errText, hint, pkToday, JOB_LABEL, WhoPicker } from './shared';
import { HikSetup, WebSetup } from './setup';
import ImportFile from './ImportFile';

const whoBody = (w) => ({ type: w.type, ...(w.classId ? { classId: Number(w.classId) } : {}) });

// A connector's clock more than this off is told, and Daffodils ERP corrects its scan
// times by it (the same two minutes as the connector and the server)...
const CONNECTOR_CLOCK_TOLD_SEC = 120;
// ...but never by more than two days (a date set wrong): those scans are NOT corrected.
const CONNECTOR_CLOCK_FIX_MAX_SEC = 2 * 86400;
// A wall machine's clock is told from five minutes off.
const MACHINE_CLOCK_TOLD_SEC = 300;

/* A length of time as people say it: "12 min", "3 h 5 min", "2 d 4 h" (as the connector says it). */
function span(sec) {
  const s = Math.abs(Math.round(sec));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return m ? `${h} h ${m} min` : `${h} h`; }
  const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600);
  return h ? `${d} d ${h} h` : `${d} d`;
}

function Stat({ label, value, sub }) {
  return (
    <div style={{ minWidth: 0, flex: '1 1 110px' }}>
      <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: '#64748B' }}>{sub}</div>}
    </div>
  );
}

function Work({ work }) {
  const jobs = Object.entries(work || {}).filter(([, j]) => j.total > 0);
  if (!jobs.length) return null;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {jobs.map(([job, j]) => {
        const waiting = j.pending + j.sent;
        return (
          <div key={job} style={{ fontSize: 12.5, color: '#334155', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <strong>{JOB_LABEL[job] || job}:</strong>
            <span>{j.done} of {j.total} done</span>
            {waiting > 0 && <span className="badge badge-blue">{waiting} waiting</span>}
            {j.failed > 0 && <span className="badge badge-red">{j.failed} refused</span>}
            {j.cancelled > 0 && <span className="badge badge-gray">{j.cancelled} stopped</span>}
          </div>
        );
      })}
    </div>
  );
}

function MachineLog({ id }) {
  const { data: cmd, isLoading: l1 } = useQuery({ queryKey: ['bio-commands', id], queryFn: () => api.get(`/biometric/devices/${id}/commands`).then((r) => r.data.data), refetchInterval: 5000 });
  const { data: log = [], isLoading: l2 } = useQuery({ queryKey: ['bio-log', id], queryFn: () => api.get(`/biometric/devices/${id}/log`).then((r) => r.data.data || []), refetchInterval: 5000 });
  if (l1 || l2) return <div className="spinner" aria-label="Loading the machine log" />;
  const tone = { done: 'badge-green', failed: 'badge-red', pending: 'badge-blue', sent: 'badge-yellow', cancelled: 'badge-gray' };
  return (
    <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Work sent to it (newest first)</div>
        <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Asked</th><th>What</th><th>Status</th><th>Answer</th></tr></thead>
            <tbody>
              {(cmd?.recent || []).map((c) => (
                <tr key={c.id}>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{dayTimeOf(c.createdAt)}</td>
                  <td style={{ fontSize: 12 }}><div style={{ fontWeight: 600 }}>{JOB_LABEL[c.job] || c.job}{c.pin ? ` · user ${c.pin}` : ''}</div><code style={{ fontSize: 11, color: '#64748B', overflowWrap: 'anywhere' }}>{c.cmd}</code></td>
                  <td><span className={`badge ${tone[c.status] || 'badge-gray'}`}>{c.status}</span>{c.tries > 1 && <div style={{ fontSize: 11, color: '#64748B' }}>tried {c.tries}×</div>}</td>
                  <td style={{ fontSize: 12 }}>{c.resultText}</td>
                </tr>
              ))}
              {!(cmd?.recent || []).length && <tr><td colSpan={4} style={hint}>Nothing sent to this machine yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>What the machine said (since the server last started)</div>
        <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Time</th><th>Call</th><th>Lines</th><th>Reply / note</th></tr></thead>
            <tbody>
              {log.map((l, i) => (
                <tr key={`${l.at}-${i}`}>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{timeOf(l.at)}</td>
                  <td style={{ fontSize: 12 }}><code>{l.method} {l.path}{l.table ? ` ${l.table}` : ''}</code>{l.sample && <div style={{ fontSize: 11, color: '#64748B', overflowWrap: 'anywhere' }}>{l.sample}</div>}</td>
                  <td style={{ fontSize: 12 }}>{l.lines ?? ''}</td>
                  <td style={{ fontSize: 12 }}>{l.note ? <div>{l.note}</div> : null}<code style={{ fontSize: 11, color: '#64748B' }}>{l.reply}</code></td>
                </tr>
              ))}
              {!log.length && <tr><td colSpan={4} style={hint}>The machine has not called since the server last started.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function LeftList({ id, name, onDone }) {
  const { data: left, isLoading } = useQuery({ queryKey: ['bio-left', id], queryFn: () => api.get(`/biometric/devices/${id}/left`).then((r) => r.data.data || []) });
  const go = useMutation({
    mutationFn: () => api.post(`/biometric/devices/${id}/remove-left`, {}),
    onSuccess: (r) => { toast.success(r.data.message, { duration: 7000 }); onDone(); },
    onError: (e) => toast.error(errText(e, 'It could not be done.')),
  });
  if (isLoading) return <div className="spinner" />;
  if (!left?.length) return <div style={hint}>Nobody who has left the school is on {name}.</div>;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 13 }}>{left.length} on {name} who have left the school: <span style={{ color: '#475569' }}>{left.slice(0, 12).map((u) => `${u.name || 'user'} (${u.pin})`).join(', ')}{left.length > 12 ? '…' : ''}</span></div>
      <div><button type="button" className="btn btn-sm" style={{ background: '#DC2626', color: '#fff' }} disabled={go.isPending} onClick={() => go.mutate()}><UserMinus size={13} /> Take {left.length} off the machine</button></div>
      <div style={hint}>Their fingerprints on the machine are deleted too; their attendance in Daffodils ERP is kept.</div>
    </div>
  );
}

/* The badge: connected or not (ZKTeco), last heard (link machines), last file. */
function Status({ d }) {
  const badge = (cls, Icon, words) => <span className={`badge ${cls}`} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Icon size={12} /> {words}</span>;
  if (d.kind === 'file') return d.lastImport ? badge('badge-gray', FileText, `Last file ${ago(d.lastImport.at)}`) : badge('badge-yellow', Hourglass, 'No file yet');
  // The Biometric Connector says it is alive every minute.
  if (d.kind === 'connector') {
    // Connected, but its reader is unplugged: no attendance can be taken.
    if (d.online && d.connector?.reader && d.connector.reader.connected === false) return badge('badge-yellow', Usb, 'Reader unplugged');
    if (d.online) return badge('badge-green', Wifi, 'Connected');
    return d.lastSeen ? badge('badge-red', WifiOff, `Last heard ${ago(d.lastSeen)}`) : badge('badge-yellow', Hourglass, 'Waiting for the connector');
  }
  if (d.kind === 'hikvision' || d.kind === 'web') {
    if (d.online) return badge('badge-green', Wifi, 'Receiving');
    return d.lastSeen ? badge('badge-gray', Wifi, `Last heard ${ago(d.lastSeen)}`) : badge('badge-yellow', Hourglass, 'Waiting for its first punch');
  }
  // Read over the school network (desktop): how that is going.
  if (d.lan && !d.online) {
    if (d.lan.searching) return badge('badge-yellow', Search, 'Looking for it…');
    if (d.lan.error) return badge('badge-red', WifiOff, 'Not answering');
    if (!d.lan.okAt) return badge('badge-yellow', Hourglass, 'Connecting…');
  }
  if (d.online) return badge('badge-green', Wifi, 'Connected');
  // Just added: not a fault yet (its card says what to type into it).
  return d.lastSeen ? badge('badge-red', WifiOff, `Not connected · last ${ago(d.lastSeen)}`) : badge('badge-yellow', Hourglass, 'Waiting for its first call');
}

/* A machine read over the school network: where, when, and what went wrong. */
function LanLine({ d, isAdmin, onRead, reading }) {
  const l = d.lan;
  if (!l) return null;
  const mins = (s) => Math.round(Math.abs(s) / 60);
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ fontSize: 12, color: '#475569', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
        <Network size={13} color="#0D9488" style={{ flexShrink: 0, marginTop: 2 }} />
        <span style={{ minWidth: 0 }}>Read over the network · <span style={{ fontFamily: 'monospace' }}>{l.ip}{l.port !== 4370 ? `:${l.port}` : ''}</span>{l.okAt ? ` · ${l.error ? 'last answered' : 'checked'} ${ago(l.okAt)}` : ''}{l.lastBatch ? ` · last read ${timeOf(l.lastBatch.at)}: ${l.lastBatch.summary}` : ''}</span>
      </div>
      {l.moved && <div style={{ fontSize: 12, color: '#0F766E' }}>Its address changed ({l.moved.from} → {l.moved.to}): found by itself {ago(l.moved.at)}.</div>}
      {l.clockFixed && Math.abs(l.clockFixed.bySec) >= 60 && <div style={{ fontSize: 12, color: '#0F766E' }}>Its clock was {mins(l.clockFixed.bySec)} min {l.clockFixed.bySec > 0 ? 'slow' : 'fast'}: set right by itself {ago(l.clockFixed.at)}.</div>}
      {l.error && !d.online && (
        <div className="alert alert-warning" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          <span style={{ flex: '1 1 220px' }}>{l.error}{l.searching ? ' Searching the network now…' : ''}</span>
          {isAdmin && <button type="button" className="btn btn-sm btn-outline" disabled={reading} onClick={onRead}><RefreshCw size={13} /> Try now</button>}
        </div>
      )}
    </div>
  );
}

/* The machine's network address and password (desktop). */
function NetForm({ d, onSave, saving }) {
  const [f, setF] = useState({ ipAddress: d.ipAddress || '', port: String(d.port || 4370), commKey: '' });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ ipAddress: f.ipAddress.trim(), port: Number(f.port) || 4370, ...(f.commKey !== '' && { commKey: f.commKey }) }); }} style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 13 }}>Where Daffodils ERP reads <strong>{d.name}</strong> on the school network. On the machine: <strong>Menu → Comm. → Ethernet</strong> (or Wi-Fi) shows its IP address; <strong>Comm Key</strong> its password (0 or empty: none).</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label className="form-group" style={{ margin: 0, flex: '1 1 150px' }}><span className="form-label">IP address</span>
          <input className="form-input" value={f.ipAddress} onChange={(e) => setF({ ...f, ipAddress: e.target.value })} placeholder="192.168.1.201" style={{ fontFamily: 'monospace' }} /></label>
        <label className="form-group" style={{ margin: 0, width: 90 }}><span className="form-label">Port</span>
          <input className="form-input" inputMode="numeric" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="form-group" style={{ margin: 0, width: 130 }}><span className="form-label">Comm Key</span>
          <input className="form-input" inputMode="numeric" value={f.commKey} onChange={(e) => setF({ ...f, commKey: e.target.value.replace(/\D/g, '') })} placeholder="unchanged" /></label>
        <button type="submit" className="btn btn-sm btn-teal" disabled={saving}>{saving ? 'Connecting…' : 'Save and connect'}</button>
      </div>
      <div style={hint}>Empty address: not read over the network (Cloud Server mode only). Tip: a fixed address for the machine in the router (DHCP reservation) is best, though Daffodils ERP finds it again by itself when it changes.</div>
    </form>
  );
}

export default function MachineCard({ d, isAdmin, classes, conn }) {
  const qc = useQueryClient();
  const [panel, setPanel] = useState(null);
  const [more, setMore] = useState(false);
  const [who, setWho] = useState({ type: 'all', classId: '' });
  const [restore, setRestore] = useState(false);
  const [range, setRange] = useState({ from: pkToday(), to: pkToday() });
  const [result, setResult] = useState(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['bio-devices'] }); qc.invalidateQueries({ queryKey: ['bio-commands', d.id] }); };
  const act = useMutation({
    mutationFn: ({ path, body }) => api.post(`/biometric/devices/${d.id}/${path}`, body || {}),
    onSuccess: (r) => { toast.success(r.data.message, { duration: 7000 }); setResult(r.data); refresh(); },
    onError: (e) => toast.error(errText(e, 'It could not be done.'), { duration: 8000 }),
  });
  const update = useMutation({
    mutationFn: (body) => api.put(`/biometric/devices/${d.id}`, body),
    onSuccess: (r, body) => {
      refresh();
      if (body.isActive !== undefined) toast.success(body.isActive ? `${d.name} is switched on.` : `${d.name} is switched off: its punches are refused until you switch it on.`);
      if (body.ipAddress !== undefined) {
        const l = r.data?.data?.lan;
        if (l?.error) toast.error(l.error, { duration: 9000 });
        else if (body.ipAddress) { toast.success(`${d.name} is read at ${body.ipAddress}.`); setPanel(null); } else { toast.success('Saved.'); setPanel(null); }
      }
    },
    onError: (e) => toast.error(errText(e, 'It could not be changed.')),
  });
  const newLink = useMutation({
    mutationFn: () => api.post(`/biometric/devices/${d.id}/new-link`),
    onSuccess: (r) => { toast.success(r.data.message, { duration: 8000 }); setPanel('setup'); refresh(); },
    onError: (e) => toast.error(errText(e, 'It could not be changed.')),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/biometric/devices/${d.id}`),
    onSuccess: (r) => { toast.success(r.data.message); refresh(); },
    onError: (e) => toast.error(errText(e, 'It could not be removed.')),
  });
  const open = (p) => { setResult(null); setPanel(panel === p ? null : p); };
  const waiting = Object.values(d.work || {}).reduce((n, j) => n + j.pending + j.sent, 0);
  const info = d.info || {};
  const zk = (d.kind || 'zkteco') === 'zkteco';
  const desktop = conn?.edition === 'desktop';
  // Read over the network only: names and fingers go to it in Cloud Server mode only.
  const lanOnly = !!d.lan && !d.pushver;
  const linked = d.kind === 'hikvision' || d.kind === 'web';
  const connector = d.kind === 'connector';
  const offset = typeof d.clockOffsetSec === 'number' ? d.clockOffsetSec : null;
  const clockOff = offset !== null && Math.abs(offset) > (connector ? CONNECTOR_CLOCK_TOLD_SEC : MACHINE_CLOCK_TOLD_SEC);
  const clockTooFar = clockOff && Math.abs(offset) > CONNECTOR_CLOCK_FIX_MAX_SEC;
  const clockWay = offset > 0 ? 'slow' : 'fast';
  const cx = d.connector || {};
  const imp = d.lastImport;
  const short = (x) => new Date(x).toLocaleDateString('en-PK', { day: 'numeric', month: 'short' });

  return (
    <article className="card" aria-label={`Machine ${d.name}`} style={{ padding: 16, opacity: d.isActive ? 1 : 0.6, display: 'grid', gap: 12, minWidth: 0, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: '#0F172A' }}>{d.name}</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>
            {zk
              ? ([d.location, info.model, d.serialNo && `SN ${d.serialNo}`].filter(Boolean).join(' · ') || <span style={{ color: '#B91C1C' }}>serial number not set</span>)
              : connector
                ? ['Biometric Connector', cx.computer, cx.appVersion && `v${cx.appVersion}`, cx.reader?.model ? (cx.reader.vendor && !cx.reader.model.toLowerCase().includes(cx.reader.vendor.toLowerCase()) ? `${cx.reader.vendor} ${cx.reader.model}` : cx.reader.model) : null].filter(Boolean).join(' · ')
                : [d.location, { hikvision: 'Hikvision, sends to its link', web: 'Sends to its link', file: 'Log file uploaded' }[d.kind]].filter(Boolean).join(' · ')}
          </div>
        </div>
        <Status d={d} />
      </div>
      <div style={{ fontSize: 12, color: '#475569' }}>
        {d.kind === 'file'
          ? (imp ? <>Last file{imp.file ? ` ${imp.file}` : ''}, {dayTimeOf(imp.at)}: {num(imp.marked)} marked of {num(imp.received)}{imp.notLinked ? `, ${num(imp.notLinked)} not linked` : ''}</> : 'Upload the log file from the machine to mark its punches.')
          : <>{linked ? 'Last heard' : 'Last contact'} {ago(d.lastSeen)}{d.ip ? ` · ${d.ip}` : ''}{d.lastPunchAt ? ` · last punch ${timeOf(d.lastPunchAt)}` : ''}</>}
        {!d.isActive && <strong style={{ color: '#B91C1C' }}> · switched off in Daffodils ERP (its punches are refused)</strong>}
      </div>
      <LanLine d={d} isAdmin={isAdmin} reading={act.isPending} onRead={() => act.mutate({ path: 'read-now' })} />
      {connector && cx.reader && !cx.reader.connected && <div style={{ fontSize: 12, color: '#B45309' }}>The fingerprint reader is not connected to {cx.computer || 'the computer'}: plug it straight into the computer (not through a hub), then press <strong>Reconnect reader</strong> on the connector&apos;s Attendance screen.</div>}
      {connector && !d.online && d.lastSeen && <div style={{ fontSize: 12, color: '#B45309' }}>Not heard for {ago(d.lastSeen).replace(' ago', '')}: check that {cx.computer || 'the computer'} is switched on and the Daffodils Biometric Connector is open on it. Scans made meanwhile are kept there and sent by themselves.</div>}
      {connector && cx.reader?.simulated && <div style={{ fontSize: 12, color: '#B91C1C', fontWeight: 600 }}>Simulated reader (for testing only): no real fingerprints are read.</div>}
      {connector && cx.lastError && <div style={{ fontSize: 12, color: '#B45309' }}>Last problem on the connector: {cx.lastError}</div>}

      {clockOff && (
        <div className="alert alert-warning" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <AlertTriangle size={15} />
          <span style={{ flex: 1, minWidth: 200 }}>
            {connector
              ? (clockTooFar
                ? <>The clock of {cx.computer || 'the connector\'s computer'} is about {span(offset)} {clockWay}. Daffodils ERP does <strong>not</strong> correct scan times this far off (more than 2 days): {offset < 0 ? 'its scans are refused' : 'its scans count on the wrong day'} until the date and time are set right (Windows Settings → Time &amp; language → Set time automatically).</>
                : <>The clock of {cx.computer || 'the connector\'s computer'} is about {span(offset)} {clockWay}. Daffodils ERP corrects the scan times by it; set the computer's date and time to automatic (Windows Settings → Time &amp; language).</>)
              : <>Its clock is about {span(offset)} {clockWay}: punch times come from it.</>}
          </span>
          {isAdmin && !connector && <button type="button" className="btn btn-sm btn-outline" onClick={() => act.mutate({ path: 'command', body: { action: 'clock' } })}><Clock size={13} /> Set clock</button>}
        </div>
      )}

      {/* Flex, not grid: the app turns every inline grid into one column on phones. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Stat label="Punches today" value={num(d.punchesToday)} sub={d.notLinkedToday ? `${d.notLinkedToday} not linked` : null} />
        {zk && (
          <>
            <Stat label="Users on it" value={num(info.users)} sub={d.known?.users ? `${d.known.linked} linked in Daffodils ERP` : null} />
            <Stat label="Fingers on it" value={num(info.fingers)} sub={info.fpVersion ? `version ${info.fpVersion}` : null} />
            <Stat label="Faces on it" value={num(info.faces)} sub={info.faceVersion ? `version ${info.faceVersion}` : null} />
            <Stat label="Punches stored" value={num(info.punches)} sub={info.firmware ? info.firmware.slice(0, 22) : null} />
          </>
        )}
        {connector && <Stat label="Waiting to send" value={num(cx.pending)} sub={cx.pending ? 'kept on the computer, sent when online' : null} />}
        {connector && cx.rejected > 0 && <Stat label="Not accepted" value={num(cx.rejected)} sub="the connector's History page says why" />}
        {!zk && imp && <Stat label="Last file" value={num(imp.marked)} sub={`marked${imp.first ? `, ${short(imp.first)} to ${short(imp.last)}` : ''}`} />}
      </div>
      {d.refused > 0 && <div style={{ fontSize: 12, color: '#B45309' }}>{d.refused} punches were refused before it was added; the machine sends them again.</div>}

      <Work work={d.work} />

      {isAdmin && (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {zk && !lanOnly && <button type="button" className="btn btn-sm btn-teal" disabled={!d.serialNo} onClick={() => open('send')}><Send size={13} /> Put names on it</button>}
            {zk && !lanOnly && <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => open('fingers')}><Fingerprint size={13} /> Copy fingers here</button>}
            {zk && d.lan && <button type="button" className={`btn btn-sm ${lanOnly ? 'btn-teal' : 'btn-outline'}`} disabled={act.isPending || !d.isActive} onClick={() => act.mutate({ path: 'read-now' })}><RefreshCw size={13} /> {act.isPending ? 'Reading…' : 'Read now'}</button>}
            {d.kind === 'file' && <button type="button" className="btn btn-sm btn-teal" disabled={!d.isActive} onClick={() => open('import')}><Upload size={13} /> Upload a log file</button>}
            {linked && <button type="button" className={`btn btn-sm ${d.lastSeen ? 'btn-outline' : 'btn-teal'}`} onClick={() => open('setup')}><Link2 size={13} /> How to connect</button>}
            {d.kind !== 'file' && !connector && <button type="button" className="btn btn-sm btn-outline" onClick={() => open('log')}><ScrollText size={13} /> Machine log</button>}
            <button type="button" className="btn btn-sm btn-outline" aria-expanded={more} onClick={() => setMore((v) => !v)}>More {more ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</button>
            {waiting > 0 && <button type="button" className="btn btn-sm btn-outline" onClick={() => act.mutate({ path: 'cancel' })}><Square size={12} /> Stop {waiting} waiting</button>}
          </div>
          {lanOnly && <div style={hint}>Enrol people on the machine itself (Menu → User Mgt.) with each person's Device ID as their number. Users on it come into Daffodils ERP by themselves, for linking.</div>}
          {more && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {zk && (
                <>
                  <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => open('fetch')}><History size={13} /> Fetch punches again</button>
                  <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => act.mutate({ path: 'fetch-users' })}><Fingerprint size={13} /> Get users and fingers</button>
                  {!lanOnly && <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => open('left')}><UserMinus size={13} /> Remove people who left</button>}
                  {desktop && <button type="button" className="btn btn-sm btn-outline" onClick={() => open('net')}><Network size={13} /> Network address</button>}
                  <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => act.mutate({ path: 'command', body: { action: 'clock' } })}><Clock size={13} /> Set clock</button>
                  <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => act.mutate({ path: 'command', body: { action: 'info' } })}><Info size={13} /> Refresh details</button>
                  <button type="button" className="btn btn-sm btn-outline" disabled={!d.serialNo} onClick={() => open('reboot')}><RotateCcw size={13} /> Restart</button>
                </>
              )}
              {d.kind !== 'file' && !connector && <button type="button" className="btn btn-sm btn-outline" disabled={!d.isActive} onClick={() => open('import')}><Upload size={13} /> Upload a log file</button>}
              {linked && <button type="button" className="btn btn-sm btn-outline" onClick={() => open('newlink')}><KeyRound size={13} /> New link</button>}
              <button type="button" className="btn btn-sm btn-outline" onClick={() => (d.isActive ? open('off') : update.mutate({ isActive: true }))}><Power size={13} /> {d.isActive ? 'Switch off' : 'Switch on'}</button>
              <button type="button" className="btn btn-sm btn-outline" style={{ color: '#DC2626', borderColor: '#FECACA' }} onClick={() => open('remove')}><Trash2 size={13} /> Remove</button>
            </div>
          )}
        </>
      )}

      {panel && (
        <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: 12, display: 'grid', gap: 10, minWidth: 0 }}>
          {panel === 'send' && (
            <>
              <div style={{ fontSize: 13 }}>Put names and Device IDs on <strong>{d.name}</strong>. Then enrol each finger on the machine (Menu → User Mgt.), or from Daffodils ERP (People → Enrol).</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <WhoPicker value={who} onChange={setWho} classes={classes} />
                <button type="button" className="btn btn-sm btn-teal" disabled={act.isPending} onClick={() => act.mutate({ path: 'send-people', body: whoBody(who) })}><Send size={13} /> Send</button>
              </div>
              {result?.data?.clashCount > 0 && (
                <div className="alert alert-warning" style={{ margin: 0, fontSize: 12.5 }}>
                  Not sent, their Device ID is someone else's on the machine: {result.data.clashes.map((c) => `${c.name} (${c.pin}${c.onMachine ? `: "${c.onMachine}" on the machine` : ''})`).join(', ')}{result.data.clashCount > result.data.clashes.length ? '…' : ''}. Link or remove that user under People → Users on the machines.
                </div>
              )}
            </>
          )}
          {panel === 'fingers' && (
            <>
              <div style={{ fontSize: 13 }}>Copy the fingerprints (and faces) Daffodils ERP keeps to <strong>{d.name}</strong>: enrol once on any machine, and every machine knows the finger. Only what fits this machine's version is sent.</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <WhoPicker value={who} onChange={setWho} classes={classes} />
                <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={restore} onChange={(e) => setRestore(e.target.checked)} /> This machine was reset or replaced: send everything back</label>
                <button type="button" className="btn btn-sm btn-teal" disabled={act.isPending} onClick={() => act.mutate({ path: 'send-fingers', body: { ...whoBody(who), restore } })}><Fingerprint size={13} /> Copy</button>
              </div>
            </>
          )}
          {panel === 'fetch' && (
            <>
              <div style={{ fontSize: 13 }}>Ask <strong>{d.name}</strong> to send the punches of these days again (for example after the internet was down). Punches already saved are not counted twice.</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <label style={{ fontSize: 12.5 }}>From <input type="date" className="form-input" style={{ width: 'auto', display: 'inline-block' }} value={range.from} max={pkToday()} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
                <label style={{ fontSize: 12.5 }}>To <input type="date" className="form-input" style={{ width: 'auto', display: 'inline-block' }} value={range.to} max={pkToday()} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
                <button type="button" className="btn btn-sm btn-teal" disabled={act.isPending} onClick={() => act.mutate({ path: 'fetch-punches', body: range })}><History size={13} /> Fetch</button>
              </div>
            </>
          )}
          {panel === 'left' && <LeftList id={d.id} name={d.name} onDone={() => { setPanel(null); refresh(); }} />}
          {panel === 'net' && <NetForm d={d} saving={update.isPending} onSave={(body) => update.mutate(body)} />}
          {panel === 'import' && <ImportFile device={d} onDone={() => setPanel(null)} />}
          {panel === 'setup' && d.kind === 'hikvision' && <HikSetup conn={conn} pushKey={d.pushKey} />}
          {panel === 'setup' && d.kind === 'web' && <WebSetup conn={conn} pushKey={d.pushKey} />}
          {panel === 'newlink' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13, flex: '1 1 240px' }}>Make a new link for {d.name}? The old link stops at once, so put the new one into the machine straight away. Do this if the link was shared where it should not be.</span>
              <button type="button" className="btn btn-sm btn-teal" disabled={newLink.isPending} onClick={() => newLink.mutate()}>Yes, new link</button>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setPanel(null)}>Cancel</button>
            </div>
          )}
          {panel === 'log' && <MachineLog id={d.id} />}
          {panel === 'reboot' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13 }}>Restart {d.name}? Nobody can punch for about a minute.</span>
              <button type="button" className="btn btn-sm btn-teal" onClick={() => { act.mutate({ path: 'command', body: { action: 'reboot' } }); setPanel(null); }}>Yes, restart</button>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setPanel(null)}>Cancel</button>
            </div>
          )}
          {panel === 'off' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13, flex: '1 1 240px' }}>Switch off {d.name}? {connector ? 'The connector keeps its scans but cannot send them' : 'Its punches are refused'} until you switch it on again.</span>
              <button type="button" className="btn btn-sm btn-teal" disabled={update.isPending} onClick={() => { update.mutate({ isActive: false }); setPanel(null); }}>Yes, switch off</button>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setPanel(null)}>Cancel</button>
            </div>
          )}
          {panel === 'remove' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13, flex: '1 1 240px' }}>{connector
                ? <>Remove {d.name}? The Daffodils Biometric Connector on {cx.computer || 'its computer'} stops at once, and scans it has not sent yet are refused. To use it again, sign in on it and press <strong>Pair this computer</strong>. Attendance already marked and fingerprints are kept.</>
                : <>Remove {d.name} from Daffodils ERP? Its punches are refused from then on. Attendance it marked and fingerprints it sent are kept.</>}</span>
              <button type="button" className="btn btn-sm" style={{ background: '#DC2626', color: '#fff' }} disabled={remove.isPending} onClick={() => remove.mutate()}>Yes, remove</button>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setPanel(null)}>Cancel</button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
