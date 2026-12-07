/**
 * Filled admission forms, read from photos (Import & Export).
 *
 *   1. Print the scan admission form (scanForm.js): blank ones, or one for
 *      each student of a class with the roll number printed in, to correct
 *      and complete their records. The parent fills it in CAPITAL letters,
 *      one in each box, and pastes a photo.
 *   2. Scan: photos or scans of the filled forms, many at once. Each is read
 *      on this device (scanFormRead.js: OCR of every box, the gender circle,
 *      the photo cut out of its box), then matched with the school's
 *      students (/bulk/forms/match): the same roll number, B-Form number, or
 *      name and father's name.
 *   3. Check and save each one: the picture of every field beside what was
 *      read; a new admission (POST /students: roll number and logins made)
 *      or an update of the student found (PUT /students/:id: only the fields
 *      ticked), with the photo. The new logins download as a sheet.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import useAuthStore from '../../store/auth.store';
import { FIELDS } from '../admission/scanForm';
import { printScanForms } from '../admission/scanForm';
import { createScanFormReader } from '../admission/scanFormRead';
import { matchClass } from '../../utils/scan';
import { compressPhoto } from '../../utils/photo';
import { cutFromPicture } from '../../utils/photoFind';
import { downloadLogins } from '../../utils/loginSheet';
import PhotoCropper from '../../components/PhotoCropper';
import { FileScan, Printer, Camera, ImagePlus, UserPlus, UserCheck, X, Download, AlertTriangle, CheckCircle2, Crop } from 'lucide-react';

const GREEN = '#0F3D33';
const LABEL = Object.fromEntries([...FIELDS.map((f) => [f.key, f.label.replace(/\s*\(.*\)$/, '')]), ['gender', 'Gender']]);
const ORDER = ['name', 'fatherName', 'gender', 'dob', 'className', 'sectionName', 'rollNo', 'emergencyPhone', 'bFormNo', 'fatherCnic', 'motherName', 'address', 'city', 'prevSchoolName'];
const TEXTY = ['name', 'fatherName', 'motherName', 'address', 'city', 'prevSchoolName'];
const SAVE_KEYS = ['name', 'fatherName', 'gender', 'dob', 'rollNo', 'emergencyPhone', 'bFormNo', 'fatherCnic', 'motherName', 'address', 'city', 'prevSchoolName'];
const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const DIGITS = ['emergencyPhone', 'bFormNo', 'fatherCnic'];
const same = (k, a, b) => {
  const n = (x) => (DIGITS.includes(k) ? String(x || '').replace(/\D/g, '') : String(x || '').trim().toLowerCase().replace(/\s+/g, ' '));
  return n(a) === n(b);
};
/* The class written on the form: as written ("5th", "Class Five"), else with
   the letters OCR takes for digits (O/0, I/1…) counted the same. */
const loose = (v) => String(v || '').toUpperCase().replace(/^CLASS/, '').replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/Z/g, '2').replace(/B/g, '8');
function findClass(classes, written) {
  if (!String(written || '').trim()) return '';
  const hit = matchClass(classes, written);
  if (hit) return hit;
  const c = classes.find((x) => loose(x.name) === loose(written));
  if (c) return String(c.id);
  // One letter misread in a class name of three or more: the only class that close.
  const w = loose(written);
  if (w.length < 3) return '';
  const near = classes.filter((x) => {
    const n = loose(x.name);
    if (n.length !== w.length) return false;
    let d = 0; for (let i = 0; i < n.length; i += 1) if (n[i] !== w[i]) d += 1;
    return d === 1;
  });
  return near.length === 1 ? String(near[0].id) : '';
}
const sectionOf = (classes, classId, name) => {
  const s = classes.find((c) => String(c.id) === String(classId))?.sections?.find((x) => x.name.toLowerCase() === String(name || '').trim().toLowerCase());
  return s ? String(s.id) : '';
};

export default function ScannedForms() {
  const school = useAuthStore((s) => s.school) || {};
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => api.get('/classes').then((r) => r.data.data || []) });
  const [items, setItems] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [blank, setBlank] = useState(10);
  const [printClass, setPrintClass] = useState('');
  const [logins, setLogins] = useState([]);
  const reader = useRef(null);
  const camRef = useRef(null);
  const filesRef = useRef(null);
  useEffect(() => () => { reader.current?.close(); }, []);
  const patch = (id, p) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...(typeof p === 'function' ? p(x) : p) } : x)));

  const printForClass = async () => {
    if (!printClass) { toast.error('Choose the class.'); return; }
    const cls = classes.find((c) => String(c.id) === printClass);
    const list = await api.get('/students', { params: { classId: printClass, status: 'active', limit: 500 } }).then((r) => r.data.data || []).catch(() => []);
    if (!list.length) { toast.error(`${cls?.name || 'This class'} has no students.`); return; }
    const sorted = [...list].sort((a, b) => String(a.rollNo || '').localeCompare(String(b.rollNo || ''), undefined, { numeric: true }));
    printScanForms({ school, students: sorted.map((s) => ({ id: s.id, name: s.name, rollNo: s.rollNo, className: cls?.name, sectionName: s.section?.name || s.sectionName || '' })) });
  };

  const take = async (fileList) => {
    const files = [...(fileList || [])].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name));
    if (!files.length) { toast.error('Choose photos (JPG or PNG) of the filled forms.'); return; }
    const fresh = files.map((f, i) => ({ id: `${Date.now()}-${i}`, file: f, name: f.name, status: 'reading', progress: 'Waiting…' }));
    setItems((l) => [...l, ...fresh]);
    if (!reader.current) reader.current = createScanFormReader();
    for (const it of fresh) {
      try {
        const r = await reader.current.read(it.file, (msg) => patch(it.id, { progress: msg }));
        if (!r.ok) { patch(it.id, { status: 'error', error: r.error, preview: r.preview }); continue; }
        const raw = { ...r.fields };
        TEXTY.forEach((k) => { if (raw[k]) raw[k] = titleCase(raw[k]); });
        const m = (await api.post('/bulk/forms/match', { forms: [{ key: it.id, fields: raw, studentId: r.studentId || undefined }] })).data.data[0];
        const values = {};
        ORDER.forEach((k) => { values[k] = m.fields[k] !== undefined && m.fields[k] !== '' ? m.fields[k] : (raw[k] || ''); });
        if (values.dob && !/^\d{4}-\d{2}-\d{2}$/.test(values.dob)) values.dob = '';
        const roll = m.candidates.find((c) => c.why === 'code') || m.candidates.find((c) => c.why === 'roll');
        const only = m.candidates.length === 1 ? m.candidates[0] : null;
        const target = roll || only || null;
        const classId = findClass(classes, values.className) || (target ? String(target.classId || '') : '');
        const secId = sectionOf(classes, classId, values.sectionName);
        patch(it.id, {
          status: 'ready', read: r, raw: r.fields, values, candidates: m.candidates, doubt: [...new Set([...r.doubt, ...m.unclear])],
          choice: target ? String(target.id) : 'new', classId, sectionId: secId || (target && String(target.classId) === classId ? String(target.sectionId || '') : ''),
          photo: r.photo, usePhoto: !!r.photo, photoArea: r.photoArea, use: {}, preview: r.preview,
        });
      } catch (e) {
        patch(it.id, { status: 'error', error: e.response?.data?.message || e.message || 'This form could not be read.' });
      }
    }
  };

  const saving = items.filter((x) => x.status === 'ready').length;

  return (
    <div className="card" style={{ marginTop: 18 }} aria-label="Filled admission forms">
      <div className="card-header">
        <div>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><FileScan size={17} color={GREEN} /> Filled admission forms (scan)</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Parents fill the form in CAPITAL letters and paste a photo; a photo of the form admits the student, or updates a student already in the school. Read on this computer or phone: free, no AI key.</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 12 }}>
          <div style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, padding: 12, display: 'grid', gap: 8, alignContent: 'start' }}>
            <b>1. Print the form</b>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>One letter in each box, a circle for M or F, a box for the photo.</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input className="form-input" type="number" min="1" max="300" aria-label="Blank forms to print" style={{ width: 80 }} value={blank} onChange={(e) => setBlank(Math.max(1, Math.min(300, parseInt(e.target.value, 10) || 1)))} />
              <button type="button" className="btn btn-outline btn-sm" onClick={() => printScanForms({ school, count: blank })}><Printer size={13} /> Print blank forms</button>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>To update students already in the school, print one for each student of a class, with the roll number printed in:</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select className="form-select" aria-label="Class to print forms for" style={{ width: 'auto', minWidth: 140 }} value={printClass} onChange={(e) => setPrintClass(e.target.value)}>
                <option value="">Choose class…</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button type="button" className="btn btn-outline btn-sm" onClick={printForClass} disabled={!printClass}><Printer size={13} /> Print for the class</button>
            </div>
          </div>
          <div style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, padding: 12, display: 'grid', gap: 8, alignContent: 'start' }}>
            <b>2. Scan the filled forms</b>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>A photo from above, flat, in good light, with the four black corner squares in it. Many at once from a scanner (JPG).</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => camRef.current?.click()}><Camera size={13} /> Take a photo</button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => filesRef.current?.click()}><ImagePlus size={13} /> Choose photos</button>
            </div>
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden aria-label="Take a photo of a form" onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
            <input ref={filesRef} type="file" accept="image/*" multiple hidden aria-label="Choose photos of filled forms" onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>The first time, the text reader fetches its file from the internet (a few MB).</div>
          </div>
          <div style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, padding: 12, display: 'grid', gap: 8, alignContent: 'start' }}>
            <b>3. Check and save</b>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Each field is shown as written beside what was read: correct it, then <b>Admit</b> (new) or <b>Update</b> (a student already in the school, found by roll number, B-Form or name).</div>
            {logins.length > 0 && <button type="button" className="btn btn-primary btn-sm" onClick={() => downloadLogins({ students: logins }, school.name)}><Download size={13} /> Logins of the {plural(logins.length, 'new student')}</button>}
          </div>
        </div>

        {items.length > 0 && (
          <div aria-label="Forms read" style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{plural(items.length, 'form')}{saving ? ` · ${saving} to check and save` : ''}</div>
            {items.map((it) => (
              <FormItem key={it.id} it={it} open={openId === it.id} classes={classes}
                onOpen={() => setOpenId(openId === it.id ? null : it.id)} onChange={(p) => patch(it.id, p)}
                onRemove={() => setItems((l) => l.filter((x) => x.id !== it.id))}
                onSaved={(cred) => { if (cred) setLogins((l) => [...l, cred]); setOpenId(null); }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FormItem({ it, open, classes, onOpen, onChange, onRemove, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [marking, setMarking] = useState(false);
  const photoRef = useRef(null);
  const target = it.candidates?.find((c) => String(c.id) === it.choice) || null;
  const cls = classes.find((c) => String(c.id) === it.classId);
  const tone = { reading: ['#475569', '#F1F5F9', 'Reading…'], ready: ['#92400E', '#FFFBEB', 'Check and save'], saved: ['#166534', '#F0FDF4', 'Saved'], error: ['#B91C1C', '#FEF2F2', 'Not read'] }[it.status];
  const v = it.values || {};
  // In an update: a field changes when it is filled on the form and differs (unless unticked).
  const changes = (k) => (it.use?.[k] !== undefined ? it.use[k] : !!String(v[k] || '').trim() && !same(k, v[k], target?.[k]));

  const save = async () => {
    setBusy(true);
    try {
      if (!target) {
        if (!String(v.name || '').trim()) throw new Error('Write the student\'s name.');
        if (!it.classId) throw new Error('Choose the class.');
        const body = { classId: it.classId, sectionId: it.sectionId || undefined, photoUrl: it.usePhoto && it.photo ? it.photo : undefined };
        SAVE_KEYS.forEach((k) => { if (String(v[k] || '').trim()) body[k] = String(v[k]).trim(); });
        const r = await api.post('/students', body);
        const s = r.data.data;
        toast.success(`${s.name} admitted: roll number ${s.rollNo}.`);
        onChange({ status: 'saved', result: `Admitted: ${s.name}, roll number ${s.rollNo}` });
        onSaved({ name: s.name, rollNo: s.rollNo, credentials: r.data.credentials });
      } else {
        const body = {};
        SAVE_KEYS.forEach((k) => { if (changes(k)) body[k] = String(v[k] || '').trim(); });
        if (it.classId && String(it.classId) !== String(target.classId)) body.classId = it.classId;
        if (it.classId && String(it.sectionId || '') !== String(target.sectionId || '')) body.sectionId = it.sectionId || null;
        if (it.usePhoto && it.photo) body.photoUrl = it.photo;
        if (!Object.keys(body).length) throw new Error('Nothing to change: the form says what the record already says.');
        await api.put(`/students/${target.id}`, body);
        const n = Object.keys(body).length;
        toast.success(`${target.name}: ${plural(n, 'change')} saved.`);
        onChange({ status: 'saved', result: `Updated: ${target.name} (${Object.keys(body).map((k) => (k === 'photoUrl' ? 'photo' : LABEL[k] || k)).join(', ')})` });
        onSaved(null);
      }
    } catch (e) {
      toast.error(e.response?.data?.message || e.message || 'Could not save.', { duration: 7000 });
    } finally { setBusy(false); }
  };

  return (
    <div data-status={it.status} style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, background: tone[1] }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: 8, flexWrap: 'wrap' }}>
        {it.preview ? <img src={it.preview} alt="" style={{ width: 46, height: 62, objectFit: 'cover', borderRadius: 6, border: '1px solid #CBD5E1' }} /> : <div style={{ width: 46, height: 62, borderRadius: 6, background: '#E2E8F0' }} />}
        {it.photo && <img src={it.photo} alt="Photo on the form" style={{ width: 46, height: 58, objectFit: 'cover', borderRadius: 6, border: '1px solid #CBD5E1' }} />}
        <div style={{ flex: '1 1 240px', minWidth: 0, fontSize: 13 }}>
          <span style={{ fontSize: 11.5, fontWeight: 800, color: tone[0], border: `1px solid ${tone[0]}55`, borderRadius: 99, padding: '1px 8px', marginRight: 8 }}>{tone[2]}</span>
          {it.status === 'ready' && <b>{v.name || '(no name read)'}</b>}
          {it.status === 'ready' && <span style={{ color: '#475569' }}> · {target ? `update ${target.name} (${[target.className, target.sectionName].filter(Boolean).join(' ')}, roll ${target.rollNo})` : 'new admission'}</span>}
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 2, overflowWrap: 'anywhere' }}>
            {it.status === 'reading' && it.progress}
            {it.status === 'error' && <span style={{ color: '#B91C1C' }}>{it.error}</span>}
            {it.status === 'saved' && it.result}
            {it.status === 'ready' && (it.doubt?.length ? <span style={{ color: '#B45309' }}>Look at: {it.doubt.map((k) => LABEL[k] || k).join(', ')}</span> : 'Read clearly: still check it.')}
          </div>
        </div>
        {it.status === 'ready' && <button type="button" className={open ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm'} onClick={onOpen}>{open ? 'Close' : 'Check and save'}</button>}
        {it.status !== 'reading' && <button type="button" className="btn btn-outline btn-sm" aria-label={`Remove ${it.name}`} onClick={onRemove}><X size={13} /></button>}
      </div>

      {open && it.status === 'ready' && (
        <div style={{ borderTop: '1px solid var(--border, #e5e7eb)', background: '#fff', padding: 12, display: 'grid', gap: 12, borderRadius: '0 0 10px 10px' }} aria-label={`Check ${v.name || 'the form'}`}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
            <b>Save as</b>
            <select className="form-select" aria-label="New admission or update" style={{ width: 'auto', maxWidth: '100%' }} value={it.choice} onChange={(e) => onChange({ choice: e.target.value, use: {} })}>
              <option value="new">A new admission</option>
              {(it.candidates || []).map((c) => <option key={c.id} value={c.id}>Update {c.name} — {[c.className, c.sectionName].filter(Boolean).join(' ')}, roll {c.rollNo} ({c.why === 'code' ? 'the form printed for this student' : c.why === 'roll' ? 'same roll number' : c.why === 'bform' ? 'same B-Form' : 'same name and father'})</option>)}
            </select>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Class
              <select className="form-select" aria-label="Class" style={{ width: 'auto' }} value={it.classId || ''} onChange={(e) => onChange({ classId: e.target.value, sectionId: sectionOf(classes, e.target.value, v.sectionName) })}>
                <option value="">Choose…</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {(cls?.sections || []).length > 0 && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Section
                <select className="form-select" aria-label="Section" style={{ width: 'auto' }} value={it.sectionId || ''} onChange={(e) => onChange({ sectionId: e.target.value })}>
                  <option value="">—</option>
                  {cls.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )}
            {v.className && !it.classId && <span style={{ color: '#B45309', fontSize: 12 }}>Written: “{v.className}” — choose the class.</span>}
          </div>

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ display: 'grid', gap: 6, justifyItems: 'center', width: 120 }}>
              {it.photo ? <img src={it.photo} alt="The photo" style={{ width: 110, height: 140, objectFit: 'cover', borderRadius: 8, border: '1px solid #CBD5E1', opacity: it.usePhoto ? 1 : 0.35 }} /> : <div style={{ width: 110, height: 140, borderRadius: 8, border: '1px dashed #CBD5E1', display: 'grid', placeItems: 'center', fontSize: 11.5, color: '#94A3B8', textAlign: 'center', padding: 6 }}>No photo found on the form</div>}
              {it.photo && <label style={{ fontSize: 12, display: 'flex', gap: 4 }}><input type="checkbox" checked={it.usePhoto} onChange={(e) => onChange({ usePhoto: e.target.checked })} /> {target?.hasPhoto ? 'Replace the photo' : 'Use this photo'}</label>}
              {it.photoArea && <button type="button" className="btn btn-outline btn-sm" onClick={() => setMarking(true)}><Crop size={13} /> {it.photo ? 'Adjust the photo' : 'Mark the photo on the form'}</button>}
              <button type="button" className="btn btn-outline btn-sm" onClick={() => photoRef.current?.click()}>Another photo</button>
              {marking && (
                <PhotoCropper src={it.photoArea.src} rect={it.photoArea.rect} onCancel={() => setMarking(false)}
                  onDone={async (rect) => {
                    setMarking(false);
                    try { onChange({ photo: await cutFromPicture(it.photoArea.src, rect, it.photoArea.paper), usePhoto: true, photoArea: { ...it.photoArea, rect } }); } catch (err) { toast.error(err.message); }
                  }} />
              )}
              <input ref={photoRef} type="file" accept="image/*" hidden aria-label="Choose the student's photo" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { onChange({ photo: await compressPhoto(f), usePhoto: true }); } catch (err) { toast.error(err.message); } }} />
            </div>
            <div style={{ flex: '1 1 480px', minWidth: 0, display: 'grid', gap: 6 }}>
              {ORDER.filter((k) => k !== 'className' && k !== 'sectionName').map((k) => {
                const doubt = it.doubt?.includes(k);
                const now = target?.[k];
                return (
                  <div key={k} data-field={k} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 150px) minmax(0, 1fr)', gap: 8, alignItems: 'center', padding: '4px 6px', borderRadius: 8, background: doubt ? '#FFFBEB' : 'transparent', border: doubt ? '1px solid #FCD34D' : '1px solid transparent' }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>{LABEL[k]}{doubt && <span style={{ color: '#B45309', fontWeight: 600 }}> · check</span>}</div>
                    <div style={{ display: 'grid', gap: 4, minWidth: 0 }}>
                      {it.read?.strips?.[k] && <img src={it.read.strips[k]} alt={`${LABEL[k]} as written`} style={{ maxWidth: '100%', height: k === 'address' ? 52 : 30, objectFit: 'contain', objectPosition: 'left', borderRadius: 4, background: '#fff' }} />}
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {k === 'gender' ? (
                          <select className="form-select" aria-label={LABEL[k]} style={{ width: 'auto' }} value={v.gender || ''} onChange={(e) => onChange({ values: { ...v, gender: e.target.value } })}>
                            <option value="">—</option><option>Male</option><option>Female</option>
                          </select>
                        ) : (
                          <input className="form-input" aria-label={LABEL[k]} type={k === 'dob' ? 'date' : 'text'} dir="auto" style={{ flex: '1 1 220px', minWidth: 0 }} value={v[k] || ''} onChange={(e) => onChange({ values: { ...v, [k]: e.target.value } })} />
                        )}
                        {target && (
                          <label style={{ fontSize: 11.5, color: '#475569', display: 'flex', gap: 4, alignItems: 'center' }} title="Change this in the student's record">
                            <input type="checkbox" checked={changes(k)} onChange={(e) => onChange({ use: { ...(it.use || {}), [k]: e.target.checked } })} aria-label={`Change ${LABEL[k]}`} />
                            Now: {now ? String(now) : '—'}
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
              {target ? <><UserCheck size={14} /> {busy ? 'Saving…' : `Update ${target.name}`}</> : <><UserPlus size={14} /> {busy ? 'Admitting…' : 'Admit the student'}</>}
            </button>
          </div>
        </div>
      )}
      {it.status === 'saved' && <div style={{ padding: '0 12px 8px', fontSize: 12, color: '#166534', display: 'flex', gap: 4, alignItems: 'center' }}><CheckCircle2 size={13} /> Saved</div>}
      {it.status === 'error' && <div style={{ padding: '0 12px 8px', fontSize: 12, color: '#B91C1C', display: 'flex', gap: 4, alignItems: 'center' }}><AlertTriangle size={13} /> Take the photo again: flat, in good light, all four black squares in it.</div>}
    </div>
  );
}
