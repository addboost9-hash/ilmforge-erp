import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { Mail } from 'lucide-react';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!value) return toast.error('Enter the email address you sign in with');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return toast.error('That is not an email address. Signed in with a phone number or roll number? Ask the school office to reset your password.');
    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email: value });
      setSent(true);
    } catch (err) {
      toast.error(err?.response?.data?.message || (err?.response ? 'The reset link could not be sent. Try again in a minute.' : 'No internet connection. Connect and try again.'));
    } finally { setLoading(false); }
  };

  return (
    <div style={{ minHeight:'100vh', background:'#F8FAFC', display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
      <div style={{ width:'100%', maxWidth:400, background:'#fff', borderRadius:16, padding:40, boxShadow:'0 4px 30px rgba(0,0,0,0.08)', textAlign:'center' }}>
        <div style={{ width:64, height:64, background:'#DBEAFE', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 20px' }}>
          <Mail size={28} color="#2563EB" />
        </div>
        <h1 style={{ fontSize:22, fontWeight:800, color:'#1E3A5F', margin:'0 0 8px' }}>Forgot Password?</h1>
        <p style={{ color:'#64748B', marginBottom:28, fontSize:14 }}>Enter the email address you sign in with, and we&apos;ll send a link to set a new password.</p>
        {sent ? (
          <div role="status" style={{ padding:16, background:'#dcfce7', borderRadius:10, color:'#15803d', fontSize:14, textAlign:'left' }}>
            ✅ If an account uses <strong>{email.trim().toLowerCase()}</strong>, a reset link is on its way. Check the inbox (and the spam folder). The link works for a limited time.
          </div>
        ) : (
          <form onSubmit={submit} style={{ display:'flex', flexDirection:'column', gap:16 }}>
            <div style={{ textAlign:'left' }}>
              <label className="form-label" htmlFor="fp-email">Email Address</label>
              <input id="fp-email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false} className="form-input" type="email" placeholder="admin@school.com" value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary btn-lg" disabled={loading} style={{ width:'100%', justifyContent:'center' }}>
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>
        )}
        <p style={{ marginTop:16, fontSize:12.5, color:'#64748B', background:'#F8FAFC', border:'1px solid #E2E8F0', borderRadius:10, padding:'10px 12px', textAlign:'left' }}>
          Parents, students and staff who sign in with a <strong>phone number</strong> or <strong>roll number</strong>: ask the school office. An admin can set a new password in Portal Management.
        </p>
        <p style={{ marginTop:20, fontSize:13, color:'#64748B' }}>
          <Link to="/login" style={{ color:'#2563EB' }}>← Back to Login</Link>
        </p>
      </div>
    </div>
  );
}
