/* Machines: the school's machines (any make), adding one, a test punch, today's punches. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../../api/client';
import { Fingerprint, Plus, Monitor, Globe, PlayCircle, RefreshCw, ChevronDown, ChevronUp, Usb, Download, BookOpen } from 'lucide-react';
import MachineCard from './MachineCard';
import AddMachine from './AddMachine';
import LanFinder from './LanFinder';
import UsbReader from './UsbReader';
import { ZkSetup } from './setup';
import { Section, ago, timeOf, errText, dayTimeOf, CONNECTOR_GUIDE } from './shared';

/* Desktop: what IlmForge does with machines by itself (all on unless turned off). */
function AutoChoices() {
  const qc = useQueryClient();
  const { data: rules } = useQuery({ queryKey: ['attendance-device-settings'], queryFn: () => api.get('/biometric/settings').then((r) => r.data.data) });
  const save = useMutation({
    mutationFn: (body) => api.put('/biometric/settings', body),
    onSuccess: () => { toast.success('Saved', { id: 'bio-auto' }); qc.invalidateQueries({ queryKey: ['attendance-device-settings'] }); },
    onError: (e) => toast.error(errText(e, 'Not saved.'), { id: 'bio-auto' }),
  });
  if (!rules) return null;
  const box = (k, words) => (
    <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: '#334155', cursor: 'pointer' }}>
      <input type="checkbox" checked={rules[k] !== false} disabled={save.isPending} onChange={(e) => save.mutate({ [k]: e.target.checked })} /> {words}
    </label>
  );
  return (
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: 0.5 }}>By itself:</span>
      {box('autoAdd', 'Add a machine that calls this computer')}
      {box('autoClock', "Keep machines' clocks right")}
      {box('lanSearch', 'Look for a machine whose address changed')}
    </div>
  );
}

export default function MachinesView({ isAdmin, classes }) {
  const qc = useQueryClient();
  const { data: conn, isError: connFailed, refetch: retryConn } = useQuery({ queryKey: ['bio-connection'], queryFn: () => api.get('/biometric/connection').then((r) => r.data.data) });
  // Every 10 seconds (adding a machine checks faster while it waits).
  const { data: allDevices = [], isLoading } = useQuery({ queryKey: ['bio-devices'], queryFn: () => api.get('/biometric/devices').then((r) => r.data.data || []), refetchInterval: 10000 });
  // The USB reader on this computer has its own panel (UsbReader), not a card.
  const devices = allDevices.filter((d) => d.kind !== 'reader');
  const { data: unregistered = [] } = useQuery({
    queryKey: ['bio-unregistered'], queryFn: () => api.get('/biometric/unregistered', { silent: true }).then((r) => r.data.data || []).catch(() => []),
    enabled: isAdmin && conn?.edition === 'desktop', refetchInterval: 10000,
  });
  const { data: punches = [] } = useQuery({ queryKey: ['bio-punches'], queryFn: () => api.get('/biometric/punches').then((r) => r.data.data || []), refetchInterval: 8000 });
  const desktop = conn?.edition === 'desktop';
  // Desktop: the machine's USB stick, read by itself when put in.
  const { data: usb } = useQuery({
    queryKey: ['bio-usb'], queryFn: () => api.get('/biometric/usb', { silent: true }).then((r) => r.data.data).catch(() => null),
    enabled: isAdmin && desktop, refetchInterval: 10000,
  });
  const zk = devices.filter((d) => d.kind === 'zkteco');
  const [showConn, setShowConn] = useState(null);
  // The ZKTeco settings stay open until a ZKTeco machine has called (not
  // needed for one read over the network).
  const connOpen = showConn ?? (zk.length > 0 && !zk.some((d) => d.lastSeen || d.lan));
  // The add-a-machine steps: open, or open for a ZKTeco calling in (its serial filled in).
  const [adding, setAdding] = useState(null);

  const [test, setTest] = useState({ code: '', dir: '', device: '' });
  const [testResult, setTestResult] = useState(null);
  const simulate = useMutation({
    mutationFn: () => api.post('/biometric/simulate', { code: test.code.trim(), direction: test.dir || undefined, deviceId: test.device || undefined }).then((r) => r.data),
    onSuccess: (d) => { setTestResult({ ok: true, ...d.data, message: d.message }); qc.invalidateQueries({ queryKey: ['bio-punches'] }); qc.invalidateQueries({ queryKey: ['bio-devices'] }); },
    onError: (e) => setTestResult({ ok: false, message: errText(e, 'It did not work.') }),
  });


  return (
    <>
      <Section title={`The school's machines${devices.length ? ` (${devices.length})` : ''}`} icon={Fingerprint}
        right={isAdmin && <button type="button" className="btn btn-teal btn-sm" aria-expanded={!!adding} onClick={() => setAdding(adding ? null : {})}><Plus size={14} /> Add a machine or reader</button>}>
        {isAdmin && unregistered.length > 0 && (
          <div className="alert alert-info" style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>A machine is trying to connect but is not added yet:</div>
            {unregistered.map((u) => (
              <div key={u.serial} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{u.serial}</span>
                <span style={{ fontSize: 12, color: '#475569' }}>from {u.ip} · {ago(u.lastSeen)}</span>
                <button type="button" className="btn btn-sm btn-teal" onClick={() => setAdding({ kind: 'zkteco', name: 'Fingerprint machine', serialNo: u.serial })}>Add this machine</button>
              </div>
            ))}
          </div>
        )}
        {isAdmin && desktop && !adding && <LanFinder compact />}
        {adding && isAdmin && <AddMachine key={adding.serialNo || 'new'} conn={conn} connFailed={connFailed} retryConn={retryConn} preset={adding.kind ? adding : null} onClose={() => setAdding(null)} />}
        {isLoading ? <div className="loading-center"><div className="spinner" /></div> : devices.length === 0 ? (adding ? null : (
          <div className="empty-state" style={{ padding: '18px 0' }}>
            <div className="empty-state-icon"><Fingerprint size={34} color="#94A3B8" /></div>
            <div className="empty-state-text">No machine or reader added yet</div>
            <div className="empty-state-sub">A wall machine of any make (ZKTeco, Hikvision, another make, or any machine's log file), or a small USB fingerprint reader on a school computer. Until then you can try everything with the test punch below.</div>
            {isAdmin && <button type="button" className="btn btn-teal" style={{ marginTop: 12 }} onClick={() => setAdding({})}><Plus size={15} /> Add a machine or reader</button>}
          </div>
        )) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: 14, alignItems: 'start' }}>
            {devices.map((d) => <MachineCard key={d.id} d={d} isAdmin={isAdmin} classes={classes} conn={conn} />)}
          </div>
        )}
        {isAdmin && desktop && <AutoChoices />}
        {isAdmin && usb?.watching && (
          <div style={{ marginTop: 14, display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: '#334155' }}>
            <Usb size={15} color="#0D9488" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              <strong>USB stick:</strong> on the machine, Menu → USB Manager → Download → Attendance, then put the stick into this computer: its punches are read by themselves.
              {usb.last && (
                <span style={{ display: 'block', color: '#475569', marginTop: 2 }}>
                  Last read {dayTimeOf(usb.last.at)} ({usb.last.drive}): {usb.last.files.map((f) => `${f.file}: ${f.summary || (f.skipped === 'already read' ? 'read before' : f.skipped || f.error || '')}`).join(' · ')}
                </span>
              )}
            </span>
          </div>
        )}
        {isAdmin && conn && !desktop && !(adding && !adding.kind) && (
          <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 12.5, color: '#475569', flexWrap: 'wrap', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px' }}>
            <Usb size={16} color="#0D9488" style={{ flexShrink: 0, marginTop: 1 }} />
            <span style={{ flex: '1 1 320px', minWidth: 0 }}>
              <strong style={{ color: '#334155' }}>Small USB fingerprint reader</strong> (ZKTeco Live20R, SLK20R, ZK9500) on a school computer: install the free <strong>Daffodils Biometric Connector</strong> on that computer and pair it with a <strong>pairing code</strong> (Show the steps → Get a pairing code; connector 1.3.0 or later) or the admin account. It shows here by itself, marks attendance with each finger, and keeps working with no internet.
            </span>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {conn.connector?.url && <a className="btn btn-outline btn-sm" href={conn.connector.url} rel="noreferrer"><Download size={13} /> Download the connector</a>}
              <a className="btn btn-outline btn-sm" href={CONNECTOR_GUIDE} target="_blank" rel="noreferrer"><BookOpen size={13} /> Setup guide (PDF)</a>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setAdding({ kind: 'usb' })}>Show the steps</button>
            </span>
          </div>
        )}
      </Section>

      {desktop && <UsbReader isAdmin={isAdmin} />}

      <Section title={desktop ? 'Cloud Server mode for a ZKTeco machine (optional)' : 'What to type into a ZKTeco machine'} icon={desktop ? Monitor : Globe}
        right={<button type="button" className="btn btn-outline btn-sm" aria-expanded={connOpen} onClick={() => setShowConn(!connOpen)}>{connOpen ? <>Hide <ChevronUp size={13} /></> : <>Show <ChevronDown size={13} /></>}</button>}>
        {connOpen ? <ZkSetup conn={conn} failed={connFailed} retry={retryConn} /> : (
          <div style={{ fontSize: 12, color: '#64748B' }}>
            {desktop
              ? <>Not needed for a machine on the school network: Daffodils ERP finds and reads it by itself (<strong>Add a machine or reader → ZKTeco</strong>). Cloud Server mode also lets Daffodils ERP put names and fingers on the machine.</>
              : <>For a ZKTeco's Cloud Server Setting. Other makes: each card's <strong>How to connect</strong>.</>}
          </div>
        )}
      </Section>

      <Section title="Try it: a test punch without a machine" icon={PlayCircle}>
        <p style={{ fontSize: 13, color: '#475569', marginTop: 0 }}>
          Open the <Link to="/attendance/barcode">Attendance Kiosk</Link> on this or another computer, then press <strong>Punch</strong> here: the kiosk shows the pop-up with the photo, exactly as for a real finger. It is saved in the register like any mark.
        </p>
        {isAdmin ? (
          <form onSubmit={(e) => { e.preventDefault(); if (test.code.trim()) simulate.mutate(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="form-input" style={{ maxWidth: 260, fontFamily: 'monospace' }} value={test.code} onChange={(e) => setTest({ ...test, code: e.target.value })} placeholder="Device ID, roll no or employee code" aria-label="Who" />
            <select aria-label="In or out" className="form-select" style={{ width: 'auto' }} value={test.dir} onChange={(e) => setTest({ ...test, dir: e.target.value })}>
              <option value="">In or out by the time (as the machine does)</option><option value="in">Arriving</option><option value="out">Leaving</option>
            </select>
            {devices.length > 0 && (
              <select aria-label="As if from" className="form-select" style={{ width: 'auto' }} value={test.device} onChange={(e) => setTest({ ...test, device: e.target.value })}>
                <option value="">No machine</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            <button type="submit" className="btn btn-teal" disabled={simulate.isPending || !test.code.trim()}><Fingerprint size={15} /> {simulate.isPending ? 'Punching…' : 'Punch'}</button>
          </form>
        ) : <div style={{ fontSize: 13, color: '#64748B' }}>The administrator can make test punches.</div>}
        {testResult && (
          <div className={`alert ${testResult.ok ? 'alert-success' : 'alert-danger'}`} style={{ marginTop: 12, marginBottom: 0 }}>
            {testResult.ok ? <><strong>{testResult.person?.name}</strong> ({testResult.person?.className}) — {testResult.message}</> : testResult.message}
          </div>
        )}
      </Section>

      <Section title={punches.length >= 200 ? "Today's punches (the latest 200)" : `Today's punches (${punches.length})`} icon={RefreshCw}
        right={punches.length >= 200 && <Link className="btn btn-outline btn-sm" to="/attendance/biometric-attendance?view=punches">All in the Punch log</Link>}>
        {punches.length === 0 ? <div style={{ fontSize: 13, color: '#64748B' }}>No punches or scans yet today.</div> : (
          <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>Time</th><th>Name</th><th>Class / Designation</th><th>How</th><th>In / Out</th><th>Machine</th></tr></thead>
              <tbody>
                {punches.map((p) => (
                  <tr key={p.id} style={p.matched === false ? { background: '#FFFBEB' } : undefined}>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{timeOf(p.punchTime)}</td>
                    <td style={{ fontWeight: 600 }}>{p.person?.name}</td>
                    <td style={{ fontSize: 12.5 }}>{[p.person?.className, p.person?.sectionName].filter(Boolean).join(' — ')}</td>
                    <td style={{ fontSize: 12.5, textTransform: 'capitalize' }}>{p.method}</td>
                    <td><span className={`badge ${p.matched === false ? 'badge-yellow' : p.direction === 'out' ? 'badge-purple' : p.direction === 'again' ? 'badge-blue' : 'badge-green'}`} title={p.matched === false ? 'This number is not linked to anyone yet: People & fingers → Users on the machines. It is marked once linked.' : undefined}>{p.matched === false ? 'Not linked' : p.direction === 'out' ? 'Out' : p.direction === 'again' ? 'Again' : 'In'}</span></td>
                    <td style={{ fontSize: 12.5 }}>{p.deviceName || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
