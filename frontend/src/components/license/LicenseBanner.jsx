import { useQuery } from '@tanstack/react-query';
import api from '../../api/client';
import { useState } from 'react';
import { X, Key } from 'lucide-react';
import useAuthStore from '../../store/auth.store';

// Online, the subscription is the school's business: only its admins see it.
const OWNERS = ['super_admin', 'admin'];

export default function LicenseBanner() {
  const [dismissed, setDismissed] = useState(false);
  const role = useAuthStore((s) => s.user?.role);

  const { data } = useQuery({
    queryKey: ['license-status'],
    queryFn: () => api.get('/license/status').then(r => r.data.data),
    staleTime: 60 * 60 * 1000, // 1 hour
    retry: false,
  });

  if (!data || dismissed || !data.expiry) return null;
  const cloud = data.mode === 'cloud';
  if (cloud && !OWNERS.includes(role)) return null;

  const daysLeft = data.daysLeft;
  if (daysLeft === null || daysLeft > 30) return null;

  // Online, daysLeft counts calendar days (0 = ends today); a school past its
  // end date cannot sign in to see this at all.
  const isExpired  = cloud ? daysLeft < 0 : daysLeft <= 0;
  const isCritical = daysLeft <= 7;

  const bg      = isExpired ? '#fef2f2' : isCritical ? '#fff7ed' : '#fefce8';
  const border  = isExpired ? '#fecaca' : isCritical ? '#fed7aa' : '#fde68a';
  const color   = isExpired ? '#dc2626' : isCritical ? '#c2410c' : '#92400e';
  const icon    = isExpired ? '❌' : isCritical ? '🔴' : '⚠️';
  const when    = data.expiryText || data.expiry;
  const msg     = cloud
    ? (daysLeft === 0
      ? `Your Daffodils ERP subscription ends today (${when}). Renew it so nobody is locked out tomorrow.`
      : `Your Daffodils ERP subscription ends ${daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`}, on ${when}. Renew it to keep everyone signed in.`)
    : isExpired
      ? 'Your license has expired! The app will stop working. Please contact Daffodils ERP.'
      : `License expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${data.expiry})`;

  return (
    <div style={{
      background: bg, border: `1px solid ${border}`, borderRadius: 8,
      padding: '10px 16px', margin: '8px 16px 0',
      display: 'flex', alignItems: 'center', gap: 10,
      fontSize: 13, color,
    }}>
      <span style={{ fontSize: 16 }}>{icon}</span>
      <span style={{ flex: 1, fontWeight: 600 }}>{msg}</span>
      <a
        href={`https://wa.me/923465146609?text=${encodeURIComponent('Assalam o Alaikum. Please renew our Daffodils ERP subscription' + (when ? ` (it ends on ${when}).` : '.'))}`}
        target="_blank" rel="noreferrer"
        style={{
          background: color, color: 'white', padding: '5px 12px',
          borderRadius: 6, fontSize: 12, fontWeight: 700,
          textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4,
          whiteSpace: 'nowrap',
        }}
      >
        <Key size={12} /> Renew Now
      </a>
      {!isExpired && (
        <button aria-label="Close" onClick={() => setDismissed(true)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color, padding: 2 }}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}
