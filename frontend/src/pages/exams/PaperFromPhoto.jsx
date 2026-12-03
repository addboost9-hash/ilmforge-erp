/**
 * A paper the teacher wrote, from photos of it, read in one of two ways:
 *   AI       the school's AI keys (handwriting too; /papers/read)
 *   OCR      the text read on this device (utils/ocr.js: free, no key; for
 *            typed or printed papers), shown to correct, then made into
 *            parts and questions (paperTools.js paperFromText)
 *
 * The teacher writes the paper on paper (by hand or typed elsewhere); here
 * its pages are photographed, chosen as scans or a PDF, or pasted; the
 * server reads them (/papers/read) into parts and questions. They are shown
 * arranged in the board pattern (objective first, then short and long; or
 * as the teacher had them), with the questions hard to read marked, and
 * then go into the paper:
 *   mode "paper"  the whole paper (step 2 of the paper editor)
 *   mode "part"   the questions only, into one part (fills its empty ones)
 * Nothing is saved until the paper is saved.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useAuthStore from '../../store/auth.store';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { prepareScan } from '../../utils/scan';
import { boardOrder, sectionMarks, typeLabel, paperFromText } from './paperTools';
import { readPages, progressWords } from '../../utils/ocr';
import { Camera, ImagePlus, X, FileScan, AlertTriangle, Sparkles, ScanText } from 'lucide-react';

const NAVY = '#1B2F6E';
const MAX_PAGES = 6;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function PaperFromPhoto({ mode = 'paper', subject, className, subjectTotal, onUse, onClose }) {
  const [pages, setPages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(null);
  const [board, setBoard] = useState(true);
  const [drag, setDrag] = useState(false);
  const camRef = useRef(null);
  const fileRef = useRef(null);
  const { data: status } = useQuery({
    queryKey: ['paper-read-status'],
    queryFn: () => api.get('/papers/read/status').then((r) => r.data.data).catch(() => ({ enabled: false })),
    staleTime: 5 * 60_000,
  });
  const enabled = status?.enabled !== false;
  const isAdmin = ['admin', 'super_admin'].includes(useAuthStore((s) => s.user?.role));
  // AI when the school has it; OCR (free, typed papers) otherwise.
  const [how, setHow] = useState(null);
  const method = how || (status && !status.enabled ? 'ocr' : 'ai');
  const [lang, setLang] = useState('eng');
  const [ocrText, setOcrText] = useState(null);
  const [progress, setProgress] = useState('');
  const hasPdf = pages.some((p) => p.kind === 'pdf');

  const addFiles = async (files) => {
    const list = [...(files || [])].slice(0, MAX_PAGES - pages.length);
    if ((files?.length || 0) > list.length) toast.error(`Up to ${MAX_PAGES} pages at a time.`);
    for (const f of list) {
      try { const p = await prepareScan(f); setPages((x) => [...x, p]); } catch (e) { toast.error(e.message); }
    }
    setFound(null);
  };
  // Ctrl+V of a picture (a WhatsApp photo, a screenshot).
  useEffect(() => {
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
      if (files.length) { e.preventDefault(); addFiles(files); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [pages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /* The text read by OCR, made into the paper. */
  const fromText = (t, quiet = false) => {
    const r = paperFromText(t);
    if (!r.sections.length) {
      if (!quiet) toast.error('No numbered questions were found in the text. Questions need numbers (1. 2. or (i) (ii)); correct the text and try again.', { duration: 7000 });
      setFound(null);
      return;
    }
    setFound({
      sections: r.sections, durationMin: r.durationMin, instructions: '', unclear: [],
      notes: r.skipped ? `${plural(r.skipped, 'line')} before the first question (the school's heading, name boxes) left out.` : '',
      ocr: true,
    });
  };
  const readOcr = async () => {
    setBusy(true);
    setFound(null);
    setProgress('Getting the text reader ready…');
    try {
      const texts = await readPages(pages.filter((p) => p.kind !== 'pdf'), { lang, onProgress: (m) => setProgress(progressWords(m)) });
      const t = texts.join('\n\n');
      setOcrText(t);
      if (!t.trim()) toast.error('No text was found on these pages. Take the photo closer, straight and in good light.', { duration: 7000 });
      else fromText(t);
    } catch (e) {
      toast.error(e.message || 'The text could not be read.', { duration: 7000 });
    } finally { setBusy(false); setProgress(''); }
  };

  const read = async () => {
    if (method === 'ocr') { readOcr(); return; }
    setBusy(true);
    setFound(null);
    try {
      const r = await api.post('/papers/read', { files: pages.map((p) => p.dataUrl), subject, className }, { timeout: 200000 });
      setFound(r.data.data);
    } catch (e) {
      toast.error(e.response?.data?.message || 'The paper could not be read. Try again.', { duration: 7000 });
    } finally { setBusy(false); }
  };

  const sections = found ? (board ? boardOrder(found.sections) : found.sections) : [];
  const total = sections.reduce((a, s) => a + sectionMarks(s), 0);
  const questions = sections.reduce((a, s) => a + s.questions.length, 0);
  const guessed = sections.reduce((a, s) => a + s.questions.filter((q) => q.marksGuessed).length, 0);
  const unclear = sections.reduce((a, s) => a + s.questions.filter((q) => q.unclear).length, 0);
  const keyed = sections.reduce((a, s) => a + s.questions.filter((q) => (q.type === 'mcq' && q.answer !== null) || (q.type === 'truefalse' && typeof q.answer === 'boolean')).length, 0);
  let n = 0;

  const use = () => {
    if (mode === 'part') onUse({ questions: sections.flatMap((s) => s.questions) });
    else onUse({ sections, instructions: found.instructions, durationMin: found.durationMin });
  };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', zIndex: 1300, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '20px 10px', overflowY: 'auto' }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div role="dialog" aria-modal="true" aria-label="Paper from photos" style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 900, boxShadow: '0 20px 60px rgba(0,0,0,.25)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid #E5E7EB' }}>
          <FileScan size={18} color={NAVY} />
          <div style={{ fontWeight: 800, color: NAVY, fontSize: 15, flex: 1 }}>{mode === 'part' ? 'Questions from photos of a written paper' : 'The paper from photos of the written paper'}</div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18} /></button>
        </div>

        <div style={{ padding: 18, display: 'grid', gap: 12 }}>
          <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>
            The paper the teacher wrote by hand (or typed elsewhere): a photo of every page, straight and in good light, or a scan or PDF.
            It is read into parts and questions{mode === 'paper' ? ', arranged in the board pattern,' : ''} for you to check. If the teacher ticked the right options, the answer key is filled in too.
          </div>
          {!enabled && method === 'ai' && (
            <div role="note" style={{ fontSize: 12.5, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '8px 12px' }}>
              Reading with AI needs an AI key: {isAdmin ? <><Link to="/settings/ai" style={{ fontWeight: 700, color: '#92400E' }}>add a free one in Settings → AI keys</Link> (Gemini, Groq or OpenRouter: two minutes).</> : <>ask the school's administrator to add a free one in Settings → AI keys.</>} A typed paper can be read without one: choose <b>Read the text (OCR)</b>.
            </div>
          )}

          <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
            style={{ border: `2px dashed ${drag ? NAVY : '#CBD5E1'}`, background: drag ? '#EEF2FF' : '#F8FAFC', borderRadius: 12, padding: 14, display: 'grid', gap: 10, justifyItems: 'center', textAlign: 'center' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="btn btn-teal" onClick={() => camRef.current?.click()} disabled={pages.length >= MAX_PAGES}><Camera size={15} /> Take a photo</button>
              <button type="button" className="btn btn-outline" onClick={() => fileRef.current?.click()} disabled={pages.length >= MAX_PAGES}><ImagePlus size={15} /> Choose photos / scan / PDF</button>
            </div>
            <div style={{ fontSize: 12, color: '#64748B' }}>Up to {MAX_PAGES} pages, in order. Or drop them here, or Ctrl+V a picture.</div>
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden aria-label="Take a photo of a page" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden aria-label="Choose pages of the written paper" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </div>

          {pages.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} aria-label="Pages">
              {pages.map((p, i) => (
                <div key={i} style={{ position: 'relative', width: 76, height: 98, borderRadius: 8, overflow: 'hidden', border: '1px solid #CBD5E1', background: '#F1F5F9', display: 'grid', placeItems: 'center' }}>
                  {p.kind === 'pdf' ? <span style={{ fontSize: 11, color: '#475569', textAlign: 'center', padding: 4 }}>PDF<br />{p.name.slice(0, 14)}</span> : <img src={p.dataUrl} alt={`Page ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                  <span style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 10.5, textAlign: 'center' }}>Page {i + 1}</span>
                  <button type="button" aria-label={`Remove page ${i + 1}`} onClick={() => { setPages((x) => x.filter((_, j) => j !== i)); setFound(null); }}
                    style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 99, border: 0, background: '#DC2626', color: '#fff', fontSize: 11, cursor: 'pointer' }}>✕</button>
                </div>
              ))}
            </div>
          )}

          <div role="radiogroup" aria-label="How to read" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8 }}>
            {[
              ['ai', <Sparkles key="i" size={16} />, 'Read with AI', enabled ? 'Handwriting and typed papers; ticked answers too. Uses the school\'s AI key.' : 'Needs an AI key (Settings → AI keys).'],
              ['ocr', <ScanText key="i" size={16} />, 'Read the text (OCR) — free', 'Typed or printed papers (Word, InPage). On this phone or computer, no key. Not handwriting.'],
            ].map(([v, icon, l, hint]) => (
              <button key={v} type="button" role="radio" aria-checked={method === v} onClick={() => { setHow(v); setFound(null); }}
                style={{ textAlign: 'left', borderRadius: 10, padding: '9px 11px', cursor: 'pointer', border: `1.5px solid ${method === v ? NAVY : '#E2E8F0'}`, background: method === v ? '#EEF2FF' : '#fff', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <span style={{ color: NAVY, marginTop: 1 }}>{icon}</span>
                <span><b style={{ fontSize: 13, color: '#1E293B' }}>{l}</b><span style={{ display: 'block', fontSize: 11.5, color: '#64748B' }}>{hint}</span></span>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {method === 'ocr' && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>Language
                <select className="form-select" aria-label="Language of the paper" style={{ width: 'auto' }} value={lang} onChange={(e) => setLang(e.target.value)}>
                  <option value="eng">English</option>
                  <option value="urd">Urdu</option>
                  <option value="eng+urd">English and Urdu</option>
                </select>
              </label>
            )}
            <button type="button" className="btn btn-teal" onClick={read} disabled={busy || !pages.length || (method === 'ai' && !enabled) || (method === 'ocr' && hasPdf && pages.every((p) => p.kind === 'pdf'))}>
              {method === 'ocr' ? <ScanText size={14} /> : <Sparkles size={14} />} {busy ? 'Reading the paper…' : found ? 'Read again' : `Read the paper${pages.length > 1 ? ` (${pages.length} pages)` : ''}`}
            </button>
            {busy && <span style={{ fontSize: 12.5, color: '#64748B' }} aria-live="polite">{method === 'ocr' ? progress : 'This takes 20 seconds to two minutes, longer for many pages.'}</span>}
            {method === 'ocr' && hasPdf && <span style={{ fontSize: 12, color: '#B45309' }}>The text reader reads photos, not PDFs: {pages.every((p) => p.kind === 'pdf') ? 'add photos of the pages, or read with AI' : 'the PDF is left out'}.</span>}
          </div>

          {method === 'ocr' && ocrText !== null && (
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor="ocr-text" style={{ fontSize: 12.5, fontWeight: 700, color: '#374151' }}>The text read — correct anything misread, then make the paper again</label>
              <textarea id="ocr-text" className="form-input" dir="auto" rows={8} value={ocrText} onChange={(e) => setOcrText(e.target.value)} style={{ fontFamily: 'inherit', fontSize: 13 }} />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => fromText(ocrText)} disabled={!ocrText.trim()}>Make the paper from this text</button>
                <span style={{ fontSize: 11.5, color: '#64748B' }}>Questions need numbers (1. 2. or (i) (ii)); options (a) (b) or (الف) (ب); parts start "Q.1", "Section A" or "سوال نمبر 1"; put * after a right option.</span>
              </div>
            </div>
          )}

          {found && (
            <div style={{ borderTop: '1px solid #EEF2F7', paddingTop: 12, display: 'grid', gap: 10 }} aria-label="Read from the photos">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ color: NAVY }}>Read: {plural(sections.length, 'part')}, {plural(questions, 'question')}, {total} marks</b>
                {subjectTotal ? <span style={{ fontSize: 12.5, fontWeight: 600, color: total === subjectTotal ? '#166534' : '#B45309' }}>{total === subjectTotal ? `= ${subject}'s ${subjectTotal} ✓` : `${subject} is out of ${subjectTotal}: change marks in the next step`}</span> : null}
                <span style={{ flex: 1 }} />
                {mode === 'paper' && (
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                    <input type="checkbox" checked={board} onChange={(e) => setBoard(e.target.checked)} /> Arrange in the board pattern (MCQs first, then short, then long)
                  </label>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
                {unclear > 0 && <span style={{ color: '#92400E', background: '#FEF3C7', borderRadius: 99, padding: '2px 9px', display: 'inline-flex', gap: 4, alignItems: 'center' }}><AlertTriangle size={13} /> {plural(unclear, 'question')} hard to read: marked, check them</span>}
                {guessed > 0 && <span style={{ color: '#475569', background: '#F1F5F9', borderRadius: 99, padding: '2px 9px' }}>No marks written for {plural(guessed, 'question')}: the usual marks were used</span>}
                {keyed > 0 && <span style={{ color: '#166534', background: '#DCFCE7', borderRadius: 99, padding: '2px 9px' }}>Answer key read for {keyed}</span>}
                {found.durationMin && <span style={{ color: '#475569', background: '#F1F5F9', borderRadius: 99, padding: '2px 9px' }}>Time: {found.durationMin} minutes</span>}
              </div>
              {found.notes && <div style={{ fontSize: 12.5, color: '#475569', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '6px 10px' }}>Note: {found.notes}</div>}
              <div style={{ maxHeight: '46vh', overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 10 }}>
                {sections.map((s, si) => (
                  <div key={si}>
                    <div style={{ padding: '7px 10px', background: '#F1F5F9', fontSize: 13, fontWeight: 800, color: NAVY, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <span dir="auto" style={{ flex: 1 }}>{s.title}</span>
                      {s.attempt && <span style={{ fontWeight: 600, color: '#475569' }}>attempt any {s.attempt} of {s.questions.length}</span>}
                      <span>{plural(sectionMarks(s), 'mark')}</span>
                    </div>
                    {s.note && <div dir="auto" style={{ padding: '3px 10px', fontSize: 12, fontStyle: 'italic', color: '#64748B' }}>{s.note}</div>}
                    {s.questions.map((q, qi) => {
                      n += 1;
                      return (
                        <div key={qi} data-unclear={q.unclear ? 'yes' : undefined} style={{ display: 'flex', gap: 8, padding: '6px 10px', borderTop: '1px solid #F1F5F9', fontSize: 13, background: q.unclear ? '#FFFBEB' : '#fff' }}>
                          <b style={{ width: 24, color: NAVY }}>{n}.</b>
                          <span dir="auto" style={{ flex: 1, minWidth: 0, whiteSpace: 'pre-wrap' }}>
                            {q.text}
                            {q.options && <span style={{ display: 'block', color: '#475569', fontSize: 12 }}>{q.options.map((o, k) => `(${'abcdef'[k]}) ${o}${q.answer === k ? ' ✓' : ''}`).join('   ')}</span>}
                            {q.type === 'truefalse' && typeof q.answer === 'boolean' && <span style={{ display: 'block', color: '#166534', fontSize: 12 }}>Answer: {q.answer ? 'True' : 'False'}</span>}
                            {q.unclear && <span style={{ display: 'block', color: '#B45309', fontSize: 11.5 }}>Hard to read in the photo: check it.</span>}
                          </span>
                          <span style={{ color: '#64748B', fontSize: 11.5, whiteSpace: 'nowrap' }}>{typeLabel(q.type)} · {q.marks}{q.marksGuessed ? '*' : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
                <button type="button" className="btn btn-teal" onClick={use} disabled={!questions}>
                  {mode === 'part' ? `Add these ${plural(questions, 'question')}` : 'Use this paper'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
