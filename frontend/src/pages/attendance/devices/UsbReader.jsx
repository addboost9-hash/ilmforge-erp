/*
 * IlmForge Desktop: the USB fingerprint reader plugged into this computer
 * (ZKTeco Live20R / SLK20R, ZK9500). What state it is in and what to
 * do about it, enrolling a finger (the same finger pressed three times), and
 * the last presses: each one marks attendance at once.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Fingerprint, Usb, CheckCircle2, AlertTriangle, XCircle, LogOut, RotateCcw, UserPlus, Trash2, BookOpen } from 'lucide-react';
import api from '../../../api/client';
import { Section, FINGERS, hint, smallSelect, timeOf, ago, errText, useReader, READER_GUIDE } from './shared';
import { PersonFinder } from './PeopleView';

const badge = (bg, color) => ({ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: bg, color });

function Badge({ r }) {
  if (r.connected) return <span style={badge('#DCFCE7', '#166534')}><CheckCircle2 size={13} /> Connected</span>;
  if (r.phase === 'starting') return <span style={badge('#E0F2FE', '#075985')}>Starting…</span>;
  if (r.phase === 'failed' && r.error?.where === 'start') return <span style={badge('#FEE2E2', '#991B1B')}><XCircle size={13} /> Could not start</span>;
  if (r.phase === 'nolib' || r.phase === 'failed') return <span style={badge('#FEF3C7', '#92400E')}><AlertTriangle size={13} /> Driver needed</span>;
  return <span style={badge('#F1F5F9', '#475569')}><Usb size={13} /> Not plugged in</span>;
}

/* What Windows sees on its USB ports, when IlmForge cannot use the reader. */
function UsbSeen({ usb }) {
  if (!usb) return null;
  if (!usb.present) return <div style={hint}>Windows sees no ZKTeco reader plugged in now.</div>;
  return (
    <div style={{ ...hint, color: '#92400E' }}>
      Windows sees {usb.name ? <strong>{usb.name}</strong> : 'a ZKTeco reader'} on a USB port{usb.ok ? '.' : ', but its driver is not installed.'}
    </div>
  );
}

/* The helper never started: PowerShell blocked (antivirus, a Windows policy). */
function Blocked({ r }) {
  const qc = useQueryClient();
  const again = useMutation({
    mutationFn: () => api.post('/biometric/reader/restart', {}, { silent: true }).then((x) => x.data),
    onSuccess: (d) => { toast.success(d.message || 'Starting the reader again…'); qc.invalidateQueries({ queryKey: ['bio-reader'] }); },
    onError: (e) => toast.error(errText(e, 'The reader could not be started again.')),
  });
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div className="alert alert-warning" style={{ margin: 0 }} role="alert">
        The reader&apos;s helper could not start — antivirus or a Windows policy may be blocking PowerShell. Allow Daffodils ERP (and PowerShell) in the antivirus, or contact support.
      </div>
      <div style={hint}>Daffodils ERP tries again every minute by itself: once it is allowed, the reader shows here as connected.</div>
      {r.error?.msg && <div style={{ ...hint, fontFamily: 'monospace', wordBreak: 'break-word' }}>Windows said: {r.error.msg}</div>}
      <div><button type="button" className="btn btn-outline btn-sm" onClick={() => again.mutate()} disabled={again.isPending}><RotateCcw size={13} /> {again.isPending ? 'Trying…' : 'Try again now'}</button></div>
    </div>
  );
}

function NotReady({ r }) {
  const why = r.error?.where;
  if (r.phase === 'unsupported') return <div style={hint}>A USB fingerprint reader works with Daffodils ERP Desktop on Windows.</div>;
  if (r.phase === 'failed' && why === 'start') return <Blocked r={r} />;
  if (r.phase === 'nolib' || r.phase === 'failed') {
    return (
      <div style={{ display: 'grid', gap: 10 }}>
        {r.phase === 'failed' && (
          <div className="alert alert-warning" style={{ margin: 0 }}>
            {why === 'bits'
              ? 'The ZKTeco driver on this computer is the 32-bit one and could not be used. Install the ZKFinger SDK again and choose the 64-bit (x64) setup.'
              : why === 'init'
                ? `ZKTeco's driver did not start (${r.error.msg} ${r.error.code}). Install the ZKFinger SDK again, then unplug the reader and plug it in.`
                : `ZKTeco's driver could not be loaded: install the ZKFinger SDK again. (${r.error?.msg || ''})`}
          </div>
        )}
        <ol style={{ margin: 0, paddingLeft: 22, listStyle: 'decimal', fontSize: 13, color: '#334155', display: 'grid', gap: 6 }}>
          <li>Plug the reader into a USB port of this computer.</li>
          <li>
            Install ZKTeco&apos;s driver for it, once: <strong>ZKFinger SDK 5 for Windows, 64-bit (x64)</strong> (on the CD that came with the reader, from the seller,
            or from <a href="https://www.zkteco.com/en/Biometrics_Module_SDK/ZKFinger-SDK-for-Windows" target="_blank" rel="noreferrer" style={{ color: '#0F766E', fontWeight: 600 }}>ZKTeco&apos;s download page</a>, which asks for a ZKTeco account). Run its setup and click through to the end.
          </li>
          <li>Nothing else: Daffodils ERP finds the reader by itself within a minute. No restart needed.</li>
        </ol>
        <div style={hint}>
          Every step, with the computer&apos;s settings and what to do when something does not work:{' '}
          <a href={READER_GUIDE} target="_blank" rel="noreferrer" style={{ color: '#0F766E', fontWeight: 600 }}>Setup guide (PDF)</a>
        </div>
        <UsbSeen usb={r.usb} />
      </div>
    );
  }
  if (r.phase === 'starting') {
    return (
      <div style={hint}>
        Starting ZKTeco&apos;s driver…
        {r.error?.msg && <span style={{ display: 'block', marginTop: 2 }}>Last try: {r.error.msg}</span>}
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ fontSize: 13, color: '#334155' }}>
        Plug the fingerprint reader into this computer: Daffodils ERP finds it by itself.
        {r.lostAt && <span style={hint}> (Unplugged {ago(r.lostAt)}.)</span>}
      </div>
      <UsbSeen usb={r.usb} />
      {r.usb?.present && r.usb.ok && (
        <div style={hint}>If it stays &quot;Not plugged in&quot;: close any other fingerprint program, then unplug the reader and plug it in again.</div>
      )}
    </div>
  );
}

const RESULT = {
  in: { icon: CheckCircle2, color: '#15803D', label: (x) => (x.status === 'late' ? 'Late' : 'Present') },
  out: { icon: LogOut, color: '#0369A1', label: () => 'Left' },
  again: { icon: RotateCcw, color: '#64748B', label: () => 'Already marked' },
  unknown: { icon: AlertTriangle, color: '#B45309', label: () => 'Not recognised' },
  refused: { icon: XCircle, color: '#B91C1C', label: () => 'Not marked' },
  // Matched, but the attendance could not be saved (even on a second try).
  failed: { icon: XCircle, color: '#B91C1C', label: () => 'Not saved' },
};

function Presses({ list }) {
  if (!list.length) return <div style={hint}>No press yet. Each press on the reader shows here and marks attendance at once.</div>;
  return (
    <div style={{ display: 'grid', gap: 2 }} aria-live="polite">
      {list.slice(0, 8).map((x, i) => {
        const R = RESULT[x.result] || RESULT.unknown;
        const Icon = R.icon;
        return (
          <div key={`${x.at}-${i}`} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '6px 0', borderTop: i ? '1px solid #F1F5F9' : 'none' }}>
            <span style={{ fontSize: 12, color: '#64748B', fontVariantNumeric: 'tabular-nums', width: 62, flexShrink: 0, paddingTop: 1 }}>{timeOf(x.at)}</span>
            <Icon size={15} color={R.color} style={{ flexShrink: 0, marginTop: 1 }} />
            <span style={{ minWidth: 0, fontSize: 13 }}>
              <strong style={{ color: R.color }}>{R.label(x)}</strong>
              {x.name && <> · <strong>{x.name}</strong>{x.label && <span style={{ color: '#64748B' }}> · {x.label}</span>}</>}
              {['unknown', 'refused', 'out', 'failed'].includes(x.result) && x.message && <span style={{ display: 'block', ...hint, ...(x.result === 'failed' && { color: '#B91C1C', fontWeight: 600 }) }}>{x.message}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Steps({ step }) {
  return (
    <div style={{ display: 'flex', gap: 8 }} aria-label={`${step} of 3 presses done`}>
      {[1, 2, 3].map((n) => (
        <span key={n} style={{ width: 34, height: 8, borderRadius: 4, background: n <= step ? '#0D9488' : '#CBD5E1', transition: 'background .2s' }} />
      ))}
    </div>
  );
}

function Enrol({ r, onClose }) {
  const qc = useQueryClient();
  const [person, setPerson] = useState(null);
  const [finger, setFinger] = useState(6);
  const [mine, setMine] = useState(null);
  const [sure, setSure] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['bio-reader'] });
  const start = useMutation({
    mutationFn: () => api.post('/biometric/reader/enrol', { kind: person.kind, personId: person.id, finger }).then((x) => x.data.data),
    onSuccess: (d) => { setMine(d.token); refresh(); },
    onError: (e) => toast.error(errText(e, 'It could not be started.'), { duration: 8000 }),
  });
  const cancel = useMutation({ mutationFn: () => api.post('/biometric/reader/cancel'), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api.post('/biometric/reader/remove', { kind: person.kind, personId: person.id }).then((x) => x.data),
    onSuccess: (d) => { setSure(false); toast.success(d.message); refresh(); qc.invalidateQueries({ queryKey: ['bio-people-find'] }); qc.invalidateQueries({ queryKey: ['bio-people'] }); },
    onError: (e) => toast.error(errText(e, 'It could not be done.')),
  });
  const en = r.enrol;
  const ended = en && en.token === mine && en.status !== 'waiting';

  if (en?.status === 'waiting') {
    return (
      <div style={{ border: '2px solid #99F6E4', background: '#F0FDFA', borderRadius: 12, padding: 16, display: 'grid', gap: 12, justifyItems: 'start' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Fingerprint size={40} color="#0D9488" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#134E4A' }}>{en.name} · {en.fingerName}</div>
            <div style={{ fontSize: 14, color: en.retry ? '#B45309' : '#0F766E', fontWeight: 600 }} role="status">{en.message}</div>
          </div>
        </div>
        <Steps step={en.step} />
        <button type="button" className="btn btn-sm btn-outline" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancel</button>
      </div>
    );
  }

  return (
    <div style={{ border: '1px solid #E2E8F0', borderRadius: 12, padding: 14, display: 'grid', gap: 10 }}>
      {ended && (
        <div className={`alert ${en.status === 'saved' ? 'alert-success' : 'alert-warning'}`} style={{ margin: 0 }} role="status">{en.message}</div>
      )}
      {!person ? (
        <>
          <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1E3A5F' }}>Whose finger?</div>
          <PersonFinder onPick={(p) => { setPerson(p); setMine(null); setSure(false); }} />
        </>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 13.5 }}>
            <strong>{person.name}</strong> <span style={{ color: '#64748B' }}>· {person.className}{person.rollNo ? ` · ${person.rollNo}` : ''}</span>
          </span>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => { setPerson(null); setMine(null); setSure(false); }}>Someone else</button>
          <select aria-label="Finger" className="form-select" style={smallSelect} value={finger} onChange={(e) => setFinger(Number(e.target.value))}>
            {FINGERS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
          </select>
          <button type="button" className="btn btn-sm btn-teal" disabled={start.isPending || !r.connected} onClick={() => start.mutate()}>
            <Fingerprint size={13} /> {ended && en.status === 'saved' ? 'Enrol another finger' : 'Start'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto', color: '#B91C1C' }} title="To enrol them again from the start" disabled={remove.isPending} onClick={() => setSure(true)}>
            <Trash2 size={13} /> Delete their fingerprints…
          </button>
        </div>
      )}
      {person && sure && (
        <div role="alertdialog" aria-label="Delete fingerprints" style={{ border: '1px solid #FECACA', background: '#FEF2F2', borderRadius: 10, padding: 12, display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 13, color: '#7F1D1D' }}>
            Delete all saved fingerprints of <strong>{person.name}</strong>? Their scans stop working until they are enrolled again. Attendance already taken is kept.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm btn-danger" disabled={remove.isPending} onClick={() => remove.mutate()}><Trash2 size={13} /> Yes, delete</button>
            <button type="button" className="btn btn-sm btn-outline" onClick={() => setSure(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={hint}>The reader then asks for the same finger three times: press flat, lift, press again.</span>
        <button type="button" className="btn btn-sm btn-outline" style={{ marginLeft: 'auto' }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

/* Things on this computer that make fingerprints wrong or unusable. */
function Warnings({ r, offline }) {
  const locked = r.connected && r.locked > 0;
  if (!offline && r.timezoneOk !== false && !locked) return null;
  return (
    <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
      {offline && <div style={hint} role="status">Could not reach Daffodils ERP just now: asking again.</div>}
      {r.timezoneOk === false && (
        <div className="alert alert-warning" style={{ margin: 0 }} role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            This computer&apos;s time zone is not Pakistan (UTC+5): fingerprint times will be wrong. Set it in Windows Settings → Time &amp; language.
            {r.timezone && <span style={{ display: 'block', ...hint }}>Now: {r.timezone}</span>}
          </span>
        </div>
      )}
      {locked && (
        <div className="alert alert-warning" style={{ margin: 0 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            {r.locked === 1 ? '1 fingerprint came' : `${r.locked} fingerprints came`} from Daffodils ERP online and can&apos;t be used on this computer: enrol those people again here.
          </span>
        </div>
      )}
    </div>
  );
}

export default function UsbReader({ isAdmin }) {
  const { data: r, isError } = useReader();
  const [enrolling, setEnrolling] = useState(false);
  if (!r?.available || r.phase === 'off') return null;
  const busy = r.enrol?.status === 'waiting';
  const open = isAdmin && r.connected && (enrolling || busy);
  return (
    <Section title="Fingerprint reader on this computer (USB)" icon={Fingerprint} id="usb-reader"
      right={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Badge r={r} />
        <a className="btn btn-sm btn-outline" href={READER_GUIDE} target="_blank" rel="noreferrer" title="Setup guide (PDF)"><BookOpen size={13} /> Guide</a>
        {isAdmin && r.connected && !open && <button type="button" className="btn btn-sm btn-teal" onClick={() => setEnrolling(true)}><UserPlus size={13} /> Enrol a finger</button>}</span>}>
      <Warnings r={r} offline={isError} />
      {!r.connected ? <NotReady r={r} /> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ fontSize: 13, color: '#334155' }}>
            ZKTeco reader{r.reader?.serial ? <> · SN <span style={{ fontFamily: 'monospace' }}>{r.reader.serial}</span></> : ''}
            {' · '}<strong>{r.fingers}</strong> finger{r.fingers === 1 ? '' : 's'} saved for <strong>{r.people}</strong> {r.people === 1 ? 'person' : 'people'}.
            <span style={{ display: 'block', ...hint, marginTop: 2 }}>
              Students and staff press their enrolled finger: attendance is marked at once, whichever Daffodils ERP page is open. Keep Daffodils ERP open on this computer.
            </span>
          </div>
          {!r.ownSchool && <div className="alert alert-warning" style={{ margin: 0 }}>This reader is already used by another school on this computer. Sign in to that school to use it.</div>}
          {open && <Enrol r={r} onClose={() => setEnrolling(false)} />}
          <div>
            <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 }}>Last presses</div>
            <Presses list={r.recent || []} />
          </div>
        </div>
      )}
    </Section>
  );
}
