/**
 * IlmForge — the page a school sees when it cannot sign in: subscription
 * ended, free trial ended, suspended, or not activated yet. The sign-in
 * check (backend auth.middleware) sends the reason; api/client.js brings
 * the user here with it.
 */
import { Link, useSearchParams } from 'react-router-dom';

const SUPPORT = { phone: '0346-5146609', intl: '923465146609' };

const KINDS = {
  LICENSE_EXPIRED: {
    icon: '⏳', title: 'Subscription ended', color: '#b45309', box: '#fffbeb', border: '#fde68a', text: '#78350f',
    fallback: 'Your Daffodils ERP subscription has ended.',
    next: 'Renew it and everyone signs in again with the same passwords.',
    ask: (s) => `Assalam o Alaikum. Please renew Daffodils ERP for ${s}.`,
  },
  TRIAL_EXPIRED: {
    icon: '⏳', title: 'Free trial ended', color: '#b45309', box: '#fffbeb', border: '#fde68a', text: '#78350f',
    fallback: 'Your free trial has ended.',
    next: 'Choose a plan to keep using Daffodils ERP.',
    ask: (s) => `Assalam o Alaikum. Our Daffodils ERP trial has ended. We would like to choose a plan for ${s}.`,
  },
  SCHOOL_INACTIVE: {
    icon: '🕓', title: 'Account not active yet', color: '#1d4ed8', box: '#eff6ff', border: '#bfdbfe', text: '#1e3a8a',
    fallback: 'Your school account is not active yet.',
    next: 'Daffodils ERP support activates it.',
    ask: (s) => `Assalam o Alaikum. Please activate Daffodils ERP for ${s}.`,
  },
  SCHOOL_SUSPENDED: {
    icon: '🔒', title: 'Account suspended', color: '#dc2626', box: '#fef2f2', border: '#fecaca', text: '#7f1d1d',
    fallback: 'Your school account has been suspended.',
    next: 'Contact Daffodils ERP support to reactivate it.',
    ask: (s) => `Assalam o Alaikum. Our Daffodils ERP account (${s}) is suspended. Please help us reactivate it.`,
  },
};

export default function SuspendedPage() {
  const [params] = useSearchParams();
  const kind = KINDS[params.get('code')] || KINDS.SCHOOL_SUSPENDED;
  const reason = params.get('reason') || kind.fallback;
  const detail = params.get('detail');
  const school = params.get('school');
  const id = params.get('id');
  const who = school ? `${school}${id ? ` (ID ${id})` : ''}` : 'our school';
  const whatsapp = `https://wa.me/${SUPPORT.intl}?text=${encodeURIComponent(kind.ask(who))}`;

  return (
    <div style={{ minHeight:'100vh', background:'linear-gradient(135deg,#1B2F6E 0%,#0073b7 100%)', display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
      <main style={{ background:'white', borderRadius:20, padding:'40px 34px', maxWidth:480, width:'100%', textAlign:'center', boxShadow:'0 24px 60px rgba(0,0,0,0.2)' }}>

        <div style={{ fontSize:56, marginBottom:12 }} aria-hidden="true">{kind.icon}</div>

        <h1 style={{ fontSize:25, fontWeight:900, color:kind.color, margin:'0 0 6px', fontFamily:"'Poppins','Inter',sans-serif" }}>
          {kind.title}
        </h1>
        {school && <div style={{ fontSize:14, fontWeight:700, color:'#1e3a5f', marginBottom:16 }}>{school}</div>}

        <div style={{ background:kind.box, border:`1px solid ${kind.border}`, borderRadius:10, padding:'14px 16px', marginBottom:14, fontSize:14, color:kind.text, lineHeight:1.6 }}>
          <div style={{ fontWeight:700 }}>{reason}</div>
          {detail && <div style={{ marginTop:4 }}>{detail}</div>}
        </div>

        <p style={{ fontSize:13.5, color:'#475569', margin:'0 0 20px', lineHeight:1.6 }}>
          <strong style={{ color:'#15803d' }}>Your school&apos;s records are safe</strong> — nothing has been deleted.<br/>
          {kind.next}
        </p>

        <a href={whatsapp} target="_blank" rel="noreferrer"
          style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:10, padding:'14px 20px', background:'#15803d', borderRadius:12, textDecoration:'none', color:'white', fontWeight:800, fontSize:15, marginBottom:12, boxShadow:'0 4px 12px rgba(21,128,61,0.3)' }}>
          <span style={{ fontSize:20 }} aria-hidden="true">💬</span>
          WhatsApp Daffodils ERP: {SUPPORT.phone}
        </a>

        <a href={`tel:+${SUPPORT.intl}`}
          style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8, padding:'10px', background:'#eff6ff', border:'1px solid #bfdbfe', borderRadius:10, textDecoration:'none', color:'#1d4ed8', fontWeight:600, fontSize:14, marginBottom:20 }}>
          <span aria-hidden="true">📞</span> Call: {SUPPORT.phone}
        </a>

        <Link to="/login"
          style={{ display:'block', padding:'11px', background:'#f1f5f9', borderRadius:10, textDecoration:'none', color:'#374151', fontWeight:600, fontSize:13 }}>
          ← Back to sign in
        </Link>

        <div style={{ marginTop:20, fontSize:12, color:'#94a3b8' }}>
          Daffodils ERP — School Management System
        </div>
      </main>
    </div>
  );
}
