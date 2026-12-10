/**
 * Parent portal › Fees › Pay fee: every way the school takes fees, for one
 * child, with what they owe.
 *
 *   Pay online         JazzCash / Easypaisa checkout (when the school has it live)
 *   Consumer number    1Bill / Kuickpay: pay from any bank app, ATM or wallet
 *   Wallet / Raast / bank transfer
 *                      send to the school's number, then send the transaction
 *                      ID here; the school approves it
 *   My payments        what was sent and what became of it
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { goToGateway, RESULT_TEXT } from '../../utils/gatewayForm';
import { feePeriod } from '../../utils/feeMonth';

const NAVY = '#1B2F6E';
const Rs = (p) => 'Rs. ' + (Number(p || 0) / 100).toLocaleString('en-PK');
const pkToday = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const dmy = (ymd) => (ymd ? String(ymd).slice(0, 10).split('-').reverse().join('/') : '');
const errText = (e, f) => e?.response?.data?.message || e?.message || f;

const box = { background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '12px 14px' };
const input = { width: '100%', border: '1.5px solid #E5E7EB', borderRadius: 9, padding: '10px 12px', fontSize: 13.5, fontFamily: 'inherit', boxSizing: 'border-box' };
const label = { fontSize: 12, fontWeight: 600, color: '#64748B', display: 'block', marginBottom: 4 };
const primary = { padding: '11px 14px', background: NAVY, color: '#fff', border: 'none', borderRadius: 9, fontWeight: 700, fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit' };

function copyText(t) { try { navigator.clipboard.writeText(t); } catch { /* select it instead */ } }

const STATUS = {
  pending: { bg: '#FEF3C7', c: '#B45309', t: 'Waiting for the school' },
  paid: { bg: '#DCFCE7', c: '#15803D', t: 'Paid' },
  failed: { bg: '#FEE2E2', c: '#B91C1C', t: 'Not accepted' },
  refunded: { bg: '#F1F5F9', c: '#64748B', t: 'Refunded' },
};

function Account({ title, lines }) {
  return (
    <div style={{ ...box, background: '#fff' }}>
      <div style={{ fontSize: 12, color: '#64748B' }}>{title}</div>
      {lines.filter(Boolean).map(([k, v, mono]) => (
        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', marginTop: 4 }}>
          <span style={{ fontSize: 12.5, color: '#64748B' }}>{k}</span>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
            <strong style={{ fontSize: 13.5, color: NAVY, fontFamily: mono ? 'Consolas, monospace' : 'inherit', overflowWrap: 'anywhere' }} dir="auto">{v}</strong>
            {mono && <button type="button" onClick={() => copyText(String(v))} style={{ border: '1px solid #E2E8F0', background: '#fff', borderRadius: 6, fontSize: 11, padding: '2px 6px', cursor: 'pointer' }}>Copy</button>}
          </span>
        </div>
      ))}
    </div>
  );
}

function ClaimForm({ studentId, ways, onSent }) {
  const [channel, setChannel] = useState(ways.claimChannels[0]?.channel || '');
  const [f, setF] = useState({ amount: String(Math.round(ways.due / 100) || ''), ref: '', paidOn: pkToday(), sender: '', note: '' });
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: () => api.post('/online-pay/claims', {
      studentId, channel, amount: Math.round(Number(f.amount) * 100), ref: f.ref, paidOn: f.paidOn, sender: f.sender, note: f.note,
    }),
    onSuccess: () => { setSent(true); onSent(); },
  });
  const wallet = ways.wallets.find((w) => `claim_${w.kind}` === channel);
  const kind = channel.replace('claim_', '');
  if (sent) {
    return (
      <div style={{ ...box, background: '#DCFCE7', borderColor: '#86EFAC', color: '#15803D', fontWeight: 600, fontSize: 13.5 }}>
        ✅ Sent. The school will check transaction {f.ref} and the fee will show as paid. You can follow it under "My payments" below.
        <div><button type="button" style={{ ...primary, marginTop: 10, padding: '7px 12px' }} onClick={() => { setSent(false); setF((x) => ({ ...x, ref: '', note: '' })); send.reset(); }}>Send another</button></div>
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {ways.claimChannels.map((c) => (
          <button key={c.channel} type="button" onClick={() => setChannel(c.channel)}
            style={{ flex: '1 1 100px', padding: '9px 10px', borderRadius: 9, border: `2px solid ${channel === c.channel ? NAVY : '#E2E8F0'}`, background: channel === c.channel ? '#EEF2FF' : '#fff', color: channel === c.channel ? NAVY : '#6B7280', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>
            {c.label}
          </button>
        ))}
      </div>

      <div>
        <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 6 }}>1. Send the fee to the school</div>
        {wallet && (
          <Account title={kind === 'raast' ? 'Raast: send from any bank app (Raast / Send money)' : `Open your ${wallet.label} app › Send money › ${wallet.label} account`}
            lines={[[kind === 'raast' ? 'Raast ID' : 'Number', wallet.number, true], wallet.title && ['Account title', wallet.title]]} />
        )}
        {kind === 'bank' && ways.bank && (
          <Account title="Transfer from your bank app (IBFT / Raast) or at the bank"
            lines={[['Bank', ways.bank.bankName], ['Account title', ways.bank.accountTitle], ['Account / IBAN', ways.bank.accountNumber, true]]} />
        )}
        <div style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>Check the account title your app shows before you confirm. Keep the message with the transaction ID.</div>
      </div>

      <div>
        <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 6 }}>2. Send the transaction ID here</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <div>
            <label style={label} htmlFor="pf-ref">Transaction ID (TID) *</label>
            <input id="pf-ref" style={input} value={f.ref} placeholder="From the payment message" onChange={(e) => setF((x) => ({ ...x, ref: e.target.value }))} />
          </div>
          <div>
            <label style={label} htmlFor="pf-amt">Amount sent (Rs) *</label>
            <input id="pf-amt" style={input} type="number" min="1" value={f.amount} onChange={(e) => setF((x) => ({ ...x, amount: e.target.value }))} />
          </div>
          <div>
            <label style={label} htmlFor="pf-date">Date sent *</label>
            <input id="pf-date" style={input} type="date" max={pkToday()} value={f.paidOn} onChange={(e) => setF((x) => ({ ...x, paidOn: e.target.value }))} />
          </div>
          <div>
            <label style={label} htmlFor="pf-from">Sent from (number, optional)</label>
            <input id="pf-from" style={input} inputMode="tel" placeholder="03XXXXXXXXX" value={f.sender} onChange={(e) => setF((x) => ({ ...x, sender: e.target.value }))} />
          </div>
        </div>
        <div style={{ marginTop: 10 }}>
          <label style={label} htmlFor="pf-note">Note (optional)</label>
          <input id="pf-note" style={input} maxLength={200} placeholder="e.g. Fee for July and August" value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} />
        </div>
      </div>
      {send.isError && <div style={{ background: '#FEE2E2', border: '1px solid #FECACA', borderRadius: 8, padding: '10px 12px', color: '#B91C1C', fontSize: 13 }}>{errText(send.error, 'Could not send. Try again.')}</div>}
      <button type="button" style={primary} disabled={send.isPending || !f.ref.trim() || !(Number(f.amount) > 0)} onClick={() => send.mutate()}>
        {send.isPending ? 'Sending…' : '✅ I have paid: send it to the school'}
      </button>
    </div>
  );
}

function OnlinePay({ studentId, ways }) {
  const [amount, setAmount] = useState(String(Math.round(ways.due / 100) || ''));
  const go = useMutation({
    mutationFn: (gateway) => api.post('/online-pay/checkout', { studentId, gateway, amount: Math.round(Number(amount) * 100) }),
    onSuccess: (r) => { try { goToGateway(r.data.data.form); } catch (e) { toast.error(e.message); } },
  });
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div>
        <label style={label} htmlFor="pf-online-amt">Amount to pay (Rs)</label>
        <input id="pf-online-amt" style={input} type="number" min="10" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>The full amount due is filled in; you may pay less. It pays the oldest month first.</div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {ways.online.map((o) => (
          <button key={o.gateway} type="button" style={{ ...primary, flex: '1 1 140px', background: o.gateway === 'jazzcash' ? '#C8102E' : '#16A34A' }}
            disabled={go.isPending || !(Number(amount) >= 10)} onClick={() => go.mutate(o.gateway)}>
            {go.isPending && go.variables === o.gateway ? 'Opening…' : `Pay with ${o.label}`}
          </button>
        ))}
      </div>
      {go.isError && <div style={{ color: '#B91C1C', fontSize: 13 }}>{errText(go.error, 'Could not open the payment page.')}</div>}
      <div style={{ fontSize: 12, color: '#64748B' }}>You go to the {ways.online.map((o) => o.label).join(' / ')} page to pay, then come back here. The fee is recorded at once, with a receipt.</div>
    </div>
  );
}

function ConsumerNumber({ network }) {
  if (!network.consumer) return <div style={{ fontSize: 13, color: '#64748B' }}>No challan has been issued yet. Ask the school for the fee challan: its consumer number is printed on it.</div>;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <Account title={`${network.label} consumer number`} lines={[['Consumer no.', network.consumer, true], ['Amount', `${Rs(network.amount)}${network.lateFee ? ` (after ${dmy(network.dueDate)}: ${Rs(network.amount + network.lateFee)})` : ''}`], ['Due date', dmy(network.dueDate)]]} />
      <ol style={{ margin: 0, paddingLeft: 20, listStyle: 'decimal', fontSize: 13, color: '#374151', lineHeight: 1.8 }}>
        <li>Open any bank app, JazzCash or Easypaisa (or go to an ATM).</li>
        <li>Choose <b>Bill payment</b> › <b>{network.label.split(' ')[0]}</b> (or "Education / School fee").</li>
        <li>Enter the consumer number above. The app shows the student's name and amount: check them and pay.</li>
        <li>That's all: the fee is recorded by itself and you get a receipt message.</li>
      </ol>
    </div>
  );
}

export default function PayFeeDialog({ student, returned, onClose }) {
  const qc = useQueryClient();
  const { data: ways, isLoading, error, refetch } = useQuery({
    queryKey: ['pay-ways', student?.id],
    queryFn: () => api.get('/online-pay/ways', { params: { studentId: student.id } }).then((r) => r.data.data),
    enabled: !!student?.id,
  });
  const options = useMemo(() => {
    if (!ways) return [];
    return [
      ways.online.length && { id: 'online', label: 'Pay online' },
      ways.network?.consumer && { id: 'network', label: 'Consumer number' },
      ways.claimChannels.length && { id: 'claim', label: 'Wallet / Raast / Bank' },
    ].filter(Boolean);
  }, [ways]);
  const [tab, setTab] = useState(null);
  useEffect(() => { if (!tab && options.length) setTab(options[0].id); }, [options, tab]);
  const r = returned && RESULT_TEXT[returned.result];
  const refresh = () => { refetch(); qc.invalidateQueries({ queryKey: ['parent-fees'] }); };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="pay-fee-title" style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 520, padding: '20px 18px', boxShadow: '0 20px 60px rgba(0,0,0,0.25)', maxHeight: '92vh', overflowY: 'auto', display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div id="pay-fee-title" style={{ fontWeight: 800, fontSize: 16, color: NAVY }}>💳 Pay fee{student?.name ? ` · ${student.name}` : ''}</div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#94A3B8', lineHeight: 1 }}>×</button>
        </div>

        {r && (
          <div style={{ ...box, background: r.tone === 'ok' ? '#DCFCE7' : r.tone === 'bad' ? '#FEE2E2' : '#FEF3C7', borderColor: 'transparent', fontSize: 13, fontWeight: 600, color: r.tone === 'ok' ? '#15803D' : r.tone === 'bad' ? '#B91C1C' : '#92400E' }}>
            {r.text}
          </div>
        )}

        {isLoading && <div style={{ color: '#64748B', fontSize: 13 }}>Loading…</div>}
        {error && <div style={{ color: '#B91C1C', fontSize: 13 }}>{errText(error, 'Could not load.')}</div>}

        {ways && (
          <>
            <div style={box}>
              <div style={{ fontSize: 12.5, color: '#64748B' }}>Total due</div>
              <div style={{ fontWeight: 900, fontSize: 20, color: ways.due > 0 ? '#B91C1C' : '#15803D' }}>{ways.due > 0 ? Rs(ways.due) : 'Nothing due 🎉'}</div>
              {ways.invoices.length > 0 && (
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
                  {ways.invoices.slice(0, 6).map((i) => `${feePeriod(i) || i.feeTitle}: ${Rs(i.due)}`).join(' · ')}{ways.invoices.length > 6 ? ` · and ${ways.invoices.length - 6} more` : ''}
                </div>
              )}
            </div>

            {ways.due > 0 && options.length > 0 && (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid #E2E8F0' }}>
                  {options.map((o) => (
                    <button key={o.id} type="button" onClick={() => setTab(o.id)}
                      style={{ padding: '8px 12px', border: 0, borderBottom: `3px solid ${tab === o.id ? NAVY : 'transparent'}`, background: 'none', fontWeight: 700, fontSize: 13, color: tab === o.id ? NAVY : '#64748B', cursor: 'pointer', fontFamily: 'inherit' }}>
                      {o.label}
                    </button>
                  ))}
                </div>
                {tab === 'online' && <OnlinePay studentId={student.id} ways={ways} />}
                {tab === 'network' && <ConsumerNumber network={ways.network} />}
                {tab === 'claim' && <ClaimForm studentId={student.id} ways={ways} onSent={refresh} />}
              </>
            )}
            {ways.due > 0 && options.length === 0 && (
              <div style={{ ...box, fontSize: 13, color: '#374151' }}>
                The school does not take fees online yet. Pay at the school office, or deposit the fee challan at the bank printed on it.
              </div>
            )}

            {ways.payments.length > 0 && (
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 6 }}>My payments</div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {ways.payments.map((p) => {
                    const s = STATUS[p.status] || STATUS.pending;
                    return (
                      <div key={p.id} style={{ ...box, padding: '9px 12px', display: 'grid', gap: 3 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>{Rs(p.amount)} · {p.label}</span>
                          <span style={{ background: s.bg, color: s.c, padding: '2px 9px', borderRadius: 99, fontSize: 11.5, fontWeight: 700 }}>{p.kind === 'online' && p.status === 'pending' ? 'Not confirmed yet' : s.t}</span>
                        </div>
                        <div style={{ fontSize: 12, color: '#64748B' }}>
                          {p.ref && <>Ref <code>{p.ref}</code> · </>}{p.paidOn ? `Paid ${dmy(p.paidOn)}` : `Sent ${new Date(p.sentAt).toLocaleDateString('en-PK')}`}
                          {p.receiptNo && <> · Receipt {p.receiptNo}</>}
                        </div>
                        {p.status === 'failed' && p.reason && <div style={{ fontSize: 12, color: '#B91C1C' }}>Reason: {p.reason}</div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
