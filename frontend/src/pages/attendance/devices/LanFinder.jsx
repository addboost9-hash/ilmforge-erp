/*
 * IlmForge Desktop: ZKTeco machines on the school network, found by
 * themselves. One click adds a machine and connects it: its punches are
 * read from then on, nothing is typed into the machine. A machine with a
 * communication password asks for it; one that is not found can be added by
 * its IP address.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Search, Wifi, CheckCircle2, Info, Loader2, Plus, RefreshCw, MapPin } from 'lucide-react';
import api from '../../../api/client';
import { errText, hint, num } from './shared';

const row = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: '#fff', border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px', minWidth: 0 };

export function useLanScan(enabled) {
  return useQuery({
    queryKey: ['bio-lan-scan'],
    queryFn: () => api.get('/biometric/lan/scan', { silent: true }).then((r) => r.data.data),
    enabled, staleTime: 5 * 60e3, refetchOnWindowFocus: false, retry: false,
  });
}

function Found({ f, onAdded }) {
  const qc = useQueryClient();
  const [name, setName] = useState(f.model || '');
  const [key, setKey] = useState('');
  const add = useMutation({
    mutationFn: () => api.post('/biometric/lan/add', { ip: f.ip, port: f.port, name: name.trim() || undefined, commKey: key || undefined }).then((r) => r.data),
    onSuccess: (r) => {
      toast.success(r.message, { duration: 7000 });
      qc.invalidateQueries({ queryKey: ['bio-devices'] });
      qc.invalidateQueries({ queryKey: ['bio-lan-scan'] });
      onAdded?.(r.data);
    },
    onError: (e) => toast.error(errText(e, 'It could not be added.'), { duration: 8000 }),
  });
  if (f.added?.sameAddress) {
    return (
      <div style={row}>
        <CheckCircle2 size={16} color="#16A34A" />
        <span style={{ fontWeight: 700 }}>{f.added.name}</span>
        <span style={{ fontSize: 12, color: '#64748B' }}>{f.ip} · {f.model || 'ZKTeco'} · added and connected</span>
      </div>
    );
  }
  if (f.added) {
    return (
      <div style={row}>
        <MapPin size={16} color="#B45309" />
        <span style={{ flex: '1 1 220px', fontSize: 13 }}><strong>{f.added.name}</strong> answers at <strong>{f.ip}</strong>.</span>
        <button type="button" className="btn btn-sm btn-teal" disabled={add.isPending} onClick={() => add.mutate()}>{add.isPending ? 'Connecting…' : 'Read it here'}</button>
      </div>
    );
  }
  return (
    <div style={row}>
      <Wifi size={16} color="#0D9488" />
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{f.needsKey ? 'A machine with a password' : `${f.model || 'ZKTeco machine'}`}{f.serial ? <span style={{ fontFamily: 'monospace', fontWeight: 600, color: '#475569' }}> · SN {f.serial}</span> : null}</div>
        <div style={{ fontSize: 12, color: '#64748B' }}>
          {f.ip}{f.port !== 4370 ? `:${f.port}` : ''}
          {f.users !== undefined && !f.needsKey ? ` · ${num(f.users)} users · ${num(f.records)} punches on it` : ''}
          {f.udp ? ' · older model (UDP)' : ''}
        </div>
      </div>
      {f.needsKey ? (
        <input className="form-input" style={{ width: 150 }} inputMode="numeric" value={key} onChange={(e) => setKey(e.target.value.replace(/\D/g, ''))} placeholder="Comm Key" aria-label={`Communication password of the machine at ${f.ip}`} />
      ) : (
        <input className="form-input" style={{ width: 170 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Main gate" aria-label={`Name for the machine at ${f.ip}`} />
      )}
      <button type="button" className="btn btn-sm btn-teal" disabled={add.isPending || (f.needsKey && !key)} onClick={() => add.mutate()}>
        {add.isPending ? <><Loader2 size={13} className="spin" style={{ animation: 'spin 1s linear infinite' }} /> Connecting…</> : <><Plus size={13} /> Add and connect</>}
      </button>
    </div>
  );
}

function ByAddress({ onAdded }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ ip: '', port: '4370', commKey: '', name: '' });
  const add = useMutation({
    mutationFn: () => api.post('/biometric/lan/add', { ip: f.ip.trim(), port: Number(f.port) || 4370, commKey: f.commKey || undefined, name: f.name.trim() || undefined }).then((r) => r.data),
    onSuccess: (r) => {
      toast.success(r.message, { duration: 7000 });
      qc.invalidateQueries({ queryKey: ['bio-devices'] });
      qc.invalidateQueries({ queryKey: ['bio-lan-scan'] });
      onAdded?.(r.data);
    },
    onError: (e) => toast.error(errText(e, 'It could not be reached.'), { duration: 9000 }),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (f.ip.trim()) add.mutate(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <label className="form-group" style={{ margin: 0, flex: '1 1 150px' }}><span className="form-label">Machine's IP address</span>
        <input className="form-input" value={f.ip} onChange={(e) => setF({ ...f, ip: e.target.value })} placeholder="192.168.1.201" style={{ fontFamily: 'monospace' }} /></label>
      <label className="form-group" style={{ margin: 0, width: 90 }}><span className="form-label">Port</span>
        <input className="form-input" inputMode="numeric" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value.replace(/\D/g, '') })} /></label>
      <label className="form-group" style={{ margin: 0, width: 120 }}><span className="form-label">Comm Key</span>
        <input className="form-input" inputMode="numeric" value={f.commKey} onChange={(e) => setF({ ...f, commKey: e.target.value.replace(/\D/g, '') })} placeholder="if set" /></label>
      <label className="form-group" style={{ margin: 0, flex: '1 1 140px' }}><span className="form-label">Name</span>
        <input className="form-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Main gate" /></label>
      <button type="submit" className="btn btn-sm btn-teal" disabled={add.isPending || !f.ip.trim()}>{add.isPending ? 'Connecting…' : 'Connect'}</button>
    </form>
  );
}

/* compact: only machines not added yet (the banner on the machines list). */
export default function LanFinder({ onAdded, compact = false }) {
  const qc = useQueryClient();
  // Searched when the page opens (the server keeps a search a minute), not
  // over and over: the network is not kept busy.
  const { data, isFetching, isError, error } = useLanScan(true);
  const [byIp, setByIp] = useState(false);
  const again = () => api.get('/biometric/lan/scan', { params: { fresh: 1 }, silent: true }).then((r) => qc.setQueryData(['bio-lan-scan'], r.data.data)).catch((e) => toast.error(errText(e, 'The network could not be searched. Check that this computer is on the school Wi-Fi or cable, then try again.'), { duration: 8000 }));
  const [busy, setBusy] = useState(false);
  const searchAgain = async () => { setBusy(true); try { await again(); } finally { setBusy(false); } };
  const found = data?.found || [];
  const fresh = found.filter((f) => !f.added || !f.added.sameAddress);
  const searching = (isFetching && !data) || busy;

  if (compact) {
    if (!fresh.length) return null;
    return (
      <div className="alert alert-info" style={{ marginBottom: 12, display: 'grid', gap: 8 }}>
        <div style={{ fontWeight: 700 }}>Found on the school network:</div>
        {fresh.map((f) => <Found key={`${f.ip}:${f.port}`} f={f} onAdded={onAdded} />)}
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Search size={16} color="#0D9488" />
        <strong style={{ fontSize: 14, flex: 1, minWidth: 200 }}>Machines on this school network</strong>
        <button type="button" className="btn btn-outline btn-sm" disabled={searching} onClick={searchAgain}><RefreshCw size={13} /> Search again</button>
      </div>
      {searching ? (
        <div role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#334155' }}>
          <Loader2 size={16} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
          Searching {data?.networks?.length ? data.networks.join(', ') : 'the network'} for fingerprint machines… a few seconds.
        </div>
      ) : isError ? (
        <div className="alert alert-warning" style={{ margin: 0 }}>{errText(error, 'The network could not be searched.')}</div>
      ) : found.length ? (
        <div style={{ display: 'grid', gap: 8 }}>{found.map((f) => <Found key={`${f.ip}:${f.port}`} f={f} onAdded={onAdded} />)}</div>
      ) : (
        <div className="alert alert-warning" style={{ margin: 0, fontSize: 13 }}>
          No machine answered on {data?.networks?.length ? data.networks.join(', ') : 'this computer\'s network'}. Check the machine is switched on and connected to the same router as this computer (cable or Wi-Fi: on the machine, <strong>Menu → Comm. → Ethernet</strong> or <strong>Wi-Fi</strong> shows its IP address). Then <strong>Search again</strong>, or enter its address below.
        </div>
      )}
      <div>
        <button type="button" aria-expanded={byIp} onClick={() => setByIp((v) => !v)} style={{ background: 'none', border: 'none', padding: 0, color: '#0D9488', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', textDecoration: 'underline' }}>{byIp ? 'Hide' : 'Know its IP address? Connect by address'}</button>
      </div>
      {byIp && <ByAddress onAdded={onAdded} />}
      <div style={{ ...hint, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
        <Info size={13} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>Nothing is typed into the machine. Daffodils ERP reads its punches every few seconds, takes its users' names for linking, keeps its clock right, and finds it again if the router gives it a new address. If this computer is off, the punches wait on the machine and are read when Daffodils ERP opens.</span>
      </div>
    </div>
  );
}
