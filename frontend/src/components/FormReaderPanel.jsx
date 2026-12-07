/**
 * Fill the admission wizard from a filled paper form.
 *
 * The office prints the blank admission form, the parent fills it in by hand
 * and brings or WhatsApps it back. Here the office drops in a photo, a scan
 * or a PDF of it (or pastes a picture, or the details as text); the server
 * reads it (services/formReader.service.js) and the values found are shown
 * for checking before they go into the form. Nothing is saved until the
 * office admits the student as usual.
 *
 * The student's photo pasted on the form is found on this device as soon as
 * the pages are in (utils/photoFind.js; where the AI saw it helps choose),
 * cut out in colour, and goes into the form's photo with the fields. It can
 * be marked by hand when it is not quite right, and used on its own (no AI
 * key needed for the photo).
 *
 *   onApply(fields, unclear, photo)   photo: a JPEG data URL, or null
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../api/client';
import { prepareScan } from '../utils/scan';
import { findPastedPhoto, cutFromPicture } from '../utils/photoFind';
import PhotoCropper from './PhotoCropper';

export const READER_LABELS = {
  name: 'Student name', firstNameUrdu: 'Name (Urdu)', gender: 'Gender', dob: 'Date of birth',
  admissionDate: 'Admission date', className: 'Class', sectionName: 'Section',
  religion: 'Religion', nationality: 'Nationality', caste: 'Caste', bFormNo: 'B-Form No.', familyNo: 'Family No.',
  address: 'Permanent address', city: 'City', province: 'Province', postalAddress: 'Postal address',
  fatherName: "Father's name", fatherNameUrdu: "Father's name (Urdu)", fatherCnic: "Father's CNIC",
  fatherOccupation: "Father's occupation", fatherQualification: "Father's qualification",
  emergencyPhone: 'Parent mobile', motherName: "Mother's name", motherCnic: "Mother's CNIC",
  motherOccupation: "Mother's occupation", motherQualification: "Mother's qualification", motherPhone: "Mother's mobile",
  email: 'Email', prevSchoolName: 'Previous school', prevAdmissionNo: 'Admission No. there',
  prevSchoolAddress: "Previous school's address", prevSchoolPhone: "Previous school's phone",
  prevSchoolFocalPerson: 'Contact person there', prevGrade: 'Previous grade', prevTestGrade: 'Test grade',
  admissionTestMarks: 'Admission test marks', bloodGroup: 'Blood group', foodDietaryReq: 'Food / diet',
  allergies: 'Allergies', childCondition: 'Condition of the child',
};
const ORDER = Object.keys(READER_LABELS);
const MAX_PAGES = 6;

export default function FormReaderPanel({ onApply, startOpen = false }) {
  const [open, setOpen] = useState(startOpen);
  const [pages, setPages] = useState([]);
  const [pasted, setPasted] = useState('');
  const [showText, setShowText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(null);     // { fields, unclear, notes }
  const [picked, setPicked] = useState({});
  const [drag, setDrag] = useState(false);
  // The photo on the form: { page, rect, paper, dataUrl, use, byHand }.
  const [photo, setPhoto] = useState(null);
  const [photoLook, setPhotoLook] = useState(''); // '' | 'looking' | 'none'
  const [marking, setMarking] = useState(false);
  const lookRun = useRef(0);
  const fileRef = useRef(null);
  const camRef = useRef(null);
  const boxRef = useRef(null);

  const { data: status } = useQuery({
    queryKey: ['read-form-status'],
    queryFn: () => api.get('/admissions/read-form/status').then((r) => r.data.data).catch(() => ({ enabled: false })),
    staleTime: 5 * 60_000,
    enabled: open,
  });
  const enabled = status?.enabled !== false;

  /* The photo on the pages (photos of pages, not PDFs): the likeliest block
     of all the pages; with hint (where the AI saw it) only on that page. */
  const lookForPhoto = async (list, hint = null) => {
    const run = ++lookRun.current;
    const pics = list.map((p, i) => ({ p, i })).filter((x) => x.p.kind === 'image' && (!hint || x.i === hint.page - 1));
    if (!pics.length) { if (!hint) { setPhoto(null); setPhotoLook(''); } return; }
    setPhotoLook('looking');
    let best = null;
    for (const { p, i } of pics) {
      const r = await findPastedPhoto(p.dataUrl, { hint: hint && { x: hint.x, y: hint.y, w: hint.w, h: hint.h } }).catch(() => null);
      if (r && (!best || r.score > best.score)) best = { ...r, page: i };
    }
    if (run !== lookRun.current) return; // pages changed meanwhile
    if (best) {
      setPhoto({ page: best.page, rect: best.rect, paper: best.paper, dataUrl: best.photo, use: true });
      setPhotoLook('');
    } else if (!hint) { setPhoto(null); setPhotoLook('none'); } else setPhotoLook((v) => (v === 'looking' ? (photo ? '' : 'none') : v));
  };

  const addFiles = async (files) => {
    const list = [...files].slice(0, MAX_PAGES - pages.length);
    if (files.length > list.length) toast.error(`Up to ${MAX_PAGES} pages at a time.`);
    const added = [];
    for (const f of list) {
      try {
        added.push(await prepareScan(f));
      } catch (e) { toast.error(e.message); }
    }
    if (!added.length) return;
    const next = [...pages, ...added];
    setPages(next);
    setFound(null);
    if (!photo?.byHand) lookForPhoto(next);
  };

  const removePage = (i) => {
    const next = pages.filter((_, j) => j !== i);
    setPages(next);
    setFound(null);
    if (!photo || photo.page === i) { setPhoto(null); lookForPhoto(next); } else if (photo.page > i) setPhoto({ ...photo, page: photo.page - 1 });
  };

  const markedByHand = async (rect) => {
    setMarking(false);
    const page = photo ? photo.page : pages.findIndex((p) => p.kind === 'image');
    try {
      const dataUrl = await cutFromPicture(pages[page].dataUrl, rect, photo?.paper || null);
      lookRun.current += 1; // a search still running must not replace it
      setPhoto({ page, rect, paper: photo?.paper || null, dataUrl, use: true, byHand: true });
      setPhotoLook('');
    } catch (e) { toast.error(e.message); }
  };

  // Ctrl+V of a picture (a WhatsApp photo, a screenshot) while the panel is open.
  useEffect(() => {
    if (!open) return undefined;
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
      if (files.length) { e.preventDefault(); addFiles(files); return; }
      // Text pasted outside a box: the details typed in a message.
      const t = e.clipboardData?.getData('text');
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (t && t.trim().length > 20 && !inField) { e.preventDefault(); setPasted(t); setShowText(true); setFound(null); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, pages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = async () => {
    setBusy(true);
    setFound(null);
    try {
      const r = await api.post('/admissions/read-form', { files: pages.map((p) => p.dataUrl), text: showText ? pasted : '' }, { timeout: 120000 });
      const d = r.data.data;
      const keys = ORDER.filter((k) => d.fields[k]);
      if (!keys.length) {
        toast.error('Nothing could be read from that. Try a sharper, straighter photo in good light.');
        return;
      }
      setFound({ fields: { ...d.fields }, unclear: d.unclear || [], notes: d.notes || '' });
      setPicked(Object.fromEntries(keys.map((k) => [k, true])));
      // Where the AI saw the photo: look again there, unless it was marked by hand
      // or the photo found is already where the AI saw it.
      const hint = d.photoBox;
      if (hint && !photo?.byHand && pages[hint.page - 1]?.kind === 'image') {
        const p = photo && photo.page === hint.page - 1 ? photo : null;
        const img = p ? await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = pages[p.page].dataUrl; }) : null;
        const same = p && img && (() => {
          const a = { x: p.rect.x / img.naturalWidth, y: p.rect.y / img.naturalHeight, w: p.rect.w / img.naturalWidth, h: p.rect.h / img.naturalHeight };
          const ix = Math.max(0, Math.min(a.x + a.w, hint.x + hint.w) - Math.max(a.x, hint.x));
          const iy = Math.max(0, Math.min(a.y + a.h, hint.y + hint.h) - Math.max(a.y, hint.y));
          return ix * iy > 0.3 * Math.min(a.w * a.h, hint.w * hint.h);
        })();
        if (!same) lookForPhoto(pages, hint);
      }
      setTimeout(() => boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    } catch (e) {
      toast.error(e.response?.data?.message || 'The form could not be read. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    const fields = {};
    Object.keys(picked).forEach((k) => { if (picked[k] && found.fields[k]) fields[k] = found.fields[k]; });
    onApply(fields, found.unclear.filter((k) => fields[k] !== undefined || !found.fields[k]), photo?.use ? photo.dataUrl : null);
    setOpen(false);
  };
  const applyPhotoOnly = () => { onApply({}, [], photo.dataUrl); setOpen(false); };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full mb-5 flex items-center gap-3 text-left bg-gradient-to-r from-indigo-50 to-teal-50 border border-indigo-200 hover:border-indigo-300 rounded-2xl px-4 py-3 transition">
        <span className="text-2xl">📄</span>
        <span className="flex-1">
          <span className="block font-bold text-slate-800 text-sm">Got a filled paper form back? Fill this form from it</span>
          <span className="block text-xs text-slate-500">Upload or paste a photo, scan or PDF of the form the parent filled in. It is read for you to check, and the student's photo pasted on it is cut out.</span>
        </span>
        <span className="text-xs font-semibold text-indigo-700">Open →</span>
      </button>
    );
  }

  const count = Object.values(picked).filter(Boolean).length;

  return (
    <div ref={boxRef} className="mb-5 bg-white border border-indigo-200 rounded-2xl p-4 shadow-sm" aria-label="Fill from a paper form">
      <div className="flex items-start gap-3 mb-3">
        <span className="text-2xl">📄</span>
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-slate-800 text-sm">Fill from a filled paper form</h3>
          <p className="text-xs text-slate-500">Photos of every page (straight, in good light), a scan or a PDF. You check everything before admitting.</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="text-slate-400 hover:text-slate-600 text-sm" aria-label="Close paper form reader">✕</button>
      </div>

      {!enabled && (
        <div role="note" className="mb-3 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2">
          Reading paper forms needs an AI key: the administrator can add a free one (Gemini, Groq or OpenRouter) in <a href="/settings/ai" className="font-semibold underline">Settings → AI keys</a>. Until then, type the details in below; the photo pasted on the form can still be taken from a photo of it.
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
        className={`rounded-xl border-2 border-dashed p-4 text-center transition ${drag ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-slate-50'}`}>
        <div className="text-sm text-slate-600 mb-2">Drop the pages here, or <strong>Ctrl+V</strong> to paste a picture</div>
        <div className="flex flex-wrap gap-2 justify-center">
          <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">Choose photo / scan / PDF</button>
          <button type="button" onClick={() => camRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold">📷 Take a photo</button>
          <button type="button" onClick={() => setShowText((v) => !v)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold">{showText ? 'Hide text box' : 'Paste details as text'}</button>
        </div>
        <input ref={fileRef} type="file" multiple accept="image/*,application/pdf" className="hidden" aria-label="Choose pages of the filled form"
          onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Take a photo of the filled form"
          onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
      </div>

      {pages.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {pages.map((p, i) => (
            <div key={i} className="relative w-20 h-24 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
              {p.kind === 'pdf' ? <span className="text-xs text-slate-500 text-center px-1">📑<br />{p.name.slice(0, 14)}</span>
                : <img src={p.dataUrl} alt={`Page ${i + 1}`} className="w-full h-full object-cover" />}
              <span className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-[10px] text-center">Page {i + 1}</span>
              <button type="button" aria-label={`Remove page ${i + 1}`} onClick={() => removePage(i)}
                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-red-500 text-white text-[10px] leading-5">✕</button>
            </div>
          ))}
        </div>
      )}

      {(photo || photoLook) && (
        <div aria-label="Photo on the form" className="mt-3 flex items-center gap-3 flex-wrap rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
          {photo && <img src={photo.dataUrl} alt="Photo cut from the form" className={`w-14 h-[72px] object-cover rounded-md border border-slate-300 ${photo.use ? '' : 'opacity-40'}`} />}
          <div className="flex-1 min-w-[180px] text-sm">
            {photoLook === 'looking' && <span className="text-xs text-slate-500">Looking for the student's photo on the form…</span>}
            {photoLook === 'none' && !photo && <span className="text-xs text-slate-600">No photo found on the form. If one is pasted on it, mark it.</span>}
            {photo && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={photo.use} onChange={(e) => setPhoto({ ...photo, use: e.target.checked })} />
                <span><b>The student's photo</b>, from page {photo.page + 1} of the form<span className="block text-xs text-slate-500">Goes into the form's photo. Not right? Adjust it.</span></span>
              </label>
            )}
          </div>
          {photoLook !== 'looking' && pages.some((p) => p.kind === 'image') && (
            <button type="button" onClick={() => setMarking(true)} className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold">{photo ? 'Adjust the photo' : 'Mark the photo'}</button>
          )}
          {photo?.use && !found && (
            <button type="button" onClick={applyPhotoOnly} className="px-2.5 py-1 rounded-lg bg-[#1B2F6E] hover:bg-[#16255a] text-white text-xs font-semibold">Put only the photo in the form</button>
          )}
        </div>
      )}
      {marking && (
        <PhotoCropper src={pages[photo ? photo.page : pages.findIndex((p) => p.kind === 'image')]?.dataUrl} rect={photo?.rect || null}
          onCancel={() => setMarking(false)} onDone={markedByHand} />
      )}

      {showText && (
        <textarea value={pasted} onChange={(e) => { setPasted(e.target.value); setFound(null); }} rows={5} aria-label="Admission details as text"
          placeholder={"Paste the details the parent sent, e.g.\nName: Ayesha Khan\nFather: Tariq Mehmood\nDOB: 04/05/2017 ..."}
          className="mt-3 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30" />
      )}

      <div className="flex items-center gap-3 mt-3">
        <button type="button" onClick={read} disabled={busy || !enabled || (!pages.length && !(showText && pasted.trim()))}
          className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-semibold">
          {busy ? 'Reading the form…' : 'Read the form'}
        </button>
        {busy && <span className="text-xs text-slate-500">This takes 10 to 40 seconds.</span>}
      </div>

      {found && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <h4 className="font-bold text-slate-800 text-sm">Read from the form</h4>
            <span className="text-xs text-slate-500">Correct anything here, untick what you do not want, then fill the form.</span>
          </div>
          {found.notes && <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mb-2 text-slate-600">Note: {found.notes}</div>}
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {ORDER.filter((k) => found.fields[k] !== undefined).map((k) => {
              const doubt = found.unclear.includes(k);
              return (
                <label key={k} className={`flex items-center gap-2 text-sm rounded-lg px-2 py-1 ${doubt ? 'bg-amber-50 border border-amber-200' : ''}`}>
                  <input type="checkbox" checked={!!picked[k]} onChange={(e) => setPicked((p) => ({ ...p, [k]: e.target.checked }))} aria-label={`Use ${READER_LABELS[k]}`} />
                  <span className="w-36 shrink-0 text-xs font-semibold text-slate-500">{READER_LABELS[k]}{doubt && <span className="text-amber-700"> · check</span>}</span>
                  <input value={found.fields[k]} onChange={(e) => setFound((f) => ({ ...f, fields: { ...f.fields, [k]: e.target.value } }))}
                    aria-label={READER_LABELS[k]} dir={/Urdu$/.test(k) ? 'rtl' : undefined}
                    className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-200 text-sm" />
                </label>
              );
            })}
          </div>
          {found.unclear.filter((k) => !found.fields[k]).length > 0 && (
            <p className="text-xs text-amber-800 mt-2">Could not be read, fill in by hand: {found.unclear.filter((k) => !found.fields[k]).map((k) => READER_LABELS[k] || k).join(', ').replace(/\.$/, '')}.</p>
          )}
          <button type="button" onClick={apply} disabled={!count && !photo?.use}
            className="mt-3 px-4 py-2 rounded-xl bg-[#1B2F6E] hover:bg-[#16255a] disabled:opacity-50 text-white text-sm font-semibold">
            Fill the admission form with {count} field{count === 1 ? '' : 's'}{photo?.use ? ' and the photo' : ''}
          </button>
        </div>
      )}
    </div>
  );
}
