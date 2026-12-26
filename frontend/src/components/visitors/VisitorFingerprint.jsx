/**
 * A visitor's fingerprint at the Visitor Desk (optional).
 *
 * A browser cannot reach a USB fingerprint reader, so the desk asks an
 * IlmForge Biometric Connector (1.1.0 or later, with its reader) to read the
 * finger: the visitor presses on that computer's reader, and the connector
 * answers with the visitor whose finger it is (their details fill the form)
 * or a new fingerprint (three presses), kept with the visit when it is saved.
 * Nothing here is needed to save a visit.
 *
 *   onFound(result)  the visitor came before: { visitor, children, token }
 *   onNew(token)     a new fingerprint read: saved with the visit
 *   onClear()        the fingerprint was removed or failed
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Fingerprint, X, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import api from '../../api/client';

const NAVY = '#1B2F6E';
const STORE_KEY = 'ilmforge.visitorDesk.reader';
const ACTIVE = ['waiting', 'taken'];
const remembered = () => { try { return parseInt(localStorage.getItem(STORE_KEY), 10) || null; } catch { return null; } };
const remember = (id) => { try { localStorage.setItem(STORE_KEY, String(id)); } catch { /* private window */ } };

export default function VisitorFingerprint({ onFound, onNew, onClear, error }) {
  const { data, refetch, isFetching } = useQuery({
    queryKey: ['visitor-desk-readers'],
    queryFn: () => api.get('/visitor-desk/readers', { silent: true }).then((r) => r.data),
    staleTime: 30_000,
  });
  const readers = data?.data || [];
  const usable = readers.filter((r) => r.supports);
  const [deviceId, setDeviceId] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [job, setJob] = useState(null); // { token, status, step, of, message, kind }
  const [busy, setBusy] = useState(false);
  const tokenRef = useRef(null);

  // The reader chosen last time on this computer, else the first that works.
  useEffect(() => {
    if (deviceId && usable.some((r) => r.id === deviceId)) return;
    const mine = remembered();
    const pick = usable.find((r) => r.id === mine) || usable.find((r) => r.online) || usable[0];
    setDeviceId(pick ? pick.id : null);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the form with a request still open: cancel it (nothing is kept).
  useEffect(() => () => {
    if (tokenRef.current) api.delete(`/visitor-desk/fingerprint/${tokenRef.current}`, { silent: true }).catch(() => {});
  }, []);

  // While the connector works: how far it got, every second.
  useEffect(() => {
    if (!job || !ACTIVE.includes(job.status)) return undefined;
    let stop = false;
    const t = setInterval(async () => {
      try {
        const d = (await api.get(`/visitor-desk/fingerprint/${job.token}`, { silent: true })).data.data;
        if (stop) return;
        if (d.status === 'done' && d.visitorId) {
          setJob({ ...job, ...d, kind: 'found' });
          onFound?.({ visitor: d.visitor, children: d.children || [], token: job.token });
        } else if (d.status === 'done') {
          setJob({ ...job, ...d, kind: 'new' });
          onNew?.(job.token);
        } else {
          if (!ACTIVE.includes(d.status)) tokenRef.current = null;
          setJob((j) => (j && j.token === job.token ? { ...j, ...d } : j));
        }
      } catch (e) {
        if (!stop && e.response?.status === 404) { tokenRef.current = null; setJob((j) => j && { ...j, status: 'failed', message: e.response.data?.message || 'The request was lost: try again.' }); }
      }
    }, 1000);
    return () => { stop = true; clearInterval(t); };
  }, [job?.token, job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    if (!deviceId || !agreed) return;
    setBusy(true);
    try {
      remember(deviceId);
      const r = await api.post('/visitor-desk/fingerprint', { deviceId, agreed: true }, { silent: true });
      tokenRef.current = r.data.data.token;
      setJob({ token: r.data.data.token, status: 'waiting', step: 0, of: 3, message: `Waiting for ${r.data.data.device.name}…`, device: r.data.data.device });
    } catch (e) {
      setJob({ token: null, status: 'failed', message: e.response?.data?.message || 'Could not ask the connector.' });
      refetch();
    } finally { setBusy(false); }
  };

  const clear = () => {
    const token = job?.token;
    tokenRef.current = null;
    setJob(null);
    if (token) api.delete(`/visitor-desk/fingerprint/${token}`, { silent: true }).catch(() => {});
    onClear?.();
  };

  const box = { display: 'grid', gap: 8, border: '1px dashed #CBD5E1', borderRadius: 12, padding: '10px 12px', background: '#F8FAFC' };
  const title = (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: NAVY }}>
      <Fingerprint size={16} /> Fingerprint <span style={{ fontWeight: 400, color: '#94A3B8' }}>(optional)</span>
    </span>
  );

  // No connector that can do it: say what is needed, nothing else.
  if (!usable.length) {
    const old = readers.filter((r) => !r.supports);
    return (
      <div style={box}>
        {title}
        <span style={{ fontSize: 12, color: '#64748B' }}>
          {old.length
            ? `Update the IlmForge Biometric Connector on ${old.map((r) => r.computer || r.name).join(', ')} to version ${data?.minVersion || '1.1.0'} or later to read visitors' fingerprints.`
            : "To read visitors' fingerprints, install the IlmForge Biometric Connector (with a USB fingerprint reader) on this desk's computer and pair it with IlmForge."}
          {' '}<button type="button" className="btn btn-outline btn-sm" style={{ padding: '2px 8px' }} onClick={() => refetch()} disabled={isFetching}><RefreshCw size={12} /> Check again</button>
        </span>
      </div>
    );
  }

  const chosen = usable.find((r) => r.id === deviceId);
  const active = job && ACTIVE.includes(job.status);
  const done = job?.status === 'done';
  return (
    <div style={box} aria-live="polite">
      {title}
      {!job || job.status === 'failed' || job.status === 'cancelled' ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {usable.length > 1 && (
            <select className="form-select" style={{ flex: '0 1 230px', padding: '5px 8px', fontSize: 12.5 }} value={deviceId || ''} onChange={(e) => setDeviceId(parseInt(e.target.value, 10) || null)} aria-label="Fingerprint reader">
              {usable.map((r) => <option key={r.id} value={r.id}>{r.name}{r.online ? '' : ' (offline)'}</option>)}
            </select>
          )}
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> The visitor agrees to give their fingerprint
          </label>
          <button type="button" className="btn btn-outline btn-sm" disabled={!agreed || !deviceId || busy} onClick={start}>
            <Fingerprint size={14} /> {job ? 'Try again' : 'Read fingerprint'}
          </button>
          {chosen && !chosen.online && <span style={{ fontSize: 12, color: '#B45309' }}>{chosen.name} looks offline: open the connector on {chosen.computer || 'that computer'}.</span>}
          {chosen?.online && !chosen.readerConnected && <span style={{ fontSize: 12, color: '#B45309' }}>{chosen.name} says its reader is not plugged in.</span>}
        </div>
      ) : null}
      {active && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ width: 10, height: 10, borderRadius: 999, background: '#F59E0B', animation: 'vdpulse 1s ease-in-out infinite' }} aria-hidden="true" />
          <span style={{ fontSize: 13, color: '#334155', flex: '1 1 220px' }}>
            {job.status === 'waiting' ? `Asking ${job.device?.name || 'the connector'}…` : job.message || 'Ask the visitor to press a finger on the reader.'}
            {/* The connector's own messages usually say how many presses are done. */}
            {job.status === 'taken' && job.step > 0 && !/\d of \d/.test(job.message || '') && <strong> ({job.step} of {job.of})</strong>}
          </span>
          <button type="button" className="btn btn-outline btn-sm" onClick={clear}><X size={13} /> Cancel</button>
          <style>{'@keyframes vdpulse { 0%,100% { opacity: .35 } 50% { opacity: 1 } }'}</style>
        </div>
      )}
      {done && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <CheckCircle2 size={16} color="#15803D" />
          <span style={{ fontSize: 13, color: '#14532D', flex: '1 1 220px' }}>
            {job.kind === 'found' ? `${job.message} Their details are filled in below.` : 'Fingerprint read: it is kept with this visit when you check the visitor in.'}
          </span>
          <button type="button" className="btn btn-outline btn-sm" onClick={clear}><X size={13} /> Remove</button>
        </div>
      )}
      {(job?.status === 'failed' || job?.status === 'cancelled') && job.message && (
        <span role="alert" style={{ fontSize: 12.5, color: job.status === 'failed' ? '#B91C1C' : '#64748B', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          {job.status === 'failed' && <AlertTriangle size={14} style={{ flex: 'none', marginTop: 1 }} />} {job.message}
        </span>
      )}
      {error && <span role="alert" style={{ color: '#B91C1C', fontSize: 12, fontWeight: 500 }}>{error}</span>}
    </div>
  );
}
