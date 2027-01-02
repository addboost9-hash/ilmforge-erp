/*
 * What to type into each kind of machine: ZKTeco (Cloud Server / ADMS),
 * a small USB reader on a school computer (the IlmForge Biometric
 * Connector), Hikvision (HTTP listening to its secret link), any other make
 * or program (its secret link), and the kinds as the office chooses them.
 */
import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Copy, AlertTriangle, Fingerprint, ScanFace, Globe, Usb, ExternalLink, Download, BookOpen, HardDrive, RefreshCw, KeyRound, Loader2 } from 'lucide-react';
import api from '../../../api/client';
import { copy, hint, errText, CONNECTOR_GUIDE } from './shared';
import useAuthStore from '../../../store/auth.store';

export const KINDS = [
  {
    kind: 'zkteco', icon: Fingerprint, title: 'ZKTeco (or eSSL) machine with a screen',
    text: 'A wall machine: fingerprint, face or card. Its menu has Comm. → Cloud Server Setting (or ADMS).',
    tag: 'Sends by itself · Daffodils ERP can put names and fingers on it',
  },
  {
    kind: 'usb', icon: Usb, title: 'Small USB fingerprint reader',
    text: 'No screen, plugged into a Windows computer: ZKTeco Live20R, SLK20R or ZK9500.',
    tag: 'Free Daffodils Biometric Connector · works with no internet',
  },
  {
    kind: 'hikvision', icon: ScanFace, title: 'Hikvision face or fingerprint terminal',
    text: 'DS-K1T… models. Set up from its web page: HTTP Listening.',
    tag: 'Sends by itself',
  },
  {
    kind: 'web', icon: Globe, title: 'Another make, or attendance software',
    text: 'Its settings take a server, push, HTTP or webhook address, or a program can send its punches.',
    tag: 'Sends by itself',
  },
  {
    kind: 'file', icon: HardDrive, title: 'Any machine: upload its log file (USB stick)',
    text: 'Save the attendance log to a USB stick and upload it here, every day or every few days. The machine needs no internet.',
    tag: 'Works with every machine',
  },
];
export const kindInfo = (k) => KINDS.find((x) => x.kind === k) || KINDS[0];

export function Field({ label, value, mono = true, copyable = true, small = false }) {
  return (
    <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px', minWidth: 0 }}>
      <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
        <span style={{ fontSize: small ? 14 : 18, fontWeight: 800, color: '#0F172A', fontFamily: mono ? 'monospace' : 'inherit', overflowWrap: 'anywhere', minWidth: 0 }}>{value}</span>
        {copyable && value !== '' && value !== undefined && value !== null && (
          <button type="button" className="btn btn-outline btn-sm" style={{ padding: '2px 6px', flexShrink: 0 }} aria-label={`Copy ${label}`} title="Copy" onClick={() => copy(value)}><Copy size={12} /></button>
        )}
      </div>
    </div>
  );
}

const fields = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 };

/* While the connection details load; and when they could not be loaded (a
   spinner turning for ever said nothing). */
export function ConnWait({ failed, retry }) {
  if (!failed) return <div className="loading-center"><div className="spinner" /></div>;
  return (
    <div className="alert alert-warning" role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: 0 }}>
      <AlertTriangle size={16} style={{ flexShrink: 0 }} />
      <span style={{ flex: '1 1 200px' }}>The connection details could not be loaded. Check the internet, then try again.</span>
      {retry && <button type="button" className="btn btn-outline btn-sm" onClick={retry}><RefreshCw size={13} /> Try again</button>}
    </div>
  );
}
const steps = { margin: 0, paddingLeft: 20, display: 'grid', gap: 6, fontSize: 13, color: '#334155' };

/* ZKTeco: Cloud Server Setting. */
export function ZkSetup({ conn, failed, retry }) {
  if (!conn) return <ConnWait failed={failed} retry={retry} />;
  if (conn.edition === 'desktop') {
    if (!conn.lanOn) return <div className="alert alert-warning" style={{ display: 'flex', gap: 8 }}><AlertTriangle size={16} style={{ flexShrink: 0 }} /><span>{conn.note}</span></div>;
    return (
      <>
        <p style={{ fontSize: 13, color: '#475569', marginTop: 0 }}>On the machine: <strong>Menu → Comm. → Cloud Server Setting</strong> (some models: <strong>ADMS</strong>). Turn <strong>Enable Domain Name</strong> and <strong>HTTPS</strong> off, then enter:</p>
        <div style={fields}>
          <Field label="Server address" value={conn.addresses[0] || '—'} />
          <Field label="Server port" value={conn.port} />
          <Field label="HTTPS / SSL" value="Off" mono={false} copyable={false} />
        </div>
        {conn.addresses.length > 1 && <p style={{ ...hint, marginBottom: 0 }}>This computer has more than one network address: {conn.addresses.join(', ')}. Use the one on the same network as the machine (usually 192.168.x.x).</p>}
        <p style={{ ...hint, marginBottom: 0 }}>Keep Daffodils ERP running on this computer (File → Keep running when this window is closed, and Open when Windows starts). Give this computer a fixed address in the router (DHCP reservation) so the machine always finds it. Windows Firewall is handled for you: turning on School network asks Windows once.</p>
      </>
    );
  }
  return (
    <>
      <p style={{ fontSize: 13, color: '#475569', marginTop: 0 }}>On the machine: <strong>Menu → Comm. → Cloud Server Setting</strong> (some models: <strong>ADMS</strong>). Turn <strong>Enable Domain Name</strong> on and <strong>HTTPS</strong> on, then enter:</p>
      <div style={fields}>
        <Field label="Server address (domain)" value={conn.host} />
        <Field label="Server port" value={conn.port} />
        <Field label="HTTPS / SSL" value={conn.https ? 'On' : 'Off'} mono={false} copyable={false} />
      </div>
      <p style={{ ...hint, marginBottom: 0 }}>{conn.note} Before that: <strong>Menu → System → Date Time</strong>: the right time; <strong>Menu → Comm. → Ethernet</strong> (or Wi-Fi): gateway and DNS are the school's router, so the machine has the internet.</p>
      <p style={{ ...hint, marginBottom: 0 }}>No <strong>HTTPS</strong> (or SSL) switch in its Cloud Server Setting? Then it cannot reach Daffodils ERP online: upload its log file from a USB stick instead (Add a machine or reader → Any machine: upload its log file), or use Daffodils ERP Desktop on the school's computer.</p>
    </>
  );
}

/*
 * A small USB reader on a school computer, online: the IlmForge Biometric
 * Connector to install on that computer, and what its set-up asks for.
 * (A browser cannot reach a USB reader; IlmForge Desktop reads one itself.)
 */
export function ConnectorSetup({ conn, failed, retry }) {
  const slug = useAuthStore((st) => st.school?.slug);
  if (!conn) return <ConnWait failed={failed} retry={retry} />;
  const c = conn.connector || {};
  return (
    <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
      <ol style={steps}>
        <li><strong>The reader's driver.</strong> On the computer the reader plugs into, install ZKTeco's <strong>ZKFinger SDK 5 for Windows (64-bit)</strong> once (from the reader's seller or its CD, or from <a href="https://www.zkteco.com/en/Biometrics_Module_SDK/ZKFinger-SDK-for-Windows" target="_blank" rel="noreferrer">ZKTeco's download page</a>, which asks for a ZKTeco account), then plug the reader in. The connector finds the reader by itself.</li>
        <li><strong>The connector.</strong> Download it below and run it on that computer → <strong>Next → Install → Finish</strong>. If Windows says <em>Windows protected your PC</em>: <strong>More info → Run anyway</strong>.</li>
        <li><strong>Pair it.</strong> In the connector's set-up, at <strong>Connect to your school</strong>: choose <strong>Pairing code</strong> and type the code below (or sign in with this school's <strong>admin</strong> account). Choose the branch → <strong>Pair this computer</strong>. It then shows on this page by itself.</li>
        <li><strong>Enrol fingers</strong> in the connector (<strong>Enrol fingerprints</strong>: the same finger three times), then keep its <strong>Attendance</strong> screen open (minimise it, don't close it).</li>
      </ol>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {c.url && <a className="btn btn-teal btn-sm" href={c.url} rel="noreferrer"><Download size={14} /> Download the connector{c.version ? ` ${c.version}` : ''} (Windows)</a>}
        <a className="btn btn-outline btn-sm" href={CONNECTOR_GUIDE} target="_blank" rel="noreferrer"><BookOpen size={14} /> Setup guide (PDF)</a>
        {c.page && c.page !== c.url && <a className="btn btn-outline btn-sm" href={c.page} target="_blank" rel="noreferrer"><ExternalLink size={13} /> What's new</a>}
      </div>
      <PairCode />
      <div style={fields}>
        <Field label="Server address (already filled in the connector)" value={c.server || '—'} small />
        <Field label="School code (only if it asks)" value={slug || '—'} small />
      </div>
      <p style={{ ...hint, margin: 0 }}>For a ZKTeco <strong>Live20R</strong>, <strong>SLK20R</strong> or <strong>ZK9500</strong> on Windows 10 or 11 (64-bit). Fingers are matched on that computer, so attendance keeps working with no internet and is sent when it is back. The same connector reads visitors' fingerprints at the Visitor Desk.</p>
    </div>
  );
}

/*
 * A one-use pairing code for the connector: typed there instead of the
 * administrator's email and password. It works for 15 minutes, once; a new
 * one ends the one before. The countdown runs on this computer's clock from
 * the moment the code arrived, so a wrong clock here does not matter.
 */
export function PairCode() {
  const [made, setMade] = useState(null); // { code, until }
  const [now, setNow] = useState(() => Date.now());
  const make = useMutation({
    mutationFn: () => api.post('/biometric/connector/pair-code', {}, { silent: true }).then((r) => r.data.data),
    onSuccess: (d) => setMade({ code: d.code, until: Date.now() + (d.minutes || 15) * 60e3 }),
  });
  useEffect(() => {
    if (!made) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [made]);
  const left = made ? Math.max(0, made.until - now) : 0;
  const expired = Boolean(made) && left === 0;
  const mmss = `${Math.floor(left / 60e3)}:${String(Math.floor((left % 60e3) / 1000)).padStart(2, '0')}`;
  const box = { border: '1.5px solid #99F6E4', background: '#F0FDFA', borderRadius: 12, padding: '12px 14px', display: 'grid', gap: 8, minWidth: 0 };

  return (
    <div style={box} aria-live="polite">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#134E4A', fontWeight: 700 }}>
        <KeyRound size={16} style={{ flexShrink: 0 }} /> Pairing code: the easiest way, no password typed on that computer
      </div>
      {made && !expired && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 30, fontWeight: 800, letterSpacing: 4, color: '#0F172A' }} aria-label={`Pairing code ${made.code.split('').join(' ')}`}>{made.code}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => copy(made.code)}><Copy size={13} /> Copy</button>
          <span style={{ fontSize: 12.5, color: '#0F766E' }}>Works for <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{mmss}</strong>, once.</span>
        </div>
      )}
      {expired && <div style={{ fontSize: 13, color: '#9A3412' }}>That code has expired. Get a new one; it takes a second.</div>}
      {make.isError && <div role="alert" style={{ fontSize: 13, color: '#B91C1C' }}>{errText(make.error, 'The code could not be made. Check the internet and try again.')}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className={made && !expired ? 'btn btn-outline btn-sm' : 'btn btn-teal btn-sm'} disabled={make.isPending} onClick={() => make.mutate()}>
          {make.isPending ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <KeyRound size={13} />} {made ? 'Get a new code' : 'Get a pairing code'}
        </button>
        <span style={{ ...hint, margin: 0 }}>In the connector: <strong>Connect to your school → Pairing code</strong>, type it, then <strong>Check code</strong>. Needs connector 1.3.0 or later; an older one signs in with the admin account instead.</span>
      </div>
    </div>
  );
}

/* The address parts of a machine's secret link. */
function linkParts(conn, key) {
  const full = conn?.linkBase && key ? `${conn.linkBase}${key}` : '';
  let host = '';
  let port = '';
  let https = false;
  try {
    const u = new URL(full);
    host = u.hostname;
    https = u.protocol === 'https:';
    port = u.port || (https ? '443' : '80');
  } catch { /* no link yet */ }
  return { full, host, port, https, path: key ? `${conn?.linkPath || '/machine/'}${key}` : '' };
}

/* Hikvision: HTTP listening. */
export function HikSetup({ conn, pushKey, failed, retry }) {
  if (!conn) return <ConnWait failed={failed} retry={retry} />;
  if (!pushKey) return <div style={hint}>Only the administrator sees this machine's link.</div>;
  if (conn.edition === 'desktop' && !conn.lanOn) return <div className="alert alert-warning" style={{ display: 'flex', gap: 8 }}><AlertTriangle size={16} style={{ flexShrink: 0 }} /><span>{conn.note}</span></div>;
  const L = linkParts(conn, pushKey);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <ol style={steps}>
        <li>On a computer on the same network as the machine, open the machine's address in the browser (on the machine: <strong>Menu → Comm. → Network</strong>, for example 192.168.1.64) and sign in as admin. Hikvision's iVMS-4200 (Device Management → Remote Configuration) shows the same settings.</li>
        <li>Open <strong>Configuration → Network → Advanced Settings → HTTP Listening</strong> (on some firmware: <strong>Network Service → HTTP(S)</strong> or <strong>Event → HTTP Listening</strong>).</li>
        <li>Enter these, and Save:</li>
      </ol>
      <div style={fields}>
        <Field label="Event alarm IP / domain name" value={L.host} small />
        <Field label="URL" value={L.path} small />
        <Field label="Port" value={L.port} small />
        <Field label="Protocol" value={L.https ? 'HTTPS' : 'HTTP'} mono={false} copyable={false} small />
      </div>
      <ol start={4} style={steps}>
        <li>Each person's <strong>Employee ID</strong> on the machine must be their Daffodils ERP <strong>Device ID</strong> (the People &amp; fingers tab lists them: Print list). Add them under <strong>User Management → Add</strong> with that number, then their face, fingerprint or card. People already on the machine under other numbers are linked once on People &amp; fingers → Users on the machines.</li>
        <li>The machine's time: <strong>Configuration → System → Time Settings</strong>: time zone (GMT+05:00) Islamabad, Karachi, and the right time (or NTP).</li>
        <li>Show a face at the machine: the punch appears on this page within seconds.</li>
      </ol>
      {L.https && <p style={{ ...hint, margin: 0 }}>If the machine's HTTP Listening has no HTTPS choice, it cannot reach Daffodils ERP online. Upload its USB file instead (on its card: Upload a log file), or use Daffodils ERP Desktop on the school's computer.</p>}
    </div>
  );
}

/* Any other make or program: its link, and what to send. */
export function WebSetup({ conn, pushKey, failed, retry }) {
  if (!conn) return <ConnWait failed={failed} retry={retry} />;
  if (!pushKey) return <div style={hint}>Only the administrator sees this machine's link.</div>;
  const L = linkParts(conn, pushKey);
  const sample = '{ "id": "1843", "time": "2026-11-28 08:01:02" }';
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <p style={{ fontSize: 13, color: '#475569', margin: 0 }}>Put this link into the machine's <strong>server</strong>, <strong>push</strong>, <strong>HTTP</strong> or <strong>webhook</strong> setting, or give it to whoever runs the attendance program. Keep it private: anyone with it can send punches for this machine (you can make a new one at any time).</p>
      <Field label="This machine's link" value={L.full} small />
      <div style={{ fontSize: 13, color: '#334155', display: 'grid', gap: 6 }}>
        <div>Each punch, sent to the link (POST as JSON or a form, or GET):</div>
        <code style={{ display: 'block', background: '#0F172A', color: '#E2E8F0', borderRadius: 8, padding: '8px 10px', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre' }}>{`POST ${L.full}\n${sample}\n\nGET ${L.full}?id=1843&time=2026-11-28%2008:01:02`}</code>
        <div style={hint}>
          The person: <code>id</code>, <code>userId</code>, <code>employeeNo</code> or <code>pin</code>: their Device ID (or roll number / employee code). The time: <code>time</code>, <code>timestamp</code> or <code>datetime</code>, on the machine's clock (2026-11-28 08:01:02), with a time zone, or seconds since 1970. A list of punches works too, and a date and a time in two fields. The machine's own numbers can be linked once on People &amp; fingers.
        </div>
      </div>
      <div><a className="btn btn-outline btn-sm" href={L.full} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open the link to check it</a></div>
    </div>
  );
}
