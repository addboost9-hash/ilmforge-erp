import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../api/client';
import toast from 'react-hot-toast';
import { confirmAction } from '../../components/ui/dialogs';

const NAVY = '#1B2F6E';
const LIGHT_BG = '#f0f4ff';
const cardStyle = { background: '#fff', borderRadius: 10, padding: 24, boxShadow: '0 2px 8px rgba(27,47,110,0.08)', marginBottom: 20 };
const btnStyle = (color = NAVY) => ({ background: color, color: '#fff', border: 'none', borderRadius: 6, padding: '8px 18px', cursor: 'pointer', fontWeight: 600, fontSize: 13 });
const inputStyle = { width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13, boxSizing: 'border-box' };
const labelStyle = { fontWeight: 600, fontSize: 12, color: '#374151', marginBottom: 4, display: 'block' };

const QUESTION_TYPES = [
  'Match Columns', 'True/False', 'MCQ', 'Fill in Blanks', 'Comprehension',
  'Word Sentences', 'Word Opposite', 'Singular/Plural', 'Word Synonyms',
  'Q&A', 'Stories', 'Essays', 'Letters', 'Applications',
];

function printSchoolMentorPaperQP(paper, schoolName, logoUrl, className, sectionName) {
  const school = schoolName || localStorage.getItem('registeredSchoolName') || 'School';
  const logo = logoUrl || localStorage.getItem('schoolLogoPreview') || '';
  const subject = paper.subject || paper.subjectName || 'Subject';
  const cls = className || paper.className || 'Class';
  const sec = sectionName || paper.sectionName || 'A';
  const time = paper.objectiveTime || paper.totalTime || paper.duration || 60;
  const totalMarks = paper.totalMarks || paper.objectiveMarks || 100;
  const title = paper.title || paper.name || 'Question Paper';

  const logoHtml = logo
    ? `<img src="${logo}" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid #ccc"/>`
    : `<div style="width:56px;height:56px;border-radius:50%;border:2px solid #999;display:flex;align-items:center;justify-content:center;font-size:9px;text-align:center;color:#666;font-family:sans-serif">SCHOOL<br>LOGO</div>`;

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>${title}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Arial,sans-serif;font-size:12px;padding:24px;color:#000}
  .header{display:flex;align-items:flex-start;gap:14px;margin-bottom:14px}
  .school-name{font-size:15px;font-weight:bold;color:#000}
  .paper-sub{font-size:11.5px;color:#333;margin-top:3px}
  hr{border:none;border-top:1.5px solid #000;margin:12px 0}
  table{width:100%;border-collapse:collapse}
  td,th{border:1px solid #000;padding:7px 9px;font-size:11.5px}
  .student-name-row td{height:28px;vertical-align:bottom}
  .section-title{font-size:13px;font-weight:bold;border-left:4px solid #222;padding-left:8px;margin:18px 0 10px}
  .footer-row td{text-align:center;padding:14px 9px}
  .page-num{text-align:center;font-size:10px;color:#888;margin-top:16px}
  @media print{body{padding:12px}@page{margin:.8cm}}
</style>
</head>
<body>
<div class="header">
  <div>${logoHtml}</div>
  <div>
    <div class="school-name">${school}</div>
    <div class="paper-sub">${title} &bull; ${subject} (${sec}) &bull; ${cls}</div>
  </div>
</div>
<hr/>
<table style="margin-bottom:10px">
  <thead><tr>
    <th style="width:40%">Student Name</th>
    <th style="width:20%">Roll No.</th>
    <th style="width:20%">Section</th>
    <th style="width:20%">Date</th>
  </tr></thead>
  <tbody><tr class="student-name-row">
    <td></td><td></td><td></td><td></td>
  </tr></tbody>
</table>
<table style="margin-bottom:16px">
  <tr>
    <td><strong>Subject:</strong> ${subject} (${sec})</td>
    <td><strong>Class:</strong> ${cls}</td>
    <td><strong>Time:</strong> ${time} Minutes</td>
    <td><strong>Total Marks:</strong> ${totalMarks}</td>
    <td><strong>Obtained:</strong>___________ / ${totalMarks}</td>
  </tr>
</table>
<div class="section-title">SECTION A &ndash; OBJECTIVE QUESTIONS</div>
<div style="min-height:64px;border:1px dashed #ccc;padding:8px;color:#bbb;font-size:11px">Objective questions appear here</div>
<div class="section-title">SECTION A &ndash; SUBJECTIVE QUESTIONS</div>
<div style="min-height:64px;border:1px dashed #ccc;padding:8px;color:#bbb;font-size:11px">Subjective questions appear here</div>
<br/>
<table><tr class="footer-row">
  <td style="width:33%"><strong>Examiner:</strong> _____________</td>
  <td style="width:34%"><strong>Checker:</strong> _____________</td>
  <td style="width:33%"><strong>Re-Checker:</strong> __________</td>
</tr></table>
<div class="page-num">Page 1 of 1</div>
<script>window.onload=()=>{window.print()}<\/script>
</body></html>`;

  const w = window.open('','_blank','width=900,height=750');
  if(w){w.document.write(html);w.document.close();}
}

function printPaper(paper, questions, schoolName, logoUrl) {
  printSchoolMentorPaperQP(paper, schoolName, logoUrl);
}

function printBankPaper(paper, customize, schoolName, logoUrl) {
  printSchoolMentorPaperQP(paper, schoolName, logoUrl);
}

/* ── Make Paper Modal ── */
function MakePaperModal({ classItem, sectionItem, allSubjects, onClose, onGenerate }) {
  // Filter subjects for this class, or show all if no class-specific subjects
  const subjects = allSubjects.filter(s => !s.classId || String(s.classId) === String(classItem?.id));
  const displaySubjects = subjects.length > 0 ? subjects : allSubjects;

  const [form, setForm] = useState({
    subjectId: '', paperType: 'Both', paperFormat: 'Only Question Paper',
    objectiveTime: 30, objectiveMarks: 20, subjectiveTime: 90, subjectiveMarks: 80,
    title: `${classItem?.name || 'Class'} Question Paper`,
  });
  const [fetched, setFetched] = useState(false);
  const [qTypes, setQTypes] = useState(
    QUESTION_TYPES.map(t => ({
      type: t, noOfItems: 0, marksPerItem: 1, noOfChoices: 0,
      totalItems: 0, mainQuestion: '', instruction: '', enabled: false, saved: false,
    }))
  );
  const [generating, setGenerating] = useState(false);

  /* ── Units multi-select state ── */
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [unitInput, setUnitInput] = useState('');
  const [unitDropdownOpen, setUnitDropdownOpen] = useState(false);

  /* Fetch syllabus units for the selected class/subject.
     FIX: this used to also query /schemes (plural — no such route, always
     404'd and silently returned []) as a duplicate of the query below.
     /syllabus is the real, working endpoint for unit data. */
  const { data: syllabusData = [] } = useQuery({
    queryKey: ['syllabus-for-paper', classItem?.id, form.subjectId],
    queryFn: async () => {
      if (!form.subjectId) return [];
      try {
        const r = await api.get(`/syllabus?classId=${classItem?.id}&subjectId=${form.subjectId}`);
        const items = r.data.data || [];
        const units = [];
        items.forEach(syl => {
          if (Array.isArray(syl.units)) {
            syl.units.forEach(u => { if (u.title) units.push(u.title); });
          }
        });
        return [...new Set(units)];
      } catch {
        return [];
      }
    },
    enabled: !!(classItem?.id && form.subjectId),
  });

  const allFetchedUnits = [...new Set(syllabusData)];
  const showFallbackInput = allFetchedUnits.length === 0;

  const toggleUnit = (unit) => {
    setSelectedUnits(prev =>
      prev.includes(unit) ? prev.filter(u => u !== unit) : [...prev, unit]
    );
  };

  const removeUnit = (unit) => {
    setSelectedUnits(prev => prev.filter(u => u !== unit));
  };

  const addManualUnit = () => {
    const trimmed = unitInput.trim();
    if (trimmed && !selectedUnits.includes(trimmed)) {
      setSelectedUnits(prev => [...prev, trimmed]);
    }
    setUnitInput('');
  };

  const handleFetch = () => {
    if (!form.subjectId) return toast.error('Select a subject first');
    setFetched(true);
    toast.success('Question types loaded');
  };

  const handleQTypeChange = (idx, field, val) => {
    setQTypes(prev => prev.map((qt, i) => i === idx ? { ...qt, [field]: val, saved: false } : qt));
  };

  const handleSaveQType = (idx) => {
    setQTypes(prev => prev.map((qt, i) => i === idx ? { ...qt, saved: true } : qt));
    toast.success(`${qTypes[idx].type} config saved`);
  };

  const handleGenerate = async () => {
    if (!form.title) return toast.error('Title required');
    setGenerating(true);
    try {
      const payload = {
        classId: classItem?.id,
        sectionId: sectionItem?.id,
        subjectId: form.subjectId,
        subject: displaySubjects.find(s => String(s.id) === String(form.subjectId))?.name || '',
        units: selectedUnits,
        paperType: form.paperType,
        paperFormat: form.paperFormat,
        objectiveTime: form.objectiveTime,
        objectiveMarks: form.objectiveMarks,
        subjectiveTime: form.subjectiveTime,
        subjectiveMarks: form.subjectiveMarks,
        title: form.title,
        questionTypes: qTypes.filter(qt => qt.enabled && qt.noOfItems > 0),
      };
      await onGenerate(payload);
      onClose();
    } catch {
      toast.error('Failed to generate paper');
    } finally {
      setGenerating(false);
    }
  };

  const overlay = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', overflowY: 'auto', padding: '24px 0' };
  const modal  = { background: '#fff', borderRadius: 12, padding: 28, width: '100%', maxWidth: 780, margin: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' };
  const rowStyle = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 };
  const inpSm = { ...inputStyle, padding: '6px 10px' };

  return (
    <div style={overlay} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={modal}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h2 style={{ margin: 0, color: NAVY, fontSize: 17 }}>Make Paper — {classItem?.name}{sectionItem ? ` / ${sectionItem.name}` : ''}</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#6b7280' }}>✕</button>
        </div>

        <div style={rowStyle}>
          <div>
            <label htmlFor="qp-mk-subject" style={labelStyle}>Select Subject *</label>
            <select id="qp-mk-subject" style={inputStyle} value={form.subjectId} onChange={e => {
              setForm(f => ({ ...f, subjectId: e.target.value }));
              setSelectedUnits([]);
            }}>
              <option value="">-- Select Subject --</option>
              {displaySubjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            {/* ── Units multi-select ── */}
            <label style={labelStyle}>Select Units</label>
            {!showFallbackInput ? (
              <div style={{ position: 'relative' }}>
                {/* Tag display */}
                <div
                  onClick={() => setUnitDropdownOpen(o => !o)}
                  style={{
                    ...inputStyle, cursor: 'pointer', minHeight: 38,
                    display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center',
                    padding: '5px 10px',
                  }}
                >
                  {selectedUnits.length === 0 && (
                    <span style={{ color: '#9CA3AF', fontSize: 12 }}>Click to select units...</span>
                  )}
                  {selectedUnits.map(u => (
                    <span key={u} style={{
                      background: '#dbeafe', color: '#1e40af', padding: '2px 8px',
                      borderRadius: 99, fontSize: 11, fontWeight: 600,
                      display: 'flex', alignItems: 'center', gap: 4,
                    }}>
                      {u}
                      <button
                        onMouseDown={e => { e.stopPropagation(); removeUnit(u); }}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#1e40af', padding: 0, fontSize: 11, lineHeight: 1 }}
                      >×</button>
                    </span>
                  ))}
                </div>
                {/* Dropdown */}
                {unitDropdownOpen && (
                  <div style={{
                    position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
                    background: '#fff', border: '1px solid #d1d5db', borderRadius: 8,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.12)', marginTop: 4,
                    maxHeight: 200, overflowY: 'auto',
                  }}>
                    {allFetchedUnits.map(u => (
                      <div
                        key={u}
                        onClick={() => { toggleUnit(u); }}
                        style={{
                          padding: '9px 14px', cursor: 'pointer', fontSize: 13,
                          background: selectedUnits.includes(u) ? '#EEF2FF' : '#fff',
                          color: selectedUnits.includes(u) ? NAVY : '#374151',
                          fontWeight: selectedUnits.includes(u) ? 700 : 400,
                          display: 'flex', alignItems: 'center', gap: 8,
                        }}
                      >
                        <span style={{ fontSize: 11 }}>{selectedUnits.includes(u) ? '✓' : '○'}</span>
                        {u}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Fallback: manual text input with tags */
              <div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  <input
                    aria-label="Unit name"
                    style={{ ...inputStyle, flex: 1 }}
                    value={unitInput}
                    onChange={e => setUnitInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addManualUnit(); } }}
                    placeholder="Type unit name and press Enter"
                  />
                  <button
                    type="button"
                    onClick={addManualUnit}
                    style={{ ...btnStyle('#0D9488'), fontSize: 12, padding: '6px 12px' }}
                  >Add</button>
                </div>
                {selectedUnits.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {selectedUnits.map(u => (
                      <span key={u} style={{
                        background: '#dbeafe', color: '#1e40af', padding: '3px 10px',
                        borderRadius: 99, fontSize: 11, fontWeight: 600,
                        display: 'flex', alignItems: 'center', gap: 4,
                      }}>
                        {u}
                        <button
                          onClick={() => removeUnit(u)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#1e40af', padding: 0, fontSize: 12, lineHeight: 1 }}
                        >×</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <label htmlFor="qp-mk-type" style={labelStyle}>Question Paper Type</label>
            <select id="qp-mk-type" style={inputStyle} value={form.paperType} onChange={e => setForm(f => ({ ...f, paperType: e.target.value }))}>
              {['Objective', 'Subjective', 'Both'].map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="qp-mk-format" style={labelStyle}>Question Paper Format</label>
            <select id="qp-mk-format" style={inputStyle} value={form.paperFormat} onChange={e => setForm(f => ({ ...f, paperFormat: e.target.value }))}>
              {['Only Question Paper', 'With Answer Sheet'].map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
        </div>

        {(form.paperType === 'Objective' || form.paperType === 'Both') && (
          <div style={{ background: '#EEF2FF', borderRadius: 8, padding: 14, marginBottom: 14 }}>
            <div style={{ fontWeight: 700, color: NAVY, marginBottom: 10, fontSize: 13 }}>Objective Part</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label htmlFor="qp-mk-obj-time" style={labelStyle}>Total Time (minutes)</label>
                <input id="qp-mk-obj-time" type="number" style={inpSm} value={form.objectiveTime} onChange={e => setForm(f => ({ ...f, objectiveTime: e.target.value }))} />
              </div>
              <div>
                <label htmlFor="qp-mk-obj-marks" style={labelStyle}>Total Marks</label>
                <input id="qp-mk-obj-marks" type="number" style={inpSm} value={form.objectiveMarks} onChange={e => setForm(f => ({ ...f, objectiveMarks: e.target.value }))} />
              </div>
            </div>
          </div>
        )}

        {(form.paperType === 'Subjective' || form.paperType === 'Both') && (
          <div style={{ background: '#F0FDF4', borderRadius: 8, padding: 14, marginBottom: 14 }}>
            <div style={{ fontWeight: 700, color: '#065f46', marginBottom: 10, fontSize: 13 }}>Subjective Part</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label htmlFor="qp-mk-subj-time" style={labelStyle}>Total Time (minutes)</label>
                <input id="qp-mk-subj-time" type="number" style={inpSm} value={form.subjectiveTime} onChange={e => setForm(f => ({ ...f, subjectiveTime: e.target.value }))} />
              </div>
              <div>
                <label htmlFor="qp-mk-subj-marks" style={labelStyle}>Total Marks</label>
                <input id="qp-mk-subj-marks" type="number" style={inpSm} value={form.subjectiveMarks} onChange={e => setForm(f => ({ ...f, subjectiveMarks: e.target.value }))} />
              </div>
            </div>
          </div>
        )}

        <div style={{ marginBottom: 14 }}>
          <label htmlFor="qp-mk-title" style={labelStyle}>Question Paper Title *</label>
          <input id="qp-mk-title" style={inputStyle} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. First Term Examination 2024" />
        </div>

        <div style={{ marginBottom: 16, textAlign: 'right' }}>
          <button style={btnStyle('#059669')} onClick={handleFetch}>Fetch Question Types</button>
        </div>

        {fetched && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 700, color: NAVY, marginBottom: 10, fontSize: 13 }}>Question Types</div>
            {qTypes.map((qt, idx) => (
              <div key={qt.type} style={{
                border: `1px solid ${qt.saved ? '#86efac' : '#e5e7eb'}`,
                borderRadius: 8, padding: '10px 14px', marginBottom: 6,
                background: qt.saved ? '#f0fdf4' : qt.enabled ? '#EEF2FF' : '#fafafa',
                transition: 'all 0.15s',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="checkbox"
                    aria-label={`Include ${qt.type}`}
                    checked={qt.enabled}
                    onChange={e => handleQTypeChange(idx, 'enabled', e.target.checked)}
                    style={{ width: 16, height: 16, cursor: 'pointer' }}
                  />
                  <span style={{ fontWeight: 700, fontSize: 13, color: qt.enabled ? NAVY : '#6b7280', minWidth: 140 }}>
                    {qt.type}
                    {qt.saved && <span style={{ marginLeft: 6, fontSize: 10, color: '#059669', fontWeight: 700 }}>✓ Saved</span>}
                  </span>

                  {/* Unit chip display */}
                  {qt.enabled && selectedUnits.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, flex: 1 }}>
                      {selectedUnits.slice(0, 3).map(u => (
                        <span key={u} style={{
                          background: '#dbeafe', color: '#1e40af', padding: '1px 8px',
                          borderRadius: 99, fontSize: 10, fontWeight: 600,
                        }}>{u}</span>
                      ))}
                      {selectedUnits.length > 3 && (
                        <span style={{ fontSize: 10, color: '#6b7280' }}>+{selectedUnits.length - 3} more</span>
                      )}
                    </div>
                  )}
                </div>

                {qt.enabled && (
                  <div style={{ marginTop: 10, paddingLeft: 26 }}>
                    {/* Main question input */}
                    <div style={{ marginBottom: 10 }}>
                      <label htmlFor={`qp-mk-qt${idx}-main`} style={{ ...labelStyle, marginBottom: 4 }}>Enter Main Question in paper</label>
                      <input
                        id={`qp-mk-qt${idx}-main`}
                        style={inpSm}
                        value={qt.mainQuestion}
                        onChange={e => handleQTypeChange(idx, 'mainQuestion', e.target.value)}
                        placeholder="e.g. Attempt any FIVE"
                      />
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                      <div style={{ flex: 1, minWidth: 80 }}>
                        <label htmlFor={`qp-mk-qt${idx}-total`} style={{ ...labelStyle, marginBottom: 2 }}>Total Items</label>
                        <input id={`qp-mk-qt${idx}-total`} type="number" min="0" style={inpSm} value={qt.totalItems}
                          onChange={e => handleQTypeChange(idx, 'totalItems', parseInt(e.target.value) || 0)} />
                      </div>
                      <div style={{ flex: 1, minWidth: 80 }}>
                        <label htmlFor={`qp-mk-qt${idx}-items`} style={{ ...labelStyle, marginBottom: 2 }}>No. of Items</label>
                        <input id={`qp-mk-qt${idx}-items`} type="number" min="0" style={inpSm} value={qt.noOfItems}
                          onChange={e => handleQTypeChange(idx, 'noOfItems', parseInt(e.target.value) || 0)} />
                      </div>
                      <div style={{ flex: 1, minWidth: 80 }}>
                        <label htmlFor={`qp-mk-qt${idx}-choices`} style={{ ...labelStyle, marginBottom: 2 }}>No. of Choices</label>
                        <input id={`qp-mk-qt${idx}-choices`} type="number" min="0" style={inpSm} value={qt.noOfChoices}
                          onChange={e => handleQTypeChange(idx, 'noOfChoices', parseInt(e.target.value) || 0)} />
                      </div>
                      <div style={{ flex: 1, minWidth: 80 }}>
                        <label htmlFor={`qp-mk-qt${idx}-marks`} style={{ ...labelStyle, marginBottom: 2 }}>Marks/Item</label>
                        <input id={`qp-mk-qt${idx}-marks`} type="number" min="0" style={inpSm} value={qt.marksPerItem}
                          onChange={e => handleQTypeChange(idx, 'marksPerItem', parseInt(e.target.value) || 1)} />
                      </div>
                      {/* Green Save button per question type */}
                      <div>
                        <button
                          onClick={() => handleSaveQType(idx)}
                          style={{
                            ...btnStyle('#059669'),
                            fontSize: 12, padding: '6px 14px',
                            display: 'flex', alignItems: 'center', gap: 5,
                          }}
                        >
                          ✓ Save
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid #e5e7eb', paddingTop: 16 }}>
          <button style={btnStyle('#6b7280')} onClick={onClose}>Cancel</button>
          <button style={btnStyle()} onClick={handleGenerate} disabled={generating}>
            {generating ? 'Generating…' : 'Generate Paper'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Bank Generator Tab ── */
function BankGeneratorTab({ classes, subjects }) {
  const qc = useQueryClient();
  const [bankSubTab, setBankSubTab] = useState('generator');
  const [selectedClass, setSelectedClass]   = useState(null);
  const [selectedSection, setSelectedSection] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [bankPapers, setBankPapers] = useState([]);
  const [customize, setCustomize] = useState({
    instructions: [''],
    objectiveHeadings: ['OBJECTIVE PART'],
    subjectiveHeadings: ['SUBJECTIVE PART'],
    objectiveReplacements: [''],
    subjectiveReplacements: [''],
  });
  const [customClassId, setCustomClassId] = useState('');
  const [savingCustomize, setSavingCustomize] = useState(false);

  // Fetch bank papers on demand
  const fetchBankPapers = async (classId, sectionId = 'all') => {
    try {
      const res = await api.get(`/question-papers/bank/${classId}/${sectionId}`);
      setBankPapers(res.data.data?.papers || []);
      const cust = res.data.data?.paperCustomization;
      if (cust) {
        setCustomize(c => ({
          instructions: cust.instructions ? (Array.isArray(cust.instructions) ? cust.instructions : [cust.instructions]) : c.instructions,
          objectiveHeadings: cust.objectiveHeadings || (cust.objectiveHeading ? [cust.objectiveHeading] : c.objectiveHeadings),
          subjectiveHeadings: cust.subjectiveHeadings || (cust.subjectiveHeading ? [cust.subjectiveHeading] : c.subjectiveHeadings),
          objectiveReplacements: cust.objectiveReplacements || (cust.objectiveReplacement ? [cust.objectiveReplacement] : c.objectiveReplacements),
          subjectiveReplacements: cust.subjectiveReplacements || (cust.subjectiveReplacement ? [cust.subjectiveReplacement] : c.subjectiveReplacements),
        }));
      }
    } catch { /* ignore */ }
  };

  const handleOpenModal = (cls, sec = null) => {
    setSelectedClass(cls);
    setSelectedSection(sec);
    setShowModal(true);
    fetchBankPapers(cls.id, sec?.id || 'all');
  };

  const handleGenerate = async (payload) => {
    const res = await api.post('/question-papers/generate-bank', payload);
    toast.success('Paper generated!');
    qc.invalidateQueries(['question-papers']);
    setBankPapers(prev => [res.data.data, ...prev]);
  };

  const handleSaveCustomize = async () => {
    if (!customClassId) return toast.error('Select a class first');
    setSavingCustomize(true);
    try {
      // Flatten arrays to single values for backward-compat API, also send arrays
      const payload = {
        classId: customClassId,
        instructions: customize.instructions.filter(Boolean).join('\n'),
        objectiveHeading: customize.objectiveHeadings.filter(Boolean)[0] || 'OBJECTIVE PART',
        subjectiveHeading: customize.subjectiveHeadings.filter(Boolean)[0] || 'SUBJECTIVE PART',
        objectiveReplacement: customize.objectiveReplacements.filter(Boolean)[0] || '',
        subjectiveReplacement: customize.subjectiveReplacements.filter(Boolean)[0] || '',
        // Arrays for new format
        objectiveHeadings: customize.objectiveHeadings,
        subjectiveHeadings: customize.subjectiveHeadings,
        objectiveReplacements: customize.objectiveReplacements,
        subjectiveReplacements: customize.subjectiveReplacements,
      };
      await api.post('/question-papers/bank-customize', payload);
      toast.success('Customization saved!');
    } catch {
      toast.error('Failed to save customization');
    } finally {
      setSavingCustomize(false);
    }
  };

  const subTabStyle = (id) => ({
    padding: '8px 18px', cursor: 'pointer', fontWeight: 600, fontSize: 13,
    background: bankSubTab === id ? NAVY : '#f0f4ff',
    color: bankSubTab === id ? '#fff' : NAVY,
    border: 'none', borderRadius: 6, transition: 'all .15s',
  });

  const thStyle = { padding: '10px 12px', textAlign: 'left', fontWeight: 700, fontSize: 12, background: NAVY, color: '#fff' };
  const tdStyle = { padding: '10px 12px', fontSize: 13, borderBottom: '1px solid #f0f0f0' };

  // Classes already include sections from the API response
  const classesWithSections = classes.map(cls => ({
    ...cls,
    sections: Array.isArray(cls.sections) ? cls.sections : [],
  }));

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <button style={subTabStyle('generator')} onClick={() => setBankSubTab('generator')}>Paper Generator</button>
        <button style={subTabStyle('customize')} onClick={() => setBankSubTab('customize')}>Paper Customization</button>
      </div>

      {bankSubTab === 'customize' && (
        <div style={cardStyle}>
          <h3 style={{ color: NAVY, marginTop: 0 }}>Question Paper Customization</h3>

          {/* Apply to Class */}
          <div style={{ marginBottom: 16 }}>
            <label htmlFor="qp-cz-class" style={labelStyle}>Apply to Class</label>
            <select id="qp-cz-class" style={{ ...inputStyle, maxWidth: 300 }} value={customClassId} onChange={e => setCustomClassId(e.target.value)}>
              <option value="">-- Select Class --</option>
              {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          {/* Multi-add field helper */}
          {[
            { label: 'Paper Instructions', key: 'instructions', placeholder: 'e.g. All questions are compulsory.' },
            { label: 'Main Heading Objective', key: 'objectiveHeadings', placeholder: 'e.g. OBJECTIVE PART' },
            { label: 'Main Heading Subjective', key: 'subjectiveHeadings', placeholder: 'e.g. SUBJECTIVE PART' },
            { label: 'Main Heading Objective Replacement', key: 'objectiveReplacements', placeholder: 'e.g. Section A' },
            { label: 'Main Heading Subjective Replacement', key: 'subjectiveReplacements', placeholder: 'e.g. Section B' },
          ].map(({ label, key, placeholder }) => (
            <div key={key} style={{ marginBottom: 18 }}>
              <label style={labelStyle}>{label}</label>
              {customize[key].map((val, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                  <input
                    aria-label={customize[key].length > 1 ? `${label} ${i + 1}` : label}
                    style={{ ...inputStyle, flex: 1 }}
                    value={val}
                    placeholder={i === 0 ? placeholder : `${label} ${i + 1}`}
                    onChange={e => {
                      const arr = [...customize[key]];
                      arr[i] = e.target.value;
                      setCustomize(c => ({ ...c, [key]: arr }));
                    }}
                  />
                  {customize[key].length > 1 && (
                    <button
                      onClick={() => setCustomize(c => ({ ...c, [key]: c[key].filter((_, fi) => fi !== i) }))}
                      style={{ background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: 6, width: 30, height: 30, cursor: 'pointer', fontWeight: 700, fontSize: 16 }}
                    >×</button>
                  )}
                </div>
              ))}
              <button
                onClick={() => setCustomize(c => ({ ...c, [key]: [...c[key], ''] }))}
                style={{ ...btnStyle('#0D9488'), fontSize: 12, padding: '5px 12px', marginTop: 2 }}
              >
                + Add More
              </button>
            </div>
          ))}

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <button style={btnStyle()} onClick={handleSaveCustomize} disabled={savingCustomize}>
              {savingCustomize ? 'Saving…' : 'Save Customization'}
            </button>
          </div>
        </div>
      )}

      {bankSubTab === 'generator' && (
        <div>
          <div style={cardStyle}>
            <h3 style={{ color: NAVY, marginTop: 0, marginBottom: 16 }}>Classes &amp; Sections</h3>
            <p style={{ color: '#6b7280', fontSize: 13, marginTop: -10, marginBottom: 16 }}>
              Click "Make Paper" for any class/section to generate a question bank paper.
            </p>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr>
                    {['Class', 'Sections', 'Action'].map(h => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {classesWithSections.length === 0 && (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 28, color: '#9CA3AF' }}>No classes found.</td></tr>
                  )}
                  {classesWithSections.map((cls, i) => (
                    <tr key={cls.id} style={{ background: i % 2 === 0 ? '#f9fafb' : '#fff' }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: NAVY }}>{cls.name}</td>
                      <td style={tdStyle}>
                        {cls.sections.length > 0
                          ? cls.sections.map(sec => (
                            <span key={sec.id} style={{ display: 'inline-block', background: '#EEF2FF', color: NAVY, borderRadius: 4, padding: '2px 8px', fontSize: 11, fontWeight: 600, margin: '2px 3px' }}>
                              {sec.name}
                            </span>
                          ))
                          : <span style={{ color: '#9CA3AF', fontSize: 12 }}>No sections</span>
                        }
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button style={{ ...btnStyle(), fontSize: 12, padding: '6px 14px' }} onClick={() => handleOpenModal(cls, null)}>
                            Make Paper (All)
                          </button>
                          {cls.sections.map(sec => (
                            <button key={sec.id} style={{ ...btnStyle('#059669'), fontSize: 12, padding: '6px 14px' }} onClick={() => handleOpenModal(cls, sec)}>
                              {sec.name}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {bankPapers.length > 0 && (
            <div style={cardStyle}>
              <h3 style={{ color: NAVY, marginTop: 0 }}>Generated Bank Papers</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr>
                    {['Title', 'Class', 'Subject', 'Type', 'Total Marks', 'Generated', 'Action'].map(h => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bankPapers.map((p, i) => {
                    const meta = p.meta || {};
                    return (
                      <tr key={p.id || i} style={{ background: i % 2 === 0 ? '#f9fafb' : '#fff' }}>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{p.displayTitle || (p.title || '').replace('[BANK] ', '')}</td>
                        <td style={tdStyle}>{p.className || '-'}</td>
                        <td style={tdStyle}>{meta.subject || p.subjectName || '-'}</td>
                        <td style={tdStyle}>{meta.paperType || '-'}</td>
                        <td style={tdStyle}>{p.totalMarks || '-'}</td>
                        <td style={tdStyle}>{p.createdAt ? new Date(p.createdAt).toLocaleDateString() : 'Just now'}</td>
                        <td style={tdStyle}>
                          <button style={{ ...btnStyle('#059669'), fontSize: 12, padding: '5px 12px' }}
                            onClick={() => printBankPaper(p, {
                              instructions: customize.instructions.filter(Boolean).join('\n'),
                              objectiveHeading: customize.objectiveHeadings.filter(Boolean)[0] || 'OBJECTIVE PART',
                              subjectiveHeading: customize.subjectiveHeadings.filter(Boolean)[0] || 'SUBJECTIVE PART',
                            }, school?.name, school?.logoUrl)}>
                            Print
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showModal && selectedClass && (
        <MakePaperModal
          classItem={selectedClass}
          sectionItem={selectedSection}
          allSubjects={subjects}
          onClose={() => setShowModal(false)}
          onGenerate={handleGenerate}
        />
      )}
    </div>
  );
}

const defaultCriteria = [
  { text: '', type: 'short', marks: 5, options: [], answer: '' },
];

export default function QuestionPaperPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState('list');
  const [form, setForm] = useState({ classId: '', subjectId: '', title: '', totalMarks: 100, duration: 60, type: 'Written' });
  const [questions, setQuestions] = useState([...defaultCriteria]);
  const [aiForm, setAiForm] = useState({ subject: '', className: '', topic: '', numQuestions: 5 });
  const [aiResults, setAiResults] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [filterClass, setFilterClass] = useState('');

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => api.get('/classes').then(r => r.data.data || []) });
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => api.get('/classes/subjects').then(r => r.data.data || []).catch(() => []) });
  const { data: papers = [], isLoading } = useQuery({
    queryKey: ['question-papers', filterClass],
    queryFn: () => api.get('/question-papers', { params: { classId: filterClass || undefined } }).then(r => r.data.data || []),
  });

  const { data: school } = useQuery({ queryKey: ['school-profile'], queryFn: () => api.get('/settings/school').then(r => r.data.data).catch(() => ({})) });

  const createMutation = useMutation({
    mutationFn: (data) => api.post('/question-papers', data),
    onSuccess: () => {
      qc.invalidateQueries(['question-papers']);
      toast.success('Question paper saved!');
      setTab('list');
      setForm({ classId: '', subjectId: '', title: '', totalMarks: 100, duration: 60, type: 'Written' });
      setQuestions([{ text: '', type: 'short', marks: 5, options: [], answer: '' }]);
    },
    onError: () => toast.error('Failed to save paper'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => api.delete(`/question-papers/${id}`),
    onSuccess: () => { qc.invalidateQueries(['question-papers']); toast.success('Deleted!'); },
    onError: () => toast.error('Failed to delete'),
  });

  const handleAddQuestion = () => setQuestions(prev => [...prev, { text: '', type: 'short', marks: 5, options: ['', '', '', ''], answer: '' }]);
  const handleRemoveQuestion = (i) => setQuestions(prev => prev.filter((_, idx) => idx !== i));
  const handleQChange = (i, field, val) => {
    setQuestions(prev => prev.map((q, idx) => idx === i ? { ...q, [field]: val } : q));
  };
  const handleOptChange = (qi, oi, val) => {
    setQuestions(prev => prev.map((q, idx) => {
      if (idx !== qi) return q;
      const opts = [...(q.options || ['', '', '', ''])];
      opts[oi] = val;
      return { ...q, options: opts };
    }));
  };

  const handleSubmit = () => {
    if (!form.title) return toast.error('Title required');
    createMutation.mutate({ ...form, questions });
  };

  const handleAIGenerate = async () => {
    if (!aiForm.subject || !aiForm.className || !aiForm.topic) return toast.error('Fill all AI fields');
    setAiLoading(true);
    try {
      const res = await api.post('/question-papers/generate-ai', aiForm);
      setAiResults(res.data.data || []);
      toast.success('Questions generated!');
    } catch {
      toast.error('AI generation failed');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveAI = () => {
    if (!aiForm.subject || !aiForm.className) return toast.error('Fill subject and class');
    const title = `${aiForm.subject} - ${aiForm.topic} (AI Generated)`;
    createMutation.mutate({ title, questions: aiResults, type: 'AI Generated', totalMarks: aiResults.reduce((s, q) => s + (parseInt(q.marks) || 2), 0) });
  };

  const tabs = [
    { id: 'list',   label: 'Question Papers' },
    { id: 'create', label: 'Create Manual'   },
    { id: 'ai',     label: 'AI Generate'     },
    { id: 'bank',   label: 'Bank Generator'  },
  ];

  const tabStyle = (id) => ({
    padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 13,
    borderBottom: tab === id ? `3px solid ${NAVY}` : '3px solid transparent',
    color: tab === id ? NAVY : '#6b7280', background: 'none', border: 'none',
  });

  return (
    <div style={{ background: LIGHT_BG, minHeight: '100vh', padding: '24px' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <div style={{ marginBottom: 24 }}>
          <h1 style={{ color: NAVY, margin: 0, fontSize: 24, fontWeight: 800 }}>Question Papers</h1>
          <p style={{ color: '#6b7280', margin: '4px 0 0', fontSize: 13 }}>Create, manage, and AI-generate question papers</p>
        </div>

        <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid #e5e7eb', marginBottom: 24 }}>
          {tabs.map(t => <button key={t.id} style={tabStyle(t.id)} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>

        {tab === 'list' && (
          <div>
            <div style={{ display: 'flex', gap: 12, marginBottom: 16, alignItems: 'center' }}>
              <select aria-label="Filter by class" style={{ ...inputStyle, width: 200 }} value={filterClass} onChange={e => setFilterClass(e.target.value)}>
                <option value="">All Classes</option>
                {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button style={btnStyle()} onClick={() => setTab('create')}>+ New Paper</button>
            </div>
            <div style={cardStyle}>
              {isLoading ? <div style={{ textAlign: 'center', color: '#94a3b8', padding: 40 }}>Loading...</div> : (
                papers.filter(p => !p.title?.includes('__BANK_CUSTOMIZE__')).length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#94a3b8', padding: 40 }}>No question papers found. Create one!</div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: NAVY, color: '#fff' }}>
                        {['Title', 'Class', 'Subject', 'Total Marks', 'Type', 'Created', 'Actions'].map(h => (
                          <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 600 }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {papers.filter(p => !p.title?.includes('__BANK_CUSTOMIZE__')).map((p, i) => (
                          <tr key={p.id} style={{ background: i % 2 === 0 ? '#f9fafb' : '#fff' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 600 }}>{(p.title || '').replace('[BANK] ', '')}</td>
                            <td style={{ padding: '10px 12px' }}>{p.className || '-'}</td>
                            <td style={{ padding: '10px 12px' }}>{p.subjectName || '-'}</td>
                            <td style={{ padding: '10px 12px' }}>{p.totalMarks}</td>
                            <td style={{ padding: '10px 12px' }}>{p.title?.includes('[BANK]') ? 'Bank Paper' : (p.paperType || '-')}</td>
                            <td style={{ padding: '10px 12px' }}>{p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '-'}</td>
                            <td style={{ padding: '10px 12px', display: 'flex', gap: 6 }}>
                              <button style={btnStyle('#059669')} onClick={() => printPaper(p, p.questions || [], school?.name, school?.logoUrl)}>Print</button>
                              <button style={btnStyle('#ef4444')} onClick={async () => { if (await confirmAction({ title: 'Delete this question paper?', message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) deleteMutation.mutate(p.id); }}>Delete</button>
                            </td>
                          </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </div>
          </div>
        )}

        {tab === 'create' && (
          <div style={cardStyle}>
            <h3 style={{ color: NAVY, marginTop: 0 }}>Create Question Paper</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
              <div>
                <label htmlFor="qp-title" style={labelStyle}>Title *</label>
                <input id="qp-title" style={inputStyle} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Paper title" />
              </div>
              <div>
                <label htmlFor="qp-class" style={labelStyle}>Class</label>
                <select id="qp-class" style={inputStyle} value={form.classId} onChange={e => setForm(f => ({ ...f, classId: e.target.value }))}>
                  <option value="">Select Class</option>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="qp-subject" style={labelStyle}>Subject</label>
                <select id="qp-subject" style={inputStyle} value={form.subjectId} onChange={e => setForm(f => ({ ...f, subjectId: e.target.value }))}>
                  <option value="">Select Subject</option>
                  {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="qp-total-marks" style={labelStyle}>Total Marks</label>
                <input id="qp-total-marks" style={inputStyle} type="number" value={form.totalMarks} onChange={e => setForm(f => ({ ...f, totalMarks: parseInt(e.target.value) || 100 }))} />
              </div>
              <div>
                <label htmlFor="qp-duration" style={labelStyle}>Duration (minutes)</label>
                <input id="qp-duration" style={inputStyle} type="number" value={form.duration} onChange={e => setForm(f => ({ ...f, duration: parseInt(e.target.value) || 60 }))} />
              </div>
              <div>
                <label htmlFor="qp-type" style={labelStyle}>Paper Type</label>
                <select id="qp-type" style={inputStyle} value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                  {['Written', 'MCQ', 'Mixed', 'Oral', 'Practical'].map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h4 style={{ margin: 0, color: NAVY }}>Questions ({questions.length})</h4>
                <button style={btnStyle('#059669')} onClick={handleAddQuestion}>+ Add Question</button>
              </div>
              {questions.map((q, i) => (
                <div key={i} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 14, marginBottom: 10, background: '#fafafa' }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <span style={{ fontWeight: 700, color: NAVY, minWidth: 28 }}>Q{i + 1}</span>
                    <input aria-label={`Question ${i + 1} text`} style={{ ...inputStyle, flex: 1 }} placeholder="Question text..." value={q.text} onChange={e => handleQChange(i, 'text', e.target.value)} />
                    <select aria-label={`Question ${i + 1} type`} style={{ ...inputStyle, width: 100 }} value={q.type} onChange={e => handleQChange(i, 'type', e.target.value)}>
                      <option value="short">Short</option>
                      <option value="long">Long</option>
                      <option value="mcq">MCQ</option>
                      <option value="true_false">T/F</option>
                    </select>
                    <input aria-label={`Question ${i + 1} marks`} style={{ ...inputStyle, width: 70 }} type="number" placeholder="Marks" value={q.marks} onChange={e => handleQChange(i, 'marks', parseInt(e.target.value) || 2)} />
                    <button style={{ ...btnStyle('#ef4444'), padding: '4px 10px' }} onClick={() => handleRemoveQuestion(i)}>✕</button>
                  </div>
                  {q.type === 'mcq' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, paddingLeft: 36 }}>
                      {['A', 'B', 'C', 'D'].map((ltr, oi) => (
                        <input key={ltr} aria-label={`Question ${i + 1} option ${ltr}`} style={inputStyle} placeholder={`Option ${ltr}`} value={(q.options || [])[oi] || ''} onChange={e => handleOptChange(i, oi, e.target.value)} />
                      ))}
                      <div style={{ gridColumn: 'span 2' }}>
                        <label htmlFor={`qp-q${i}-answer`} style={labelStyle}>Correct Answer</label>
                        <input id={`qp-q${i}-answer`} style={inputStyle} placeholder="Correct answer" value={q.answer || ''} onChange={e => handleQChange(i, 'answer', e.target.value)} />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button style={{ ...btnStyle('#6b7280') }} onClick={() => setTab('list')}>Cancel</button>
              <button style={btnStyle()} onClick={handleSubmit} disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Saving...' : 'Save Paper'}
              </button>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div>
            <div style={cardStyle}>
              <h3 style={{ color: NAVY, marginTop: 0 }}>AI Question Generator</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
                <div>
                  <label htmlFor="qp-ai-subject" style={labelStyle}>Subject *</label>
                  <input id="qp-ai-subject" style={inputStyle} value={aiForm.subject} onChange={e => setAiForm(f => ({ ...f, subject: e.target.value }))} placeholder="e.g. Mathematics" />
                </div>
                <div>
                  <label htmlFor="qp-ai-class" style={labelStyle}>Class *</label>
                  <input id="qp-ai-class" style={inputStyle} value={aiForm.className} onChange={e => setAiForm(f => ({ ...f, className: e.target.value }))} placeholder="e.g. Class 8" />
                </div>
                <div>
                  <label htmlFor="qp-ai-topic" style={labelStyle}>Topic *</label>
                  <input id="qp-ai-topic" style={inputStyle} value={aiForm.topic} onChange={e => setAiForm(f => ({ ...f, topic: e.target.value }))} placeholder="e.g. Fractions and Decimals" />
                </div>
                <div>
                  <label htmlFor="qp-ai-count" style={labelStyle}>Number of Questions</label>
                  <input id="qp-ai-count" style={inputStyle} type="number" min={1} max={30} value={aiForm.numQuestions} onChange={e => setAiForm(f => ({ ...f, numQuestions: parseInt(e.target.value) || 5 }))} />
                </div>
              </div>
              <button style={btnStyle()} onClick={handleAIGenerate} disabled={aiLoading}>
                {aiLoading ? 'Generating...' : 'Generate with AI'}
              </button>
            </div>

            {aiResults.length > 0 && (
              <div style={cardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0, color: NAVY }}>Generated Questions ({aiResults.length})</h3>
                  <button style={btnStyle('#059669')} onClick={handleSaveAI} disabled={createMutation.isPending}>Save as Paper</button>
                </div>
                {aiResults.map((q, i) => (
                  <div key={i} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 14, marginBottom: 10, background: '#fafafa' }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <span style={{ background: NAVY, color: '#fff', borderRadius: '50%', width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{i + 1}</span>
                      <div style={{ flex: 1 }}>
                        <p style={{ margin: '0 0 6px', fontWeight: 600 }}>{q.text}</p>
                        <div style={{ display: 'flex', gap: 10, fontSize: 12 }}>
                          <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '2px 8px', borderRadius: 99, fontWeight: 600 }}>{q.type || 'short'}</span>
                          <span style={{ background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 99, fontWeight: 600 }}>{q.marks || 2} marks</span>
                        </div>
                        {q.options && q.options.length > 0 && (
                          <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                            {q.options.map((o, oi) => (
                              <span key={oi} style={{ fontSize: 13, color: '#374151' }}>{String.fromCharCode(65 + oi)}) {o}</span>
                            ))}
                          </div>
                        )}
                        {q.answer && <p style={{ margin: '6px 0 0', fontSize: 12, color: '#059669', fontWeight: 600 }}>Answer: {q.answer}</p>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'bank' && (
          <BankGeneratorTab classes={classes} subjects={subjects} />
        )}
      </div>
    </div>
  );
}
