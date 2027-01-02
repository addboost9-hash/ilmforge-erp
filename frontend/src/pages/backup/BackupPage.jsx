/** Database Backup — full school data export (JSON download) + history */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../api/client';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { Database, Download, ShieldCheck, Monitor, BookOpen, ExternalLink } from 'lucide-react';
import { isDesktop, localServer, DESKTOP_DOWNLOAD } from '../../utils/desktop';

export default function BackupPage() {
  const qc = useQueryClient();
  const [restorePayload, setRestorePayload] = useState(null);
  const [dryRun, setDryRun] = useState(true);
  const [useClasses, setUseClasses] = useState(true);
  const [useStudents, setUseStudents] = useState(true);
  const [restoreResult, setRestoreResult] = useState(null);
  const [exporting, setExporting] = useState(false);
  const { data: backups = [] } = useQuery({ queryKey: ['backups'], queryFn: () => api.get('/backups').then(r => r.data.data || []) });

  const create = useMutation({
    mutationFn: async () => {
      const res = await api.post('/backups/create', {}, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = `ilmforge-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      URL.revokeObjectURL(url);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['backups'] }),
  });

  const restore = useMutation({
    mutationFn: () => {
      const modules = [useClasses ? 'classes' : null, useStudents ? 'students' : null].filter(Boolean);
      return api.post('/backups/restore', {
        backup: restorePayload,
        modules,
        dryRun,
      });
    },
    onSuccess: (res) => {
      setRestoreResult(res.data?.data || null);
      toast.success(res.data?.message || 'Restore completed');
      qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (e) => toast.error(e?.response?.data?.message || 'Restore failed'),
  });

  /* Everything the school has, in one file, for IlmForge desktop's
     "Bring the school from Daffodils ERP online". */
  const exportAll = async () => {
    setExporting(true);
    try {
      const res = await api.get('/transfer/export', { responseType: 'blob', timeout: 15 * 60 * 1000, silent: true });
      const name = /filename="?([^";]+)"?/.exec(res.headers['content-disposition'] || '')?.[1] || `ilmforge-school-${new Date().toISOString().slice(0, 10)}.ilmforge`;
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success('Downloaded. In Daffodils ERP Desktop choose "Bring the school from Daffodils ERP online" and open this file.', { duration: 8000 });
    } catch (e) {
      let message = 'The download did not finish. Try again.';
      try { message = JSON.parse(await e.response.data.text()).message || message; } catch { /* not a server answer */ }
      toast.error(message);
    } finally {
      setExporting(false);
    }
  };

  const onFileChange = async (evt) => {
    const file = evt.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setRestorePayload(parsed);
      toast.success('Backup file loaded');
    } catch {
      setRestorePayload(null);
      toast.error('Invalid backup JSON file');
    }
  };

  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="sr-only">Backup and restore</h1>
      {isDesktop && (
        <div className="bg-teal-50 border border-teal-200 rounded-2xl p-5 flex items-start gap-3">
          <Monitor className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="text-sm text-teal-900">
            <b>Complete backups of this computer are in This Computer.</b> They hold every record and are made automatically each day; the JSON file below is a partial export.
            {' '}<Link to="/settings/desktop" className="font-bold underline">Open This Computer</Link>
          </div>
        </div>
      )}
      <div className="bg-gradient-to-br from-slate-800 to-slate-900 rounded-2xl p-6 text-white">
        <div className="flex items-center gap-2 mb-2"><Database className="w-5 h-5 text-teal-400" /><span className="font-bold">Full Data Backup</span></div>
        <p className="text-xs text-slate-300 mb-4">Students, staff, classes, fees, attendance, exams — everything downloads as one JSON file. Taking a backup every week is best practice.</p>
        <button onClick={() => create.mutate()} disabled={create.isPending}
          className="flex items-center gap-2 bg-teal-500 hover:bg-teal-400 font-bold text-sm px-5 py-2.5 rounded-xl disabled:opacity-50 transition">
          <Download className="w-4 h-4" /> {create.isPending ? 'Exporting…' : 'Create & Download Backup'}
        </button>
      </div>

      {!localServer && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center gap-2 mb-1.5"><Monitor className="w-4 h-4 text-teal-600" aria-hidden="true" /><h4 className="font-bold text-sm text-slate-800">Move the school to Daffodils ERP Desktop</h4></div>
          <p className="text-xs text-slate-600 mb-3">
            One file with every record of the school (students, staff, fees, attendance, exams, results, settings, photos), for the desktop app that runs on the school's own computer without internet.
            Everyone signs in there with the same email and password. The school here online is left as it is.
          </p>
          <ol className="text-xs text-slate-600 mb-3 list-decimal pl-5 space-y-1">
            <li>Download the desktop app and its setup guide, and install it on the school's computer.</li>
            <li>Download the school's file below and open it in the desktop app (first start: <b>Bring the school from Daffodils ERP online</b>).</li>
            <li>Optional: let the desktop app copy every record to the school's own SQL Server too (the guide shows each step).</li>
          </ol>
          <div className="flex flex-wrap gap-2 mb-3">
            <a href={DESKTOP_DOWNLOAD.installer} className="flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs px-4 py-2.5 rounded-lg">
              <Download className="w-4 h-4" aria-hidden="true" /> Download Daffodils ERP Desktop for Windows
            </a>
            <a href={DESKTOP_DOWNLOAD.guide} className="flex items-center gap-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs px-4 py-2.5 rounded-lg">
              <BookOpen className="w-4 h-4" aria-hidden="true" /> Setup guide (PDF)
            </a>
            <a href={DESKTOP_DOWNLOAD.releases} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-teal-700 hover:underline font-semibold text-xs px-2 py-2.5">
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> All versions
            </a>
          </div>
          <button type="button" onClick={exportAll} disabled={exporting}
            className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2.5 rounded-lg disabled:opacity-50">
            <Download className="w-4 h-4" /> {exporting ? 'Preparing the file… (a large school takes a few minutes)' : 'Download everything for the desktop app'}
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h4 className="text-xs font-bold text-slate-500 uppercase mb-3">Restore Backup</h4>
        <input type="file" accept="application/json,.json" aria-label="Backup file to restore (.json)" onChange={onFileChange} className="block w-full text-sm mb-3" />
        <div className="flex flex-wrap gap-4 mb-3 text-xs text-slate-600">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={useClasses} onChange={e => setUseClasses(e.target.checked)} />
            Classes
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={useStudents} onChange={e => setUseStudents(e.target.checked)} />
            Students
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={dryRun} onChange={e => setDryRun(e.target.checked)} />
            Dry run only
          </label>
        </div>
        <button
          onClick={() => restore.mutate()}
          disabled={!restorePayload || restore.isPending || (!useClasses && !useStudents)}
          className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-4 py-2 rounded-lg disabled:opacity-40"
        >
          {restore.isPending ? 'Running restore...' : dryRun ? 'Run Restore Dry-Run' : 'Run Restore'}
        </button>
        {restoreResult && (
          <div className="mt-3 text-xs bg-slate-50 rounded-lg p-3 border border-slate-200">
            <div>Classes: restored {restoreResult.classes?.restored || 0}, skipped {restoreResult.classes?.skipped || 0}</div>
            <div>Students: restored {restoreResult.students?.restored || 0}, skipped {restoreResult.students?.skipped || 0}</div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h4 className="text-xs font-bold text-slate-500 uppercase mb-3 flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Backup History</h4>
        {backups.map(b => {
          const counts = b.recordCounts ? JSON.parse(b.recordCounts) : {};
          return (
            <div key={b.id} className="flex items-center gap-3 py-2.5 border-b border-slate-50 text-sm">
              <Database className="w-4 h-4 text-slate-300" />
              <div className="flex-1"><div className="font-semibold text-slate-700 text-xs">{b.fileName}</div>
                <div className="text-[10px] text-slate-400">{counts.students || 0} students · {counts.feeInvoices || 0} invoices · {(b.sizeBytes / 1024).toFixed(0)} KB</div></div>
              <span className="text-[11px] text-slate-400">{new Date(b.createdAt).toLocaleString('en-PK')}</span>
            </div>
          );
        })}
        {!backups.length && <p className="text-xs text-slate-400 text-center py-6">No backup has been taken yet</p>}
      </div>
    </div>
  );
}
