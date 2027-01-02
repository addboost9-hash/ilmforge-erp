/**
 * New versions of IlmForge desktop, on "This computer".
 *
 * With internet: check GitHub for the newest version, download it (checked
 * against its published checksum), back up, install. Without internet: copy
 * the installer to this computer (a USB drive) and install it from the file.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { DownloadCloud, RefreshCw, Usb, CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react';
import { desktop, formatBytes, DESKTOP_DOWNLOAD } from '../../../utils/desktop';

const btn = 'inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-lg transition disabled:opacity-50';
const primary = `${btn} bg-teal-600 hover:bg-teal-700 text-white`;
const ghost = `${btn} bg-white border border-slate-300 hover:bg-slate-50 text-slate-700`;
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export default function UpdatesCard({ version, lastCheck }) {
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(null);

  useEffect(() => desktop.updates.onProgress(setProgress), []);

  const doCheck = async () => {
    setBusy('check');
    setCheck(await desktop.updates.check());
    setBusy('');
  };
  // Opened from Help → Check for updates (or the "new version" message).
  useEffect(() => { if (window.location.hash === '#updates') doCheck(); }, []);

  const install = async () => {
    setBusy('install');
    setProgress(null);
    const r = await desktop.updates.install();
    if (!r.ok) { setBusy(''); toast.error(r.message); return; }
    toast.success(`Installing Daffodils ERP ${r.version}. Daffodils ERP closes now.`);
  };
  const fromFile = async () => {
    setBusy('file');
    const r = await desktop.updates.fromFile();
    if (r && !r.ok) toast.error(r.message);
    if (!r || !r.ok) setBusy('');
  };

  const latest = check?.ok ? check.latest : null;
  const pct = progress?.total ? Math.round((100 * progress.got) / progress.total) : null;

  return (
    <section id="updates" className="bg-white rounded-2xl border border-slate-200 p-5 scroll-mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800"><DownloadCloud className="w-4 h-4 text-teal-600" aria-hidden="true" />Updates</h2>
        <span className="text-xs text-slate-500">This computer has <b className="text-slate-800">Daffodils ERP {version}</b>{lastCheck ? ` · checked ${day(lastCheck)}` : ''}</span>
      </div>
      <p className="text-xs text-slate-600 mb-4">
        New versions bring the changes made to Daffodils ERP online. Updating keeps every record: a backup is made first, Daffodils ERP closes while the new version installs, and the database is brought up to date when it opens again.
      </p>

      {check && !check.ok && (
        <p className="text-xs bg-amber-50 text-amber-900 rounded-xl p-3 mb-3 flex items-start gap-2" role="alert"><AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />{check.message}</p>
      )}
      {check?.ok && !check.newer && (
        <p className="text-xs bg-emerald-50 text-emerald-900 rounded-xl p-3 mb-3 flex items-start gap-2" role="status"><CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          {latest ? `Daffodils ERP ${check.current} is the newest version.` : 'No desktop version has been published yet.'}</p>
      )}
      {check?.ok && check.newer && latest && (
        <div className="bg-teal-50 text-teal-950 rounded-xl p-4 mb-3 space-y-2" role="status">
          <p className="text-sm font-bold">Daffodils ERP {latest.version} is available <span className="font-normal text-xs">({day(latest.publishedAt)}, {formatBytes(latest.installer?.size)})</span></p>
          {latest.notes && <pre className="text-xs whitespace-pre-wrap font-sans max-h-48 overflow-y-auto bg-white/60 rounded-lg p-3">{latest.notes}</pre>}
          {busy === 'install' && (
            <div className="text-xs" role="status">
              <div className="flex justify-between mb-1"><span>{pct === 100 ? 'Checking the download…' : 'Downloading…'}</span><span className="tabular-nums">{progress ? `${formatBytes(progress.got)}${progress.total ? ` of ${formatBytes(progress.total)}` : ''}` : ''}</span></div>
              <div className="h-1.5 bg-white rounded-full overflow-hidden"><div className="h-full bg-teal-600 transition-all" style={{ width: `${pct ?? 5}%` }} /></div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={!!busy} onClick={install}><DownloadCloud className="w-3.5 h-3.5" /> {busy === 'install' ? 'Downloading…' : 'Download and install'}</button>
            {latest.page && <a href={latest.page} target="_blank" rel="noreferrer" className={ghost}><ExternalLink className="w-3.5 h-3.5" /> Release page</a>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={ghost} disabled={!!busy} onClick={doCheck}><RefreshCw className={`w-3.5 h-3.5 ${busy === 'check' ? 'animate-spin' : ''}`} /> {busy === 'check' ? 'Checking…' : 'Check for updates'}</button>
        <button type="button" className={ghost} disabled={!!busy} onClick={fromFile}><Usb className="w-3.5 h-3.5" /> Install an update from a file…</button>
      </div>
      <p className="text-[11px] text-slate-500 mt-3">
        No internet here? On any computer with internet download <span className="font-mono">DaffodilsERP-Setup.exe</span> from <a href={DESKTOP_DOWNLOAD.releases} target="_blank" rel="noreferrer" className="underline">the Daffodils ERP releases page</a>, bring it on a USB drive, and use "Install an update from a file".
      </p>
    </section>
  );
}
