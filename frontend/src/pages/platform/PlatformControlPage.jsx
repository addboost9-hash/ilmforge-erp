/**
 * IlmForge — Platform Owner Control Panel
 * PRIVATE PAGE — only for the platform owner.
 *
 * Access: ilmforge-erp.vercel.app/platform-control
 * Requires: PLATFORM_OWNER_KEY (Render → Environment)
 *
 * - Every school: can it sign in, until when, how many students
 * - Renew a subscription (no signing key needed); the school can sign in at once
 * - Desktop app licences (need LICENSE_PRIVATE_KEY on the server)
 * - Activate / suspend / delete schools
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import toast from 'react-hot-toast';
import { confirmAction, askText } from '../../components/ui/dialogs';
import {
  Shield, Users, DollarSign, PowerOff, RefreshCw, Search, CheckCircle, XCircle, Clock,
  Building2, CalendarClock, CalendarPlus, AlertTriangle, Copy, X, Monitor, MessageCircle,
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';

const PLANS = {
  free:     { bg: '#f1f5f9', color: '#64748b', label: 'Free',     limit: 100 },
  starter:  { bg: '#dbeafe', color: '#1d4ed8', label: 'Starter',  limit: 300 },
  standard: { bg: '#dcfce7', color: '#15803d', label: 'Standard', limit: 800 },
  premium:  { bg: '#fef3c7', color: '#92400e', label: 'Premium',  limit: null },
};

/* Can the school sign in? Worked out by the server with the same rule the
   sign-in check uses (backend utils/schoolAccess.js). */
const ACCESS = {
  active:      { label: 'Active',             note: 'Can sign in',              bg: '#dcfce7', color: '#15803d', icon: CheckCircle },
  expired:     { label: 'Locked',             note: 'Subscription ended',       bg: '#fee2e2', color: '#b91c1c', icon: XCircle },
  trial_ended: { label: 'Locked',             note: 'Free trial ended',         bg: '#fee2e2', color: '#b91c1c', icon: XCircle },
  suspended:   { label: 'Suspended',          note: '',                         bg: '#fee2e2', color: '#dc2626', icon: XCircle },
  inactive:    { label: 'Not activated',      note: '',                         bg: '#f1f5f9', color: '#64748b', icon: Clock },
};

/* ── Pakistan dates (UTC+5, no daylight saving) ── */
const PK = 5 * 3600000;
const DAY = 86400000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pkDay = (d) => new Date(new Date(d).getTime() + PK).toISOString().slice(0, 10);
const showDay = (ymd) => {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MON[m - 1]} ${y}`;
};
const daysFromToday = (ymd) => Math.round((Date.parse(ymd) - Date.parse(pkDay(new Date()))) / DAY);
const endOfPkDay = (y, m, d) => new Date(Date.UTC(y, m, d, 23, 59, 59, 999) - PK);
/* The same end date the server will set (backend renewalEnd), for the preview. */
function previewEnd(from, months, until) {
  if (until) {
    const [y, m, d] = until.split('-').map(Number);
    return y ? endOfPkDay(y, m - 1, d) : null;
  }
  const p = new Date(new Date(from).getTime() + PK);
  const y = p.getUTCFullYear(), mo = p.getUTCMonth(), d = p.getUTCDate();
  const last = new Date(Date.UTC(y, mo + months + 1, 0)).getUTCDate();
  return endOfPkDay(y, mo + months, Math.min(d, last));
}

/* "0300-1234567" → "923001234567" for a WhatsApp link; null when unusable. */
const waNumber = (phone) => {
  let n = String(phone || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = `92${n.slice(1)}`;
  return /^92\d{10}$/.test(n) ? n : null;
};

const PERIODS = [
  { v: '1', label: '1 month' }, { v: '3', label: '3 months' }, { v: '6', label: '6 months' },
  { v: '12', label: '1 year' }, { v: '24', label: '2 years' }, { v: 'date', label: 'Pick a date' },
];

const btn = (bg, border, color) => ({
  padding: '5px 10px', background: bg, border: `1px solid ${border}`, color, borderRadius: 6,
  cursor: 'pointer', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4,
});

/* ══ Subscription cell ═══════════════════════════════════════════ */
function Subscription({ school }) {
  if (!school.endsOn) {
    return (
      <div>
        <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>No end date</span>
        <div style={{ fontSize: 10, color: '#94a3b8' }}>Never locks</div>
      </div>
    );
  }
  const n = daysFromToday(school.endsOn);
  const tone = n < 0 ? ['#fee2e2', '#b91c1c'] : n <= 30 ? ['#fef3c7', '#92400e'] : ['#dcfce7', '#15803d'];
  const lead = n < 0 ? 'Ended' : n <= 30 ? 'Ends' : 'Until';
  const when = n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
  return (
    <div>
      <span style={{ background: tone[0], color: tone[1], padding: '3px 8px', borderRadius: 99, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
        {lead} {showDay(school.endsOn)}
      </span>
      <div style={{ fontSize: 10.5, color: tone[1], marginTop: 3, fontWeight: 600 }}>{when}</div>
      {school.licenseKey && <div style={{ fontFamily: 'monospace', fontSize: 9.5, color: '#94a3b8', marginTop: 2 }}>{school.licenseKey}</div>}
    </div>
  );
}

/* ══ Renew dialog ════════════════════════════════════════════════ */
function RenewDialog({ school, platformApi, desktopLicensing, onClose }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState('online');
  const [period, setPeriod] = useState('12');
  const [until, setUntil] = useState('');
  const [plan, setPlan] = useState(school.plan && PLANS[school.plan] ? school.plan : 'standard');
  const [fromEnd, setFromEnd] = useState(false);
  const [done, setDone] = useState(null);
  const [lic, setLic] = useState({ days: '365', plan: school.plan || 'standard', machine: '' });
  const [desktopLicence, setDesktopLicence] = useState(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['platform-schools'] });
    qc.invalidateQueries({ queryKey: ['platform-stats'] });
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const now = new Date();
  const currentEnd = school.endsOn ? endOfPkDay(...school.endsOn.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))) : null;
  const ended = currentEnd && currentEnd < now;
  const startsAtEnd = currentEnd && (!ended || fromEnd);
  const from = startsAtEnd ? currentEnd : now;
  const end = period === 'date' ? (until ? previewEnd(null, 0, until) : null) : previewEnd(from, Number(period));
  const endText = end ? showDay(pkDay(end)) : '';
  const valid = end && end > now;

  const renew = useMutation({
    mutationFn: (body) => platformApi.post(`/platform/schools/${school.id}/renew`, body).then((r) => r.data),
    onSuccess: (r) => { setDone(r.data); refresh(); toast.success(r.message); },
    onError: (err) => toast.error(err.response?.data?.message || 'Could not renew'),
  });

  const desktop = useMutation({
    mutationFn: (body) => platformApi.post(`/platform/schools/${school.id}/desktop-license`, body).then((r) => r.data),
    onSuccess: (r) => { setDesktopLicence(r.data); refresh(); toast.success('Desktop licence made'); },
    onError: (err) => toast.error(err.response?.data?.message || 'Could not make the licence'),
  });

  const submit = () => {
    if (!valid) return;
    renew.mutate({
      ...(period === 'date' ? { until } : { months: Number(period) }),
      plan,
      ...(ended && fromEnd && { fromEnd: true }),
    });
  };

  const planLabel = PLANS[done?.plan || plan]?.label || plan;
  const message = done
    ? `Assalam o Alaikum! ${school.name}'s Daffodils ERP subscription has been renewed until ${done.endsOnText} (${planLabel} plan). Everyone can sign in again with the same passwords. — Daffodils ERP`
    : '';
  const wa = waNumber(school.phone);

  const copy = (text, what) => navigator.clipboard?.writeText(text)
    .then(() => toast.success(`${what} copied`))
    .catch(() => toast.error('Select the text and copy it'));

  const tabBtn = (id, label, Icon) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      style={{ flex: 1, padding: '9px 10px', border: 'none', borderBottom: `2px solid ${tab === id ? '#1B2F6E' : 'transparent'}`, background: 'none', cursor: 'pointer', fontSize: 13, fontWeight: tab === id ? 800 : 600, color: tab === id ? '#1B2F6E' : '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
      <Icon size={14} /> {label}
    </button>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Renew ${school.name}`}
        style={{ background: 'white', borderRadius: 16, maxWidth: 520, width: '100%', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,0.25)' }}
        onClick={(e) => e.stopPropagation()}>

        {/* Head */}
        <div style={{ padding: '20px 22px 12px', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: 'linear-gradient(135deg,#1B2F6E,#0073b7)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <CalendarPlus size={20} color="white" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#1e3a5f' }}>Renew — {school.name}</h3>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
              ID {school.id} · {PLANS[school.plan]?.label || school.plan} plan · {school.studentCount ?? 0} students ·{' '}
              {school.endsOn
                ? <strong style={{ color: ended ? '#b91c1c' : '#334155' }}>{ended ? 'ended' : 'ends'} {showDay(school.endsOn)}</strong>
                : 'no end date'}
            </div>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ border: 'none', background: '#f1f5f9', borderRadius: 8, padding: 6, cursor: 'pointer', color: '#475569' }}>
            <X size={16} />
          </button>
        </div>

        <div role="tablist" style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', margin: '0 22px' }}>
          {tabBtn('online', 'Online subscription', CalendarClock)}
          {tabBtn('desktop', 'Desktop app licence', Monitor)}
        </div>

        <div style={{ padding: '18px 22px 22px' }}>
          {tab === 'online' && (done ? (
            /* ── Renewed ── */
            <div>
              <div style={{ padding: 16, background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 12, marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#15803d', fontSize: 15 }}>
                  <CheckCircle size={18} /> Renewed until {done.endsOnText}
                </div>
                <div style={{ fontSize: 12.5, color: '#166534', marginTop: 6, lineHeight: 1.6 }}>
                  {school.name} can sign in now. {planLabel} plan
                  {PLANS[done.plan]?.limit ? ` (up to ${PLANS[done.plan].limit} students)` : ' (no student limit)'}.
                  {done.previousEnd && <> Counted from {showDay(done.startedFrom)}.</>}
                </div>
              </div>
              <label htmlFor="renew-msg" style={{ fontSize: 12, fontWeight: 700, color: '#374151', display: 'block', marginBottom: 6 }}>Message for the school</label>
              <textarea id="renew-msg" readOnly value={message} rows={3} onFocus={(e) => e.target.select()}
                style={{ width: '100%', boxSizing: 'border-box', fontSize: 12.5, padding: 10, border: '1px solid #e2e8f0', borderRadius: 8, resize: 'none', color: '#334155', lineHeight: 1.5 }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => copy(message, 'Message')}
                  style={{ ...btn('#1B2F6E', '#1B2F6E', 'white'), padding: '8px 14px', fontSize: 12.5 }}>
                  <Copy size={13} /> Copy message
                </button>
                {wa && (
                  <a href={`https://wa.me/${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
                    style={{ ...btn('#15803d', '#15803d', 'white'), padding: '8px 14px', fontSize: 12.5, textDecoration: 'none' }}>
                    <MessageCircle size={13} /> Send on WhatsApp
                  </a>
                )}
                <button type="button" onClick={onClose} style={{ ...btn('#f1f5f9', '#e2e8f0', '#334155'), padding: '8px 14px', fontSize: 12.5, marginLeft: 'auto' }}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            /* ── Choose the period ── */
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 8 }}>How long</div>
              <div role="radiogroup" aria-label="How long" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 12 }}>
                {PERIODS.map((p) => {
                  const on = period === p.v;
                  return (
                    <button key={p.v} type="button" role="radio" aria-checked={on} onClick={() => setPeriod(p.v)}
                      style={{ padding: '9px 8px', borderRadius: 9, cursor: 'pointer', fontSize: 13, fontWeight: on ? 800 : 600, border: `1.5px solid ${on ? '#1B2F6E' : '#e2e8f0'}`, background: on ? '#eff6ff' : 'white', color: on ? '#1B2F6E' : '#334155' }}>
                      {p.label}
                    </button>
                  );
                })}
              </div>
              {period === 'date' && (
                <div style={{ marginBottom: 12 }}>
                  <label htmlFor="renew-until" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Last day</label>
                  <input id="renew-until" type="date" value={until} min={pkDay(new Date())} onChange={(e) => setUntil(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} />
                </div>
              )}

              <label htmlFor="renew-plan" style={{ fontSize: 12, fontWeight: 700, color: '#374151', display: 'block', marginBottom: 6 }}>Plan</label>
              <select id="renew-plan" value={plan} onChange={(e) => setPlan(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, marginBottom: 12 }}>
                {Object.entries(PLANS).map(([k, p]) => (
                  <option key={k} value={k}>{p.label} — {p.limit ? `up to ${p.limit} students` : 'no student limit'}</option>
                ))}
              </select>

              {ended && period !== 'date' && (
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: '#475569', marginBottom: 12, cursor: 'pointer', lineHeight: 1.45 }}>
                  <input type="checkbox" checked={fromEnd} onChange={(e) => setFromEnd(e.target.checked)} style={{ marginTop: 2 }} />
                  <span>Count from the day it ended ({showDay(school.endsOn)}) instead of today</span>
                </label>
              )}

              <div style={{ padding: '12px 14px', background: valid ? '#f8fafc' : '#fef2f2', border: `1px solid ${valid ? '#e2e8f0' : '#fecaca'}`, borderRadius: 10, marginBottom: 14 }}>
                {valid ? (
                  <>
                    <div style={{ fontSize: 12, color: '#64748b' }}>New end date</div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: '#1e3a5f', margin: '2px 0 4px' }}>{endText}</div>
                    <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
                      {period === 'date' ? 'Works to the end of that day.'
                        : startsAtEnd ? `Added after the current end date (${showDay(school.endsOn)}), so no days are lost.`
                          : 'Counted from today.'}
                      {' '}The school can sign in again at once{school.status === 'suspended' ? ', and its suspension is lifted' : ''}.
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 12.5, color: '#b91c1c', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={14} /> {period === 'date' && !until ? 'Choose the last day.' : 'That day has already passed.'}
                  </div>
                )}
              </div>

              <button type="button" onClick={submit} disabled={!valid || renew.isPending}
                style={{ width: '100%', padding: '12px', background: valid ? 'linear-gradient(135deg,#1B2F6E,#0073b7)' : '#cbd5e1', border: 'none', borderRadius: 10, color: 'white', fontWeight: 800, fontSize: 14, cursor: valid ? 'pointer' : 'not-allowed' }}>
                {renew.isPending ? 'Renewing…' : valid ? `Renew until ${endText}` : 'Renew'}
              </button>
            </div>
          ))}

          {tab === 'desktop' && (desktopLicence ? (
            <div style={{ padding: 16, background: '#f0fdf4', border: '2px solid #86efac', borderRadius: 10 }}>
              <div style={{ fontWeight: 800, color: '#15803d', marginBottom: 6 }}>Desktop licence ready</div>
              <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.6, marginBottom: 10 }}>
                Valid until <strong>{showDay(desktopLicence.expires)}</strong> · Plan <strong>{desktopLicence.plan}</strong> · No. <code>{desktopLicence.lid}</code><br />
                {desktopLicence.machine
                  ? <>Works only on the computer <strong style={{ fontFamily: 'monospace' }}>{desktopLicence.machine}</strong></>
                  : 'Works on any computer the school installs Daffodils ERP on'}
              </div>
              <textarea aria-label="Desktop licence key" readOnly value={desktopLicence.license} onFocus={(e) => e.target.select()} rows={5}
                style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 11, padding: 10, border: '1px solid #bbf7d0', borderRadius: 8, background: 'white', color: '#1e293b', resize: 'none', wordBreak: 'break-all' }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => copy(desktopLicence.license, 'Licence')} style={{ ...btn('#1B2F6E', '#1B2F6E', 'white'), padding: '8px 14px', fontSize: 12 }}>
                  <Copy size={13} /> Copy licence
                </button>
                <button type="button" onClick={() => {
                  const blob = new Blob([desktopLicence.license], { type: 'text/plain' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url; a.download = `DaffodilsERP-licence-${(school.slug || school.name || 'school').replace(/[^a-z0-9]+/gi, '-')}.txt`; a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }} style={{ ...btn('white', '#1B2F6E', '#1B2F6E'), padding: '8px 14px', fontSize: 12 }}>
                  Download as a file
                </button>
              </div>
              <div style={{ marginTop: 10, padding: '8px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 7, fontSize: 12, color: '#92400e', lineHeight: 1.5 }}>
                Send it to the school (WhatsApp or email). They paste it, or open the file, when Daffodils ERP Desktop asks for the licence, or later in Help → Licence.
              </div>
            </div>
          ) : (
            <div>
              <p style={{ margin: '0 0 12px', fontSize: 12.5, color: '#64748b', lineHeight: 1.55 }}>
                Only for a school that runs <strong>Daffodils ERP Desktop</strong> on its own computer. The app checks this licence offline and it cannot be changed or made up.
                For the website, use <strong>Online subscription</strong>.
              </p>
              {!desktopLicensing && (
                <div style={{ padding: '10px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, fontSize: 12, color: '#92400e', lineHeight: 1.55, marginBottom: 12 }}>
                  <strong>Not set up on the server yet.</strong> Desktop licences are signed with a private key. Add it once in
                  Render → backend service → Environment as <code>LICENSE_PRIVATE_KEY</code> (the text of <code>license-private.txt</code>).
                  Online renewals do not need it.
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
                <div>
                  <label htmlFor="lic-days" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Valid for</label>
                  <select id="lic-days" value={lic.days} onChange={(e) => setLic((f) => ({ ...f, days: e.target.value }))} style={{ width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }}>
                    <option value="15">15 days (trial)</option>
                    <option value="30">1 month</option>
                    <option value="90">3 months</option>
                    <option value="180">6 months</option>
                    <option value="365">1 year</option>
                    <option value="730">2 years</option>
                    <option value="3650">10 years</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="lic-plan" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Plan</label>
                  <select id="lic-plan" value={lic.plan} onChange={(e) => setLic((f) => ({ ...f, plan: e.target.value }))} style={{ width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }}>
                    {Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ marginBottom: 14 }}>
                <label htmlFor="lic-machine" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Computer ID <span style={{ fontWeight: 400, color: '#94a3b8' }}>(optional)</span></label>
                <input id="lic-machine" value={lic.machine} onChange={(e) => setLic((f) => ({ ...f, machine: e.target.value.toUpperCase() }))} placeholder="e.g. 7F3A-91C2-0B5E-44D8"
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'monospace', boxSizing: 'border-box' }} />
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>The ID Daffodils ERP Desktop shows on its licence screen. With it, the licence works on that computer only; leave it empty for any computer.</div>
              </div>
              <button type="button" disabled={!desktopLicensing || desktop.isPending}
                onClick={() => desktop.mutate({ days: parseInt(lic.days, 10), plan: lic.plan, machine: lic.machine.trim() || undefined })}
                style={{ width: '100%', padding: '11px', background: desktopLicensing ? 'linear-gradient(135deg,#1B2F6E,#0073b7)' : '#cbd5e1', border: 'none', borderRadius: 9, color: 'white', fontWeight: 700, fontSize: 13, cursor: desktopLicensing ? 'pointer' : 'not-allowed' }}>
                {desktop.isPending ? 'Making the licence…' : 'Make desktop licence'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ══ Page ════════════════════════════════════════════════════════ */
export default function PlatformControlPage() {
  const qc = useQueryClient();
  const [platformKey, setPlatformKey] = useState(() => localStorage.getItem('platform_key') || '');
  const [authenticated, setAuthenticated] = useState(false);
  const [search, setSearch] = useState('');
  // '' | active | suspended | inactive | licence:expired | licence:soon
  const [filter, setFilter] = useState('');
  const [renewing, setRenewing] = useState(null);

  /* ── API helper with platform key ── */
  const platformApi = useMemo(() => axios.create({
    baseURL: API,
    headers: { 'x-platform-key': platformKey, 'Content-Type': 'application/json' },
  }), [platformKey]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['platform-schools'] });
    qc.invalidateQueries({ queryKey: ['platform-stats'] });
  };

  /* ── Auth check ── */
  const handleAuth = async () => {
    try {
      await platformApi.get('/platform/stats');
      setAuthenticated(true);
      localStorage.setItem('platform_key', platformKey);
      toast.success('Platform Control Access Granted ✅');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid platform key! Access denied.');
    }
  };

  /* ── Queries ── */
  const { data: statsData } = useQuery({
    queryKey: ['platform-stats'],
    queryFn: () => platformApi.get('/platform/stats').then(r => r.data.data),
    enabled: authenticated,
    staleTime: 30_000,
  });

  const licence = filter.startsWith('licence:') ? filter.slice(8) : undefined;
  const { data: schoolsData, isLoading } = useQuery({
    queryKey: ['platform-schools', search, filter],
    queryFn: () => platformApi.get('/platform/schools', { params: {
      search: search || undefined,
      status: licence ? undefined : (filter || undefined),
      licence,
      limit: 100,
    } }).then(r => r.data),
    enabled: authenticated,
    staleTime: 30_000,
  });

  const schools = schoolsData?.data || [];

  /* ── Mutations ── */
  const activateMut = useMutation({
    mutationFn: ({ id, plan }) => platformApi.post(`/platform/schools/${id}/activate`, { plan }),
    onSuccess: () => { refresh(); toast.success('School activated!'); },
    onError: err => toast.error(err.response?.data?.message || 'Failed'),
  });

  const suspendMut = useMutation({
    mutationFn: ({ id, reason }) => platformApi.post(`/platform/schools/${id}/suspend`, { reason }),
    onSuccess: () => { refresh(); toast.success('School suspended!'); },
    onError: err => toast.error(err.response?.data?.message || 'Failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id) => platformApi.delete(`/platform/schools/${id}`),
    onSuccess: () => { refresh(); toast.success('School permanently deleted!'); },
    onError: err => toast.error(err.response?.data?.message || 'Failed to delete'),
  });

  /* ══ LOGIN SCREEN ══════════════════════════════════════════════ */
  if (!authenticated) {
    return (
      <div style={{ minHeight:'100vh', background:'linear-gradient(135deg,#1B2F6E,#0073b7)', display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
        <div style={{ background:'white', borderRadius:20, padding:'40px 36px', maxWidth:420, width:'100%', textAlign:'center', boxShadow:'0 24px 60px rgba(0,0,0,0.3)' }}>
          <div style={{ width:72, height:72, borderRadius:'50%', background:'linear-gradient(135deg,#1B2F6E,#0073b7)', display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 20px' }}>
            <Shield size={34} color="white" />
          </div>
          <h1 style={{ fontSize:22, fontWeight:900, color:'#1e3a5f', marginBottom:6 }}>Platform Control</h1>
          <p style={{ fontSize:13.5, color:'#64748b', marginBottom:24 }}>
            Daffodils ERP Master Admin Panel<br/>
            <strong>For Platform Owner Only</strong>
          </p>
          <div style={{ marginBottom:16 }}>
            <input
              type="password"
              aria-label="Platform owner key"
              placeholder="Enter Platform Owner Key..."
              value={platformKey}
              onChange={e => setPlatformKey(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAuth()}
              style={{ width:'100%', padding:'13px 16px', border:'2px solid #e2e8f0', borderRadius:10, fontSize:14, outline:'none', boxSizing:'border-box', fontFamily:'monospace' }}
            />
          </div>
          <button onClick={handleAuth} style={{ width:'100%', padding:'13px', background:'linear-gradient(135deg,#1B2F6E,#0073b7)', border:'none', borderRadius:10, color:'white', fontSize:15, fontWeight:800, cursor:'pointer' }}>
            🔐 Access Platform Control
          </button>
          <p style={{ marginTop:16, fontSize:12, color:'#94a3b8' }}>
            This page is not linked anywhere. URL: /platform-control
          </p>
        </div>
      </div>
    );
  }

  const s = statsData;
  const cards = s ? [
    { key: '',                label: 'Total Schools',       v: s.totalSchools,                     color: '#1B2F6E', bg: '#eff6ff', icon: Building2 },
    { key: 'active',          label: 'Can sign in',         v: s.canSignIn ?? s.activeSchools,     color: '#15803d', bg: '#f0fdf4', icon: CheckCircle },
    { key: 'licence:expired', label: 'Subscription ended',  v: s.expiredSchools ?? 0,              color: '#b91c1c', bg: '#fef2f2', icon: XCircle, alert: (s.expiredSchools ?? 0) > 0 },
    { key: 'licence:soon',    label: 'Ending in 30 days',   v: s.endingSoon ?? 0,                  color: '#b45309', bg: '#fffbeb', icon: CalendarClock },
    { key: 'suspended',       label: 'Suspended',           v: s.suspendedSchools,                 color: '#dc2626', bg: '#fef2f2', icon: PowerOff },
    { key: null,              label: 'Paid Plans',          v: s.paidSchools,                      color: '#d97706', bg: '#fffbeb', icon: DollarSign },
    { key: null,              label: 'Students (all)',      v: s.totalStudents,                    color: '#7c3aed', bg: '#f5f3ff', icon: Users },
  ] : [];

  /* ══ MAIN DASHBOARD ════════════════════════════════════════════ */
  return (
    <div style={{ minHeight:'100vh', background:'#f1f5f9', fontFamily:"'Inter',system-ui,sans-serif" }}>
      {/* Header */}
      <div style={{ background:'linear-gradient(135deg,#1B2F6E,#0073b7)', padding:'16px 24px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12 }}>
        <div style={{ display:'flex', alignItems:'center', gap:12 }}>
          <Shield size={28} color="white"/>
          <div>
            <div style={{ color:'white', fontWeight:900, fontSize:18 }}>Daffodils ERP Platform Control</div>
            <div style={{ color:'rgba(255,255,255,0.75)', fontSize:12 }}>Master Admin — All Schools Under Your Control</div>
          </div>
        </div>
        <button onClick={() => { setAuthenticated(false); localStorage.removeItem('platform_key'); setPlatformKey(''); }} style={{ background:'rgba(255,255,255,0.15)', border:'1px solid rgba(255,255,255,0.3)', color:'white', padding:'7px 14px', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600 }}>
          🔒 Lock
        </button>
      </div>

      <div style={{ padding:'20px 24px', maxWidth:1400, margin:'0 auto' }}>
        {/* Stats: the date-related cards filter the list */}
        {s && (
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))', gap:12, marginBottom:16 }}>
            {cards.map(c => {
              const Icon = c.icon;
              const on = c.key !== null && filter === c.key;
              const Tag = c.key === null ? 'div' : 'button';
              return (
                <Tag key={c.label} type={Tag === 'button' ? 'button' : undefined}
                  onClick={c.key === null ? undefined : () => setFilter(c.key)}
                  aria-pressed={c.key === null ? undefined : on}
                  style={{ background:c.bg, border:`${on || c.alert ? 2 : 1}px solid ${on || c.alert ? c.color : `${c.color}22`}`, borderRadius:10, padding:'13px 15px', display:'flex', alignItems:'center', gap:10, textAlign:'left', cursor: c.key === null ? 'default' : 'pointer', font:'inherit' }}>
                  <Icon size={18} color={c.color}/>
                  <div>
                    <div style={{ fontSize:22, fontWeight:800, color:c.color, lineHeight:1 }}>{c.v?.toLocaleString()}</div>
                    <div style={{ fontSize:11, color:'#64748b', marginTop:2 }}>{c.label}</div>
                  </div>
                </Tag>
              );
            })}
          </div>
        )}

        {/* What needs doing */}
        {s?.expiredSchools > 0 && filter !== 'licence:expired' && (
          <div role="status" style={{ display:'flex', alignItems:'center', gap:10, padding:'11px 14px', background:'#fef2f2', border:'1px solid #fecaca', borderRadius:10, marginBottom:14, fontSize:13, color:'#7f1d1d' }}>
            <AlertTriangle size={16} color="#dc2626" />
            <span style={{ flex:1 }}>
              {s.expiredSchools === 1
                ? <><strong>1 school’s subscription has ended</strong> — it cannot sign in until it is renewed.</>
                : <><strong>{s.expiredSchools} schools’ subscriptions have ended</strong> — they cannot sign in until they are renewed.</>}
            </span>
            <button type="button" onClick={() => setFilter('licence:expired')} style={{ ...btn('#dc2626', '#dc2626', 'white'), padding:'6px 12px', fontSize:12 }}>Show</button>
          </div>
        )}

        {/* Search + Filters */}
        <div style={{ display:'flex', gap:10, marginBottom:16, flexWrap:'wrap' }}>
          <div style={{ position:'relative', flex:'1 1 240px' }}>
            <Search size={14} style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#94a3b8' }}/>
            <input aria-label="Search schools" style={{ width:'100%', padding:'9px 9px 9px 32px', border:'1px solid #e2e8f0', borderRadius:8, fontSize:13, boxSizing:'border-box' }}
              placeholder="School name, email, city..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select aria-label="Show" style={{ padding:'9px 12px', border:'1px solid #e2e8f0', borderRadius:8, fontSize:13 }} value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">All schools</option>
            <option value="active">Active</option>
            <option value="licence:expired">Subscription ended</option>
            <option value="licence:soon">Ending in 30 days</option>
            <option value="suspended">Suspended</option>
            <option value="inactive">Not activated</option>
          </select>
          {/* Activate ALL suspended schools at once */}
          <button onClick={async () => {
            if (!(await confirmAction({
              title: `Activate all ${schools.filter(x=>x.status!=='active').length} schools in this list that are not active?`,
              message: 'This includes suspended schools and schools not activated yet.',
              confirmLabel: 'Activate all',
            }))) return;
            // Count what really happened instead of always saying "all".
            let done = 0;
            const failed = [];
            for (const x of schools.filter(x => x.status !== 'active')) {
              await platformApi.post(`/platform/schools/${x.id}/activate`, { plan: x.plan || 'free' })
                .then(() => { done += 1; })
                .catch(() => failed.push(x.name));
            }
            refresh();
            if (failed.length) toast.error(`${done} activated; could not activate ${failed.join(', ')}.`, { duration: 8000 });
            else toast.success(`${done} school${done === 1 ? '' : 's'} activated.`);
          }}
            style={{ padding:'9px 16px', background:'#dcfce7', border:'1px solid #86efac', borderRadius:8, cursor:'pointer', display:'flex', alignItems:'center', gap:6, fontSize:13, fontWeight:700, color:'#15803d' }}>
            ✅ Activate All
          </button>
          {/* Delete ALL schools */}
          <button onClick={async () => {
            if (!(await confirmAction({
              title: 'Delete ALL schools on the platform?',
              message: 'This permanently deletes every school and all of its data, including schools not shown in the list below. It cannot be undone.',
              confirmLabel: 'Continue',
              danger: true,
            }))) return;
            const typed = await askText({
              title: 'Delete every school',
              message: 'Last step: this wipes the whole platform.',
              label: 'Type DELETE ALL to confirm',
              mustEqual: 'DELETE ALL',
              danger: true,
              confirmLabel: 'Delete all schools',
            });
            if (typed !== 'DELETE ALL') { toast.error('Cancelled'); return; }
            try {
              const r = await platformApi.delete('/platform/schools', { data: { confirm: 'DELETE_ALL_SCHOOLS' } });
              toast.success(r.data.message);
              refresh();
            } catch(e) { toast.error(e.response?.data?.message || 'Failed'); }
          }}
            style={{ padding:'9px 16px', background:'#fef2f2', border:'1px solid #fecaca', borderRadius:8, cursor:'pointer', display:'flex', alignItems:'center', gap:6, fontSize:13, fontWeight:700, color:'#dc2626' }}>
            🗑️ Delete All
          </button>
          <button onClick={refresh}
            style={{ padding:'9px 14px', background:'white', border:'1px solid #e2e8f0', borderRadius:8, cursor:'pointer', display:'flex', alignItems:'center', gap:6, fontSize:13, fontWeight:600 }}>
            <RefreshCw size={13}/> Refresh
          </button>
        </div>

        {/* Schools Table */}
        <div style={{ background:'white', borderRadius:12, border:'1px solid #e2e8f0', overflow:'hidden' }}>
          <div style={{ padding:'14px 18px', borderBottom:'1px solid #f1f5f9', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
            <h3 style={{ margin:0, fontSize:15, fontWeight:700, color:'#1e3a5f' }}>
              {filter ? 'Schools' : 'All Registered Schools'} ({schools.length})
              {filter && <button type="button" onClick={() => setFilter('')} style={{ marginLeft:10, border:'none', background:'#eff6ff', color:'#1d4ed8', borderRadius:99, padding:'2px 10px', fontSize:11.5, fontWeight:700, cursor:'pointer' }}>Show all ✕</button>}
            </h3>
            <span style={{ fontSize:12, color:'#94a3b8' }}>Renew a school and it can sign in at once</span>
          </div>

          {isLoading ? (
            <div style={{ padding:40, textAlign:'center', color:'#94a3b8' }}>Loading...</div>
          ) : schools.length === 0 ? (
            <div style={{ padding:40, textAlign:'center', color:'#94a3b8' }}>No schools found</div>
          ) : (
            <div style={{ overflowX:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                <thead>
                  <tr style={{ background:'#f8f9fa' }}>
                    {['#','School','Email / Phone','Plan','Status','Students','Subscription','Actions'].map(h => (
                      <th key={h} style={{ padding:'10px 14px', textAlign:'left', fontWeight:700, color:'#374151', borderBottom:'2px solid #e2e8f0', fontSize:11, textTransform:'uppercase', letterSpacing:'0.5px', whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {schools.map((school, i) => {
                    const ac = ACCESS[school.access] || ACCESS[school.status] || ACCESS.inactive;
                    const pc = PLANS[school.plan] || PLANS.free;
                    const AccessIcon = ac.icon;
                    const limit = pc.limit && school.maxStudents < 999999 ? school.maxStudents : null;
                    const over = limit && school.studentCount > limit;
                    const locked = school.access === 'expired' || school.access === 'trial_ended';
                    return (
                      <tr key={school.id} style={{ borderBottom:'1px solid #f1f5f9', background: locked ? '#fffafa' : undefined }}>
                        <td style={{ padding:'10px 14px', color:'#94a3b8', fontSize:12 }}>{i+1}</td>
                        <td style={{ padding:'10px 14px' }}>
                          <div style={{ fontWeight:700, color:'#1e3a5f' }}>{school.name}</div>
                          <div style={{ fontSize:11, color:'#94a3b8' }}>ID: {school.id} · /{school.slug}</div>
                        </td>
                        <td style={{ padding:'10px 14px' }}>
                          <div style={{ fontSize:12 }}>{school.email}</div>
                          <div style={{ fontSize:11, color:'#94a3b8' }}>{school.phone || school.city || '—'}</div>
                        </td>
                        <td style={{ padding:'10px 14px' }}>
                          <span style={{ background:pc.bg, color:pc.color, padding:'3px 8px', borderRadius:99, fontSize:11, fontWeight:700 }}>{pc.label}</span>
                        </td>
                        <td style={{ padding:'10px 14px' }}>
                          <span style={{ background:ac.bg, color:ac.color, padding:'3px 8px', borderRadius:99, fontSize:11, fontWeight:700, display:'flex', alignItems:'center', gap:4, width:'fit-content', whiteSpace:'nowrap' }}>
                            <AccessIcon size={11}/> {ac.label}
                          </span>
                          {ac.note && <div style={{ fontSize:10.5, color:ac.color, marginTop:3, fontWeight:600 }}>{ac.note}</div>}
                          {school.suspendReason && <div style={{ fontSize:10, color:'#dc2626', marginTop:2 }} title={school.suspendReason}>📌 {school.suspendReason.slice(0,30)}</div>}
                        </td>
                        <td style={{ padding:'10px 14px' }}>
                          <span style={{ fontWeight:700, color: over ? '#b91c1c' : '#374151' }}>{(school.studentCount ?? 0).toLocaleString()}</span>
                          <div style={{ fontSize:10, color: over ? '#b91c1c' : '#94a3b8' }}>{limit ? `of ${limit.toLocaleString()}${over ? ' — over limit' : ''}` : 'no limit'}</div>
                          <div style={{ fontSize:10, color:'#cbd5e1' }}>{school._count?.users || 0} users</div>
                        </td>
                        <td style={{ padding:'10px 14px' }}>
                          <Subscription school={school} />
                        </td>
                        <td style={{ padding:'10px 14px' }}>
                          <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
                            <button onClick={() => setRenewing(school)} title="Renew the subscription or make a desktop licence"
                              style={{ ...btn(locked ? '#1B2F6E' : '#eff6ff', locked ? '#1B2F6E' : '#bfdbfe', locked ? 'white' : '#1d4ed8') }}>
                              <CalendarPlus size={11}/> Renew
                            </button>
                            {school.status !== 'active' && (
                              <button onClick={() => activateMut.mutate({ id: school.id, plan: school.plan })}
                                title="Activate School" style={btn('#dcfce7', '#86efac', '#15803d')}>
                                <CheckCircle size={11}/> Activate
                              </button>
                            )}
                            {school.status === 'active' && (
                              <button onClick={async () => {
                                const reason = await askText({
                                  title: `Suspend "${school.name}"?`,
                                  message: 'The school cannot sign in while it is suspended.',
                                  label: 'Reason (optional)',
                                  placeholder: 'Suspended by admin',
                                  confirmLabel: 'Suspend',
                                  danger: true,
                                });
                                if (reason !== null) suspendMut.mutate({ id: school.id, reason: reason || 'Suspended by admin' });
                              }}
                                title="Suspend School" style={btn('#fff7ed', '#fed7aa', '#c2410c')}>
                                <PowerOff size={11}/> Suspend
                              </button>
                            )}
                            {/* DELETE — Permanent */}
                            <button
                              onClick={async () => {
                                if (await confirmAction({
                                  title: `Permanently delete "${school.name}"?`,
                                  message: `This deletes ALL of its data: all ${school.studentCount ?? 0} students and ${school._count?.users || 0} user accounts, and all fees, attendance and exams. It cannot be undone. Next you will type the school's name to confirm.`,
                                  confirmLabel: 'Continue',
                                  danger: true,
                                })) {
                                  const typed = await askText({
                                    title: `Delete "${school.name}"`,
                                    message: 'Type the school name exactly as shown to confirm deletion.',
                                    label: 'School name',
                                    mustEqual: school.name,
                                    danger: true,
                                    confirmLabel: 'Delete',
                                  });
                                  if (typed === school.name) {
                                    deleteMut.mutate(school.id);
                                  } else if (typed !== null) {
                                    toast.error('School name did not match. Deletion cancelled.');
                                  }
                                }
                              }}
                              disabled={deleteMut.isPending}
                              title="Permanently Delete School" style={btn('#fef2f2', '#fecaca', '#dc2626')}>
                              🗑️ Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p style={{ fontSize:11.5, color:'#94a3b8', marginTop:10, lineHeight:1.6 }}>
          Dates are Pakistan days: a subscription works to the end of its last day.
          “Can sign in” uses the same rule as the school’s sign-in.
        </p>
      </div>

      {renewing && (
        <RenewDialog
          school={renewing}
          platformApi={platformApi}
          desktopLicensing={!!statsData?.desktopLicensing}
          onClose={() => setRenewing(null)}
        />
      )}
    </div>
  );
}
