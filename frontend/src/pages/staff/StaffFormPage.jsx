import { useState, useRef, useMemo, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { compressPhoto } from '../../utils/photo';
import { Save, ArrowLeft, UserPlus, Camera, Upload, X, Hash, ChevronDown, ChevronUp, User, Briefcase, Shield } from 'lucide-react';

/* Preview emp code format based on designation */
function previewEmpCode(designation) {
  const d = (designation||'').toUpperCase();
  let prefix = 'STF';
  if      (d.includes('TEACHER') || d.includes('TUTOR'))    prefix = 'TCH';
  else if (d.includes('PRINCIPAL') || d.includes('HEAD'))   prefix = 'PRI';
  else if (d.includes('ADMIN') || d.includes('MANAGER'))    prefix = 'ADM';
  else if (d.includes('ACCOUNT') || d.includes('FINANCE'))  prefix = 'ACC';
  else if (d.includes('SUPPORT') || d.includes('PEON'))     prefix = 'SPT';
  else if (d.includes('GUARD') || d.includes('SECURITY'))   prefix = 'GRD';
  else if (d.includes('LIBRARIAN'))                         prefix = 'LIB';
  else if (d.includes('DRIVER'))                            prefix = 'DRV';
  const yr = new Date().getFullYear().toString().slice(-2);
  return `${prefix}-${yr}-XXXX`;
}

/* ── Section card with collapsible body ─────────────────────────────── */
function SectionCard({ title, subtitle, icon: Icon, accentColor, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{
      background: '#fff', borderRadius: 14, marginBottom: 16,
      border: '1px solid #e9edf3',
      boxShadow: '0 2px 10px rgba(27,47,110,0.05)',
      overflow: 'hidden',
    }}>
      {/* Section header */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 12,
          padding: '14px 18px', background: 'none', border: 'none', cursor: 'pointer',
          borderLeft: `4px solid ${accentColor}`,
          borderBottom: open ? '1px solid #f1f5f9' : 'none',
          textAlign: 'left',
        }}
      >
        <div style={{
          width: 34, height: 34, borderRadius: 9, flexShrink: 0,
          background: accentColor + '18',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon size={16} color={accentColor}/>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: '#1e3a5f' }}>{title}</div>
          {subtitle && <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 1 }}>{subtitle}</div>}
        </div>
        {open ? <ChevronUp size={16} color="#94a3b8"/> : <ChevronDown size={16} color="#94a3b8"/>}
      </button>

      {/* Body */}
      {open && (
        <div style={{ padding: '18px 18px 16px' }}>
          {children}
        </div>
      )}
    </div>
  );
}

/* ── Main form ──────────────────────────────────────────────────────── */
export default function StaffFormPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { id } = useParams();
  const isEdit = !!id;
  const photoRef = useRef();

  const [form, setForm] = useState({
    name: '', email: '', phone: '', designation: 'Teacher', role: 'teacher',
    joiningDate: '', basicSalary: '', salaryType: 'monthly',
    gender: 'male', cnic: '', departmentId: '', dob: '',
    bankName: '', bankAccountTitle: '', bankAccountNo: '',
  });
  const [createAccount, setCreateAccount] = useState(true);
  const [photoPreview, setPhotoPreview] = useState(null);
  // Only send the photo when it was changed here, so saving an edit does
  // not re-upload the same picture every time.
  const [photoDirty, setPhotoDirty] = useState(false);
  const [issued, setIssued] = useState(null); // access details to hand over after save

  // FIX: this form previously had no edit mode at all — /staff/:id/edit
  // rendered a blank "Add Staff" form that always POSTed a brand new
  // record, silently duplicating the staff+user instead of updating them.
  const { data: existingStaff } = useQuery({
    queryKey: ['staff', id],
    queryFn: () => api.get(`/staff/${id}`).then(r => r.data.data),
    enabled: isEdit,
  });

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: () => api.get('/staff/departments').then(r => r.data.data || []),
  });

  useEffect(() => {
    if (!existingStaff) return;
    setForm({
      name: existingStaff.name || '',
      email: existingStaff.email || '',
      phone: existingStaff.phone || '',
      designation: existingStaff.designation || 'Teacher',
      joiningDate: existingStaff.joiningDate ? existingStaff.joiningDate.slice(0, 10) : '',
      basicSalary: existingStaff.basicSalary ? String(existingStaff.basicSalary / 100) : '',
      salaryType: existingStaff.salaryType || 'monthly',
      gender: existingStaff.gender || 'male',
      cnic: existingStaff.cnic || '',
      departmentId: existingStaff.departmentId ? String(existingStaff.departmentId) : '',
      dob: existingStaff.dob ? existingStaff.dob.slice(0, 10) : '',
      bankName: existingStaff.bankName || '',
      bankAccountTitle: existingStaff.bankAccountTitle || '',
      bankAccountNo: existingStaff.bankAccountNo || '',
    });
    setPhotoPreview(existingStaff.photoUrl || null);
    setPhotoDirty(false);
  }, [existingStaff]);

  const empCodePreview = useMemo(() => previewEmpCode(form.designation), [form.designation]);

  const set = field => e => setForm(f => ({ ...f, [field]: e.target.value }));

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Please select an image file');
    if (file.size > 3*1024*1024) return toast.error('Photo must be less than 3MB');
    const reader = new FileReader();
    reader.onload = ev => { setPhotoPreview(ev.target.result); setPhotoDirty(true); };
    reader.readAsDataURL(file);
  };

  const save = useMutation({
    mutationFn: async d => {
      // The photo goes on the staff record (it used to stay in this browser only).
      const body = photoDirty
        ? { ...d, photoUrl: photoPreview ? await compressPhoto(photoPreview) : null }
        : d;
      return isEdit ? api.put(`/staff/${id}`, body) : api.post('/staff', body);
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['staff'] });
      // Department counts and the other staff lists show this person too.
      ['departments', 'staff-list', 'staff-stats'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      // The API returns the portal link, login ID and one-time password.
      // These used to be discarded and the page navigated away, leaving no
      // way to tell the new staff member where or how to sign in.
      const cred = r?.data?.credentials;
      if (!isEdit && cred) {
        toast.success('Staff member saved — hand over the access details shown.');
        setIssued(cred);
      } else {
        toast.success(isEdit ? 'Staff member updated successfully!' : 'Staff member saved successfully!');
        nav('/staff');
      }
    },
    onError: err => toast.error('Failed to save staff: ' + (err.response?.data?.message || err.message || 'Unknown error')),
  });

  // Add a department without leaving the form (the list used to be empty
  // until someone found Staff → Departments, so nothing could be picked).
  const [newDept, setNewDept] = useState(null); // null = closed, string = typing
  const addDept = useMutation({
    mutationFn: name => api.post('/staff/departments', { name }),
    onSuccess: r => {
      const d = r.data.data;
      qc.setQueryData(['departments'], (old = []) => [...old, { ...d, staffCount: 0 }].sort((a, b) => a.name.localeCompare(b.name)));
      qc.invalidateQueries({ queryKey: ['departments'] });
      setForm(f => ({ ...f, departmentId: String(d.id) }));
      setNewDept(null);
      toast.success(`Department "${d.name}" added`);
    },
    onError: err => toast.error(err.response?.data?.message || 'Could not add the department'),
  });

  const handleSubmit = () => {
    if (!form.name.trim()) return toast.error('Full name is required');
    // The server signs staff in with a phone number when there is no email.
    if (!form.email.trim() && !form.phone.trim()) return toast.error('Enter an email address or a phone number');
    const body = {
      ...form,
      basicSalary: Math.round(parseFloat(form.basicSalary||0) * 100),
      // null clears it: sending nothing used to leave the old department on.
      departmentId: form.departmentId ? parseInt(form.departmentId) : null,
    };
    if (!form.email.trim()) delete body.email;
    save.mutate(body);
  };

  return (
    <div className="page-content fade-in">
      {/* Page header */}
      <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:20 }}>
        <Link to="/staff" className="btn btn-outline btn-sm btn-icon" aria-label="Back to the staff list" title="Back to the staff list"><ArrowLeft size={15} aria-hidden="true"/></Link>
        <div>
          <h1 className="page-title">{isEdit ? 'Edit Staff Member' : 'Add New Staff Member'}</h1>
          <p style={{ color:'#64748B', fontSize:13, marginTop:2 }}>Teacher, accountant, or support staff</p>
        </div>
      </div>

      {/* ── Photo upload card ────────────────────────────────────────── */}
      <div style={{
        background: '#F5F3FF', borderRadius: 14, padding: 18, marginBottom: 16,
        border: '1px solid #DDD6FE', borderLeft: '4px solid #7C3AED',
        display: 'flex', alignItems: 'flex-start', gap: 20,
      }}>
        {/* Photo box */}
        <div style={{ position:'relative', flexShrink:0 }}>
          <div
            onClick={() => photoRef.current?.click()}
            style={{
              width:96, height:112, borderRadius:10, overflow:'hidden',
              border:`2.5px dashed ${photoPreview?'#7C3AED':'#CBD5E1'}`,
              background: photoPreview ? 'transparent' : '#F8FAFC',
              cursor:'pointer', display:'flex', flexDirection:'column',
              alignItems:'center', justifyContent:'center', gap:6,
              transition:'border-color .15s', position:'relative',
            }}
          >
            {photoPreview ? (
              <img src={photoPreview} alt="Staff" style={{ width:'100%', height:'100%', objectFit:'cover', borderRadius:8 }}/>
            ) : (
              <>
                <div style={{ width:36, height:36, borderRadius:'50%', background:'#CBD5E1', marginBottom:-4 }}/>
                <div style={{ width:56, height:28, borderRadius:'16px 16px 0 0', background:'#CBD5E1' }}/>
                <span style={{ fontSize:10, color:'#94A3B8', fontWeight:600, position:'absolute', bottom:8 }}>Add Photo</span>
              </>
            )}
          </div>
          {photoPreview && (
            <button type="button"
              aria-label="Remove photo"
              onClick={() => { setPhotoPreview(null); setPhotoDirty(true); }}
              style={{ position:'absolute', top:-6, right:-6, width:20, height:20, borderRadius:'50%', background:'#EF4444', border:'2px solid #fff', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
              <X size={10} color="#fff"/>
            </button>
          )}
          <input ref={photoRef} type="file" accept="image/*" style={{ display:'none' }} onChange={handlePhotoChange}/>
        </div>

        <div>
          <div style={{ fontWeight:700, fontSize:14, color:'#4C1D95', marginBottom:5 }}>📸 Staff Photo</div>
          <p style={{ fontSize:12.5, color:'#374151', lineHeight:1.65, marginBottom:10 }}>
            Upload the staff member's photo. It will be <strong>automatically used</strong> on:
          </p>
          <div style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:'#7C3AED' }}>
            {['🪪 Staff ID Card','🏆 Experience Certificate','📋 Staff Profile','📄 Salary Slips'].map(item=>(
              <div key={item} style={{ display:'flex', alignItems:'center', gap:5 }}>
                <div style={{ width:5, height:5, borderRadius:'50%', background:'#7C3AED', flexShrink:0 }}/>
                {item}
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-sm" style={{ marginTop:12, background:'#7C3AED', color:'#fff', border:'none' }}
            onClick={() => photoRef.current?.click()}>
            <Upload size={13}/> {photoPreview ? 'Change Photo' : 'Upload Photo'}
          </button>
        </div>
      </div>

      {/* ── Section 1: Personal Information ─────────────────────────── */}
      <SectionCard
        title="Personal Information"
        subtitle="Full name, contact details and identification"
        icon={User}
        accentColor="#1B2F6E"
        defaultOpen={true}
      >
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:14 }}>
          <div className="form-group">
            <label htmlFor="sf-name" className="form-label">Full Name *</label>
            <input id="sf-name" className="form-input" placeholder="Muhammad Ali Khan" value={form.name} onChange={set('name')}/>
          </div>
          <div className="form-group">
            <label htmlFor="sf-phone" className="form-label">Phone Number {!form.email && <span style={{ color:'#94A3B8', fontWeight:400 }}>(or email below)</span>}</label>
            <input id="sf-phone" className="form-input" placeholder="03001234567" value={form.phone} onChange={set('phone')}/>
          </div>
          <div className="form-group">
            <label htmlFor="sf-cnic" className="form-label">CNIC</label>
            <input id="sf-cnic" className="form-input" placeholder="3520100000000" value={form.cnic} onChange={set('cnic')}/>
          </div>
          <div className="form-group">
            <label className="form-label">Date of Birth</label>
            <input aria-label="Date of Birth" className="form-input" type="date" value={form.dob} onChange={set('dob')}/>
          </div>
          <div className="form-group">
            <label className="form-label">Gender</label>
            <select aria-label="Gender" className="form-select" value={form.gender} onChange={set('gender')}>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
        </div>
      </SectionCard>

      {/* ── Section 2: Professional Details ─────────────────────────── */}
      <SectionCard
        title="Professional Details"
        subtitle="Role, department, joining date and compensation"
        icon={Briefcase}
        accentColor="#0073b7"
        defaultOpen={true}
      >
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:14 }}>
          <div className="form-group">
            <label htmlFor="sf-designation" className="form-label" style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              Designation
              <span style={{ fontSize:11, background:'#F0FDFA', color:'#0F766E', padding:'2px 8px', borderRadius:99, fontWeight:700, fontFamily:'monospace', border:'1px solid #CCFBF1' }}>
                <Hash size={10} style={{ display:'inline', marginRight:3, verticalAlign:'middle' }}/>{empCodePreview}
              </span>
            </label>
            <input id="sf-designation" className="form-input" placeholder="Teacher, Principal, etc." value={form.designation} onChange={set('designation')}/>
          </div>
          {/* Designation is a free-text label; this decides the actual login
              permissions. Every staff account used to be created as a teacher,
              so an accountant could not open the accountant portal. */}
          <div className="form-group">
            <label className="form-label" htmlFor="staff-role">Portal Access Role</label>
            <select id="staff-role" className="form-select" value={form.role} onChange={set('role')} disabled={isEdit}>
              <option value="teacher">Teacher — classes, attendance, marks</option>
              <option value="accountant">Accountant — fees, invoices, expenses</option>
              <option value="gatekeeper">Gatekeeper — gate passes, visitors, barcode scan</option>
              <option value="admin">Admin — full access</option>
            </select>
            <div style={{ fontSize:11, color:'#64748B', marginTop:4 }}>
              {isEdit ? 'Role cannot be changed here once the account exists.'
                      : 'Decides which portal this person sees after signing in.'}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Department</label>
            {/* FIX: this was a free-text box bound to departmentId, so typing
                "Science" sent parseInt("Science") === NaN to the backend and
                the department was silently never saved. Departments are a
                real table — pick one (managed at /staff/departments). */}
            {newDept === null ? (
              <div style={{ display:'flex', gap:6 }}>
                <select aria-label="Department" className="form-select" style={{ flex:1, minWidth:0 }} value={form.departmentId} onChange={set('departmentId')}>
                  <option value="">— No department —</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <button type="button" className="btn btn-outline btn-sm" title="Add a new department" onClick={() => setNewDept('')}>+ New</button>
              </div>
            ) : (
              <div style={{ display:'flex', gap:6 }}>
                <input aria-label="New department name" className="form-input" style={{ flex:1, minWidth:0 }} autoFocus placeholder="e.g. Science, Primary Section"
                  value={newDept} onChange={e => setNewDept(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && newDept.trim()) addDept.mutate(newDept.trim()); if (e.key === 'Escape') setNewDept(null); }}/>
                <button type="button" className="btn btn-teal btn-sm" disabled={!newDept.trim() || addDept.isPending} onClick={() => addDept.mutate(newDept.trim())}>
                  {addDept.isPending ? 'Adding…' : 'Add'}
                </button>
                <button type="button" className="btn btn-outline btn-sm" aria-label="Cancel new department" onClick={() => setNewDept(null)}><X size={13}/></button>
              </div>
            )}
            {departments.length === 0 && newDept === null && (
              <div style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 4 }}>
                No departments yet. Click + New to add one.
              </div>
            )}
          </div>
          <div className="form-group">
            <label className="form-label">Joining Date</label>
            <input aria-label="Joining Date" className="form-input" type="date" value={form.joiningDate} onChange={set('joiningDate')}/>
          </div>
          <div className="form-group">
            <label htmlFor="sf-salary" className="form-label">Basic Salary (Rs.)</label>
            <input id="sf-salary" className="form-input" type="number" placeholder="25000" value={form.basicSalary} onChange={set('basicSalary')}/>
          </div>
          <div className="form-group">
            <label className="form-label">Salary Type</label>
            <select aria-label="Salary Type" className="form-select" value={form.salaryType} onChange={set('salaryType')}>
              <option value="monthly">Monthly</option>
              <option value="hourly">Hourly</option>
              <option value="lecture">Lecture-wise</option>
            </select>
          </div>
        </div>
        {/* Where the salary is sent when it is paid through the bank (Payroll › Bank transfer). */}
        <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px dashed #E2E8F0' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1E3A5F', marginBottom: 2 }}>Salary bank account (optional)</div>
          <div style={{ fontSize: 11.5, color: '#64748B', marginBottom: 10 }}>For paying the salary through the bank. Leave empty for staff paid in cash.</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Bank</label>
              <input aria-label="Salary bank" className="form-input" placeholder="e.g. Meezan Bank" maxLength={80} value={form.bankName} onChange={set('bankName')}/>
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Account title</label>
              <input aria-label="Salary account title" className="form-input" placeholder="Name on the account" maxLength={120} value={form.bankAccountTitle} onChange={set('bankAccountTitle')}/>
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Account number / IBAN</label>
              <input aria-label="Salary account number" className="form-input" placeholder="PK36MEZN0001234567890123" maxLength={40} value={form.bankAccountNo} onChange={set('bankAccountNo')} style={{ fontFamily: 'monospace' }}/>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* ── Section 3: Portal Access ─────────────────────────────────── */}
      <SectionCard
        title="Portal Access"
        subtitle={isEdit ? 'Login account details' : 'Create a login account for this staff member'}
        icon={Shield}
        accentColor="#059669"
        defaultOpen={true}
      >
        {isEdit ? (
          <div className="form-group" style={{ margin: 0, maxWidth: 320 }}>
            <label htmlFor="sf-email" className="form-label">Email Address</label>
            <input id="sf-email" className="form-input" type="email" placeholder="teacher@school.com" value={form.email} onChange={set('email')}/>
          </div>
        ) : (
          <>
            {/* Toggle */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 12, marginBottom: createAccount ? 16 : 0,
              padding: '12px 14px', background: createAccount ? '#f0fdf4' : '#f8fafc',
              borderRadius: 10, border: `1px solid ${createAccount ? '#bbf7d0' : '#e2e8f0'}`,
              transition: 'background 0.2s',
            }}>
              <button
                type="button"
                role="switch"
                aria-checked={createAccount}
                aria-label="Create portal account"
                onClick={() => setCreateAccount(v => !v)}
                style={{
                  width: 40, height: 22, borderRadius: 99, border: 'none', cursor: 'pointer',
                  background: createAccount ? '#059669' : '#cbd5e1',
                  position: 'relative', transition: 'background 0.2s', flexShrink: 0,
                }}
              >
                <div style={{
                  position: 'absolute', top: 3, left: createAccount ? 20 : 3,
                  width: 16, height: 16, borderRadius: '50%', background: '#fff',
                  transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                }}/>
              </button>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#1e3a5f' }}>Create portal account</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {createAccount ? 'Staff will receive login credentials' : 'No account — staff will not have portal access'}
                </div>
              </div>
            </div>

            {createAccount && (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:14 }}>
                <div className="form-group" style={{ margin:0 }}>
                  <label htmlFor="sf-email" className="form-label">Email Address</label>
                  <input id="sf-email" className="form-input" type="email" placeholder="teacher@school.com" value={form.email} onChange={set('email')}/>
                </div>
                <div className="form-group" style={{ margin:0 }}>
                  <label className="form-label">Temporary Password</label>
                  <input aria-label="Temporary Password" className="form-input" value="Made for you when you save" disabled style={{ color:'#94a3b8', background:'#f8fafc' }}/>
                  <div style={{ fontSize:11, color:'#94a3b8', marginTop:4 }}>Staff must change this on first login</div>
                </div>
              </div>
            )}

            {!createAccount && (
              <div className="alert alert-info" style={{ marginTop:12, marginBottom:0 }}>
                <span>ℹ️</span>
                <span style={{ fontSize:12.5 }}>You can always enable portal access later from the staff edit page.</span>
              </div>
            )}
          </>
        )}
      </SectionCard>

      {/* ── Action buttons ───────────────────────────────────────────── */}
      <div style={{ display:'flex', gap:10, marginTop:4 }}>
        <button className="btn btn-teal btn-lg" onClick={handleSubmit} disabled={save.isPending}>
          <Save size={16}/> {save.isPending ? 'Saving...' : (isEdit ? 'Update Staff Member' : 'Save Staff Member')}
        </button>
        <Link to="/staff" className="btn btn-outline btn-lg">Cancel</Link>
      </div>

      {/* Access details for the new staff member — shown once. */}
      {issued && (
        <div style={{ position:'fixed', inset:0, background:'rgba(15,23,42,0.55)', zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}
             onClick={e => { if (e.target === e.currentTarget) { setIssued(null); nav('/staff'); } }}>
          <div style={{ background:'#fff', borderRadius:14, width:'100%', maxWidth:470, boxShadow:'0 24px 60px rgba(0,0,0,0.28)', overflow:'hidden' }}>
            <div style={{ background:'linear-gradient(135deg,#0F766E,#0D9488)', color:'#fff', padding:'16px 20px' }}>
              <div style={{ fontWeight:800, fontSize:16 }}>Staff account created</div>
              <div style={{ fontSize:12.5, opacity:0.9, marginTop:2 }}>{issued.portal} · shown only once</div>
            </div>
            <div style={{ padding:'18px 20px' }}>
              <CredLine label="Portal link" value={issued.portalLink} link />
              <CredLine label={issued.loginIdLabel || 'Login ID'} value={issued.loginId} />
              {issued.phone && <CredLine label="Phone" value={issued.phone} />}
              <CredLine label="Password" value={issued.password} mono />
              <CredLine label="Employee code" value={issued.empCode} mono />
              <CredLine label="Role" value={issued.role} />
              {issued.mustChangePassword && (
                <div style={{ marginTop:12, background:'#FFFBEB', border:'1px solid #FDE68A', color:'#92400E', borderRadius:8, padding:'9px 12px', fontSize:12.5 }}>
                  They will be asked to set a new password on first sign-in.
                </div>
              )}
            </div>
            <div style={{ display:'flex', gap:8, justifyContent:'flex-end', padding:'0 20px 18px' }}>
              <button className="btn btn-outline" onClick={() => {
                const txt = [issued.schoolName, 'Portal: ' + issued.portalLink, issued.loginIdLabel + ': ' + issued.loginId, 'Password: ' + issued.password, 'Role: ' + issued.role].join(String.fromCharCode(10));
                navigator.clipboard?.writeText(txt).then(() => toast.success('Access details copied')).catch(() => toast.error('Could not copy'));
              }}>Copy all</button>
              <button className="btn btn-teal" onClick={() => { setIssued(null); nav('/staff'); }}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* One labelled, copyable line inside the access-details dialog. */
function CredLine({ label, value, mono, link }) {
  if (!value) return null;
  return (
    <div style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 0', borderBottom:'1px solid #F1F5F9' }}>
      <div style={{ fontSize:12, color:'#64748B', width:118, flexShrink:0 }}>{label}</div>
      <div style={{ flex:1, minWidth:0, fontSize:13, fontWeight:600, color:'#0F172A', fontFamily: mono ? 'monospace' : 'inherit', wordBreak:'break-all' }}>
        {link ? <a href={value} target="_blank" rel="noreferrer" style={{ color:'#0D9488' }}>{value}</a> : value}
      </div>
      <button aria-label={'Copy ' + label} className="btn btn-outline btn-sm" style={{ padding:'3px 8px', fontSize:11 }}
        onClick={() => navigator.clipboard?.writeText(value).then(() => toast.success(label + ' copied')).catch(() => toast.error('Could not copy'))}>Copy</button>
    </div>
  );
}
