/**
 * Daffodils ERP — a school's own sign-in page
 * /login?slug=future-foundation-abc
 * The school's logo and name beside the form (stacked on a phone).
 */
import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, ArrowRight, Loader2, CheckCircle, GraduationCap, BookOpen } from 'lucide-react';
import toast from 'react-hot-toast';
import useAuthStore from '../../store/auth.store';
import api from '../../api/client';
import { IlmForgeIcon } from '../../components/brand/Brand';
import { localServer } from '../../utils/desktop';

/* Generate unique gradient from school name — every school looks different */
function schoolColor(name = '') {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffffffff;
  const hue  = Math.abs(h) % 360;
  const sat  = 55 + (Math.abs(h >> 8) % 20);
  const lite = 22 + (Math.abs(h >> 16) % 10);
  const hue2 = (hue + 30) % 360;
  return {
    from: `hsl(${hue},${sat}%,${lite}%)`,
    to:   `hsl(${hue2},${sat + 10}%,${lite + 15}%)`,
    accent: `hsl(${(hue + 180) % 360},80%,65%)`,
  };
}

export default function BrandedLoginPage() {
  const navigate    = useNavigate();
  const [params]    = useSearchParams();
  const { login, isLoading } = useAuthStore();

  const slug = params.get('slug') || '';
  // Portal links carry the role they were issued for, so the page can say
  // which portal it is. Where a person actually lands after signing in is
  // still decided by the role on their account, never by this parameter.
  const portalRole = params.get('role') || '';
  const PORTAL_LABEL = {
    teacher: 'Teacher Portal', student: 'Student Portal', parent: 'Parent Portal',
    accountant: 'Accountant Portal', gatekeeper: 'Gate Portal', admin: 'Admin Dashboard',
  };
  const portalName = PORTAL_LABEL[portalRole] || '';
  const ref  = params.get('ref')  || '';

  const [school,       setSchool]       = useState(null);
  const [loadingSch,   setLoadingSch]   = useState(true);
  // '' | 'missing' (no school has this link) | 'failed' (no answer: offline,
  // or the server waking up): only 'missing' may call the link invalid.
  const [schoolError,  setSchoolError]  = useState('');
  const [tries,        setTries]        = useState(0);
  const [form,         setForm]         = useState({ email: '', password: '' });
  const [showPw,       setShowPw]       = useState(false);
  const [justVerified, setJustVerified] = useState(ref === 'verified');

  useEffect(() => {
    if (!slug) { setLoadingSch(false); return; }
    setLoadingSch(true);
    setSchoolError('');
    api.get(`/public/school/${slug}`, { silent: true })
      .then(r => {
        const d = r.data.data;
        setSchool(d);
        try {
          if (d?.logoUrl) localStorage.setItem('schoolLogoPreview', d.logoUrl);
          if (d?.name)    localStorage.setItem('registeredSchoolName', d.name);
          if (d?.slug)    localStorage.setItem('schoolSlug', d.slug);
        } catch {}
        setLoadingSch(false);
      })
      .catch((e) => { setLoadingSch(false); setSchoolError(e?.response?.status === 404 ? 'missing' : 'failed'); });
  }, [slug, tries]);

  useEffect(() => {
    if (!justVerified) return;
    const t = setTimeout(() => setJustVerified(false), 6000);
    return () => clearTimeout(t);
  }, [justVerified]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.email || !form.password) return toast.error('Please enter your email, phone or roll number, and your password');
    // The server takes an email, a phone number or a student's roll number in
    // this one field. Only an email is lowercased: a roll number keeps its case.
    const id = form.email.trim();
    const res = await login({ email: id.includes('@') ? id.toLowerCase() : id, password: form.password, ...(slug && { schoolSlug: slug }) });
    if (res.success) {
      navigate('/dashboard');
    } else {
      if (res.data?.code === 'PHONE_UNVERIFIED') {
        navigate('/verify-phone', { state: { userId: res.data.userId, email: form.email, schoolName: school?.name || '' } });
      } else {
        toast.error(res.error || 'Invalid email or password');
      }
    }
  };

  let savedName = '';
  try { savedName = localStorage.getItem('schoolSlug') === slug ? (localStorage.getItem('registeredSchoolName') || '') : ''; } catch { /* not kept */ }
  const knownName  = school?.name || (schoolError === 'missing' ? 'School Not Found' : savedName);
  const schoolName = knownName || 'Your school';
  const schoolCity = school?.city || school?.address || '';
  const logo       = school?.logoUrl || (localStorage.getItem('schoolLogoPreview') || null);
  const clr        = schoolColor(schoolName);

  /* Loading */
  if (loadingSch) return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'linear-gradient(135deg,#1B2F6E,#0073b7)' }}>
      <div style={{ textAlign:'center' }}>
        <div style={{ width:52,height:52,border:'4px solid rgba(255,255,255,0.2)',borderTopColor:'white',borderRadius:'50%',animation:'spin .8s linear infinite',margin:'0 auto 16px' }}/>
        <p style={{ color:'rgba(255,255,255,0.8)', fontWeight:600, fontSize:14 }}>Loading school portal…</p>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  return (
    <div className="bl-root" style={{
      minHeight: '100vh',
      display: 'flex',
      background: `linear-gradient(145deg, ${clr.from} 0%, ${clr.to} 100%)`,
      fontFamily: "'Segoe UI','Inter',system-ui,sans-serif",
    }}>
      <style>{`
        @keyframes spin  { to { transform: rotate(360deg); } }
        @keyframes fadeUp{ from{opacity:0;transform:translateY(12px)} to{opacity:1;transform:translateY(0)} }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.6} }
        .inp:focus { border-color:#0073b7 !important; box-shadow:0 0 0 3px rgba(0,115,183,0.15) !important; background:#fff !important; }
        .login-btn:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 8px 24px rgba(0,115,183,0.45) !important; }
        .link-btn:hover { transform:translateY(-1px); opacity:.9; }
        /* A phone or a narrow window: the school on top, the form below. */
        @media (max-width: 860px) {
          .bl-root { flex-direction: column; }
          .bl-brand { flex: none !important; padding: 26px 20px 22px !important; }
          .bl-top { margin-bottom: 14px !important; }
          .bl-logo { width: 72px !important; height: 72px !important; margin-bottom: 10px !important; }
          .bl-logo svg { width: 100% !important; height: 100% !important; }
          .bl-school { font-size: 20px !important; }
          .bl-city { margin-bottom: 0 !important; }
          .bl-stats, .bl-powered { display: none !important; }
          .bl-form { flex: 1 0 auto !important; align-items: flex-start !important; border-radius: 22px 22px 0 0 !important; padding: 26px 20px 32px !important; box-shadow: 0 -8px 40px rgba(0,0,0,0.25) !important; }
        }
      `}</style>

      {/* ── Left Panel — Branding ── */}
      <div className="bl-brand" style={{
        flex: '0 0 42%', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        padding: '40px 32px', position: 'relative', overflow: 'hidden',
      }}>
        {/* Background circles */}
        <div style={{ position:'absolute', width:400, height:400, borderRadius:'50%', background:'rgba(255,255,255,0.03)', top:-100, left:-100, pointerEvents:'none' }}/>
        <div style={{ position:'absolute', width:300, height:300, borderRadius:'50%', background:'rgba(255,255,255,0.04)', bottom:-80, right:-80, pointerEvents:'none' }}/>

        {/* Daffodils Foundation ERP */}
        <div className="bl-top" style={{ textAlign:'center', marginBottom:40 }}>
          <div style={{ display:'inline-flex', alignItems:'center', gap:10, marginBottom:6 }}>
            <GraduationCap size={28} color="#F7C744"/>
            <span style={{ fontSize:26, fontWeight:800, color:'white', letterSpacing:'-0.4px', fontFamily:"'Poppins',sans-serif" }}>
              Daffodils <span style={{ color: '#F7C744' }}>Foundation</span>
            </span>
          </div>
          <p style={{ color:'rgba(255,255,255,0.5)', fontSize:12, margin:0, letterSpacing:2, textTransform:'uppercase' }}>
            ERP System · Learning for Life
          </p>
        </div>

        {/* School Logo + Name */}
        <div style={{ textAlign:'center', animation:'fadeUp .4s ease' }}>
          {logo ? (
            <img src={logo} alt={schoolName} className="bl-logo"
              style={{ width:110, height:110, borderRadius:22, objectFit:'cover', border:'4px solid rgba(255,255,255,0.2)', boxShadow:'0 8px 32px rgba(0,0,0,0.4)', marginBottom:20 }}
            />
          ) : (
            <IlmForgeIcon size={110} light className="bl-logo" style={{ marginBottom: 20 }} />
          )}

          <h1 className="bl-school" style={{ color:'white', fontSize:24, fontWeight:900, margin:'0 0 8px', letterSpacing:'-0.3px', lineHeight:1.2 }}>
            {schoolName}
          </h1>
          <p className="bl-city" style={{ color:'rgba(255,255,255,0.55)', fontSize:13.5, margin:'0 0 24px' }}>
            {schoolCity ? `${schoolCity} · Pakistan` : 'Pakistan'}
          </p>

          {/* Stats strip */}
          <div className="bl-stats" style={{ display:'flex', gap:20, justifyContent:'center' }}>
            {[
              { icon:'👨‍🎓', label:'Students' },
              { icon:'📚', label:'Courses' },
              { icon:'🏆', label:'Results' },
            ].map(s => (
              <div key={s.label} style={{ background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.12)', borderRadius:12, padding:'10px 16px', textAlign:'center' }}>
                <div style={{ fontSize:20 }}>{s.icon}</div>
                <div style={{ fontSize:10, color:'rgba(255,255,255,0.5)', marginTop:3, fontWeight:600, letterSpacing:1 }}>{s.label.toUpperCase()}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Powered by footer */}
        <div className="bl-powered" style={{ position:'absolute', bottom:24, display:'flex', alignItems:'center', gap:6, color:'rgba(255,255,255,0.3)', fontSize:11 }}>
          <BookOpen size={12}/>
          <span><strong style={{ color:'#F7C744' }}>Daffodils Foundation ERP</strong> · Learning for Life</span>
        </div>
      </div>

      {/* ── Right Panel — Login Form ── */}
      <div className="bl-form" style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'white', borderRadius: '24px 0 0 24px', padding: '40px',
        boxShadow: '-8px 0 60px rgba(0,0,0,0.3)',
      }}>
        <div style={{ width: '100%', maxWidth: 420 }}>

          {/* Verified banner */}
          {justVerified && (
            <div style={{ background:'#f0fdf4', border:'1px solid #86efac', borderRadius:12, padding:'12px 16px', marginBottom:24, display:'flex', alignItems:'center', gap:10, animation:'fadeUp .3s ease' }}>
              <CheckCircle size={18} color="#16a34a"/>
              <div>
                <div style={{ fontSize:13.5, fontWeight:700, color:'#15803d' }}>Email Verified! 🎉</div>
                <div style={{ fontSize:12, color:'#166534' }}>Your account is ready. Sign in below.</div>
              </div>
            </div>
          )}

          {/* Heading */}
          <div style={{ marginBottom:28 }}>
            <h2 style={{ fontSize:26, fontWeight:900, color:'#1e3a5f', margin:'0 0 6px' }}>
              {portalName || 'Welcome! 👋'}
            </h2>
            <p style={{ color:'#64748b', fontSize:14, margin:0 }}>
              {knownName ? <>Sign in to the <strong style={{ color:'#1B2F6E' }}>{knownName}</strong> portal</> : <>Sign in to your school&apos;s portal</>}
            </p>
          </div>

          {/* Error */}
          {schoolError === 'missing' && (
            <div role="alert" style={{ background:'#fef2f2', border:'1px solid #fecaca', color:'#b91c1c', borderRadius:10, padding:'10px 14px', fontSize:13, marginBottom:18 }}>
              ⚠️ No school has this link. Ask the school office for its sign-in link, or use the link from the registration email.
            </div>
          )}
          {schoolError === 'failed' && (
            <div role="alert" style={{ background:'#fffbeb', border:'1px solid #fde68a', color:'#92400e', borderRadius:10, padding:'10px 14px', fontSize:13, marginBottom:18, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
              <span style={{ flex:'1 1 200px' }}>The school&apos;s details could not be loaded (no internet, or the server is starting up). You can still sign in.</span>
              <button type="button" onClick={() => setTries((t) => t + 1)} style={{ border:'1px solid #f59e0b', background:'#fff', color:'#92400e', borderRadius:8, padding:'6px 12px', fontSize:12.5, fontWeight:700, cursor:'pointer' }}>Try again</button>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {/* Email */}
            <div style={{ marginBottom:16 }}>
              {/* A text field, not type="email": parents sign in with a phone
                  number and students with their roll number, which the
                  browser refused to send from an email field. */}
              <label htmlFor="bl-id" style={{ display:'block', fontSize:12.5, fontWeight:700, color:'#374151', marginBottom:7, letterSpacing:'0.3px' }}>
                EMAIL, PHONE OR ROLL NO.
              </label>
              <input className="inp" id="bl-id" name="username"
                type="text" placeholder="Email, phone number or roll number"
                value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))}
                autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false}
                style={{ width:'100%', padding:'12px 14px', border:'2px solid #e2e8f0', borderRadius:10, fontSize:14, color:'#1e293b', background:'#f8fafc', outline:'none', fontFamily:'inherit', boxSizing:'border-box', transition:'all .15s' }}
              />
            </div>

            {/* Password */}
            <div style={{ marginBottom:10, position:'relative' }}>
              <label htmlFor="bl-password" style={{ display:'block', fontSize:12.5, fontWeight:700, color:'#374151', marginBottom:7, letterSpacing:'0.3px' }}>
                PASSWORD
              </label>
              <input className="inp" id="bl-password" name="password"
                type={showPw ? 'text' : 'password'} placeholder="••••••••"
                value={form.password} onChange={e => setForm(f => ({...f, password: e.target.value}))}
                autoComplete="current-password"
                style={{ width:'100%', padding:'12px 46px 12px 14px', border:'2px solid #e2e8f0', borderRadius:10, fontSize:14, color:'#1e293b', background:'#f8fafc', outline:'none', fontFamily:'inherit', boxSizing:'border-box', transition:'all .15s' }}
              />
              <button aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw} type="button" onClick={() => setShowPw(s => !s)}
                style={{ position:'absolute', right:14, top:36, background:'none', border:'none', cursor:'pointer', color:'#94a3b8' }}>
                {showPw ? <EyeOff size={18}/> : <Eye size={18}/>}
              </button>
            </div>

            {/* Forgot: no e-mail on the school's own computer; an admin resets it there */}
            <div style={{ textAlign:'right', marginBottom:22 }}>
              {localServer ? (
                <span style={{ fontSize:12, color:'#64748b' }}>Forgot your password? Ask the school&apos;s admin to reset it.</span>
              ) : (
                <Link to="/forgot-password" style={{ fontSize:12.5, color:'#1B2F6E', fontWeight:600, textDecoration:'none' }}>
                  Forgot password?
                </Link>
              )}
            </div>

            {/* Login button */}
            <button type="submit" className="login-btn" disabled={isLoading}
              style={{ width:'100%', padding:'13px', borderRadius:10, border:'none', background:`linear-gradient(135deg,${clr.from},${clr.to})`, color:'white', fontSize:15, fontWeight:700, cursor: isLoading ? 'not-allowed' : 'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:8, fontFamily:'inherit', boxShadow:`0 4px 16px rgba(0,0,0,0.25)`, transition:'all .15s', opacity: isLoading ? 0.8 : 1 }}>
              {isLoading
                ? <><Loader2 size={17} style={{ animation:'spin .8s linear infinite' }}/> Logging in…</>
                : <><ArrowRight size={17}/> Log In</>
              }
            </button>
          </form>

          {/* Divider */}
          <div style={{ display:'flex', alignItems:'center', gap:12, margin:'20px 0' }}>
            <div style={{ flex:1, height:1, background:'#f1f5f9' }}/>
            <span style={{ fontSize:11.5, color:'#94a3b8', fontWeight:600 }}>OR</span>
            <div style={{ flex:1, height:1, background:'#f1f5f9' }}/>
          </div>

          {/* Quick links */}
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            <Link to={slug ? `/s/${encodeURIComponent(slug)}/apply` : '/apply-admission'} className="link-btn"
              style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8, background:'#f0f4ff', color:'#1B2F6E', padding:'11px 20px', borderRadius:10, textDecoration:'none', fontSize:13.5, fontWeight:700, transition:'all .15s', border:'1px solid #dbeafe' }}>
              🎓 Apply for Admission
            </Link>
            <Link to={slug ? `/s/${encodeURIComponent(slug)}/fees` : '/fee-voucher'} className="link-btn"
              style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8, background:'#fffbeb', color:'#92400e', padding:'11px 20px', borderRadius:10, textDecoration:'none', fontSize:13.5, fontWeight:700, transition:'all .15s', border:'1px solid #fde68a' }}>
              📄 Fee Voucher Download
            </Link>
          </div>

          {/* Footer */}
          <p style={{ fontSize:11.5, color:'#cbd5e1', textAlign:'center', marginTop:24, marginBottom:0 }}>
            © {new Date().getFullYear()} Daffodils Foundation ERP
          </p>
        </div>
      </div>
    </div>
  );
}
