/**
 * MCQ answer sheets (OMR) of a question paper, in three steps:
 *
 *   1. Print sheets   one for each student (name, roll number and a code
 *                     printed, so the sheet finds its student), blank sheets
 *                     (the student fills the roll number circles), or the
 *                     answer key.
 *   2. Scan           take a picture of each sheet with the phone, or choose
 *                     scans/pictures (many at once). Each is read on this
 *                     device: the circles filled, the student, the marks. A
 *                     clear sheet is saved at once; a doubtful circle, an
 *                     unknown student or a sheet read before waits for a
 *                     look, with the picture and the circles marked on it.
 *   3. Results        right, wrong, blank and marks of every student; the
 *                     written part's marks typed beside them; the totals sent
 *                     to marks entry; how each question went.
 *
 * The pictures stay on this device; the server gets the circles and works
 * out the marks from the paper's key (/papers/:id/omr).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { printHTML } from '../../utils/print';
import { confirmAction } from '../../components/ui/dialogs';
import { sheetLayout, scoreAnswers, studentsWithRoll } from './omrSheet';
import { toGray, readSheet, onPicture } from './omrRead';
import { printOmrSheets } from './omrPrint';
import { X, Printer, Camera, ImagePlus, KeyRound, ListChecks, ScanLine, CheckCircle2, AlertTriangle, Trash2, Pencil, Save, Users, FileText } from 'lucide-react';

const NAVY = '#1B2F6E';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* A picture as grey levels for the reader (at most 2000 pixels across), and a smaller copy to show. */
async function loadPicture(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch {
    throw new Error('This picture could not be opened. Use a JPG or PNG picture (a scanner can save as JPG).');
  }
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale); const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const gray = toGray(ctx.getImageData(0, 0, w, h));
  const small = Math.min(1, 1000 / Math.max(w, h));
  const view = document.createElement('canvas');
  view.width = Math.round(w * small); view.height = Math.round(h * small);
  view.getContext('2d').drawImage(canvas, 0, 0, view.width, view.height);
  const url = await new Promise((res) => view.toBlob((b) => res(b ? URL.createObjectURL(b) : view.toDataURL('image/jpeg', 0.8)), 'image/jpeg', 0.8));
  return { gray, view: { url, w, h } };
}

export default function OmrDesk({ paperId, school = {}, onClose }) {
  const qc = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['omr', paperId],
    queryFn: () => api.get(`/papers/${paperId}/omr`).then((r) => r.data.data),
  });
  const [step, setStep] = useState(null);
  const [items, setItems] = useState([]); // scanned pictures, newest first
  const [open, setOpen] = useState(null); // item id being looked at
  const [byHand, setByHand] = useState(null); // { studentId, answers } typed in without a picture
  const urls = useRef([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const questions = data?.key || [];
  const layout = useMemo(() => sheetLayout(questions), [questions]);
  const students = data?.students || [];
  const sheets = useMemo(() => new Map((data?.sheets || []).map((s) => [s.studentId, s])), [data]);
  useEffect(() => { if (data && step === null) setStep(data.sheets.length ? 'results' : 'print'); }, [data, step]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['omr', paperId] });
  const paper = data?.paper || {};
  const close = async () => {
    if (items.some((i) => ['check', 'who', 'again'].includes(i.status)) && !(await confirmAction({
      title: 'Close without saving these sheets?',
      message: 'Some sheets are waiting for a look and are not saved.',
      confirmLabel: 'Close anyway',
      cancelLabel: 'Keep checking',
      danger: true,
    }))) return;
    onClose();
  };

  /* ── Reading pictures ── */
  const patch = (id, p) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const saveSheet = async (item, { answers = item.answers, studentId = item.studentId, quiet = false } = {}) => {
    try {
      const r = await api.post(`/papers/${paperId}/omr`, { studentId, answers, checked: !quiet });
      patch(item.id, { status: 'saved', studentId, answers, score: r.data.data });
      if (!quiet) toast.success(r.data.message);
      refresh();
      return true;
    } catch (e) {
      patch(item.id, { status: 'error', error: e.response?.data?.message || 'Could not save this sheet.' });
      return false;
    }
  };

  const takeFiles = async (fileList) => {
    const files = [...(fileList || [])].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
    if (!files.length) { toast.error('Choose pictures (JPG or PNG) of the answer sheets.'); return; }
    if (!layout.ok) { toast.error(layout.error); return; }
    const fresh = files.map((f, i) => ({ id: `${Date.now()}-${i}-${f.name}`, name: f.name, file: f, status: 'reading' }));
    setItems((list) => [...fresh, ...list]);
    setStep('scan');
    const seen = new Set();
    for (const item of fresh) {
      await new Promise((r) => setTimeout(r, 30)); // let the list show "Reading…"
      try {
        const { gray, view } = await loadPicture(item.file);
        urls.current.push(view.url);
        const res = readSheet(gray, layout, { paperId: paper.id, count: questions.length });
        if (!res.ok) { patch(item.id, { status: 'error', error: res.error, view }); continue; }
        let studentId = res.studentId && students.some((s) => s.id === res.studentId) ? res.studentId : null;
        let how = studentId ? 'code' : null;
        let whyNot = null;
        if (!studentId && res.codeSeen) whyNot = 'The code on this sheet is for another paper or class, or could not be read.';
        if (!studentId && !res.codeSeen) {
          const found = studentsWithRoll(students, res.roll.roll);
          if (found.length === 1) { studentId = found[0].id; how = 'roll'; } else if (res.roll.roll !== null) {
            whyNot = found.length ? `${found.length} students have roll number ${res.roll.roll}.` : `No student of this class has roll number ${res.roll.roll}.`;
          } else whyNot = res.roll.why === 'empty' ? 'The roll number circles are empty.' : `The roll number could not be read (${res.roll.why}).`;
        }
        const flagged = res.flags.filter(Boolean).length;
        const doubleScan = studentId && seen.has(studentId);
        const before = studentId && sheets.get(studentId);
        const next = { status: 'check', view, res, answers: res.answers, flags: res.flags, studentId, how, whyNot, warning: res.warning };
        if (!studentId) next.status = 'who';
        else if (before || doubleScan) next.status = 'again';
        else if (flagged) next.status = 'check';
        else next.status = 'saving';
        patch(item.id, next);
        if (studentId) seen.add(studentId);
        if (next.status === 'saving') await saveSheet({ ...item, ...next }, { quiet: true });
      } catch (e) {
        patch(item.id, { status: 'error', error: e.message || 'This picture could not be read.' });
      }
    }
  };

  if (isError) {
    return <Shell title="MCQ answer sheets" onClose={onClose}><div style={{ padding: 30, color: '#B91C1C' }}>{error?.response?.data?.message || 'Could not open the answer sheets.'}</div></Shell>;
  }
  if (isLoading || !data) return <Shell title="MCQ answer sheets" onClose={onClose}><div style={{ padding: 30, textAlign: 'center', color: '#64748B' }}>Opening…</div></Shell>;

  const waiting = items.filter((i) => ['check', 'who', 'again'].includes(i.status)).length;
  const looking = items.find((i) => i.id === open);
  const title = `MCQ answer sheets — ${paper.title}`;

  return (
    <Shell title={title} onClose={close}>
      {/* What is on the sheet */}
      <div style={{ padding: '10px 18px', background: '#F8FAFC', borderBottom: '1px solid #EEF2F7', display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
        <span><b>{plural(questions.length, 'question')}</b> on the sheet ({data.outOf} marks)</span>
        {data.writtenOutOf > 0 && <span style={{ color: '#475569' }}>Written part: {data.writtenOutOf} marks, typed in step 3</span>}
        <span style={{ color: '#475569' }}>{[paper.className, paper.sectionName].filter(Boolean).join(' — ')} · {plural(students.length, 'student')}</span>
        {data.unkeyed.length > 0 && (
          <span style={{ color: '#B45309', fontWeight: 600, display: 'inline-flex', gap: 5, alignItems: 'center' }}>
            <AlertTriangle size={14} /> No correct option ticked for question{data.unkeyed.length === 1 ? '' : 's'} {data.unkeyed.join(', ')}: those are not marked until you tick it in the paper.
          </span>
        )}
      </div>

      {!questions.length ? (
        <div style={{ padding: 30, textAlign: 'center' }}>
          <div style={{ fontWeight: 700, color: NAVY }}>This paper has no multiple-choice or true/false questions.</div>
          <div style={{ fontSize: 13, color: '#64748B', marginTop: 6 }}>Answer sheets are for objective questions: add a part of MCQs to the paper first.</div>
        </div>
      ) : !layout.ok ? (
        <div style={{ padding: 30, color: '#B91C1C' }}>{layout.error} Split the MCQs into two papers.</div>
      ) : (
        <>
          <div role="tablist" style={{ display: 'flex', gap: 4, padding: '10px 18px 0', borderBottom: '1px solid #E5E7EB', flexWrap: 'wrap' }}>
            {[['print', '1', 'Print sheets', Printer], ['scan', '2', `Scan / take pictures${waiting ? ` (${waiting} to look at)` : ''}`, ScanLine], ['results', '3', `Results (${data.sheets.length} of ${students.length})`, ListChecks]].map(([v, n, l, Icon]) => (
              <button key={v} type="button" role="tab" aria-selected={step === v} onClick={() => setStep(v)}
                style={{ padding: '8px 14px', border: 'none', borderBottom: `3px solid ${step === v ? NAVY : 'transparent'}`, background: 'none', color: step === v ? NAVY : '#64748b', fontWeight: step === v ? 800 : 500, cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <span style={{ width: 20, height: 20, borderRadius: 99, background: step === v ? NAVY : '#E2E8F0', color: step === v ? '#fff' : '#475569', fontSize: 11.5, display: 'inline-grid', placeItems: 'center' }}>{n}</span>
                <Icon size={14} /> {l}
              </button>
            ))}
          </div>

          {step === 'print' && <PrintStep data={data} questions={questions} school={school} onNext={() => setStep('scan')} />}
          {step === 'scan' && (
            <ScanStep items={items} students={students} sheets={sheets} questions={questions} data={data}
              onFiles={takeFiles} onOpen={(id) => setOpen(id)} onDrop={(id) => setItems((l) => l.filter((x) => x.id !== id))}
              onClear={() => setItems((l) => l.filter((x) => x.status !== 'saved'))} onResults={() => setStep('results')} />
          )}
          {step === 'results' && (
            <ResultsStep data={data} questions={questions} sheets={sheets} paperId={paperId} school={school}
              onRefresh={refresh} onEdit={(studentId) => setByHand({ studentId, answers: sheets.get(studentId)?.answers?.length === questions.length ? [...sheets.get(studentId).answers] : questions.map(() => null) })}
              onScan={() => setStep('scan')} />
          )}
        </>
      )}

      {looking && looking.res && (
        <CheckSheet item={looking} questions={questions} layout={layout} students={students} sheets={sheets} sections={data.sections}
          onClose={() => setOpen(null)}
          onSave={async (answers, studentId) => { const ok = await saveSheet(looking, { answers, studentId }); if (ok) setOpen(null); }}
          onDrop={() => { setItems((l) => l.filter((x) => x.id !== looking.id)); setOpen(null); }} />
      )}
      {byHand && (
        <CheckSheet item={{ id: 'hand', answers: byHand.answers, flags: questions.map(() => null), studentId: byHand.studentId, how: 'hand' }}
          questions={questions} layout={layout} students={students} sheets={sheets} sections={data.sections} byHand
          onClose={() => setByHand(null)}
          onSave={async (answers, studentId) => {
            try {
              const r = await api.post(`/papers/${paperId}/omr`, { studentId, answers, checked: true });
              toast.success(r.data.message); refresh(); setByHand(null);
            } catch (e) { toast.error(e.response?.data?.message || 'Could not save.'); }
          }} />
      )}
    </Shell>
  );
}

/* Rendered on the page body, above the paper list (and the paper editor). */
function Shell({ title, onClose, children, width = 1180, z = 1250 }) {
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', zIndex: z, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '16px 10px', overflowY: 'auto' }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: width, boxShadow: '0 20px 60px rgba(0,0,0,.25)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid #E5E7EB' }}>
          <ScanLine size={18} color={NAVY} />
          <div style={{ fontWeight: 800, color: NAVY, fontSize: 15, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{title}</div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ═══ 1. Print ═══════════════════════════════════════════════════════ */
function PrintStep({ data, questions, school, onNext }) {
  const { paper, students } = data;
  const sections = [...new Set(students.map((s) => s.sectionName).filter(Boolean))].sort();
  const [section, setSection] = useState('');
  const [blank, setBlank] = useState(students.length || 30);
  const mine = students.filter((s) => !section || s.sectionName === section);
  const usesExamRoll = students.some((s) => s.examRoll !== null);
  const print = (opts) => {
    try { printOmrSheets({ paper, school, questions, ...opts }); } catch (e) { toast.error(e.message); }
  };
  const card = { border: '1px solid #E2E8F0', borderRadius: 12, padding: 14, display: 'grid', gap: 8, alignContent: 'start' };
  return (
    <div style={{ padding: 18, display: 'grid', gap: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 12 }}>
        <div style={{ ...card, borderColor: '#A5B4FC', background: '#F8FAFF' }} aria-label="Sheets for each student">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Users size={17} color={NAVY} /><b style={{ color: NAVY }}>A sheet for each student</b><span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', borderRadius: 99, padding: '1px 7px' }}>Easiest</span></div>
          <div style={{ fontSize: 12.5, color: '#475569' }}>Name and roll number printed on it, with a code: a scanned sheet finds its student by itself. Hand each student their own sheet.</div>
          {sections.length > 1 && (
            <select className="form-select" aria-label="Section to print" value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="">All sections ({students.length})</option>
              {sections.map((s) => <option key={s} value={s}>Section {s} ({students.filter((x) => x.sectionName === s).length})</option>)}
            </select>
          )}
          <button type="button" className="btn btn-teal" disabled={!mine.length} onClick={() => print({ students: mine })}><Printer size={14} /> Print {plural(mine.length, 'sheet')}</button>
          {!students.length && <div style={{ fontSize: 12, color: '#B45309' }}>No students in this class{paper.sectionName ? ' section' : ''}.</div>}
        </div>
        <div style={card} aria-label="Blank sheets">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><FileText size={17} color={NAVY} /><b style={{ color: NAVY }}>Blank sheets</b></div>
          <div style={{ fontSize: 12.5, color: '#475569' }}>
            The student writes the name and fills the circles of the roll number ({usesExamRoll ? 'the exam roll number on the slip' : 'the class roll number'}). Good for photocopies.
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>How many
            <input className="form-input" type="number" min="1" max="500" aria-label="Blank sheets to print" style={{ width: 90 }} value={blank} onChange={(e) => setBlank(Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 1)))} />
          </label>
          <button type="button" className="btn btn-outline" onClick={() => print({ blank })}><Printer size={14} /> Print blank sheets</button>
        </div>
        <div style={card} aria-label="Answer key sheet">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><KeyRound size={17} color={NAVY} /><b style={{ color: NAVY }}>Answer key</b></div>
          <div style={{ fontSize: 12.5, color: '#475569' }}>The sheet with the right circles filled: to check sheets by hand, or to show the class after the exam.</div>
          <button type="button" className="btn btn-outline" disabled={data.unkeyed.length === questions.length} onClick={() => print({ answerKey: true })}><Printer size={14} /> Print the key</button>
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: '#475569', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px', lineHeight: 1.7 }}>
        <b>Before the exam:</b> print on A4. The four black squares at the corners must print fully (they are how the sheet is read).
        Tell students: fill the circle fully with a black or blue pen, one circle a question, nothing on the black squares.
        Print the sheets after the paper is final: if MCQs are added or removed later, print them again.
      </div>
      <div><button type="button" className="btn btn-teal" onClick={onNext}><ScanLine size={14} /> After the exam: scan the sheets →</button></div>
    </div>
  );
}

/* ═══ 2. Scan ════════════════════════════════════════════════════════ */
const STATUS = {
  reading: { c: '#475569', bg: '#F1F5F9', l: 'Reading…' },
  saving: { c: '#475569', bg: '#F1F5F9', l: 'Saving…' },
  saved: { c: '#166534', bg: '#F0FDF4', l: 'Saved' },
  check: { c: '#92400E', bg: '#FFFBEB', l: 'Look at it' },
  who: { c: '#92400E', bg: '#FFFBEB', l: 'Whose sheet?' },
  again: { c: '#1E40AF', bg: '#EFF6FF', l: 'Read before' },
  error: { c: '#B91C1C', bg: '#FEF2F2', l: 'Not read' },
};
function ScanStep({ items, students, sheets, questions, data, onFiles, onOpen, onDrop, onClear, onResults }) {
  const camera = useRef(null);
  const files = useRef(null);
  const [over, setOver] = useState(false);
  const name = (id) => students.find((s) => s.id === id);
  const saved = items.filter((i) => i.status === 'saved').length;
  return (
    <div style={{ padding: 18, display: 'grid', gap: 14 }}>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files); }}
        style={{ border: `2px dashed ${over ? NAVY : '#CBD5E1'}`, background: over ? '#EEF2FF' : '#FBFDFF', borderRadius: 14, padding: 18, display: 'grid', gap: 12, justifyItems: 'center', textAlign: 'center' }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn btn-teal" style={{ padding: '12px 18px', fontSize: 15 }} onClick={() => camera.current?.click()}><Camera size={18} /> Take a picture</button>
          <button type="button" className="btn btn-outline" style={{ padding: '12px 18px', fontSize: 15 }} onClick={() => files.current?.click()}><ImagePlus size={18} /> Choose pictures or scans</button>
        </div>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Take a picture of a sheet" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        <input ref={files} type="file" accept="image/*" multiple hidden aria-label="Choose pictures of sheets" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        <div style={{ fontSize: 12.5, color: '#64748B', maxWidth: 640, lineHeight: 1.6 }}>
          Lay the sheet flat in good light and take the picture from above, with <b>all four black corner squares</b> in it.
          From a scanner, save the sheets as JPG and choose them all at once. Or drop pictures here.
        </div>
      </div>

      {items.length > 0 && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
          <b style={{ color: NAVY }}>This time: {plural(items.length, 'picture')}</b>
          <span style={{ color: '#166534' }}>{saved} saved</span>
          <span style={{ flex: 1 }} />
          {saved > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={onClear}>Clear the saved ones</button>}
          <button type="button" className="btn btn-outline btn-sm" onClick={onResults}><ListChecks size={13} /> Results</button>
        </div>
      )}
      <div style={{ display: 'grid', gap: 8 }} aria-label="Scanned sheets">
        {items.map((it) => {
          const st = STATUS[it.status] || STATUS.error;
          const s = name(it.studentId);
          const score = it.score || (it.answers ? scoreAnswers(questions, data.sections, it.answers) : null);
          const flagged = (it.flags || []).map((f, i) => (f ? questions[i].n : null)).filter(Boolean);
          const before = it.studentId && sheets.get(it.studentId);
          return (
            <div key={it.id} data-status={it.status} style={{ display: 'flex', gap: 12, alignItems: 'center', border: '1px solid #E2E8F0', borderRadius: 10, padding: 8, background: st.bg, flexWrap: 'wrap' }}>
              {it.view ? <img src={it.view.url} alt="" style={{ width: 54, height: 72, objectFit: 'cover', borderRadius: 6, border: '1px solid #CBD5E1', flex: 'none' }} /> : <div style={{ width: 54, height: 72, borderRadius: 6, background: '#E2E8F0', flex: 'none' }} />}
              <div style={{ flex: '1 1 260px', minWidth: 0, fontSize: 13 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: st.c, border: `1px solid ${st.c}55`, borderRadius: 99, padding: '1px 8px' }}>{st.l}</span>
                  {s ? <b style={{ color: '#1E293B' }}>{s.name}</b> : it.res ? <b style={{ color: '#B45309' }}>Student not known</b> : null}
                  {s && <span style={{ color: '#64748B' }}>Roll {s.examRollNo || s.rollNo || '—'}{it.how === 'roll' ? ' (from the roll circles)' : ''}</span>}
                  {score && it.res && <span style={{ fontWeight: 800, color: NAVY }}>{score.score} / {score.outOf}</span>}
                </div>
                <div style={{ color: '#64748B', fontSize: 12, marginTop: 2, overflowWrap: 'anywhere' }}>
                  {it.status === 'error' && <span style={{ color: '#B91C1C' }}>{it.error}</span>}
                  {it.status === 'who' && (it.whyNot || 'Choose whose sheet this is.')}
                  {it.status === 'again' && before && `${s?.name || 'This student'}'s sheet was read before (${before.score} / ${before.outOf}). Look, then save to replace it.`}
                  {it.status === 'again' && !before && 'This student\'s sheet is twice in these pictures. Look at it before saving.'}
                  {it.status === 'check' && flagged.length > 0 && `Look at question${flagged.length === 1 ? '' : 's'} ${flagged.join(', ')}: a faint mark or two circles.`}
                  {it.status === 'saved' && score && `${score.correct} right, ${score.wrong} wrong, ${score.blank} blank`}
                  {it.warning && <span style={{ display: 'block', color: '#B45309' }}>{it.warning}</span>}
                  {it.status === 'reading' && it.name}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {it.res && <button type="button" className={['check', 'who', 'again'].includes(it.status) ? 'btn btn-teal btn-sm' : 'btn btn-outline btn-sm'} onClick={() => onOpen(it.id)}>{['check', 'who', 'again'].includes(it.status) ? 'Look and save' : 'See it'}</button>}
                {it.status !== 'reading' && it.status !== 'saving' && <button type="button" className="btn btn-outline btn-sm" aria-label={`Remove ${it.name}`} onClick={() => onDrop(it.id)}><X size={13} /></button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ═══ Looking at one sheet: the picture with the circles marked, and the answers to correct ═══ */
function CheckSheet({ item, questions, layout, students, sheets, sections, onClose, onSave, onDrop, byHand = false }) {
  const [answers, setAnswers] = useState(() => [...(item.answers || questions.map(() => null))]);
  const [studentId, setStudentId] = useState(item.studentId ? String(item.studentId) : '');
  const [saving, setSaving] = useState(false);
  const flags = item.flags || [];
  const score = scoreAnswers(questions, sections, answers);
  const H = item.res?.H;
  const view = item.view;
  const set = (i, v) => setAnswers((a) => a.map((x, j) => (j === i ? (x === v ? null : v) : x)));
  const save = async () => {
    if (!studentId) { toast.error('Choose whose sheet this is.'); return; }
    setSaving(true);
    await onSave(answers, Number(studentId));
    setSaving(false);
  };
  const shown = students.find((s) => String(s.id) === studentId);
  return (
    <Shell title={byHand ? `Answers by hand${shown ? ` — ${shown.name}` : ''}` : `Look at the sheet${shown ? ` — ${shown.name}` : ''}`} onClose={onClose} width={1100} z={1300}>
      <div style={{ display: 'flex', gap: 16, padding: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {view && H && (
          <div style={{ flex: '1 1 380px', minWidth: 0, maxWidth: 520 }}>
            <div style={{ position: 'relative' }}>
              <img src={view.url} alt="The sheet" style={{ width: '100%', display: 'block', borderRadius: 8 }} />
              <svg viewBox={`0 0 ${view.w} ${view.h}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true">
                {layout.questions.map((row, i) => row.bubbles.map((b, o) => {
                  const shift = item.res.shifts?.[i] || { dx: 0, dy: 0 };
                  const [x, y] = onPicture(H, b.x + shift.dx, b.y + shift.dy);
                  const [x2] = onPicture(H, b.x + shift.dx + 2.3, b.y + shift.dy);
                  const r = Math.max(3, Math.abs(x2 - x));
                  const q = questions[i];
                  const chosen = answers[i] === o || (answers[i] === -1 && (item.res.fills?.[i]?.[o] || 0) > 0.3);
                  const right = q.answer === o;
                  let stroke = null;
                  if (flags[i] && (chosen || (item.res.fills?.[i]?.[o] || 0) > 0.15)) stroke = '#F59E0B';
                  else if (chosen) stroke = right ? '#16A34A' : '#DC2626';
                  else if (right && answers[i] !== null) stroke = '#16A34A';
                  if (!stroke) return null;
                  return <circle key={`${i}-${o}`} cx={x} cy={y} r={r * 1.35} fill="none" stroke={stroke} strokeWidth={Math.max(1.5, r * 0.35)} strokeDasharray={!chosen && right ? `${r * 0.6} ${r * 0.4}` : undefined} />;
                }))}
              </svg>
            </div>
            <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 6 }}>Green: right · red: wrong · dashed green: the right answer · orange: look at it.</div>
          </div>
        )}
        <div style={{ flex: '1 1 380px', minWidth: 0, display: 'grid', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 600, color: '#374151' }}>Whose sheet
            <select className="form-select" aria-label="Whose sheet" value={studentId} onChange={(e) => setStudentId(e.target.value)} disabled={byHand && !!item.studentId}>
              <option value="">Choose the student…</option>
              {students.map((s) => {
                const b = sheets.get(s.id);
                return <option key={s.id} value={s.id}>{s.examRollNo || s.rollNo || '—'} · {s.name}{s.sectionName ? ` (${s.sectionName})` : ''}{b && String(s.id) !== String(item.studentId) ? ` — read before: ${b.score}/${b.outOf}` : ''}</option>;
              })}
            </select>
          </label>
          {item.whyNot && <div style={{ fontSize: 12.5, color: '#B45309' }}>{item.whyNot}</div>}
          {studentId && sheets.get(Number(studentId)) && !byHand && <div style={{ fontSize: 12.5, color: '#1E40AF' }}>Saving replaces the sheet read before ({sheets.get(Number(studentId)).score}/{sheets.get(Number(studentId)).outOf}).</div>}
          <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <b style={{ fontSize: 20, color: NAVY }}>{score.score} / {score.outOf}</b>
            <span style={{ fontSize: 12.5, color: '#475569' }}>{score.correct} right · {score.wrong} wrong · {score.blank} blank{score.multiple ? ` · ${score.multiple} with two circles` : ''}</span>
          </div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Click a letter to change the answer read; click it again to make it blank.</div>
          <div aria-label="Answers read" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '4px 12px', maxHeight: '52vh', overflowY: 'auto', padding: 2 }}>
            {questions.map((q, i) => {
              const a = answers[i];
              const ok = q.answer !== null && a === q.answer;
              return (
                <div key={i} data-q={q.n} style={{ display: 'flex', gap: 4, alignItems: 'center', padding: '3px 6px', borderRadius: 7, background: flags[i] ? '#FEF3C7' : 'transparent', border: flags[i] ? '1px solid #F59E0B' : '1px solid transparent' }}>
                  <b style={{ width: 26, fontSize: 12.5, color: NAVY, textAlign: 'right' }}>{q.n}.</b>
                  {q.labels.map((l, o) => (
                    <button key={o} type="button" aria-label={`Question ${q.n} option ${l}`} aria-pressed={a === o}
                      onClick={() => set(i, o)}
                      style={{ width: 25, height: 25, borderRadius: 99, fontSize: 11.5, fontWeight: 800, cursor: 'pointer', border: `1.5px solid ${a === o ? (ok ? '#16A34A' : '#DC2626') : q.answer === o ? '#86EFAC' : '#CBD5E1'}`, background: a === o ? (ok ? '#16A34A' : '#DC2626') : '#fff', color: a === o ? '#fff' : '#334155' }}>
                      {l}
                    </button>
                  ))}
                  {a === -1 && <span style={{ fontSize: 11, color: '#DC2626', fontWeight: 700 }}>2 filled</span>}
                  {q.answer !== null && a !== null && a !== -1 && <span aria-hidden="true" style={{ fontSize: 12, color: ok ? '#16A34A' : '#DC2626' }}>{ok ? '✓' : '✗'}</span>}
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {onDrop && <button type="button" className="btn btn-outline" style={{ color: '#B91C1C' }} onClick={onDrop}><Trash2 size={14} /> Not this picture</button>}
            <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-teal" disabled={saving || !studentId} onClick={save}><Save size={14} /> {saving ? 'Saving…' : 'Save this sheet'}</button>
          </div>
        </div>
      </div>
    </Shell>
  );
}

/* ═══ 3. Results ═════════════════════════════════════════════════════ */
function ResultsStep({ data, questions, sheets, paperId, school, onRefresh, onEdit, onScan }) {
  const qc = useQueryClient();
  const { students, writtenOutOf, outOf, subject, saveMarks, paper } = data;
  const [written, setWritten] = useState({});
  const [busy, setBusy] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const hasWritten = writtenOutOf > 0;
  const totalOf = (s, sheet) => {
    if (!sheet) return null;
    if (!hasWritten) return sheet.score;
    const w = written[s.id] !== undefined ? written[s.id] : sheet.written;
    if (w === null || w === undefined || !/^\d+$/.test(String(w)) || Number(w) > writtenOutOf) return null;
    return sheet.score + Number(w);
  };
  const rows = students.map((s) => ({ s, sheet: sheets.get(s.id) }));
  const done = rows.filter((r) => r.sheet);
  const scores = done.map((r) => r.sheet.score);
  const avg = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 0;

  const saveWritten = async (s, raw) => {
    const v = String(raw ?? '').trim();
    const sheet = sheets.get(s.id);
    if ((sheet?.written ?? '') === (v === '' ? '' : Number(v))) return;
    if (v !== '' && !/^\d+$/.test(v)) { toast.error(`${s.name}: write a whole number.`); return; }
    if (v !== '' && Number(v) > writtenOutOf) { toast.error(`${s.name}: the written part is out of ${writtenOutOf}.`); return; }
    setBusy(s.id);
    try {
      await api.post(`/papers/${paperId}/omr`, { studentId: s.id, written: v === '' ? null : Number(v) });
      onRefresh();
    } catch (e) { toast.error(e.response?.data?.message || 'Could not save.'); } finally { setBusy(null); }
  };
  const remove = async (s) => {
    if (!(await confirmAction({ title: `Remove ${s.name}'s answer sheet?`, confirmLabel: 'Remove', danger: true }))) return;
    try { await api.delete(`/papers/${paperId}/omr/${s.id}`); toast.success('Sheet removed.'); onRefresh(); } catch (e) { toast.error(e.response?.data?.message || 'Could not remove.'); }
  };

  const ready = done.filter((r) => totalOf(r.s, r.sheet) !== null);
  const changes = ready.filter((r) => { const m = data.marks[r.s.id]; return !m || m.isAbsent || m.obtained !== totalOf(r.s, r.sheet); });
  const replacing = changes.filter((r) => data.marks[r.s.id]);
  const sendMarks = async () => {
    setConfirm(false);
    setBusy('marks');
    try {
      const r = await api.post(`/exams/${paper.examId}/marks`, { marks: changes.map((x) => ({ studentId: x.s.id, subjectId: paper.subjectId, obtainedMarks: totalOf(x.s, x.sheet), isAbsent: false })) });
      toast.success(r.data?.message || 'Marks saved.');
      onRefresh();
      qc.invalidateQueries({ queryKey: ['exam-marks'] });
      qc.invalidateQueries({ queryKey: ['exam-progress'] });
    } catch (e) {
      toast.error(e.response?.data?.message || 'The marks could not be saved.', { duration: 7000 });
    } finally { setBusy(null); }
  };

  // How each question went.
  const analysis = questions.map((q, i) => {
    const picked = done.map((r) => r.sheet.answers?.[i]).filter((a) => a !== undefined);
    const right = q.answer === null ? null : picked.filter((a) => a === q.answer).length;
    const wrongs = {};
    picked.forEach((a) => { if (a !== null && a !== -1 && a !== q.answer) wrongs[a] = (wrongs[a] || 0) + 1; });
    const common = Object.entries(wrongs).sort((a, b) => b[1] - a[1])[0];
    return { q, n: picked.length, right, pct: picked.length && right !== null ? Math.round((right / picked.length) * 100) : null, common: common ? { label: q.labels[common[0]], count: common[1] } : null };
  });
  const hardest = analysis.filter((a) => a.pct !== null && a.n >= 3 && a.pct < 70).sort((a, b) => a.pct - b.pct).slice(0, 5);

  const printList = () => {
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const body = rows.map(({ s, sheet }, i) => `<tr><td>${i + 1}</td><td>${esc(s.examRollNo || s.rollNo || '')}</td><td>${esc(s.name)}</td><td>${sheet ? sheet.correct : ''}</td><td>${sheet ? sheet.wrong : ''}</td><td>${sheet ? sheet.blank : ''}</td><td><b>${sheet ? `${sheet.score}/${sheet.outOf}` : 'not checked'}</b></td>${hasWritten ? `<td>${sheet?.written ?? ''}</td><td><b>${totalOf(s, sheet) ?? ''}</b></td>` : ''}</tr>`).join('');
    printHTML(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(paper.title)} — MCQ results</title><style>body{font-family:Arial,sans-serif;font-size:12px;padding:10mm}h1{font-size:17px}h2{font-size:13px;font-weight:600;color:#333;margin:4px 0 10px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #000;padding:4px 6px;text-align:left}th{background:#eee}@page{size:A4;margin:10mm}</style></head><body>
<h1>${esc(school.name || '')}</h1><h2>${esc(paper.title)} — MCQ answer sheets · ${esc([paper.className, paper.sectionName].filter(Boolean).join(' — '))} · checked ${done.length} of ${students.length} · average ${avg}/${outOf}</h2>
<table><thead><tr><th>#</th><th>Roll</th><th>Name</th><th>Right</th><th>Wrong</th><th>Blank</th><th>MCQ marks</th>${hasWritten ? `<th>Written /${writtenOutOf}</th><th>Total /${paper.totalMarks}</th>` : ''}</tr></thead><tbody>${body}</tbody></table></body></html>`, { title: 'MCQ results' });
  };

  return (
    <div style={{ padding: 18, display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {[['Checked', `${done.length} of ${students.length}`], ['Average', done.length ? `${avg} / ${outOf}` : '—'], ['Highest', done.length ? `${Math.max(...scores)} / ${outOf}` : '—'], ['Lowest', done.length ? `${Math.min(...scores)} / ${outOf}` : '—']].map(([l, v]) => (
          <div key={l} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '7px 12px', minWidth: 110 }}>
            <div style={{ fontSize: 11, color: '#64748B', textTransform: 'uppercase', letterSpacing: 0.4 }}>{l}</div>
            <div style={{ fontWeight: 800, color: NAVY, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
          </div>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-outline btn-sm" onClick={onScan}><ScanLine size={13} /> Scan more</button>
        <button type="button" className="btn btn-outline btn-sm" disabled={!done.length} onClick={printList}><Printer size={13} /> Print the list</button>
      </div>

      {/* Sending to marks entry */}
      <div style={{ border: '1px solid #C7D2FE', background: '#F8FAFF', borderRadius: 12, padding: 12, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }} aria-label="Send to marks entry">
        <CheckCircle2 size={18} color={NAVY} />
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          {saveMarks.ok ? (
            <>
              <b style={{ color: NAVY }}>{subject?.name} marks of {paper.examTitle}</b>
              <div style={{ color: '#475569', fontSize: 12.5 }}>
                {hasWritten
                  ? `MCQ marks + the written part's marks (type them below, out of ${writtenOutOf}) = the mark out of ${paper.totalMarks}.`
                  : `The paper is all MCQs: the MCQ marks are the ${subject?.name} mark out of ${paper.totalMarks}.`}
                {' '}{changes.length ? `${plural(changes.length, 'student')} to send${replacing.length ? ` (${replacing.length} replace marks already there)` : ''}.` : ready.length ? 'Marks entry already has these marks.' : ''}
                {hasWritten && done.length > ready.length && ` ${plural(done.length - ready.length, 'student')} without written marks yet.`}
              </div>
            </>
          ) : <span style={{ color: '#92400E' }}>{saveMarks.why}</span>}
        </div>
        {saveMarks.ok && !confirm && <button type="button" className="btn btn-teal" disabled={!changes.length || busy === 'marks'} onClick={() => (replacing.length ? setConfirm(true) : sendMarks())}>{busy === 'marks' ? 'Saving…' : `Send ${changes.length || ''} to marks entry`}</button>}
        {confirm && (
          <div role="alertdialog" aria-label="Replace marks" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ color: '#92400E', fontWeight: 600 }}>{plural(replacing.length, 'student')} already {replacing.length === 1 ? 'has' : 'have'} other marks in marks entry: replace them?</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirm(false)}>No</button>
            <button type="button" className="btn btn-teal btn-sm" onClick={sendMarks}>Yes, send</button>
          </div>
        )}
      </div>

      <div className="table-wrap" style={{ maxHeight: '55vh', overflow: 'auto' }}>
        <table className="data-table" aria-label="MCQ results">
          <thead><tr><th>Roll</th><th>Student</th><th>Right</th><th>Wrong</th><th>Blank</th><th>MCQ /{outOf}</th>{hasWritten && <th>Written /{writtenOutOf}</th>}<th>Total /{paper.totalMarks}</th><th>In marks entry</th><th style={{ textAlign: 'right' }}>Sheet</th></tr></thead>
          <tbody>
            {rows.map(({ s, sheet }) => {
              const total = totalOf(s, sheet);
              const m = data.marks[s.id];
              return (
                <tr key={s.id} style={{ opacity: sheet ? 1 : 0.6 }}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{s.examRollNo || s.rollNo || '—'}</td>
                  <td style={{ fontWeight: 600 }}>{s.name}{s.sectionName && <span style={{ color: '#94A3B8', fontWeight: 400 }}> ({s.sectionName})</span>}{sheet?.stale && <div style={{ fontSize: 11, color: '#B45309' }}>The paper's MCQs changed after this sheet was read: read it again.</div>}</td>
                  {sheet ? (
                    <>
                      <td style={{ color: '#166534', fontWeight: 700 }}>{sheet.correct}</td>
                      <td style={{ color: '#B91C1C' }}>{sheet.wrong}{sheet.multiple ? <span style={{ fontSize: 11 }}> ({sheet.multiple}×2)</span> : ''}</td>
                      <td style={{ color: '#64748B' }}>{sheet.blank}</td>
                      <td style={{ fontWeight: 800, color: NAVY }}>{sheet.score}</td>
                    </>
                  ) : <td colSpan={4} style={{ color: '#94A3B8', fontSize: 12.5 }}>not checked yet</td>}
                  {hasWritten && (
                    <td>
                      {sheet ? (
                        <input className="form-input" inputMode="numeric" aria-label={`${s.name} written marks`} style={{ width: 70, padding: '4px 6px', textAlign: 'center' }}
                          defaultValue={sheet.written ?? ''} key={`${s.id}-${sheet.written}`} disabled={busy === s.id}
                          onChange={(e) => setWritten((w) => ({ ...w, [s.id]: e.target.value.trim() }))}
                          onBlur={(e) => saveWritten(s, e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      ) : '—'}
                    </td>
                  )}
                  <td style={{ fontWeight: 800 }}>{total ?? '—'}</td>
                  <td style={{ fontSize: 12.5, color: m && total !== null && !m.isAbsent && m.obtained === total ? '#166534' : '#475569' }}>{m ? (m.isAbsent ? 'Absent' : m.obtained) : '—'}{m && total !== null && !m.isAbsent && m.obtained === total ? ' ✓' : ''}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn btn-outline btn-sm" aria-label={sheet ? `Answers of ${s.name}` : `Type ${s.name}'s answers by hand`} title={sheet ? 'See or correct the answers' : 'Type the answers by hand'} onClick={() => onEdit(s.id)}>{sheet ? <Pencil size={13} /> : <><Pencil size={13} /> By hand</>}</button>{' '}
                    {sheet && <button type="button" className="btn btn-outline btn-sm" style={{ color: '#B91C1C' }} aria-label={`Remove ${s.name}'s sheet`} onClick={() => remove(s)}><Trash2 size={13} /></button>}
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={10} style={{ padding: 20, color: '#94A3B8' }}>No students in the class of this paper.</td></tr>}
          </tbody>
        </table>
      </div>

      {done.length > 0 && (
        <div aria-label="How each question went" style={{ border: '1px solid #E2E8F0', borderRadius: 12, padding: 12, display: 'grid', gap: 8 }}>
          <b style={{ color: NAVY }}>How each question went</b>
          {hardest.length > 0 && (
            <div style={{ fontSize: 12.5, color: '#92400E' }}>
              Hardest: {hardest.map((h) => `Q${h.q.n} (${h.pct}% right${h.common ? `, ${h.common.count} chose ${h.common.label}` : ''})`).join(' · ')}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '6px 14px' }}>
            {analysis.map((a) => (
              <div key={a.q.n} style={{ fontSize: 12, display: 'grid', gap: 2 }} title={a.common ? `Most chosen wrong option: ${a.common.label} (${a.common.count})` : ''}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Q{a.q.n} <span style={{ color: '#16A34A' }}>({a.q.answer === null ? '?' : a.q.labels[a.q.answer]})</span></b><span style={{ fontVariantNumeric: 'tabular-nums', color: '#475569' }}>{a.pct === null ? 'no key' : `${a.pct}%`}</span></div>
                <div style={{ height: 6, background: '#F1F5F9', borderRadius: 99, overflow: 'hidden' }}><div style={{ width: `${a.pct || 0}%`, height: '100%', background: a.pct === null ? '#CBD5E1' : a.pct >= 60 ? '#16A34A' : a.pct >= 35 ? '#F59E0B' : '#DC2626' }} /></div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

