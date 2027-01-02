import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { postOrQueue } from '../../utils/offlineQueue';
import { confirmAction } from '../../components/ui/dialogs';
import { Save, CheckCircle, XCircle, RefreshCw, AlertTriangle, Fingerprint } from 'lucide-react';

/* Above this many parents to text, Save & Notify asks first ("All Absent"
   pressed by mistake would text the whole class). */
const ASK_ABOVE = 5;

export default function AttendancePage() {
  const qc    = useQueryClient();
  // Today in Pakistan (the UTC date was still yesterday before 5 am).
  const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const [filters, setFilters] = useState({ classId:'', sectionId:'', date:today });
  const [attendance, setAttendance] = useState({});
  const [showOnboarding, setShowOnboarding] = useState(!localStorage.getItem('attendance_visited'));
  const [notifyBadge, setNotifyBadge] = useState('');
  // A past date is a correction: parents are texted only when this is ticked.
  const [notifyPast, setNotifyPast] = useState(false);
  // Students the server kept present because they scanned in (fingerprint, face, card).
  const [kept, setKept] = useState(null);

  const { data:classes } = useQuery({ queryKey:['classes'], queryFn:()=>api.get('/classes').then(r=>r.data.data) });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['attendance', filters],
    enabled: !!filters.classId,
    queryFn: () => api.get('/attendance', {params:filters}).then(r => r.data.data),
  });

  useEffect(() => {
    if (data) {
      const m = {};
      data.forEach(s => { m[s.id] = s.attendance?.status || 'present'; });
      setAttendance(m);
    }
  }, [data]);

  // Another class or day: the last save's notice and the "text parents" tick go.
  useEffect(() => { setKept(null); setNotifyPast(false); }, [filters.classId, filters.sectionId, filters.date]);

  // The server's own count of parents texted (not the absents counted here).
  const afterSave = (d) => {
    if (d?.notified > 0) {
      setNotifyBadge(`📱 ${d.notified} ${d.notified === 1 ? 'parent' : 'parents'} notified`);
      setTimeout(() => setNotifyBadge(''), 5000);
    }
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['attendance'] });
  };

  const save = useMutation({
    mutationFn: ({ records, notify }) => postOrQueue('/attendance/save', {
      classId: filters.classId,
      sectionId: filters.sectionId || null,
      date: filters.date,
      records,
      notifyAbsent: notify,
    }, { label: `Class register, ${filters.date}` }),
    onSuccess: (r, { records, notify, expected }) => {
      if (r?.queued) { toast(r.data.message, { icon: '📴', duration: 7000 }); return; }
      const d = r?.data || {};
      toast.success(`Attendance saved for ${d.saved ?? records.length} students.`);
      if (notify && expected > 0 && d.notified === 0 && !d.kept?.length) {
        toast('No parent was texted: no phone number is saved for them, or they were texted already today.', { icon: 'ℹ️', duration: 6000 });
      }
      setKept(Array.isArray(d.kept) && d.kept.length ? { list: d.kept, notify } : null);
      afterSave(d);
    },
    onError: err => toast.error(err.response?.data?.message || 'Failed to save attendance'),
  });

  // "Mark absent anyway" for a student kept present. Sent now, not kept
  // offline: it is a deliberate choice made while looking at the notice.
  // Their parents are texted as the save would have (not for a correction
  // unless ticked).
  const overrideKept = useMutation({
    mutationFn: (k) => api.post('/attendance/save', {
      classId: filters.classId,
      sectionId: filters.sectionId || null,
      date: filters.date,
      records: [{ studentId: k.studentId, status: 'absent' }],
      notifyAbsent: !!kept?.notify,
      override: true,
    }).then((r) => r.data),
    onSuccess: (d, k) => {
      toast.success(`${k.name} marked absent.`);
      setKept((prev) => {
        const list = (prev?.list || []).filter((x) => x.studentId !== k.studentId);
        return list.length ? { ...prev, list } : null;
      });
      afterSave(d);
    },
    onError: err => toast.error(err.response?.data?.message || 'It could not be saved. Check the connection and try again.'),
  });

  const isPastDate = filters.date && filters.date < today;
  const notifyNow = !isPastDate || notifyPast;

  // Parents this save would text: absent now, and not already texted today.
  const priorOf = new Map((data || []).map((s) => [s.id, s.attendance]));
  const toText = Object.entries(attendance).filter(([id, st]) => {
    const p = priorOf.get(parseInt(id));
    return st === 'absent' && !(p?.status === 'absent' && p?.notified);
  }).length;

  const onSave = async () => {
    const records = Object.entries(attendance).map(([studentId, status]) => ({ studentId: parseInt(studentId), status }));
    if (notifyNow && toText > ASK_ABOVE) {
      const ok = await confirmAction({
        title: `Text ${toText} parents?`,
        message: `${toText} students are marked absent. Saving sends each of their parents an absence SMS. Check the register first if that is not right.`,
        confirmLabel: `Save and text ${toText} parents`,
        cancelLabel: 'Go back',
        danger: true,
      });
      if (!ok) return;
    }
    save.mutate({ records, notify: notifyNow, expected: notifyNow ? toText : 0 });
  };

  const cls = (classes||[]).find(c => c.id === parseInt(filters.classId));
  const sections = cls?.sections || [];
  const markAll = (status) => {
    const m = {};
    (data||[]).forEach(s => m[s.id] = status);
    setAttendance(m);
  };

  const present = Object.values(attendance).filter(v => v==='present').length;
  const absent  = Object.values(attendance).filter(v => v==='absent').length;
  const leave   = Object.values(attendance).filter(v => v==='leave').length;
  const total   = data?.length || 0;

  const statusBtns = [
    { val:'present', label:'P',  full:'Present', color:'#15803D', bg:'#DCFCE7', border:'#BBF7D0' },
    { val:'absent',  label:'A',  full:'Absent',  color:'#B91C1C', bg:'#FEE2E2', border:'#FECACA' },
    { val:'leave',   label:'L',  full:'Leave',   color:'#B45309', bg:'#FEF3C7', border:'#FDE68A' },
    { val:'late',    label:'Lt', full:'Late',    color:'#1D4ED8', bg:'#DBEAFE', border:'#BFDBFE' },
  ];

  return (
    <div className="page-content fade-in">
      {/* Onboarding Modal */}
      {showOnboarding && (
        <div style={{position:'fixed',inset:0,background:'rgba(15,23,42,0.55)',backdropFilter:'blur(10px)',zIndex:2000,display:'flex',alignItems:'center',justifyContent:'center',padding:20}}>
          <div role="dialog" aria-modal="true" aria-labelledby="attendance-onboarding-title" style={{background:'rgba(255,255,255,0.96)',backdropFilter:'blur(20px)',borderRadius:24,padding:'36px 32px',maxWidth:480,width:'100%',textAlign:'center',boxShadow:'0 25px 80px rgba(27,47,110,0.25)',animation:'scaleIn 0.3s ease-out'}}>
            <div style={{fontSize:64,marginBottom:12}}>📋</div>
            <h2 id="attendance-onboarding-title" style={{fontSize:22,fontWeight:800,color:'#1B2F6E',margin:'0 0 8px'}}>Daily Attendance</h2>
            <p style={{color:'#64748b',fontSize:14,lineHeight:1.7,margin:'0 0 24px'}}>Mark attendance for any class in seconds. Previous day correction is also supported.</p>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:24,textAlign:'left'}}>
              {[
                {icon:'✅',t:'Mark Present',d:'One click per student'},
                {icon:'❌',t:'Mark Absent',d:'Auto-notifies parents'},
                {icon:'🕐',t:'Late Arrival',d:'Track late students'},
                {icon:'📅',t:'Past Date',d:'Correct previous records'},
              ].map(f => (
                <div key={f.t} style={{background:'#f8fafc',borderRadius:10,padding:'10px 12px',border:'1px solid #e2e8f0',display:'flex',gap:8,alignItems:'flex-start'}}>
                  <span style={{fontSize:20}}>{f.icon}</span>
                  <div>
                    <div style={{fontWeight:700,fontSize:12,color:'#1e3a5f'}}>{f.t}</div>
                    <div style={{fontSize:11,color:'#64748b'}}>{f.d}</div>
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => { localStorage.setItem('attendance_visited','1'); setShowOnboarding(false); }}
              style={{background:'linear-gradient(135deg,#1B2F6E,#0073b7)',color:'white',border:'none',borderRadius:999,padding:'12px 32px',fontSize:14,fontWeight:700,cursor:'pointer',boxShadow:'0 4px 16px rgba(27,47,110,0.35)'}}
            >
              Start Marking →
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:20}}>
        <div>
          <h1 className="page-title">📋 Daily Attendance</h1>
          <p style={{color:'#64748B', fontSize:13, marginTop:2}}>
            Select class and mark each student's attendance
          </p>
        </div>
        <div style={{display:'flex', gap:8, alignItems:'center'}}>
          {notifyBadge && (
            <div style={{
              background:'linear-gradient(135deg,#059669,#10B981)',
              color:'white',borderRadius:999,padding:'6px 14px',
              fontSize:12,fontWeight:700,
              animation:'ilm-fade-in 0.3s ease-out',
            }}>
              {notifyBadge}
            </div>
          )}
          <button aria-label="Refresh attendance list" className="btn btn-outline btn-sm" onClick={() => refetch()}><RefreshCw size={14}/></button>
          <button className="btn btn-teal" onClick={onSave} disabled={save.isPending || !filters.classId || total===0}>
            <Save size={15}/>
            {save.isPending ? (
              <>
                <span style={{display:'inline-block',animation:'spin 0.8s linear infinite'}}>⟳</span>
                {' '}Saving...
              </>
            ) : isPastDate ? (notifyPast ? 'Save Correction & Notify' : 'Save Correction') : 'Save & Notify'}
          </button>
        </div>
      </div>

      {/* Past-date correction banner */}
      {isPastDate && (
        <div style={{
          background: 'linear-gradient(90deg,#FEF3C7,#FDE68A)',
          border: '1.5px solid #F59E0B',
          borderRadius: 10,
          padding: '11px 18px',
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}>
          <AlertTriangle size={20} color="#B45309" style={{flexShrink:0}} />
          <div>
            <div style={{fontWeight:700, fontSize:13.5, color:'#78350F'}}>
              Editing attendance for {new Date(filters.date + 'T00:00:00').toLocaleDateString('en-PK', {weekday:'long', year:'numeric', month:'long', day:'numeric'})}
            </div>
            <div style={{fontSize:12, color:'#92400E', marginTop:2}}>
              You are modifying a past date. Changes will be saved as corrections and may override existing records for this date.
            </div>
            <label style={{display:'flex', alignItems:'center', gap:6, fontSize:12.5, color:'#78350F', marginTop:6, cursor:'pointer', fontWeight:600}}>
              <input type="checkbox" checked={notifyPast} onChange={(e) => setNotifyPast(e.target.checked)} />
              Also text the parents of absent students (off for a correction)
            </label>
          </div>
        </div>
      )}

      {/* Scanned in (fingerprint, face, card): the register did not mark them absent */}
      {kept && (
        <div className="alert alert-info" role="status" style={{marginBottom:14, borderRadius:10}}>
          <Fingerprint size={20} style={{flexShrink:0, marginTop:1}} aria-hidden="true" />
          <div style={{flex:1, minWidth:0}}>
            <div style={{fontWeight:700}}>
              {kept.list.length === 1 ? '1 student scanned in, so was not marked absent' : `${kept.list.length} students scanned in, so were not marked absent`}
            </div>
            <div style={{display:'grid', gap:4, margin:'6px 0'}}>
              {kept.list.map((k) => (
                <div key={k.studentId} style={{display:'flex', gap:8, alignItems:'center', flexWrap:'wrap'}}>
                  <span>{k.name} scanned in{k.time ? ` at ${k.time}` : ''}: kept {k.status}.</span>
                  <button type="button" className="btn btn-sm btn-outline" style={{padding:'2px 10px'}}
                    disabled={overrideKept.isPending} onClick={() => overrideKept.mutate(k)}
                    aria-label={`Mark ${k.name} absent anyway`}>
                    <XCircle size={12}/> Mark absent anyway
                  </button>
                </div>
              ))}
            </div>
            <div style={{fontSize:12}}>Their parents were not texted. Use &ldquo;Mark absent anyway&rdquo; only if one of them really is not in school.</div>
            <button type="button" className="btn btn-sm btn-ghost" style={{marginTop:6}} onClick={() => setKept(null)}>OK</button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="card" style={{marginBottom:14, padding:14}}>
        <div style={{display:'flex', gap:12, flexWrap:'wrap', alignItems:'flex-end'}}>
          <div style={{flex:'0 0 160px'}}>
            <label htmlFor="att-filter-class" className="form-label">Class *</label>
            <select id="att-filter-class" className="form-select" value={filters.classId}
              onChange={e => setFilters({...filters, classId:e.target.value, sectionId:''})}>
              <option value="">Select Class</option>
              {(classes||[]).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div style={{flex:'0 0 130px'}}>
            <label htmlFor="att-filter-section" className="form-label">Section</label>
            <select id="att-filter-section" className="form-select" value={filters.sectionId}
              onChange={e => setFilters({...filters, sectionId:e.target.value})}>
              <option value="">All Sections</option>
              {sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div style={{flex:'0 0 150px'}}>
            <label htmlFor="att-filter-date" className="form-label">Date</label>
            <input id="att-filter-date" className="form-input" type="date" value={filters.date}
              onChange={e => setFilters({...filters, date:e.target.value})}
              max={today}/>
          </div>

          {/* Bulk actions */}
          {total > 0 && (
            <div style={{display:'flex', gap:8, marginLeft:'auto', alignItems:'flex-end', paddingBottom:1}}>
              <button className="btn btn-sm btn-green" onClick={() => markAll('present')}>
                <CheckCircle size={13}/> All Present
              </button>
              <button className="btn btn-sm btn-red" onClick={() => markAll('absent')}>
                <XCircle size={13}/> All Absent
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Stats strip */}
      {filters.classId && total > 0 && (
        <div style={{display:'flex', gap:10, marginBottom:14}}>
          {[
            { label:'Total', val:total, color:'#1E3A5F', bg:'#EFF6FF' },
            { label:'Present', val:present, color:'#15803D', bg:'#DCFCE7' },
            { label:'Absent', val:absent, color:'#B91C1C', bg:'#FEE2E2' },
            { label:'Leave', val:leave, color:'#B45309', bg:'#FEF3C7' },
          ].map(item => (
            <div key={item.label} style={{background:item.bg, borderRadius:8, padding:'8px 16px', textAlign:'center', minWidth:80}}>
              <div style={{fontSize:20, fontWeight:800, color:item.color, transition:'all 0.2s ease'}}>{item.val}</div>
              <div style={{fontSize:11, color:'#64748B', fontWeight:600}}>{item.label}</div>
            </div>
          ))}
          <div style={{marginLeft:'auto', alignSelf:'center'}}>
            <div className="progress-bar" style={{width:150, marginBottom:4}}>
              <div className="progress-fill" style={{width:`${total?((present/total)*100).toFixed(0):0}%`, background:'#0D9488'}}/>
            </div>
            <div style={{fontSize:11, color:'#64748B', textAlign:'right'}}>
              {total ? ((present/total)*100).toFixed(0) : 0}% Present
            </div>
          </div>
        </div>
      )}

      {/* Main attendance table */}
      {!filters.classId ? (
        <div className="card" style={{textAlign:'center', padding:48}}>
          <div style={{fontSize:48, marginBottom:12, opacity:0.3}}>📋</div>
          <div style={{fontSize:15, fontWeight:600, color:'#475569'}}>Select a Class to Mark Attendance</div>
          <div style={{fontSize:13, color:'#94a3b8', marginTop:4}}>Choose class and section from the filters above</div>
        </div>
      ) : (
        <div className="card" style={{padding:0, overflow:'hidden'}}>
          {isLoading ? (
            <div className="loading-center"><div className="spinner"/></div>
          ) : (
            <div className="table-wrap" style={{borderRadius:0, border:'none'}}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Roll No</th>
                    <th>Student Name</th>
                    <th>Father Name</th>
                    <th style={{minWidth:260}}>Attendance Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(data||[]).map((s, idx) => (
                    <tr key={s.id}>
                      <td style={{color:'#94a3b8', width:40}}>{idx+1}</td>
                      <td><span style={{fontWeight:700, color:'#0D9488', fontFamily:'monospace'}}>{s.rollNo||'—'}</span></td>
                      <td>
                        <div style={{display:'flex', alignItems:'center', gap:8}}>
                          <div style={{
                            width:28, height:28, borderRadius:'50%',
                            background: attendance[s.id]==='present' ? 'linear-gradient(135deg,#0D9488,#0F766E)' :
                                        attendance[s.id]==='absent'  ? 'linear-gradient(135deg,#DC2626,#B91C1C)' :
                                        attendance[s.id]==='leave'   ? 'linear-gradient(135deg,#D97706,#B45309)' :
                                                                        'linear-gradient(135deg,#94a3b8,#64748B)',
                            display:'flex', alignItems:'center', justifyContent:'center',
                            color:'#fff', fontWeight:700, fontSize:10, flexShrink:0,
                          }}>
                            {s.name?.charAt(0)}
                          </div>
                          <span style={{fontWeight:600, fontSize:13}}>{s.name}</span>
                        </div>
                      </td>
                      <td style={{color:'#64748B', fontSize:12.5}}>{s.fatherName||'—'}</td>
                      <td>
                        <div style={{display:'flex', gap:6}}>
                          {statusBtns.map(({val, label, full, color, bg, border}) => (
                            <button key={val} aria-label={`Mark ${s.name} as ${full}`} aria-pressed={attendance[s.id]===val} onClick={() => setAttendance({...attendance, [s.id]:val})}
                              style={{
                                padding:'5px 12px', borderRadius:6, border:`1.5px solid ${attendance[s.id]===val ? border : '#E8EDF3'}`,
                                cursor:'pointer',
                                fontSize:12, background:attendance[s.id]===val ? bg : '#FAFAFA',
                                color:attendance[s.id]===val ? color : '#94a3b8',
                                transition: 'all 0.15s ease',
                                transform: attendance[s.id] === val ? 'scale(1.08)' : 'scale(1)',
                                fontWeight: attendance[s.id] === val ? 800 : 600,
                              }}>
                              {label}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {(!data || data.length===0) && (
                    <tr><td colSpan={5} style={{textAlign:'center',padding:32,color:'#94a3b8'}}>
                      No students in this class/section
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
