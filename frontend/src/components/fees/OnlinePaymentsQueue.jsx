/**
 * Payments parents sent from the parent portal, for the office to check:
 * wallet / Raast / bank transfers with their transaction ID (Approve or
 * Reject), and online payments the gateway has not confirmed yet.
 * Used on Fees › Online Payments and in the accountant portal.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { money, toPaisa, rupeesInput } from '../../utils/currency';
import { CheckCircle2, XCircle, RefreshCw, Inbox, AlertTriangle, Copy } from 'lucide-react';

const C = { ink: '#1E3A5F', soft: '#64748B', line: '#E2E8F0', teal: '#0D9488', ok: '#15803D', warn: '#B45309', bad: '#B91C1C' };
const pkToday = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const dmy = (ymd) => (ymd ? String(ymd).slice(0, 10).split('-').reverse().join('/') : '—');
const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const errText = (e, f) => e?.response?.data?.message || e?.message || f;

function Row({ p, onDone }) {
  const [mode, setMode] = useState(null); // 'approve' | 'reject'
  const [amount, setAmount] = useState(rupeesInput(p.amount));
  const [paidOn, setPaidOn] = useState(p.paidOn || pkToday());
  const [reason, setReason] = useState('');
  const claim = p.kind === 'claim';

  const approve = useMutation({
    mutationFn: () => api.post(`/online-pay/claims/${p.id}/approve`, { amount: toPaisa(amount), paidOn }),
    onSuccess: (r) => { toast.success(r.data.message || 'Approved.'); onDone(); },
    onError: (e) => toast.error(errText(e, 'Could not approve.')),
  });
  const reject = useMutation({
    mutationFn: () => api.post(`/online-pay/claims/${p.id}/reject`, { reason }),
    onSuccess: () => { toast.success(claim ? 'Rejected. The parent sees the reason.' : 'Closed.'); onDone(); },
    onError: (e) => toast.error(errText(e, 'Could not save.')),
  });
  const check = useMutation({
    mutationFn: () => api.post(`/online-pay/payments/${p.id}/check`),
    onSuccess: (r) => { toast(r.data.message || 'Checked.'); onDone(); },
    onError: (e) => toast.error(errText(e, 'Could not check.')),
  });
  const copyRef = async () => { try { await navigator.clipboard.writeText(p.ref); toast.success('Copied'); } catch { /* select it instead */ } };

  return (
    <div style={{ border: `1px solid ${C.line}`, borderRadius: 10, padding: 12, background: '#fff', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, color: C.ink, fontSize: 14 }}>{p.student?.name || '—'} <span style={{ fontWeight: 500, color: C.soft, fontSize: 12.5 }}>{[p.student?.className, p.student?.rollNo && `Roll ${p.student.rollNo}`].filter(Boolean).join(' · ')}</span></div>
          <div style={{ fontSize: 12.5, color: '#334155', marginTop: 3, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontWeight: 700 }}>{p.label}</span>
            <span>TID <code style={{ fontWeight: 700 }}>{p.ref}</code> <button type="button" onClick={copyRef} aria-label="Copy transaction ID" style={{ border: 0, background: 'none', cursor: 'pointer', color: C.soft, padding: 0 }}><Copy size={12} /></button></span>
            <span>Paid on {dmy(p.paidOn)}</span>
            {p.sender && <span>From {p.sender}</span>}
            <span style={{ color: C.soft }}>Sent {ago(p.sentAt)}</span>
          </div>
          {p.note && <div style={{ fontSize: 12, color: C.soft, marginTop: 3 }}>Note: {p.note}</div>}
          {p.problem && <div style={{ fontSize: 12, color: C.warn, marginTop: 3, display: 'flex', gap: 5 }}><AlertTriangle size={13} style={{ flex: 'none', marginTop: 1 }} />{p.problem}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontWeight: 900, fontSize: 16, color: C.ink }}>{money(p.amount)}</div>
          <div style={{ fontSize: 11.5, color: p.amount > p.owed ? C.bad : C.soft }}>Owes {money(p.owed)}</div>
        </div>
      </div>

      {p.status === 'pending' && !mode && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {claim && <button type="button" className="btn btn-teal btn-sm" onClick={() => setMode('approve')}><CheckCircle2 size={13} /> Approve</button>}
          {claim && <button type="button" className="btn btn-outline btn-sm" onClick={() => setMode('reject')}><XCircle size={13} /> Reject</button>}
          {!claim && p.gateway === 'easypaisa' && <button type="button" className="btn btn-teal btn-sm" disabled={check.isPending} onClick={() => check.mutate()}><RefreshCw size={13} /> {check.isPending ? 'Asking…' : 'Ask Easypaisa again'}</button>}
          {!claim && <button type="button" className="btn btn-outline btn-sm" onClick={() => setMode('reject')}>Close (not paid)</button>}
          {claim && <span style={{ fontSize: 12, color: C.soft, alignSelf: 'center' }}>Find TID {p.ref} in the school's {p.label} app or bank statement first.</span>}
        </div>
      )}

      {mode === 'approve' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', background: '#F0FDFA', borderRadius: 8, padding: 10 }}>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Amount that arrived (Rs)</label>
            <input className="form-input" type="number" min="1" aria-label="Amount that arrived" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 140 }} />
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Paid on</label>
            <input className="form-input" type="date" max={pkToday()} aria-label="Paid on" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </div>
          <button type="button" className="btn btn-teal btn-sm" disabled={approve.isPending} onClick={() => approve.mutate()}>{approve.isPending ? 'Saving…' : 'Approve and make the receipt'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode(null)}>Cancel</button>
        </div>
      )}
      {mode === 'reject' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', background: '#FEF2F2', borderRadius: 8, padding: 10 }}>
          <div className="form-group" style={{ margin: 0, flex: '1 1 260px' }}>
            <label className="form-label">Reason (the parent sees it)</label>
            <input className="form-input" maxLength={200} aria-label="Reason" placeholder={claim ? 'e.g. No payment with this TID in our JazzCash account' : 'e.g. The parent did not finish the payment'} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <button type="button" className="btn btn-sm" style={{ background: C.bad, color: '#fff', border: 0 }} disabled={reject.isPending || !reason.trim()} onClick={() => reject.mutate()}>{claim ? 'Reject' : 'Close'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode(null)}>Cancel</button>
        </div>
      )}

      {p.status !== 'pending' && (
        <div style={{ fontSize: 12.5, color: p.status === 'paid' ? C.ok : C.bad, fontWeight: 700 }}>
          {p.status === 'paid' ? `Paid${p.receiptNo ? ` · receipt ${p.receiptNo}` : ''}` : `Not accepted: ${p.reason || '—'}`}
          {p.decidedAt && <span style={{ color: C.soft, fontWeight: 500 }}> · {new Date(p.decidedAt).toLocaleDateString('en-PK')}</span>}
        </div>
      )}
    </div>
  );
}

export default function OnlinePaymentsQueue({ compact = false }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState('pending');
  const { data = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['online-pay-queue', status],
    queryFn: () => api.get('/online-pay/queue', { params: { status } }).then((r) => r.data.data || []),
    refetchInterval: status === 'pending' ? 60000 : false,
  });
  const done = () => {
    qc.invalidateQueries({ queryKey: ['online-pay-queue'] });
    qc.invalidateQueries({ queryKey: ['recent-payments-online'] });
  };

  return (
    <div className="card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.ink }}>Payments sent by parents</h3>
          {!compact && <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.soft }}>Wallet, Raast and bank transfers with their transaction ID. Check each in the school's app or statement, then approve: the fee is paid oldest month first, with a receipt and a WhatsApp message.</p>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <div className="tab-list" style={{ margin: 0 }}>
            <button type="button" className={`tab-btn${status === 'pending' ? ' active' : ''}`} onClick={() => setStatus('pending')}>To check{status === 'pending' && data.length ? ` (${data.length})` : ''}</button>
            <button type="button" className={`tab-btn${status === 'done' ? ' active' : ''}`} onClick={() => setStatus('done')}>Decided</button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => refetch()} aria-label="Refresh" disabled={isFetching}><RefreshCw size={13} /></button>
        </div>
      </div>
      {isLoading && <div style={{ fontSize: 13, color: C.soft }}>Loading…</div>}
      {error && <div style={{ fontSize: 13, color: C.bad }}>{errText(error, 'Could not load.')}</div>}
      {!isLoading && !error && data.length === 0 && (
        <div style={{ textAlign: 'center', padding: 24, color: C.soft, fontSize: 13 }}>
          <Inbox size={26} style={{ opacity: 0.5 }} /><div>{status === 'pending' ? 'Nothing to check. Payments parents send appear here.' : 'Nothing decided yet.'}</div>
        </div>
      )}
      {data.map((p) => <Row key={p.id} p={p} onDone={done} />)}
    </div>
  );
}
