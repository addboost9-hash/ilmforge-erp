/**
 * IlmForge — Online Payments (Fees › Online Payment)
 *   What the school takes (set in Payment Settings › Online & Wallets),
 *   the payments parents sent to approve, recording one by hand, and the
 *   recent wallet / card / online fee payments.
 */
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../api/client';
import toast from 'react-hot-toast';
import { money, fromPaisa, toPaisa } from '../../utils/currency';
import { feePeriod } from '../../utils/feeMonth';
import { Globe, ExternalLink, X, Search, Plus } from 'lucide-react';
import OnlinePaymentsQueue from '../../components/fees/OnlinePaymentsQueue';

/* ── Gateway config ──────────────────────────── */
const GATEWAYS = [
  {
    id:      'jazzcash',
    label:   'JazzCash',
    color:   '#EF4444',
    bgLight: '#FEF2F2',
    icon:    '📱',
    tagline: "Pakistan's leading mobile wallet",
    desc:    'Students and parents can pay school fees directly via the JazzCash app, USSD *786#, or any JazzCash merchant.',
    steps: [
      'Open JazzCash app or dial *786#',
      'Select "Send Money" or "Bill Payment"',
      'Enter the school JazzCash account number',
      'Enter fee amount and confirm with PIN',
      'Share transaction ID with the school',
    ],
    accountLabel: 'JazzCash Account',
    settingsKey:  'jazzcashAccount',
    color2:       '#B91C1C',
  },
  {
    id:      'easypaisa',
    label:   'EasyPaisa',
    color:   '#10B981',
    bgLight: '#ECFDF5',
    icon:    '💚',
    tagline: 'Telenor EasyPaisa mobile payments',
    desc:    'Widely used across Pakistan. Parents can pay via EasyPaisa app, SMS, or any EasyPaisa retailer.',
    steps: [
      'Open EasyPaisa app or dial *786#',
      'Choose "Send Money" or "Pay Bill"',
      'Enter school EasyPaisa mobile number',
      'Confirm the amount and authenticate',
      'Note the Transaction ID (TID) for records',
    ],
    accountLabel: 'EasyPaisa Number',
    settingsKey:  'easypaisaAccount',
    color2:       '#065F46',
  },
  {
    id:      'card',
    label:   'Debit / Credit Card',
    color:   '#6366F1',
    bgLight: '#EEF2FF',
    icon:    '💳',
    tagline: 'Visa & Mastercard via secure gateway',
    desc:    'Parents can pay using any Visa or Mastercard debit/credit card through the school online portal.',
    steps: [
      'Visit the school payment portal link',
      'Enter student roll number or ID',
      'Enter fee amount to pay',
      'Provide card details on the secure page',
      'Save the payment receipt',
    ],
    accountLabel: 'Payment Portal URL',
    settingsKey:  'cardPaymentUrl',
    color2:       '#4338CA',
  },
];

/* ── Record Payment Modal ──────────────────────
   An online payment pays a fee bill like any other: choose the student,
   then the bill, and it is recorded with Fee Collection's own payment
   (receipt, the bill marked paid, the parent told). It used to post to an
   address that did not exist, so nothing was ever saved. */
const pkToday = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const METHOD = { jazzcash: 'wallet', easypaisa: 'wallet', card: 'card' };

function RecordPaymentModal({ gateway, onClose, onSaved, recent }) {
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [invoiceId, setInvoiceId] = useState('');
  const [form, setForm] = useState({ amount: '', transactionId: '', date: pkToday(), notes: '' });
  const [loading, setLoading] = useState(false);

  const { data: studentResults = [] } = useQuery({
    queryKey: ['online-pay-student', studentSearch],
    queryFn: () => api.get('/students', { params: { search: studentSearch, limit: 8 } }).then(r => r.data.data || []),
    enabled: studentSearch.length > 1 && !selectedStudent,
  });
  const { data: fees, isLoading: feesLoading } = useQuery({
    queryKey: ['student-fee', selectedStudent?.id],
    queryFn: () => api.get(`/fees/student/${selectedStudent.id}`).then(r => r.data.data),
    enabled: !!selectedStudent,
  });
  // Bills still owing, oldest first: a payment normally clears the oldest.
  const unpaid = (fees?.invoices || []).filter(i => i.dueAmount > 0).slice().reverse();
  const invoice = unpaid.find(i => String(i.id) === String(invoiceId));

  const pickStudent = (s) => {
    setSelectedStudent(s);
    setStudentSearch(s.name);
    setInvoiceId('');
    setForm(f => ({ ...f, amount: '' }));
  };
  const pickInvoice = (id) => {
    setInvoiceId(id);
    const inv = unpaid.find(i => String(i.id) === String(id));
    if (inv) setForm(f => ({ ...f, amount: String(fromPaisa(inv.dueAmount)) }));
  };
  // Choose the oldest unpaid bill once the student's bills arrive.
  useEffect(() => {
    if (selectedStudent && !invoiceId && unpaid.length) pickInvoice(unpaid[0].id);
  }, [fees, selectedStudent]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!selectedStudent) return toast.error('Choose the student.');
    if (!invoice) return toast.error('Choose the fee bill this payment is for.');
    const paisa = toPaisa(form.amount);
    if (!paisa || paisa <= 0) return toast.error('Enter the amount paid.');
    if (paisa > invoice.dueAmount) return toast.error(`The bill has ${money(invoice.dueAmount)} due. Enter that or less.`);
    const ref = form.transactionId.trim();
    if (!ref) return toast.error('Enter the transaction ID from the payment message.');
    // The same transaction recorded twice would count the money twice.
    if ((recent || []).some(p => !p.voidedAt && String(p.remarks || '').includes(`Ref ${ref}`))) {
      return toast.error(`Transaction ${ref} is already recorded.`);
    }
    setLoading(true);
    try {
      const r = await api.post('/fees/payments', {
        invoiceId: invoice.id,
        amountPaid: paisa,
        method: METHOD[gateway.id] || 'online',
        paymentDate: form.date,
        remarks: [`${gateway.label} · Ref ${ref}`, form.notes.trim()].filter(Boolean).join(' · '),
      });
      toast.success(`Recorded: receipt ${r.data.data?.receiptNo || ''} for ${selectedStudent.name}.`);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'The payment could not be recorded.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="record-online-title" style={{ background: '#fff', borderRadius: 14, padding: 26, width: '100%', maxWidth: 460, boxShadow: '0 8px 40px rgba(0,0,0,0.18)', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div id="record-online-title" style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>
            {gateway.icon} Record a {gateway.label} payment
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9CA3AF' }}><X size={18}/></button>
        </div>

        <div className="form-group" style={{ marginBottom: 14 }}>
          <label className="form-label" htmlFor="op-student">Student *</label>
          <div style={{ position: 'relative' }}>
            <Search size={13} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }}/>
            <input id="op-student" className="form-input" style={{ paddingLeft: 32, fontSize: 13 }}
              placeholder="Name, roll number or parent's phone"
              value={studentSearch}
              onChange={e => { setStudentSearch(e.target.value); setSelectedStudent(null); setInvoiceId(''); }} />
          </div>
          {studentSearch.length > 1 && !selectedStudent && studentResults.length > 0 && (
            <div style={{ border: '1px solid #E5E7EB', borderRadius: 8, overflow: 'hidden', marginTop: 4, boxShadow: '0 4px 12px rgba(0,0,0,0.07)' }}>
              {studentResults.map(s => (
                <button type="button" key={s.id} onClick={() => pickStudent(s)}
                  style={{ width: '100%', textAlign: 'left', padding: '8px 12px', cursor: 'pointer', fontSize: 13, border: 0, borderBottom: '1px solid #F3F4F6', background: '#fff', display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600 }}>{s.name} <span style={{ color: '#6B7280', fontWeight: 400 }}>· {s.rollNo}</span></span>
                  <span style={{ color: '#6B7280', fontSize: 12 }}>{s.class?.name || ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {selectedStudent && (
          <div className="form-group" style={{ marginBottom: 14 }}>
            <label className="form-label" htmlFor="op-bill">Fee bill *</label>
            {feesLoading ? <div style={{ fontSize: 12.5, color: '#6B7280' }}>Loading bills…</div>
              : unpaid.length ? (
                <select id="op-bill" className="form-input" value={invoiceId} onChange={e => pickInvoice(e.target.value)}>
                  {unpaid.map(i => <option key={i.id} value={i.id}>{feePeriod(i) || i.feeTitle} — {money(i.dueAmount)} due</option>)}
                </select>
              ) : <div style={{ fontSize: 12.5, color: '#15803D', fontWeight: 600 }}>{selectedStudent.name} has no unpaid bills.</div>}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
          <div className="form-group">
            <label className="form-label" htmlFor="op-amount">Amount paid (Rs.) *</label>
            <input id="op-amount" className="form-input" type="number" min="1" value={form.amount}
              onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} placeholder="e.g. 2500" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="op-date">Paid on</label>
            <input id="op-date" className="form-input" type="date" value={form.date} max={pkToday()}
              onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: 14 }}>
          <label className="form-label" htmlFor="op-ref">Transaction ID *</label>
          <input id="op-ref" className="form-input" value={form.transactionId}
            onChange={e => setForm(f => ({ ...f, transactionId: e.target.value }))}
            placeholder={gateway.id === 'jazzcash' ? 'e.g. 012345678901' : gateway.id === 'easypaisa' ? 'e.g. 23456789012' : 'e.g. TXN123456'} />
        </div>

        <div className="form-group" style={{ marginBottom: 18 }}>
          <label className="form-label" htmlFor="op-notes">Note (optional)</label>
          <input id="op-notes" className="form-input" value={form.notes}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="e.g. paid by the father" />
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} style={{ flex: 1 }}>Cancel</button>
          <button type="button" className="btn btn-sm" style={{ flex: 1, background: gateway.color, color: '#fff', border: 'none' }}
            onClick={save} disabled={loading || !invoice}>
            {loading ? 'Recording…' : 'Record payment'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── What the school takes ───────────────────────
   Wallets, Raast, the bank, and the online connections, as set in
   Payment Settings › Online & Wallets (no credentials are sent here). */
function WaysStrip() {
  const { data } = useQuery({
    queryKey: ['online-pay-status'],
    queryFn: () => api.get('/online-pay/status').then(r => r.data.data),
  });
  if (!data) return null;
  const chips = [
    { label: 'Bank deposit / transfer', on: data.bank },
    ...['jazzcash', 'easypaisa', 'raast'].map(k => {
      const w = data.wallets.find(x => x.kind === k);
      return { label: k === 'raast' ? 'Raast' : `${k === 'jazzcash' ? 'JazzCash' : 'Easypaisa'} wallet`, on: !!w, note: w?.number };
    }),
    ...data.gateways.map(g => ({ label: g.name === 'biller' ? '1Bill / Kuickpay' : `${g.label} online`, on: g.on && g.mode === 'live', test: g.on && g.mode !== 'live' })),
  ];
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: '#1E3A5F' }}>How parents can pay</h3>
        <Link to="/settings/payments?tab=online" style={{ fontSize: 12.5, fontWeight: 700, color: '#0D9488', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <ExternalLink size={12}/> Set up in Payment Settings › Online &amp; Wallets
        </Link>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {chips.map(c => (
          <span key={c.label} style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 99,
            background: c.on ? '#DCFCE7' : c.test ? '#FEF3C7' : '#F1F5F9', color: c.on ? '#15803D' : c.test ? '#B45309' : '#94A3B8' }}>
            {c.on ? '✓' : c.test ? '…' : '✕'} {c.label}{c.note ? ` · ${c.note}` : ''}{c.test ? ' (test mode)' : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Main Page ───────────────────────────────── */
export default function OnlinePaymentPage() {
  const qc = useQueryClient();
  const [recordGateway, setRecordGateway] = useState(null);

  // The payments recorded from this page are fee payments made by wallet
  // (JazzCash, EasyPaisa) or card.
  const { data: txns = [] } = useQuery({
    queryKey: ['recent-payments-online'],
    queryFn: () => api.get('/fees/payments', { params: { method: 'wallet,card,online', limit: 200 } })
      .then(r => r.data.data || []).catch(() => []),
  });

  const providerColor = id => ({
    jazzcash:  '#EF4444',
    easypaisa: '#10B981',
    card:      '#6366F1',
  }[id] || '#6B7280');

  return (
    <div className="page-content fade-in">
      {recordGateway && (
        <RecordPaymentModal
          gateway={recordGateway}
          onClose={() => setRecordGateway(null)}
          onSaved={() => { qc.invalidateQueries({ queryKey: ['recent-payments-online'] }); qc.invalidateQueries({ queryKey: ['student-fee'] }); }}
          recent={txns}
        />
      )}

      <div className="page-header-band">
        <div className="page-header-left">
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={20} color="#0073b7"/> Online Payments
          </h1>
          <p style={{ color: '#64748b', fontSize: 13, marginTop: 2 }}>
            Approve the payments parents send, see what is paid online, and record one yourself
          </p>
        </div>
      </div>

      <WaysStrip />

      <div style={{ marginBottom: 16 }}>
        <OnlinePaymentsQueue />
      </div>

      {/* A payment the office learnt of another way (a phone call, a screenshot). */}
      <div className="card" style={{ marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: '#334155', fontWeight: 600 }}>Record a payment yourself:</span>
        {GATEWAYS.map(gw => (
          <button key={gw.id} type="button" className="btn btn-sm" onClick={() => setRecordGateway(gw)}
            style={{ background: gw.bgLight, color: gw.color2, border: `1px solid ${gw.color}40`, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Plus size={13}/> {gw.label}
          </button>
        ))}
      </div>

      {/* Recent online payments table */}
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#111827' }}>Recent Online Payments</h3>
          <span style={{ fontSize: 12, color: '#9CA3AF' }}>Latest {Math.min(txns.length, 20)}</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table-modern">
            <thead>
              <tr>
                {['Paid on', 'Student', 'Fee', 'Amount', 'Paid by', 'Receipt / reference', 'Status'].map(h => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {txns.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#94a3b8', fontSize: 13 }}>
                    No online payments recorded yet
                  </td>
                </tr>
              ) : txns.slice(0, 20).map(t => {
                const voided = !!t.voidedAt;
                const how = /jazzcash/i.test(t.remarks || '') ? 'JazzCash' : /easypaisa/i.test(t.remarks || '') ? 'EasyPaisa' : t.method === 'card' ? 'Card' : t.method;
                const pc = providerColor(/jazzcash/i.test(how) ? 'jazzcash' : /easypaisa/i.test(how) ? 'easypaisa' : 'card');
                return (
                  <tr key={t.id} style={{ opacity: voided ? 0.55 : 1 }}>
                    <td style={{ fontSize: 12, color: '#6B7280' }}>{t.paymentDate ? new Date(t.paymentDate).toLocaleDateString('en-PK') : '—'}</td>
                    <td style={{ fontWeight: 600 }}>{t.invoice?.student?.name || '—'}<div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 400 }}>{t.invoice?.student?.class?.name || ''}</div></td>
                    <td style={{ fontSize: 12.5 }}>{feePeriod(t.invoice || {}) || t.invoice?.feeTitle || '—'}</td>
                    <td style={{ fontWeight: 700, color: '#0073b7', textDecoration: voided ? 'line-through' : 'none' }}>{money(t.amountPaid)}</td>
                    <td><span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: pc + '18', color: pc }}>{how}</span></td>
                    <td style={{ fontFamily: 'monospace', fontSize: 11.5, color: '#374151' }}>{t.receiptNo || '—'}<div style={{ color: '#94a3b8' }}>{(String(t.remarks || '').match(/Ref ([^·]+)/) || [])[1] || ''}</div></td>
                    <td><span style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 9px', borderRadius: 99, background: voided ? '#FEE2E2' : '#DCFCE7', color: voided ? '#DC2626' : '#15803D' }}>{voided ? 'cancelled' : 'received'}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
