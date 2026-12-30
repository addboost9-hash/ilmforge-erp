/**
 * Payment Settings › Online & Wallets: every way a parent can pay without
 * coming to the office, each with its own setup and step-by-step guide.
 *
 *   Bank deposit / transfer   status, links to Bank Settings and Bank Challans
 *   Wallets and Raast         numbers printed on challans; parents send the TID
 *   JazzCash, Easypaisa       online checkout: credentials, addresses to give
 *                             the provider, Rs 10 test payment, Go Live
 *   1Bill / Kuickpay          consumer number on every challan
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../../api/client';
import { goToGateway, RESULT_TEXT } from '../../../utils/gatewayForm';
import { OVERVIEW, GUIDES, DESKTOP_NOTE } from './guides';
import {
  Building2, Smartphone, Globe, Receipt, Copy, ChevronDown, ChevronRight, CheckCircle2,
  AlertTriangle, BookOpen, Save, FlaskConical, Rocket, Info,
} from 'lucide-react';

const C = { ink: '#1E3A5F', soft: '#64748B', line: '#E2E8F0', teal: '#0D9488', ok: '#15803D', warn: '#B45309', bad: '#B91C1C' };
const errText = (e, fallback) => e?.response?.data?.message || e?.message || fallback;

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast.success('Copied'); } catch { toast.error('Select the text and copy it.'); }
}

function Guide({ guide, open: startOpen = false }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => { setOpen(startOpen); }, [startOpen]);
  return (
    <div style={{ border: `1px solid ${C.line}`, borderRadius: 9, background: '#F8FAFC', marginTop: 12 }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 7, padding: '9px 12px', background: 'none', border: 0, cursor: 'pointer', color: C.ink, fontWeight: 700, fontSize: 13, textAlign: 'left' }}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<BookOpen size={14} color={C.teal} /> {guide.title}: step by step
      </button>
      {open && (
        <div style={{ padding: '0 14px 12px 14px' }}>
          <ol style={{ margin: '0 0 0 20px', padding: 0, listStyle: 'decimal' }}>
            {guide.steps.map((s, i) => <li key={i} style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.6, marginBottom: 5 }}>{s}</li>)}
          </ol>
          {guide.notes?.length > 0 && (
            <div style={{ marginTop: 8, display: 'grid', gap: 4 }}>
              {guide.notes.map((n, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, fontSize: 12, color: C.soft, lineHeight: 1.5 }}><Info size={13} style={{ flex: 'none', marginTop: 2 }} />{n}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CardHead({ icon: Icon, title, badge, sub }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Icon size={16} color={C.teal} />
        <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: C.ink }}>{title}</h3>
        {badge}
      </div>
      {sub && <p style={{ margin: '5px 0 0', fontSize: 12.5, color: C.soft, lineHeight: 1.55 }}>{sub}</p>}
    </div>
  );
}

const Badge = ({ tone, children }) => {
  const t = { ok: ['#DCFCE7', C.ok], test: ['#FEF3C7', C.warn], off: ['#F1F5F9', C.soft], bad: ['#FEE2E2', C.bad] }[tone] || ['#F1F5F9', C.soft];
  return <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 9px', borderRadius: 99, background: t[0], color: t[1], whiteSpace: 'nowrap' }}>{children}</span>;
};

function CopyLine({ label, value }) {
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: C.soft, textTransform: 'uppercase', letterSpacing: '.4px' }}>{label}</span>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
        <code style={{ flex: 1, minWidth: 0, overflowX: 'auto', whiteSpace: 'nowrap', fontSize: 12, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 6, padding: '6px 8px', color: C.ink }}>{value}</code>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(value)} aria-label={`Copy ${label}`}><Copy size={13} /></button>
      </div>
    </div>
  );
}

/* ── Bank ─────────────────────────────────────────────────────────── */
function BankCard({ bank, onOpenBank }) {
  return (
    <div className="card">
      <CardHead icon={Building2} title="Bank deposit / transfer"
        badge={bank ? <Badge tone="ok">Ready</Badge> : <Badge tone="off">No account yet</Badge>}
        sub={bank ? `${bank.bankName} · ${bank.accountTitle || ''} · ${bank.accountNumber}` : 'Add the school\'s bank account and it prints on every challan.'} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-outline btn-sm" onClick={onOpenBank}><Building2 size={13} /> {bank ? 'Change the account' : 'Add the bank account'}</button>
        <Link to="/fees/challans" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}><Receipt size={13} /> Bank Challans</Link>
      </div>
      <Guide guide={GUIDES.bank} open={!bank} />
    </div>
  );
}

/* ── Wallets and Raast ────────────────────────────────────────────── */
const WALLET_ROWS = [
  { kind: 'jazzcash', label: 'JazzCash wallet', field: 'number', ph: '03XXXXXXXXX' },
  { kind: 'easypaisa', label: 'Easypaisa wallet', field: 'number', ph: '03XXXXXXXXX' },
  { kind: 'raast', label: 'Raast ID', field: 'id', ph: '03XXXXXXXXX or PK.. IBAN' },
];

function WalletsCard({ wallets }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(wallets || {});
  useEffect(() => { setForm(wallets || {}); }, [wallets]);
  const anyOn = WALLET_ROWS.some((r) => wallets?.[r.kind]?.on);
  const set = (kind, k, v) => setForm((f) => ({ ...f, [kind]: { ...(f[kind] || {}), [k]: v } }));
  const save = useMutation({
    mutationFn: () => api.put('/online-pay/settings/wallets', form),
    onSuccess: (r) => { qc.setQueryData(['online-pay-settings'], r.data.data); toast.success('Wallets saved. They now print on challans and show in the parent portal.'); },
    onError: (e) => toast.error(errText(e, 'Could not save.')),
  });
  return (
    <div className="card">
      <CardHead icon={Smartphone} title="Wallets and Raast (parent sends the transaction ID)"
        badge={anyOn ? <Badge tone="ok">On</Badge> : <Badge tone="off">Off</Badge>}
        sub="Works today, without any agreement: the parent pays into the school's wallet, sends the transaction ID from the parent portal, and the accountant approves it." />
      <div style={{ display: 'grid', gap: 10 }}>
        {WALLET_ROWS.map((r) => {
          const w = form[r.kind] || {};
          return (
            <div key={r.kind} style={{ border: `1px solid ${C.line}`, borderRadius: 9, padding: 10, background: w.on ? '#F0FDFA' : '#FAFAFA' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, color: C.ink, cursor: 'pointer' }}>
                <input type="checkbox" checked={!!w.on} onChange={(e) => set(r.kind, 'on', e.target.checked)} aria-label={`Take fees by ${r.label}`} />
                {r.label}
              </label>
              {w.on && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, marginTop: 8 }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">{r.field === 'id' ? 'Raast ID' : 'Mobile number'}</label>
                    <input className="form-input" aria-label={`${r.label} number`} placeholder={r.ph} value={w[r.field] || ''} onChange={(e) => set(r.kind, r.field, e.target.value)} />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">Account title (as the app shows it)</label>
                    <input className="form-input" aria-label={`${r.label} title`} placeholder="e.g. Al-Huda School" value={w.title || ''} onChange={(e) => set(r.kind, 'title', e.target.value)} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
        <button type="button" className="btn btn-teal btn-sm" onClick={() => save.mutate()} disabled={save.isPending}><Save size={13} /> {save.isPending ? 'Saving…' : 'Save wallets'}</button>
        <Link to="/fees/online-payment" style={{ fontSize: 12.5, color: C.teal, fontWeight: 700 }}>Approve parents' payments: Fees › Online Payments</Link>
      </div>
      <Guide guide={GUIDES.wallets} open={!anyOn} />
    </div>
  );
}

/* ── JazzCash, Easypaisa, 1Bill / Kuickpay ────────────────────────── */
const ICONS = { jazzcash: Smartphone, easypaisa: Smartphone, biller: Receipt };
const URL_LABELS = { returnUrl: 'Return URL', ipnUrl: 'IPN (payment notification) URL', inquiryUrl: 'Bill Inquiry URL', paymentUrl: 'Bill Payment URL' };
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }) : '');

function GatewayCard({ name, g, networks, desktop }) {
  const qc = useQueryClient();
  const initial = useMemo(() => {
    const f = { on: g.on, network: g.network };
    for (const c of g.credentials) f[c.key] = c.secret ? '' : c.value;
    return f;
  }, [g]);
  const [form, setForm] = useState(initial);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const tested = g.tested?.live || g.tested?.sandbox;
  const live = g.mode === 'live';
  const ready = !g.missing.length;

  const put = useMutation({
    mutationFn: (body) => api.put(`/online-pay/settings/gateways/${name}`, body),
    onSuccess: (r, body) => {
      qc.invalidateQueries({ queryKey: ['online-pay-settings'] });
      toast.success(body.mode === 'live' ? `${g.label} is live: parents can use it now.` : body.mode === 'sandbox' ? `${g.label} is back in Test mode.` : 'Saved.');
    },
    onError: (e) => toast.error(errText(e, 'Could not save.')),
  });
  const test = useMutation({
    mutationFn: () => api.post(`/online-pay/settings/gateways/${name}/test`),
    onSuccess: (r) => {
      try { goToGateway(r.data.data.form); } catch (e) { toast.error(e.message); }
    },
    onError: (e) => toast.error(errText(e, 'Could not start the test payment.')),
  });
  const saveBody = () => {
    const body = { on: !!form.on };
    if (name === 'biller') body.network = form.network;
    for (const c of g.credentials) if (!c.secret || form[c.key]) body[c.key] = form[c.key];
    return body;
  };

  const badge = !g.on ? <Badge tone="off">Off</Badge> : live ? <Badge tone="ok">Live</Badge> : <Badge tone="test">Test mode</Badge>;
  const subs = {
    jazzcash: 'The parent pays on JazzCash\'s page (JazzCash wallet, card or a shop voucher); the fee is recorded by itself.',
    easypaisa: 'The parent pays on Easypaisa\'s page; Daffodils ERP confirms it with Easypaisa and records the fee by itself.',
    biller: 'Every challan gets a consumer number the parent pays from any bank app, ATM, JazzCash or Easypaisa; recorded by itself.',
  };

  return (
    <div className="card" style={{ opacity: desktop ? 0.75 : 1 }}>
      <CardHead icon={ICONS[name] || Globe} title={name === 'biller' ? '1Bill / Kuickpay (consumer number)' : `${g.label} online checkout`} badge={badge} sub={subs[name]} />

      {desktop && <div className="alert alert-warning" style={{ fontSize: 12.5, marginBottom: 10 }}><AlertTriangle size={14} /> {DESKTOP_NOTE}</div>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5, marginBottom: 10 }}>
        {tested
          ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: C.ok, fontWeight: 700 }}><CheckCircle2 size={14} /> Test passed {when(g.tested.live || g.tested.sandbox)}</span>
          : <span style={{ color: C.warn, fontWeight: 600 }}>No test payment has gone through yet.</span>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
        {name === 'biller' && (
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Network</label>
            <select className="form-select" aria-label="Bill network" value={form.network || '1bill'} onChange={(e) => setForm((f) => ({ ...f, network: e.target.value }))} disabled={desktop}>
              {Object.entries(networks || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        )}
        {g.credentials.map((c) => (
          <div key={c.key} className="form-group" style={{ margin: 0 }}>
            <label className="form-label">{c.label}</label>
            <input className="form-input" aria-label={`${g.label} ${c.label}`} type={c.secret ? 'password' : 'text'} autoComplete="off" disabled={desktop}
              placeholder={c.secret ? (c.set ? `Saved (${c.hint}). Leave empty to keep it.` : 'Not set') : ''}
              value={form[c.key] || ''} onChange={(e) => setForm((f) => ({ ...f, [c.key]: e.target.value }))} />
            {c.unreadable && <div style={{ fontSize: 11.5, color: C.bad, marginTop: 3 }}>Saved but cannot be read (the server's secret changed): enter it again.</div>}
          </div>
        ))}
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: C.ink, margin: '10px 0', cursor: 'pointer' }}>
        <input type="checkbox" checked={!!form.on} onChange={(e) => setForm((f) => ({ ...f, on: e.target.checked }))} disabled={desktop} aria-label={`${g.label} on`} />
        On {live ? '(parents can use it)' : '(Test mode: parents do not see it yet)'}
      </label>

      {g.urls && (
        <div style={{ display: 'grid', gap: 8, background: '#F8FAFC', border: `1px solid ${C.line}`, borderRadius: 9, padding: 10, marginBottom: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.ink }}>Give these addresses to {name === 'biller' ? 'the network' : g.label}:</div>
          {Object.entries(g.urls).map(([k, v]) => <CopyLine key={k} label={URL_LABELS[k] || k} value={v} />)}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-teal btn-sm" disabled={desktop || put.isPending || !dirty} onClick={() => put.mutate(saveBody())}><Save size={13} /> Save</button>
        {name !== 'biller' && (
          <button type="button" className="btn btn-outline btn-sm" disabled={desktop || dirty || !ready || test.isPending}
            title={dirty ? 'Save first' : !ready ? `Fill in ${g.missing.join(', ')}` : ''} onClick={() => test.mutate()}>
            <FlaskConical size={13} /> {test.isPending ? 'Opening…' : `Make a test payment (Rs 10${live ? ', real' : ''})`}
          </button>
        )}
        {!live && (
          <button type="button" className="btn btn-outline btn-sm" disabled={desktop || dirty || !tested || !g.on || put.isPending}
            title={!tested ? 'A test payment must go through first' : !g.on ? 'Turn it on first' : ''} onClick={() => put.mutate({ mode: 'live' })}>
            <Rocket size={13} /> Go Live
          </button>
        )}
        {live && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={desktop || put.isPending} onClick={() => put.mutate({ mode: 'sandbox' })}>Back to Test mode</button>
        )}
      </div>
      {!ready && g.on === false && <div style={{ fontSize: 12, color: C.soft, marginTop: 8 }}>Still needed: {g.missing.join(', ')}.</div>}

      <Guide guide={GUIDES[name]} open={!g.on && !desktop} />
    </div>
  );
}

export default function OnlinePaymentsTab({ onOpenBank, returned }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['online-pay-settings'],
    queryFn: () => api.get('/online-pay/settings').then((r) => r.data.data),
  });
  if (isLoading) return <div className="card" style={{ color: C.soft, fontSize: 13 }}>Loading…</div>;
  if (error) return <div className="card" style={{ color: C.bad, fontSize: 13 }}>{errText(error, 'Could not load the payment settings.')}</div>;
  const r = returned && RESULT_TEXT[returned.result];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {r && (
        <div className={`alert ${r.tone === 'ok' ? 'alert-success' : r.tone === 'bad' ? 'alert-danger' : 'alert-warning'}`} style={{ fontSize: 13 }}>
          Test payment {returned.ref}: {returned.result === 'paid' ? 'it went through. You can now press "Go Live".' : r.text}
        </div>
      )}

      <div className="card">
        <CardHead icon={Globe} title="How parents can pay without coming to the office"
          sub="Use one or several. Whatever the parent uses, the fee is paid oldest month first and the parent gets a receipt." />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
          {OVERVIEW.map((o, i) => (
            <div key={o.key} style={{ border: `1px solid ${C.line}`, borderRadius: 9, padding: 12, background: '#FAFAFA' }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: C.teal, letterSpacing: '.5px' }}>WAY {i + 1}</div>
              <div style={{ fontWeight: 800, fontSize: 13.5, color: C.ink, margin: '2px 0 4px' }}>{o.title}</div>
              <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.55 }}>{o.how}</div>
              <div style={{ fontSize: 11.5, color: C.soft, marginTop: 6 }}><b>For:</b> {o.who}. <b>Cost:</b> {o.cost}</div>
            </div>
          ))}
        </div>
      </div>

      <BankCard bank={data.bank} onOpenBank={onOpenBank} />
      <WalletsCard wallets={data.wallets} />
      {['jazzcash', 'easypaisa', 'biller'].map((n) => (
        <GatewayCard key={n} name={n} g={data.gateways[n]} networks={data.networks} desktop={data.desktop} />
      ))}
    </div>
  );
}
