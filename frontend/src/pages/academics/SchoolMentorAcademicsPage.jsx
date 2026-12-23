/**
 * IlmForge — School Mentor Academics Module (Complete Rewrite + Onboarding/Animations)
 * URL: /academics
 * Matches School Mentor UI exactly per screenshots:
 *   Tab 1: Scheme of Studies → Textbooks | Calendar → Academic Calendar | Activity Calendar
 *   Tab 2: Lesson Plans → Session & Term Setting | Term Breakup | Create Lesson Plan | View Lesson Plan
 *
 * v4.0 — Onboarding wizard, animated tab switching, month progress indicator,
 *         AI sparkle button, animated calendar date cards, staggered textbook rows
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import useAuthStore from '../../store/auth.store';
import { confirmAction } from '../../components/ui/dialogs';
import {
  Trash2, X, Eye, Bell, FileText, Plus, Edit2, Save,
} from 'lucide-react';

/* ── Constants ── */
const TEAL  = '#1B2F6E';
const NAVY  = '#1B2F6E';
const RED   = '#DC2626';

/* DEFAULT_KEY_DATES removed: key dates come from the school calendar API. */

const ICON_COLORS = {
  blue:   '#2563EB',
  green:  '#16A34A',
  yellow: '#D97706',
  purple: '#7C3AED',
  teal:   TEAL,
  red:    RED,
};

/* ── Shared Styles ── */
const inp = {
  width: '100%', padding: '8px 12px', borderRadius: 6,
  border: '1px solid #D1D5DB', fontSize: 13, boxSizing: 'border-box',
  outline: 'none', background: '#fff',
};

const mainTabBtn = (active) => ({
  padding: '10px 22px', fontWeight: active ? 700 : 500, fontSize: 14,
  border: 'none',
  borderBottom: active ? `3px solid ${NAVY}` : '3px solid transparent',
  background: 'none',
  color: active ? NAVY : '#64748b',
  cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap',
});

const subTabBtn = (active) => ({
  padding: '7px 16px', fontWeight: 600, fontSize: 12,
  borderRadius: 6, border: `1.5px solid ${TEAL}`,
  background: active ? TEAL : 'transparent',
  color: active ? '#fff' : TEAL,
  cursor: 'pointer', transition: 'all .13s', whiteSpace: 'nowrap',
});

/* ── Helpers ── */
function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    .replace(/(\d+)/, (m) => {
      const n = parseInt(m);
      const s = ['th','st','nd','rd'];
      const v = n % 100;
      return n + (s[(v-20)%10] || s[v] || s[0]);
    });
}

function getIconColor(icon) {
  return ICON_COLORS[icon] || TEAL;
}

function exportKeyDatesWord(keyDates, schoolName = 'School Mentor Demo') {
  const firstTerm  = keyDates['1st Term'] || [];
  const secondTerm = keyDates['2nd Term'] || [];

  const makeRows = (items, offset = 0) =>
    items.map((d, i) =>
      `<tr>
        <td style="padding:8px;border:1px solid #000;text-align:center;">${offset + i + 1}</td>
        <td style="padding:8px;border:1px solid #000;">${d.event}</td>
        <td style="padding:8px;border:1px solid #000;">${formatDate(d.date)}</td>
      </tr>`
    ).join('');

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
  <style>
    body{font-family:Arial,sans-serif;margin:40px;color:#000}
    .school-header{display:flex;justify-content:space-between;margin-bottom:24px;font-size:12px;padding-bottom:10px;border-bottom:2px solid #000}
    h2{text-align:center;font-size:18px;margin-bottom:24px}
    .term-header{text-align:center;font-weight:bold;font-size:14px;text-decoration:underline;margin:20px 0 8px}
    table{width:100%;border-collapse:collapse;margin-bottom:16px}
    th{background:#f0f0f0;font-weight:bold;padding:8px;border:1px solid #000;text-align:left}
    @media print{body{margin:20px}}
  </style></head><body>
  <div class="school-header">
    <div><strong>School Name :</strong> ${schoolName}</div>
    <div><strong>Address :</strong> School Mentor, Floor 3-5, Bahria Town Islamabad</div>
  </div>
  <h2>Key Dates of An Academic Calendar</h2>
  <div class="term-header">1st Term</div>
  <table>
    <tr><th>Sr. No</th><th>Heading / Events</th><th>Date / Detail</th></tr>
    ${makeRows(firstTerm, 0)}
  </table>
  <div class="term-header">2nd Term</div>
  <table>
    <tr><th>Sr. No</th><th>Heading / Events</th><th>Date / Detail</th></tr>
    ${makeRows(secondTerm, firstTerm.length)}
  </table>
  <script>window.onload=function(){window.print();}<\/script>
  </body></html>`;

  const w = window.open('', '_blank', 'width=900,height=700');
  if (w) { w.document.write(html); w.document.close(); }
}

function exportKeyDatesPDF(keyDates) {
  exportKeyDatesWord(keyDates);
}

/* ═══════════════════════════════════════════════════════════════
   ONBOARDING MODAL
═══════════════════════════════════════════════════════════════ */
function OnboardingModal({ onClose }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)',
      backdropFilter: 'blur(8px)', zIndex: 1000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    }}>
      <div style={{
        background: 'rgba(255,255,255,0.95)', backdropFilter: 'blur(20px)',
        borderRadius: 24, padding: 40, maxWidth: 520, width: '100%', textAlign: 'center',
        animation: 'scaleIn 0.3s ease-out',
        boxShadow: '0 25px 80px rgba(27,47,110,0.25)',
      }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>📚</div>
        <h2 style={{ fontSize: 24, fontWeight: 800, color: '#1B2F6E', margin: '0 0 8px' }}>
          Academics Module
        </h2>
        <p style={{ color: '#64748b', fontSize: 14, lineHeight: 1.7, margin: '0 0 24px' }}>
          Manage your school's complete academic structure —
          from lesson plans and scheme of studies to academic calendar and textbooks.
        </p>
        <div style={{
          display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12,
          marginBottom: 24, textAlign: 'left',
        }}>
          {[
            { icon: '📋', title: 'Scheme of Studies', desc: 'Monthly teaching plans per subject' },
            { icon: '📖', title: 'Lesson Plans',       desc: 'AI-powered lesson planning'        },
            { icon: '📅', title: 'Academic Calendar',  desc: 'Key dates and events'              },
            { icon: '📚', title: 'Textbooks',          desc: 'Per class textbook management'     },
          ].map(f => (
            <div key={f.title} style={{
              background: '#f8fafc', borderRadius: 12, padding: '12px 14px',
              border: '1px solid #e2e8f0', display: 'flex', gap: 10, alignItems: 'flex-start',
            }}>
              <span style={{ fontSize: 24 }}>{f.icon}</span>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#1e3a5f' }}>{f.title}</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{f.desc}</div>
              </div>
            </div>
          ))}
        </div>
        <button
          onClick={onClose}
          style={{
            background: 'linear-gradient(135deg,#1B2F6E,#0073b7)',
            color: 'white', border: 'none', borderRadius: 999,
            padding: '12px 32px', fontSize: 15, fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 4px 15px rgba(27,47,110,0.3)',
          }}
        >
          Get Started →
        </button>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MONTH PROGRESS — visual 12-month circles
═══════════════════════════════════════════════════════════════ */
function MonthProgress({ months }) {
  const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const currentMonth = new Date().getMonth(); // 0-indexed

  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '12px 0', alignItems: 'center' }}>
      {MONTH_LABELS.map((m, i) => {
        const filled  = months?.[i]?.topics;
        const isCurr  = i === currentMonth;
        return (
          <div
            key={m}
            title={m}
            className={isCurr && !filled ? 'pulse' : undefined}
            style={{
              width: 32, height: 32, borderRadius: '50%',
              background: filled
                ? 'linear-gradient(135deg,#1B2F6E,#0073b7)'
                : 'transparent',
              border: filled
                ? 'none'
                : isCurr
                  ? '2.5px solid #0073b7'
                  : '2px dashed #cbd5e1',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 10, color: filled ? 'white' : isCurr ? '#0073b7' : '#94a3b8',
              fontWeight: 700, cursor: 'default',
              transition: 'all 0.2s',
            }}
          >
            {filled ? '✓' : m.slice(0, 1)}
          </div>
        );
      })}
      <span style={{ fontSize: 11, color: '#64748b', alignSelf: 'center', marginLeft: 6 }}>
        {months?.filter(m => m?.topics).length || 0}/12 months filled
      </span>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   GREEN CIRCLE S.NO BADGE
═══════════════════════════════════════════════════════════════ */
function GreenBadge({ n }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 28, height: 28, borderRadius: '50%',
      background: '#dbeafe', color: '#065F46',
      fontSize: 12, fontWeight: 700,
    }}>
      #{n}
    </span>
  );
}

/* ═══════════════════════════════════════════════════════════════
   KEY DATE CARD (original compact style)
═══════════════════════════════════════════════════════════════ */
function KeyDateCard({ d }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 180 }}>
      <div style={{
        width: 36, height: 36, borderRadius: 8,
        background: getIconColor(d.icon),
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 16, flexShrink: 0,
      }}>
        📖
      </div>
      <div>
        <div style={{ fontWeight: 700, fontSize: 13, color: NAVY }}>{formatDate(d.date)}</div>
        <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{d.event}</div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ACADEMIC CALENDAR TAB
═══════════════════════════════════════════════════════════════ */
/* Key dates are school data held in HolidayEvent via /api/v1/calendar.
   They used to live in this browser's localStorage, seeded with a fixed
   demo timetable ("1st Term Starting date — 2 March 2026"), so every school
   saw the same invented calendar, only the person who typed a date could see
   it, and clearing site data erased it. The term each date belongs to is
   carried in the event's notes field. */
const CALENDAR_TERMS = ['1st Term', '2nd Term', '3rd Term'];

function AcademicCalendarTab() {
  const qc = useQueryClient();
  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({ term: '1st Term', event: '', date: '' });

  const { data: rawEvents = [], isLoading: datesLoading, isError: datesError } = useQuery({
    queryKey: ['academic-key-dates'],
    queryFn: () => api.get('/calendar/events').then(r => r.data?.data || []),
  });

  const termOf = (notes) => {
    try { const n = JSON.parse(notes || '{}'); if (n.term) return n.term; } catch { /* plain note */ }
    return '1st Term';
  };

  // Group the school's calendar entries under their term for display.
  const keyDates = {};
  for (const term of CALENDAR_TERMS) keyDates[term] = [];
  for (const e of rawEvents) {
    const term = termOf(e.notes);
    (keyDates[term] = keyDates[term] || []).push({
      id: e.id,
      event: e.title,
      date: String(e.startDate || '').slice(0, 10),
      icon: 'teal',
    });
  }
  for (const term of Object.keys(keyDates)) {
    keyDates[term].sort((a, b) => a.date.localeCompare(b.date));
  }

  const refresh = () => qc.invalidateQueries({ queryKey: ['academic-key-dates'] });

  const addMut = useMutation({
    mutationFn: (body) => api.post('/calendar/holidays', body).then(r => r.data),
    onSuccess: () => {
      toast.success('Key date added');
      setEditForm({ term: '1st Term', event: '', date: '' });
      setShowEditModal(false);
      refresh();
    },
    onError: (e) => toast.error(e?.response?.data?.message || 'Could not add this key date'),
  });

  const removeMut = useMutation({
    mutationFn: (id) => api.delete(`/calendar/holidays/${id}`).then(r => r.data),
    onSuccess: () => { toast.success('Removed'); refresh(); },
    onError: (e) => toast.error(e?.response?.data?.message || 'Could not remove this key date'),
  });

  const addEntry = () => {
    if (!editForm.event.trim() || !editForm.date) {
      toast.error('Event name and date are required');
      return;
    }
    addMut.mutate({
      title: editForm.event.trim(),
      eventType: 'event',
      startDate: editForm.date,
      notes: JSON.stringify({ term: editForm.term }),
    });
  };

  const removeEntry = (_term, id) => removeMut.mutate(id);

  const schoolName = localStorage.getItem('registeredSchoolName') || 'School';

  /* The strip used to be five hardcoded dates. It now shows the school's own
     next five upcoming entries, and simply stays empty until they add some. */
  const CARD_COLORS = ['#1B2F6E', '#0073b7', '#7c3aed', '#059669', '#D97706'];
  const today = new Date().toISOString().slice(0, 10);
  const dateCards = rawEvents
    .filter(e => String(e.startDate || '').slice(0, 10) >= today)
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)))
    .slice(0, 5)
    .map((e, i) => ({
      label: e.title,
      date: new Date(e.startDate).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' }),
      icon: '📅',
      color: CARD_COLORS[i % CARD_COLORS.length],
    }));

  return (
    <div>
      {/* Animated horizontal key-date cards */}
      <div style={{
        display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8, marginBottom: 20,
      }}>
        {dateCards.map((d, i) => (
          <div
            key={d.label}
            style={{
              background: `linear-gradient(135deg, ${d.color}, ${d.color}cc)`,
              color: 'white', borderRadius: 16, padding: '16px 20px', minWidth: 160,
              animation: `ilm-fade-in 0.3s ease-out ${i * 80}ms both`,
              cursor: 'pointer', transition: 'transform 0.2s',
              boxShadow: '0 4px 15px rgba(0,0,0,0.15)',
              flexShrink: 0,
            }}
            onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; }}
            onMouseLeave={e => { e.currentTarget.style.transform = ''; }}
          >
            <div style={{ fontSize: 28, marginBottom: 8 }}>{d.icon}</div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{d.label}</div>
            <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4 }}>{d.date}</div>
          </div>
        ))}
      </div>

      {/* Card */}
      <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
        {/* Card Header */}
        <div style={{ background: TEAL, padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 800, fontSize: 16, color: '#fff', letterSpacing: '0.3px' }}>Key Dates</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => exportKeyDatesPDF(keyDates)}
              style={{ background: RED, color: '#fff', border: 'none', borderRadius: 5, padding: '5px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              <FileText size={13} /> PDF
            </button>
            <button
              onClick={() => exportKeyDatesWord(keyDates, schoolName)}
              style={{ background: '#fff', color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 5, padding: '5px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              <FileText size={13} /> Word
            </button>
            <button
              onClick={() => setShowEditModal(true)}
              style={{ background: 'transparent', color: '#fff', border: '1.5px solid rgba(255,255,255,0.6)', borderRadius: 5, padding: '5px 14px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              <Edit2 size={13} /> Edit
            </button>
          </div>
        </div>

        {/* Card Body */}
        <div style={{ padding: 24 }}>
          {Object.entries(keyDates).map(([term, dates]) => (
            <div key={term} style={{ marginBottom: 28 }}>
              {/* Term Divider */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                <div style={{ flex: 1, height: 1, background: '#E2E8F0' }} />
                <span style={{ fontWeight: 700, fontSize: 13, color: '#374151', whiteSpace: 'nowrap', padding: '0 4px' }}>
                  {term}
                </span>
                <div style={{ flex: 1, height: 1, background: '#E2E8F0' }} />
              </div>

              {/* Date Cards */}
              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                {dates.length === 0 && (
                  <div style={{ color: '#94A3B8', fontSize: 13, fontStyle: 'italic' }}>No dates added for {term}</div>
                )}
                {dates.map(d => (
                  <div key={d.id} style={{ position: 'relative' }}>
                    <KeyDateCard d={d} />
                    <button
                      onClick={() => removeEntry(term, d.id)}
                      title="Remove"
                      style={{
                        position: 'absolute', top: -6, right: -8,
                        width: 18, height: 18, borderRadius: '50%',
                        background: '#FEE2E2', color: RED,
                        border: 'none', cursor: 'pointer',
                        fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Edit / Add Modal */}
      {showEditModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
          onClick={e => { if (e.target === e.currentTarget) setShowEditModal(false); }}
        >
          <div style={{ background: '#fff', borderRadius: 12, padding: 28, width: '100%', maxWidth: 460, boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: NAVY }}>Add Key Date</h2>
              <button aria-label="Close" onClick={() => setShowEditModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label htmlFor="sma-kd-term" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Term</label>
                <select id="sma-kd-term" style={inp} value={editForm.term} onChange={e => setEditForm(f => ({ ...f, term: e.target.value }))}>
                  <option value="1st Term">1st Term</option>
                  <option value="2nd Term">2nd Term</option>
                </select>
              </div>
              <div>
                <label htmlFor="sma-kd-event" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Event Name *</label>
                <input id="sma-kd-event" style={inp} placeholder="e.g. 2nd Monthlies" value={editForm.event} onChange={e => setEditForm(f => ({ ...f, event: e.target.value }))} />
              </div>
              <div>
                <label htmlFor="sma-kd-date" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Date *</label>
                <input id="sma-kd-date" type="date" style={inp} value={editForm.date} onChange={e => setEditForm(f => ({ ...f, date: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
              <button
                onClick={() => setShowEditModal(false)}
                style={{ padding: '8px 18px', borderRadius: 6, border: '1.5px solid #D1D5DB', background: '#fff', color: '#374151', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
              >
                Cancel
              </button>
              <button
                onClick={addEntry}
                style={{ padding: '8px 18px', borderRadius: 6, border: 'none', background: TEAL, color: '#fff', cursor: 'pointer', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Save size={14} /> Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ACTIVITY CALENDAR TAB
═══════════════════════════════════════════════════════════════ */
function ActivityCalendarTab() {
  const [activities] = useState([
    { id: 1, event: 'Annual Sports Day',         date: '2026-03-15', category: 'Sports'   },
    { id: 2, event: 'Science Exhibition',         date: '2026-04-20', category: 'Academic' },
    { id: 3, event: 'Quran Competition',          date: '2026-05-10', category: 'Islamic'  },
    { id: 4, event: 'Farewell Party (Grade X)',   date: '2026-06-15', category: 'Social'   },
    { id: 5, event: 'Back to School Drive',       date: '2026-09-05', category: 'Academic' },
    { id: 6, event: 'Debate Competition',         date: '2026-11-20', category: 'Academic' },
  ]);

  const CATEGORY_COLORS = {
    Sports: '#2563EB', Academic: TEAL, Islamic: '#D97706', Social: '#7C3AED',
  };

  return (
    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
      <div style={{ background: TEAL, padding: '14px 20px' }}>
        <span style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>Activity Calendar</span>
      </div>
      <div style={{ padding: 20 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#F8FAFC' }}>
              <th style={{ padding: '10px 12px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>Sr.</th>
              <th style={{ padding: '10px 12px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>Event</th>
              <th style={{ padding: '10px 12px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>Date</th>
              <th style={{ padding: '10px 12px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>Category</th>
            </tr>
          </thead>
          <tbody>
            {activities.map((a, i) => (
              <tr key={a.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                <td style={{ padding: '10px 12px', fontSize: 13, color: '#94A3B8' }}>{i + 1}</td>
                <td style={{ padding: '10px 12px', fontSize: 13, fontWeight: 600, color: NAVY }}>{a.event}</td>
                <td style={{ padding: '10px 12px', fontSize: 13, color: '#374151' }}>{formatDate(a.date)}</td>
                <td style={{ padding: '10px 12px' }}>
                  <span style={{
                    padding: '3px 10px', borderRadius: 20,
                    background: (CATEGORY_COLORS[a.category] || TEAL) + '1A',
                    color: CATEGORY_COLORS[a.category] || TEAL,
                    fontSize: 11, fontWeight: 700,
                  }}>
                    {a.category}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   CALENDAR TAB (Academic Calendar | Activity Calendar)
═══════════════════════════════════════════════════════════════ */
function CalendarTab() {
  const [calSub, setCalSub] = useState('academic');
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        <button style={subTabBtn(calSub === 'academic')} onClick={() => setCalSub('academic')}>Academic Calendar</button>
        <button style={subTabBtn(calSub === 'activity')} onClick={() => setCalSub('activity')}>Activity Calendar</button>
      </div>
      {calSub === 'academic' && <AcademicCalendarTab />}
      {calSub === 'activity' && <ActivityCalendarTab />}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   TEXTBOOKS EXPANDED — shows textbooks for a class
   Kept with the school (GET/PUT /classes/:id/textbooks). They used to be in
   this browser's localStorage only; what it held is moved over once.
═══════════════════════════════════════════════════════════════ */
function TextbooksExpanded({ classId, className }) {
  const legacyKey = `sm_textbooks_${classId}`;
  const qc = useQueryClient();
  const role = useAuthStore(s => s.user?.role);
  const canEdit = ['admin', 'super_admin'].includes(role);
  const { data: books = [], isLoading, error } = useQuery({
    queryKey: ['textbooks', classId],
    queryFn: () => api.get(`/classes/${classId}/textbooks`).then(r => r.data.data || []),
  });
  const saveList = useMutation({
    mutationFn: (list) => api.put(`/classes/${classId}/textbooks`, { books: list }).then(r => r.data.data),
    onSuccess: (data) => qc.setQueryData(['textbooks', classId], data),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ subject: '', title: '', publisher: '', edition: '' });

  // What this browser kept before: moved to the server once, if the class has none there yet.
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current || isLoading || error || !canEdit || books.length) return;
    let local = null;
    try { local = JSON.parse(localStorage.getItem(legacyKey) || 'null'); } catch { local = null; }
    if (!Array.isArray(local) || !local.some(b => String(b?.title || '').trim())) return;
    moved.current = true;
    saveList.mutate(local.filter(b => String(b?.title || '').trim()), {
      onSuccess: () => { try { localStorage.removeItem(legacyKey); } catch { /* blocked */ } },
    });
  }, [isLoading, error, books.length, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const store = async (list, done) => {
    try {
      await saveList.mutateAsync(list);
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'It could not be saved. Try again.');
      return false;
    }
  };

  const addBook = async () => {
    if (saveList.isPending) return;
    if (!form.title.trim()) { toast.error('Title is required'); return; }
    if (await store([...books, { subject: form.subject, title: form.title, publisher: form.publisher, edition: form.edition }], 'Textbook added')) {
      setForm({ subject: '', title: '', publisher: '', edition: '' });
      setShowAdd(false);
    }
  };

  const removeBook = async (id) => {
    if (saveList.isPending) return;
    if (!(await confirmAction({ title: 'Remove this textbook from the list?', confirmLabel: 'Remove', danger: true }))) return;
    store(books.filter(b => b.id !== id), 'Removed');
  };

  return (
    <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 16, margin: '4px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <span style={{ fontWeight: 700, fontSize: 13, color: NAVY }}>Textbooks — {className}</span>
        {canEdit && (
        <button
          onClick={() => setShowAdd(s => !s)}
          style={{ background: '#eff6ff', color: TEAL, border: `1px solid ${TEAL}40`, borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontWeight: 600, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
        >
          <Plus size={13} /> Add Textbook
        </button>
        )}
      </div>

      {/* Add form */}
      {showAdd && canEdit && (
        <div style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, marginBottom: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 10 }}>
            <div>
              <label htmlFor={`sma-book-subject-${classId}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 3 }}>Subject</label>
              <input id={`sma-book-subject-${classId}`} style={inp} placeholder="e.g. Mathematics" value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} />
            </div>
            <div>
              <label htmlFor={`sma-book-title-${classId}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 3 }}>Title *</label>
              <input id={`sma-book-title-${classId}`} style={inp} placeholder="e.g. Oxford English Book 1" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
            </div>
            <div>
              <label htmlFor={`sma-book-publisher-${classId}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 3 }}>Publisher</label>
              <input id={`sma-book-publisher-${classId}`} style={inp} placeholder="e.g. OUP" value={form.publisher} onChange={e => setForm(f => ({ ...f, publisher: e.target.value }))} />
            </div>
            <div>
              <label htmlFor={`sma-book-edition-${classId}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 3 }}>Edition</label>
              <input id={`sma-book-edition-${classId}`} style={inp} placeholder="e.g. 2024" value={form.edition} onChange={e => setForm(f => ({ ...f, edition: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button onClick={() => setShowAdd(false)} style={{ padding: '6px 14px', borderRadius: 6, border: '1.5px solid #D1D5DB', background: '#fff', color: '#374151', cursor: 'pointer', fontWeight: 600, fontSize: 12 }}>Cancel</button>
            <button onClick={addBook} disabled={saveList.isPending} style={{ padding: '6px 14px', borderRadius: 6, border: 'none', background: TEAL, color: '#fff', cursor: 'pointer', fontWeight: 700, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Save size={12} /> {saveList.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div style={{ textAlign: 'center', padding: '20px 0', color: '#94A3B8', fontSize: 13 }}>Loading…</div>
      ) : error ? (
        <div style={{ textAlign: 'center', padding: '20px 0', color: RED, fontSize: 13 }}>
          {error.response?.data?.message || 'The textbooks could not be loaded.'}
        </div>
      ) : books.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '20px 0', color: '#94A3B8', fontSize: 13, fontStyle: 'italic' }}>
          {canEdit ? 'No textbooks added yet. Click "Add Textbook" to add.' : 'No textbooks have been listed for this class yet.'}
        </div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#EFF6FF' }}>
              {['Sr.', 'Subject', 'Title', 'Publisher', 'Edition', ''].map(h => (
                <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {books.map((b, i) => (
              <tr key={b.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                <td style={{ padding: '8px 10px', color: '#94A3B8' }}>{i + 1}</td>
                <td style={{ padding: '8px 10px', color: '#374151' }}>{b.subject}</td>
                <td style={{ padding: '8px 10px', fontWeight: 600, color: NAVY }}>{b.title}</td>
                <td style={{ padding: '8px 10px', color: '#64748B' }}>{b.publisher}</td>
                <td style={{ padding: '8px 10px', color: '#64748B' }}>{b.edition}</td>
                <td style={{ padding: '8px 10px' }}>
                  {canEdit && (
                  <button aria-label="Delete"
                    onClick={() => removeBook(b.id)}
                    disabled={saveList.isPending}
                    style={{ background: '#FEE2E2', color: RED, border: 'none', borderRadius: 5, padding: '3px 7px', cursor: 'pointer', fontSize: 11 }}
                  >
                    <Trash2 size={11} />
                  </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   TEXTBOOKS TAB — shows classes list with expand ▼
   Animated stagger on expanded subject rows
═══════════════════════════════════════════════════════════════ */

function TextbooksTab() {
  const [expanded, setExpanded] = useState({});

  const { data: classes = [], isLoading } = useQuery({
    queryKey: ['classes-tb'],
    queryFn: () => api.get('/classes').then(r => r.data.data || []).catch(() => []),
  });

  // Each class's own subjects (Settings → Subjects). This tab listed the
  // same made-up five subjects for every class, with invented textbooks.
  const { data: allSubjects = [] } = useQuery({
    queryKey: ['subjects-all'],
    queryFn: () => api.get('/classes/subjects').then(r => r.data.data || []).catch(() => []),
  });
  const subjectsOf = (classId) => allSubjects.filter(x => x.classId === classId);

  const toggle = (id) => setExpanded(p => ({ ...p, [id]: !p[id] }));

  // The school's own classes only (made-up "Grade 1-5" rows used to show
  // when there were none, and led nowhere).
  const displayClasses = classes;

  return (
    <div style={{ background: 'white', borderRadius: 8, border: '1px solid #e5e7eb', overflow: 'hidden' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ background: '#f9fafb' }}>
            <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: 13, fontWeight: 700, color: '#374151', borderBottom: '1px solid #e5e7eb' }}>S. No.</th>
            <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: 13, fontWeight: 700, color: '#374151', borderBottom: '1px solid #e5e7eb' }}>Class</th>
            <th style={{ padding: '12px 16px', textAlign: 'center', fontSize: 13, fontWeight: 700, color: '#374151', borderBottom: '1px solid #e5e7eb' }}>Details</th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <tr>
              <td colSpan={3} style={{ padding: 32, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>Loading classes…</td>
            </tr>
          ) : !displayClasses.length ? (
            <tr>
              <td colSpan={3} style={{ padding: 32, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                No classes yet. Add your classes in School Settings → Classes, then their subjects and syllabus appear here.
              </td>
            </tr>
          ) : (
            displayClasses.map((cls, i) => {
              const subjects = subjectsOf(cls.id);
              return (
                <>
                  <tr key={cls.id} style={{ borderBottom: '1px solid #f3f4f6', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        width: 26, height: 26, borderRadius: '50%',
                        background: '#dbeafe', color: '#065F46',
                        fontSize: 11, fontWeight: 700, marginRight: 8,
                      }}>#</span>
                      {i + 1}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ color: TEAL, fontWeight: 600, marginRight: 6 }}>&lt;&gt;</span>
                      <span style={{ color: '#1f2937', fontSize: 14 }}>{cls.name}</span>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      <button
                        onClick={() => toggle(cls.id)}
                        style={{
                          background: 'none', border: '1px solid #e5e7eb',
                          borderRadius: 6, padding: '4px 10px',
                          cursor: 'pointer', color: '#3B82F6', fontSize: 16,
                        }}
                      >
                        {expanded[cls.id] ? '▲' : '▼'}
                      </button>
                    </td>
                  </tr>
                  {expanded[cls.id] && (
                    <tr key={`${cls.id}-exp`}>
                      <td colSpan={3} style={{ padding: 0, background: '#eff6ff' }}>
                        <div style={{ padding: '12px 24px' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                            <thead>
                              <tr style={{ background: '#dbeafe' }}>
                                <th style={{ padding: '8px 12px', textAlign: 'left', color: TEAL }}>S. No.</th>
                                <th style={{ padding: '8px 12px', textAlign: 'left', color: TEAL }}>Subject</th>
                                <th style={{ padding: '8px 12px', textAlign: 'left', color: TEAL }}>Code</th>
                                <th style={{ padding: '8px 12px', textAlign: 'left', color: TEAL }}>Exam marks</th>
                              </tr>
                            </thead>
                            <tbody>
                              {/* Animated stagger on expanded subject rows */}
                              {subjects.map((subj, si) => (
                                <tr
                                  key={si}
                                  style={{
                                    borderTop: '1px solid #dbeafe',
                                    animation: `ilm-fade-in 0.2s ease-out ${si * 60}ms both`,
                                  }}
                                >
                                  <td style={{ padding: '8px 12px' }}>{si + 1}</td>
                                  <td style={{ padding: '8px 12px', color: TEAL, fontWeight: 600 }}>{subj.name}</td>
                                  <td style={{ padding: '8px 12px', color: '#6b7280' }}>{subj.code || '—'}</td>
                                  <td style={{ padding: '8px 12px' }}>{subj.totalMarks}</td>
                                </tr>
                              ))}
                              {!subjects.length && (
                                <tr><td colSpan={4} style={{ padding: '10px 12px', color: '#6b7280' }}>No subjects for {cls.name} yet. Add them in School Settings → Subjects.</td></tr>
                              )}
                            </tbody>
                          </table>
                          {/* The class's books, kept with the school. This list
                              existed but was never shown on the Textbooks tab. */}
                          <div style={{ marginTop: 12 }}>
                            <TextbooksExpanded classId={cls.id} className={cls.name} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              );
            })
          )}
          {!isLoading && displayClasses.length === 0 && (
            <tr>
              <td colSpan={3} style={{ padding: 32, textAlign: 'center', color: '#9ca3af' }}>
                No classes found. Add classes in Settings → Classes.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SCHEME OF STUDIES TAB
   Includes MonthProgress demo
═══════════════════════════════════════════════════════════════ */
function SchemeOfStudiesTab() {
  const [sos, setSos] = useState('textbooks');
  const [showSchemeOnboarding, setShowSchemeOnboarding] = useState(
    !localStorage.getItem('scheme_visited')
  );

  // Demo months data for MonthProgress illustration
  const demoMonths = [
    { topics: true  }, // Jan
    { topics: true  }, // Feb
    { topics: true  }, // Mar
    { topics: false }, // Apr
    { topics: false }, // May
    { topics: false }, // Jun
    { topics: false }, // Jul
    { topics: false }, // Aug
    { topics: false }, // Sep
    { topics: false }, // Oct
    { topics: false }, // Nov
    { topics: false }, // Dec
  ];

  return (
    <div>
      {/* Scheme of Studies Onboarding */}
      {showSchemeOnboarding && (
        <div style={{
          position:'fixed', inset:0,
          background:'rgba(15,23,42,0.55)',
          backdropFilter:'blur(10px)',
          zIndex:2000, display:'flex',
          alignItems:'center', justifyContent:'center', padding:20
        }}>
          <div style={{
            background:'rgba(255,255,255,0.96)',
            backdropFilter:'blur(20px)',
            borderRadius:24, padding:'36px 32px',
            maxWidth:500, width:'100%',
            textAlign:'center',
            boxShadow:'0 25px 80px rgba(27,47,110,0.25)',
            animation:'scaleIn 0.3s ease-out',
          }}>
            <div style={{fontSize:64, marginBottom:12}}>📋</div>
            <h2 style={{fontSize:22, fontWeight:800, color:'#1B2F6E', margin:'0 0 8px'}}>
              Scheme of Studies
            </h2>
            <p style={{color:'#64748b', fontSize:14, lineHeight:1.7, margin:'0 0 24px'}}>
              Define the complete curriculum plan for each class — month by month, subject by subject.
            </p>
            {/* Monthly progress visual */}
            <div style={{display:'flex', gap:4, justifyContent:'center', marginBottom:20, flexWrap:'wrap'}}>
              {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, i) => (
                <div key={m} style={{
                  width:32, height:32, borderRadius:'50%',
                  background: i < 3
                    ? 'linear-gradient(135deg,#1B2F6E,#0073b7)'
                    : 'transparent',
                  border: i < 3 ? 'none' : '2px dashed #cbd5e1',
                  display:'flex', alignItems:'center', justifyContent:'center',
                  fontSize: i < 3 ? 12 : 10,
                  color: i < 3 ? 'white' : '#94a3b8',
                  fontWeight: 700,
                  animation:`ilm-fade-in 0.2s ease-out ${i*60}ms both`,
                }}>
                  {i < 3 ? '✓' : m.slice(0,1)}
                </div>
              ))}
            </div>
            <p style={{fontSize:12, color:'#94a3b8', margin:'0 0 20px'}}>
              Fill in topics month by month to track curriculum coverage
            </p>
            <div style={{display:'flex', gap:10, justifyContent:'center'}}>
              <button
                onClick={() => {
                  localStorage.setItem('scheme_visited', '1');
                  setShowSchemeOnboarding(false);
                }}
                style={{
                  background:'linear-gradient(135deg,#1B2F6E,#0073b7)',
                  color:'white', border:'none', borderRadius:999,
                  padding:'11px 28px', fontSize:14, fontWeight:700,
                  cursor:'pointer', boxShadow:'0 4px 16px rgba(27,47,110,0.35)'
                }}
              >
                Setup Curriculum →
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button style={subTabBtn(sos === 'textbooks')} onClick={() => setSos('textbooks')}>Textbooks</button>
        <button style={subTabBtn(sos === 'calendar')}  onClick={() => setSos('calendar')}>Calendar</button>
      </div>

      {/* Monthly Progress Indicator (always visible in Scheme of Studies) */}
      <div style={{
        background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0',
        padding: '14px 18px', marginBottom: 16,
        boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
      }}>
        <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 4 }}>
          📊 Monthly Teaching Plan Coverage
        </div>
        <MonthProgress months={demoMonths} />
      </div>

      {sos === 'textbooks' && <TextbooksTab />}
      {sos === 'calendar'  && <CalendarTab />}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   LESSON PLAN VIEW MODAL
═══════════════════════════════════════════════════════════════ */
/* SAMPLE_LESSON_PLAN removed: the view modal now renders the lesson plan
   that was actually selected, not a fixed sample. */

function LessonPlanViewModal({ plan, onClose }) {
  // The select-all / per-row checkbox state belonged to the hardcoded
  // worksheet table this modal used to show; it has no meaning for a real
  // lesson plan and is gone along with it.
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 20, overflowY: 'auto' }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 700, boxShadow: '0 20px 60px rgba(0,0,0,0.2)', margin: '20px auto' }}>
        {/* Modal Header */}
        <div style={{ padding: '16px 24px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 800, fontSize: 17, color: TEAL }}>Lesson Plan</span>
          <button aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280' }}><X size={20} /></button>
        </div>

        <div style={{ padding: 24 }}>
          {/* Info Chips Row 1 */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {[
              { icon: '📦', label: plan.class, sub: 'Class' },
              { icon: '📖', label: plan.subject, sub: 'Subject' },
              { icon: '📦', label: plan.unitNo, sub: 'Unit no.' },
            ].map(c => (
              <div key={c.sub} style={{ background: '#eff6ff', border: `1px solid ${TEAL}30`, borderRadius: 8, padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 16 }}>{c.icon}</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: TEAL }}>{c.label}</div>
                  <div style={{ fontSize: 11, color: '#64748B' }}>/ {c.sub}</div>
                </div>
              </div>
            ))}
          </div>
          {/* Info Chips Row 2 */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
            {[
              { icon: '📄', label: plan.unitName, sub: 'Unit name' },
              { icon: '⏰', label: plan.timeRequired, sub: 'Time required' },
            ].map(c => (
              <div key={c.sub} style={{ background: '#eff6ff', border: `1px solid ${TEAL}30`, borderRadius: 8, padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 16 }}>{c.icon}</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: TEAL }}>{c.label}</div>
                  <div style={{ fontSize: 11, color: '#64748B' }}>/ {c.sub}</div>
                </div>
              </div>
            ))}
          </div>


          {/* Real lesson-plan content. This modal previously rendered a fixed
              "Word / Opposite" worksheet with select-all checkboxes that
              belonged to a design mock-up, not to the plan being viewed. */}
          {plan.sections?.length ? plan.sections.map(([heading, body]) => (
            <div key={heading} style={{ marginBottom: 18 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 6, padding: '7px 10px', background: '#F8FAFC', borderRadius: 6, border: '1px solid #E2E8F0' }}>
                {heading}
              </div>
              <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, whiteSpace: 'pre-wrap', padding: '0 4px' }}>
                {body}
              </div>
            </div>
          )) : (
            <div style={{ padding: 28, textAlign: 'center', color: '#64748B', fontSize: 13, background: '#F8FAFC', borderRadius: 8, border: '1px dashed #CBD5E1' }}>
              This lesson plan has no detailed content saved yet.
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SESSION & TERM SETTING TAB
═══════════════════════════════════════════════════════════════ */
const TERMS_KEY = ['session-terms'];
const LEGACY_TERMS = 'sm_session_settings';
const useSessionTerms = () => useQuery({
  queryKey: TERMS_KEY,
  queryFn: () => api.get('/lesson-plans/terms').then(r => r.data.data || {}),
});

/* Kept with the school (GET/PUT /lesson-plans/terms) so every computer and
   teacher sees the same dates. They used to be saved in this browser only. */
function SessionTermSettingTab() {
  const qc = useQueryClient();
  const role = useAuthStore(s => s.user?.role);
  const canEdit = ['admin', 'super_admin'].includes(role);
  const { data, isLoading, error } = useSessionTerms();
  const EMPTY = { sessionName: '', sessionStart: '', sessionEnd: '', term1Start: '', term1End: '', term2Start: '', term2End: '' };
  const [form, setForm] = useState(EMPTY);
  const filled = useRef(false);
  useEffect(() => {
    if (!data || filled.current) return;
    filled.current = true;
    let local = null;
    if (!data.saved) { try { local = JSON.parse(localStorage.getItem(LEGACY_TERMS) || 'null'); } catch { local = null; } }
    const src = local && typeof local === 'object' ? local : data;
    setForm(Object.fromEntries(Object.keys(EMPTY).map(k => [k, src[k] || ''])));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: (body) => api.put('/lesson-plans/terms', body).then(r => r.data.data),
    onSuccess: (d) => {
      qc.setQueryData(TERMS_KEY, d);
      try { localStorage.removeItem(LEGACY_TERMS); } catch { /* blocked */ }
      setSaved(true);
      toast.success('Session settings saved');
      setTimeout(() => setSaved(false), 2000);
    },
    onError: (err) => toast.error(err.response?.data?.message || 'It could not be saved. Try again.'),
  });
  const handleSave = () => { if (!save.isPending) save.mutate(form); };

  if (isLoading) return <div style={{ padding: 30, textAlign: 'center', color: '#94A3B8' }}>Loading…</div>;
  if (error) return <div style={{ padding: 30, textAlign: 'center', color: RED }}>{error.response?.data?.message || 'The session settings could not be loaded.'}</div>;

  return (
    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
      <div style={{ background: TEAL, padding: '14px 20px' }}>
        <span style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>Session &amp; Term Setting</span>
      </div>
      <div style={{ padding: 28 }}>
        {/* Session */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18, marginBottom: 20 }}>
          <div>
            <label htmlFor="sma-session-name" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Session Name</label>
            <input id="sma-session-name" style={inp} disabled={!canEdit} value={form.sessionName} onChange={e => setForm(f => ({ ...f, sessionName: e.target.value }))} placeholder="e.g. 2025-2026" />
          </div>
          <div>
            <label htmlFor="sma-session-start" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Session Start Date</label>
            <input id="sma-session-start" type="date" style={inp} disabled={!canEdit} value={form.sessionStart} onChange={e => setForm(f => ({ ...f, sessionStart: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="sma-session-end" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Session End Date</label>
            <input id="sma-session-end" type="date" style={inp} disabled={!canEdit} value={form.sessionEnd} onChange={e => setForm(f => ({ ...f, sessionEnd: e.target.value }))} />
          </div>
        </div>

        {/* 1st Term */}
        <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 20, marginBottom: 20 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 14 }}>1st Term</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18 }}>
            <div>
              <label htmlFor="sma-term1-start" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Start Date</label>
              <input aria-label="1st term start date" id="sma-term1-start" type="date" style={inp} disabled={!canEdit} value={form.term1Start} onChange={e => setForm(f => ({ ...f, term1Start: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="sma-term1-end" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>End Date</label>
              <input aria-label="1st term end date" id="sma-term1-end" type="date" style={inp} disabled={!canEdit} value={form.term1End} onChange={e => setForm(f => ({ ...f, term1End: e.target.value }))} />
            </div>
          </div>
        </div>

        {/* 2nd Term */}
        <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 20, marginBottom: 28 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: NAVY, marginBottom: 14 }}>2nd Term</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18 }}>
            <div>
              <label htmlFor="sma-term2-start" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Start Date</label>
              <input aria-label="2nd term start date" id="sma-term2-start" type="date" style={inp} disabled={!canEdit} value={form.term2Start} onChange={e => setForm(f => ({ ...f, term2Start: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="sma-term2-end" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>End Date</label>
              <input aria-label="2nd term end date" id="sma-term2-end" type="date" style={inp} disabled={!canEdit} value={form.term2End} onChange={e => setForm(f => ({ ...f, term2End: e.target.value }))} />
            </div>
          </div>
        </div>

        {canEdit ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12 }}>
          {!data?.saved && <span style={{ fontSize: 12, color: '#64748B' }}>Not saved yet: these dates are a suggestion from the academic session.</span>}
          <button
            onClick={handleSave}
            disabled={save.isPending}
            style={{ background: saved ? '#16A34A' : TEAL, color: '#fff', border: 'none', borderRadius: 7, padding: '10px 28px', cursor: 'pointer', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, transition: 'background .2s' }}
          >
            <Save size={14} /> {save.isPending ? 'Saving…' : saved ? 'Saved!' : 'Save Settings'}
          </button>
        </div>
        ) : (
          <div style={{ fontSize: 12, color: '#64748B', textAlign: 'right' }}>Set by the administrator.</div>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   TERM BREAKUP TAB
═══════════════════════════════════════════════════════════════ */
function TermBreakupTab() {
  const { data: sessionSettings, isLoading } = useSessionTerms();

  const calcWeeks = (start, end) => {
    if (!start || !end) return '—';
    const diff = (new Date(end) - new Date(start)) / (1000 * 60 * 60 * 24 * 7);
    return Math.max(0, Math.round(diff));
  };

  // School days, Monday to Saturday, both ends counted. This was the plain
  // count of days between the dates, Sundays included.
  const calcDays = (start, end) => {
    if (!start || !end) return '—';
    let n = 0;
    for (let d = new Date(`${start}T00:00:00Z`), e = new Date(`${end}T00:00:00Z`); d <= e; d = new Date(d.getTime() + 864e5)) {
      if (d.getUTCDay() !== 0) n++;
    }
    return n;
  };

  if (isLoading) return <div style={{ padding: 30, textAlign: 'center', color: '#94A3B8' }}>Loading…</div>;
  if (!sessionSettings?.term1Start) {
    return <div style={{ padding: 30, textAlign: 'center', color: '#64748B', fontSize: 13 }}>The terms have not been set. The administrator sets them under Session &amp; Term Setting.</div>;
  }
  const { term1Start, term1End, term2Start, term2End } = sessionSettings;

  const termData = [
    { term: '1st Term', start: term1Start, end: term1End, weeks: calcWeeks(term1Start, term1End), workingDays: calcDays(term1Start, term1End) },
    { term: '2nd Term', start: term2Start, end: term2End, weeks: calcWeeks(term2Start, term2End), workingDays: calcDays(term2Start, term2End) },
  ];

  return (
    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
      <div style={{ background: TEAL, padding: '14px 20px' }}>
        <span style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>Term Breakup</span>
      </div>
      <div style={{ padding: 0 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#F8FAFC' }}>
              {['Term', 'Start Date', 'End Date', 'Total Weeks', 'Working Days (Mon–Sat)'].map(h => (
                <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {termData.map(td => (
              <tr key={td.term} style={{ borderBottom: '1px solid #F1F5F9' }}>
                <td style={{ padding: '12px 16px', fontWeight: 700, fontSize: 13, color: TEAL }}>{td.term}</td>
                <td style={{ padding: '12px 16px', fontSize: 13, color: '#374151' }}>{formatDate(td.start)}</td>
                <td style={{ padding: '12px 16px', fontSize: 13, color: '#374151' }}>{formatDate(td.end)}</td>
                <td style={{ padding: '12px 16px', fontSize: 13, fontWeight: 600, color: NAVY }}>{td.weeks}</td>
                <td style={{ padding: '12px 16px', fontSize: 13, fontWeight: 600, color: '#16A34A' }}>{td.workingDays}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   CREATE LESSON PLAN TAB — with AI Generate sparkle button
═══════════════════════════════════════════════════════════════ */
function CreateLessonPlanTab() {
  const { data: classes = [] } = useQuery({
    queryKey: ['classes'],
    queryFn: () => api.get('/classes').then(r => r.data.data || []).catch(() => []),
  });

  const [form, setForm] = useState({
    classId: '', subjectId: '', unitNo: '', unitName: '', timeRequired: '45',
  });
  const [topics, setTopics] = useState([
    { id: 1, topicName: '', mainQuestion: '', questionType: 'table', details: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDots, setAiDots] = useState('');

  useEffect(() => {
    if (!aiLoading) return;
    const interval = setInterval(() => {
      setAiDots(d => d.length >= 3 ? '' : d + '.');
    }, 400);
    return () => clearInterval(interval);
  }, [aiLoading]);

  // The class list carries no subjects, so this list was always empty.
  const { data: subjectsForClass = [] } = useQuery({
    queryKey: ['class-subjects', form.classId],
    queryFn: () => api.get(`/classes/${form.classId}/subjects`).then(r => r.data.data || []).catch(() => []),
    enabled: !!form.classId,
  });

  const addTopic = () => setTopics(t => [...t, {
    id: Date.now(), topicName: '', mainQuestion: '', questionType: 'table', details: '',
  }]);
  const removeTopic = id => setTopics(t => t.filter(tp => tp.id !== id));
  const updateTopic = (id, field, value) => setTopics(t =>
    t.map(tp => tp.id === id ? { ...tp, [field]: value } : tp)
  );

  /* Real AI help (POST /lesson-plans/generate-ai). This used to wait three
     seconds and fill in the same sample questions whatever the topic. */
  const handleAIGenerate = async () => {
    if (aiLoading) return;
    const cls = classes.find(c => String(c.id) === String(form.classId));
    const subject = subjectsForClass.find(s => String(s.id) === String(form.subjectId));
    if (!cls || !subject || !form.unitName.trim()) return toast.error('Choose the class and subject and type the unit name first.');
    setAiLoading(true);
    try {
      const r = await api.post('/lesson-plans/generate-ai', {
        subject: subject.name, className: cls.name, topic: form.unitName.trim(), duration: `${form.timeRequired || 45} minutes`,
      });
      const p = r.data?.data || {};
      const parts = [
        ['Objectives', p.objectives], ['Warm-up', p.warmUp], ['Main activity', p.mainActivity],
        ['Practice', p.practice], ['Assessment', p.assessment], ['Homework', p.homework], ['Resources', p.resources],
      ].filter(([, v]) => v);
      if (!parts.length && p.notes) parts.push(['Plan', p.notes]);
      if (!parts.length) throw new Error('The AI gave no plan. Try again.');
      setTopics(parts.map(([name, v], i) => ({ id: Date.now() + i, topicName: name, mainQuestion: '', questionType: 'table', details: Array.isArray(v) ? v.join('\n') : String(v) })));
      toast.success('Plan written by AI: check it and change what you need.');
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'AI help could not write the plan.');
    } finally {
      setAiLoading(false);
      setAiDots('');
    }
  };

  const handleSave = async () => {
    if (!form.classId) return toast.error('Please select a class');
    if (!form.unitName.trim()) return toast.error('Unit name is required');
    setSaving(true);
    try {
      // The server takes title / unit / topic / duration / content: this
      // form sent other names, was refused, and the error was hidden behind
      // "Lesson plan created!".
      const filled = topics.filter(t => t.topicName.trim() || t.details.trim() || t.mainQuestion.trim());
      await api.post('/lesson-plans', {
        classId: parseInt(form.classId),
        subjectId: form.subjectId ? parseInt(form.subjectId) : null,
        title: `${form.unitNo ? `Unit ${form.unitNo}: ` : ''}${form.unitName.trim()}`,
        unit: form.unitNo || undefined,
        topic: form.unitName.trim(),
        duration: form.timeRequired ? `${form.timeRequired} minutes` : undefined,
        content: filled.map(t => [t.topicName && `${t.topicName}`, t.mainQuestion && `Question: ${t.mainQuestion}`, t.questionType && t.questionType !== 'table' && `Type: ${t.questionType}`, t.details].filter(Boolean).join('\n')).join('\n\n'),
      });
      toast.success('Lesson plan saved.');
      setForm({ classId: '', subjectId: '', unitNo: '', unitName: '', timeRequired: '45' });
      setTopics([{ id: 1, topicName: '', mainQuestion: '', questionType: 'table', details: '' }]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'The lesson plan could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const QUESTION_TYPES = ['Word Opposite', 'MCQ', 'Application', 'Fill in the Blanks', 'Short Answer', 'Long Answer'];

  return (
    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
      <div style={{ background: TEAL, padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>Create Lesson Plan</span>
        {/* AI Generate Button */}
        <button
          onClick={handleAIGenerate}
          disabled={aiLoading}
          style={{
            background: aiLoading
              ? 'linear-gradient(135deg,#6366f1,#8b5cf6)'
              : 'linear-gradient(135deg,rgba(255,255,255,0.2),rgba(255,255,255,0.1))',
            color: 'white', border: '1.5px solid rgba(255,255,255,0.5)',
            borderRadius: 999, padding: '7px 18px',
            fontSize: 13, fontWeight: 700, cursor: aiLoading ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', gap: 6,
            transition: 'all 0.3s', whiteSpace: 'nowrap',
          }}
        >
          {aiLoading ? `✨ Generating${aiDots}` : '✨ Generate with AI'}
        </button>
      </div>
      <div style={{ padding: 28 }}>
        {/* Main form fields */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
          <div>
            <label htmlFor="sma-lp-class" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Select Class *</label>
            <select id="sma-lp-class" style={inp} value={form.classId} onChange={e => setForm(f => ({ ...f, classId: e.target.value, subjectId: '' }))}>
              <option value="">— Select Class —</option>
              {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sma-lp-subject" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Select Subject</label>
            <select id="sma-lp-subject" style={inp} value={form.subjectId} onChange={e => setForm(f => ({ ...f, subjectId: e.target.value }))}>
              <option value="">— Select Subject —</option>
              {subjectsForClass.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sma-lp-unit-no" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Unit No.</label>
            <input id="sma-lp-unit-no" style={inp} placeholder="e.g. U01" value={form.unitNo} onChange={e => setForm(f => ({ ...f, unitNo: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="sma-lp-unit-name" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Unit Name *</label>
            <input id="sma-lp-unit-name" style={inp} placeholder="e.g. Introduction" value={form.unitName} onChange={e => setForm(f => ({ ...f, unitName: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="sma-lp-time" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Time Required (minutes)</label>
            <input id="sma-lp-time" type="number" style={inp} value={form.timeRequired} onChange={e => setForm(f => ({ ...f, timeRequired: e.target.value }))} />
          </div>
        </div>

        {/* Topics */}
        <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 20, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: NAVY }}>Topics</div>
            <button
              onClick={addTopic}
              style={{ background: '#eff6ff', color: TEAL, border: `1px solid ${TEAL}40`, borderRadius: 6, padding: '6px 14px', cursor: 'pointer', fontWeight: 600, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
            >
              <Plus size={13} /> Add Topic
            </button>
          </div>

          {topics.map((tp, idx) => (
            <div
              key={tp.id}
              style={{
                background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0',
                padding: 16, marginBottom: 12,
                animation: `ilm-fade-in 0.25s ease-out ${idx * 80}ms both`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <span style={{ fontWeight: 700, fontSize: 13, color: TEAL }}>Topic {idx + 1}</span>
                {topics.length > 1 && (
                  <button
                    onClick={() => removeTopic(tp.id)}
                    style={{ background: '#FEE2E2', color: RED, border: 'none', borderRadius: 5, padding: '4px 9px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                )}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 10 }}>
                <div>
                  <label htmlFor={`sma-topic-name-${tp.id}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Topic Name</label>
                  <input id={`sma-topic-name-${tp.id}`} style={inp} placeholder="e.g. Word Opposites" value={tp.topicName} onChange={e => updateTopic(tp.id, 'topicName', e.target.value)} />
                </div>
                <div>
                  <label htmlFor={`sma-topic-question-${tp.id}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Main Question</label>
                  <input id={`sma-topic-question-${tp.id}`} style={inp} placeholder="e.g. match the word opposite" value={tp.mainQuestion} onChange={e => updateTopic(tp.id, 'mainQuestion', e.target.value)} />
                </div>
                <div>
                  <label htmlFor={`sma-topic-type-${tp.id}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Question Type</label>
                  <select id={`sma-topic-type-${tp.id}`} style={inp} value={tp.questionType} onChange={e => updateTopic(tp.id, 'questionType', e.target.value)}>
                    {QUESTION_TYPES.map(qt => <option key={qt} value={qt}>{qt}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor={`sma-topic-details-${tp.id}`} style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Details / Content</label>
                <textarea id={`sma-topic-details-${tp.id}`}
                  style={{ ...inp, resize: 'vertical', minHeight: 70 }}
                  placeholder="Topic details, questions, content..."
                  value={tp.details}
                  onChange={e => updateTopic(tp.id, 'details', e.target.value)}
                />
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            onClick={handleSave}
            disabled={saving}
            style={{ background: TEAL, color: '#fff', border: 'none', borderRadius: 7, padding: '10px 28px', cursor: 'pointer', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, opacity: saving ? 0.7 : 1 }}
          >
            <Save size={14} /> {saving ? 'Saving…' : 'Save Lesson Plan'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   VIEW LESSON PLAN TAB
═══════════════════════════════════════════════════════════════ */
function ViewLessonPlanTab() {
  const [classId, setClassId]     = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [fetched, setFetched]     = useState(false);
  const [planView, setPlanView]   = useState('lesson'); // 'lesson' | 'notebook'
  const [expandedRows, setExpandedRows] = useState({});
  const [viewModal, setViewModal] = useState(null);
  const [loadingFetch, setLoadingFetch] = useState(false);

  const { data: classes = [] } = useQuery({
    queryKey: ['classes'],
    queryFn: () => api.get('/classes').then(r => r.data.data || []).catch(() => []),
  });

  const { data: viewSubjects = [] } = useQuery({
    queryKey: ['subjects-for-lp', classId],
    queryFn: () => api.get('/classes/subjects', { params: { classId } }).then(r => r.data.data || []),
    enabled: !!classId,
    staleTime: 300_000,
  });

  const subjectsForClass = viewSubjects;

  const [units, setUnits] = useState([]);

  /* makeDemoUnits removed: the lesson-plan list shows only the plans the
     school actually has, never invented "Basics Science" placeholders. */

  const handleFetch = async () => {
    if (!classId) return toast.error('Please select a class');
    setLoadingFetch(true);
    setExpandedRows({});
    try {
      const res = await api.get('/lesson-plans', {
        params: { classId, subjectId: subjectId || undefined },
      }).catch(() => null);
      // Show what the school actually has. This used to fall back to
      // makeDemoUnits() whenever the list came back empty, so a class with no
      // lesson plans displayed invented ones that could not be opened or
      // edited and did not exist on the server.
      setUnits(res?.data?.data || []);
      setFetched(true);
      setPlanView('lesson');
    } finally {
      setLoadingFetch(false);
    }
  };

  const toggleRow  = (id) => setExpandedRows(r => ({ ...r, [id]: !r[id] }));

  // Previously this only dropped the row from local state and reported
  // "Deleted" — the plan was never removed on the server and came straight
  // back on the next fetch.
  const handleDelete = async (id) => {
    if (!(await confirmAction({ title: 'Delete this lesson plan?', message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api.delete(`/lesson-plans/${id}`);
      setUnits(u => u.filter(x => x.id !== id));
      toast.success('Lesson plan deleted');
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not delete this lesson plan');
    }
  };

  // Opens the plan that was actually clicked. This used to spread
  // SAMPLE_LESSON_PLAN and override only the class/subject/unit labels, so
  // every lesson plan in the school opened showing the same canned
  // "Word Opposites" Science content.
  const openModal = (unit, det) => {
    const className   = unit?.className   || classes.find(c => String(c.id) === String(classId))?.name || classId;
    const subjectName = unit?.subjectName || subjectsForClass.find(s => String(s.id) === String(subjectId))?.name || '—';
    const p = unit?.planData || {};
    setViewModal({
      class: className,
      subject: subjectName,
      unitNo: det?.unitNo || '—',
      unitName: det?.unitName || unit?.title || '—',
      timeRequired: p.timeRequired || p.duration || '—',
      // Sections come straight from the stored plan; anything the teacher did
      // not fill in is simply absent rather than filled with sample text.
      sections: [
        ['Objectives',     unit?.objectives || p.objectives],
        ['Main Activity',  unit?.content    || p.mainActivity],
        ['Practice',       unit?.activities || p.practice],
        ['Assessment',     unit?.assessment || p.assessment],
        ['Notes',          p.notes],
      ].filter(([, v]) => v && String(v).trim()),
    });
  };

  /* Shared table header cell style */
  const thStyle = (centered = false) => ({
    padding: '12px 14px',
    textAlign: centered ? 'center' : 'left',
    fontSize: 12, fontWeight: 700, color: '#374151',
    borderBottom: '1px solid #E2E8F0',
    background: '#F8FAFC',
  });

  return (
    <div>
      {/* Class selector */}
      <div style={{ marginBottom: 12 }}>
        <label htmlFor="sma-view-class" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Select class</label>
        <select id="sma-view-class"
          style={{ ...inp }}
          value={classId}
          onChange={e => { setClassId(e.target.value); setSubjectId(''); setFetched(false); setUnits([]); }}
        >
          <option value="">— Select Class —</option>
          {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      {/* Subject selector */}
      <div style={{ marginBottom: 14 }}>
        <label htmlFor="sma-view-subject" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 5 }}>Select subject</label>
        <select id="sma-view-subject"
          value={subjectId}
          onChange={e => { setSubjectId(e.target.value); setFetched(false); setUnits([]); }}
          style={{
            width:'100%', padding:'10px 14px',
            border:'1.5px solid rgba(27,47,110,0.12)',
            borderRadius:10, fontSize:13,
            background:'rgba(255,255,255,0.8)',
            backdropFilter:'blur(8px)',
            appearance:'none',
            backgroundImage:`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%231B2F6E' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
            backgroundRepeat:'no-repeat',
            backgroundPosition:'right 12px center',
            paddingRight:36,
            cursor: classId ? 'pointer' : 'not-allowed',
            opacity: classId ? 1 : 0.6,
          }}
          disabled={!classId}
        >
          <option value="">— Select Subject —</option>
          {viewSubjects.map(s => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        {classId && viewSubjects.length === 0 && (
          <div style={{fontSize:11,color:'#D97706',marginTop:4}}>
            ⚠️ No subjects found for this class. Add subjects in Settings → Subjects.
          </div>
        )}
        {!classId && (
          <div style={{fontSize:11,color:'#94a3b8',marginTop:4}}>
            Select a class first to see available subjects
          </div>
        )}
      </div>

      {/* Fetch Button */}
      <button
        onClick={handleFetch}
        disabled={loadingFetch}
        style={{
          width: '100%', padding: '13px', background: TEAL, color: '#fff',
          border: 'none', borderRadius: 8, cursor: loadingFetch ? 'not-allowed' : 'pointer',
          fontWeight: 800, fontSize: 15, marginBottom: 20, opacity: loadingFetch ? 0.7 : 1,
          letterSpacing: '0.5px',
        }}
      >
        {loadingFetch ? 'Fetching…' : 'Fetch'}
      </button>

      {/* Toggle + Table */}
      {fetched && (
        <>
          {/* Toggle Lesson Plans / Notebook Lesson Plans */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button style={subTabBtn(planView === 'lesson')}   onClick={() => setPlanView('lesson')}>Lesson Plans</button>
            <button style={subTabBtn(planView === 'notebook')} onClick={() => setPlanView('notebook')}>Notebook Lesson Plans</button>
          </div>

          {/* Units Table */}
          <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle()}>Sr. NO.</th>
                  <th style={thStyle()}>Unit No.</th>
                  <th style={thStyle()}>Unit Name</th>
                  <th style={thStyle(true)}>PDF</th>
                  <th style={thStyle(true)}>Delete</th>
                  <th style={thStyle(true)}>Bell</th>
                  <th style={thStyle(true)}>Details</th>
                </tr>
              </thead>
              <tbody>
                {units.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 40, textAlign: 'center' }}>
                      <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
                      <div style={{ fontWeight: 700, color: NAVY, fontSize: 15, marginBottom: 4 }}>No lesson plans found</div>
                      <div style={{ color: '#94A3B8', fontSize: 13 }}>Create a lesson plan first using the "Create Lesson Plan" tab</div>
                    </td>
                  </tr>
                ) : (
                  units.map((unit, idx) => (
                    <>
                      {/* Unit row */}
                      <tr key={unit.id} style={{ borderBottom: expandedRows[unit.id] ? 'none' : '1px solid #F1F5F9' }}>
                        {/* Sr. No — green circle */}
                        <td style={{ padding: '11px 14px' }}>
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: 28, height: 28, borderRadius: '50%',
                            background: '#dbeafe', color: '#065F46',
                            fontSize: 12, fontWeight: 700,
                          }}>
                            #{idx + 1}
                          </span>
                        </td>

                        {/* Unit No — teal badge */}
                        <td style={{ padding: '11px 14px' }}>
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            background: TEAL, color: '#fff', borderRadius: 6,
                            padding: '3px 10px', fontSize: 12, fontWeight: 700,
                          }}>
                            #{unit.unitNo}
                          </span>
                        </td>

                        {/* Unit Name — yellow code icon */}
                        <td style={{ padding: '11px 14px', fontSize: 13, color: NAVY, fontWeight: 600 }}>
                          <span style={{ color: '#D97706', fontWeight: 700, marginRight: 6, fontSize: 13 }}>&lt;/&gt;</span>
                          {unit.unitName}
                        </td>

                        {/* PDF */}
                        <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                          <button
                            onClick={() => window.print()}
                            style={{ background: RED, color: '#fff', border: 'none', borderRadius: 5, padding: '5px 12px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            PDF
                          </button>
                        </td>

                        {/* Delete */}
                        <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                          <button aria-label="Delete"
                            onClick={() => handleDelete(unit.id)}
                            style={{ background: 'transparent', color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 5, padding: '5px 9px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>

                        {/* Bell */}
                        <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                          <button
                            onClick={() => toast('Notification sent!')}
                            style={{ background: 'transparent', color: TEAL, border: `1.5px solid ${TEAL}`, borderRadius: 5, padding: '5px 9px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}
                          >
                            <Bell size={13} />
                          </button>
                        </td>

                        {/* Details expand ▼▲ */}
                        <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                          <button
                            onClick={() => toggleRow(unit.id)}
                            style={{
                              background: 'none', border: 'none', cursor: 'pointer',
                              color: TEAL, fontSize: 16, lineHeight: 1,
                            }}
                          >
                            {expandedRows[unit.id] ? '▲' : '▼'}
                          </button>
                        </td>
                      </tr>

                      {/* Expanded inner sub-table */}
                      {expandedRows[unit.id] && (
                        <tr key={`${unit.id}_exp`}>
                          <td colSpan={7} style={{ padding: '0 14px 16px', background: '#FAFAFA' }}>
                            <div style={{ background: '#fff', borderRadius: 8, border: '1px solid #E2E8F0', overflow: 'hidden', marginTop: 4 }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                <thead>
                                  <tr style={{ background: '#EFF6FF' }}>
                                    {['S. No.', 'Unit Number', 'Unit Name', 'Submission Status', 'Details'].map(h => (
                                      <th key={h} style={{ padding: '9px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: '#374151', borderBottom: '1px solid #E2E8F0' }}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {(unit.details || []).map((det, dIdx) => (
                                    <tr key={det.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                      {/* S.No — green circle */}
                                      <td style={{ padding: '9px 12px' }}>
                                        <span style={{
                                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                          width: 24, height: 24, borderRadius: '50%',
                                          background: '#dbeafe', color: '#065F46',
                                          fontSize: 11, fontWeight: 700,
                                        }}>
                                          #{dIdx + 1}
                                        </span>
                                      </td>

                                      {/* Unit Number — teal text */}
                                      <td style={{ padding: '9px 12px', fontSize: 12, fontWeight: 700, color: TEAL }}>
                                        #{det.unitNo}
                                      </td>

                                      {/* Unit Name — yellow code icon */}
                                      <td style={{ padding: '9px 12px', fontSize: 12, fontWeight: 500, color: NAVY }}>
                                        <span style={{ color: '#D97706', fontWeight: 700, marginRight: 5, fontSize: 12 }}>&lt;/&gt;</span>
                                        {det.unitName}
                                      </td>

                                      {/* Submission Status */}
                                      <td style={{ padding: '9px 12px' }}>
                                        <span style={{
                                          display: 'inline-flex', alignItems: 'center', gap: 5,
                                          padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                                          background: det.status === 'Submitted' ? '#DCFCE7' : '#FEE2E2',
                                          color: det.status === 'Submitted' ? '#16A34A' : RED,
                                        }}>
                                          {det.status === 'Submitted' ? '✓' : '⊗'} {det.status}
                                        </span>
                                      </td>

                                      {/* View button */}
                                      <td style={{ padding: '9px 12px' }}>
                                        <button
                                          onClick={() => openModal(unit, det)}
                                          style={{
                                            background: 'transparent', color: TEAL, border: `1.5px solid ${TEAL}`,
                                            borderRadius: 5, padding: '4px 12px', fontSize: 11, fontWeight: 600,
                                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4,
                                          }}
                                        >
                                          <Eye size={12} /> View
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Lesson Plan View Modal */}
      {viewModal && (
        <LessonPlanViewModal plan={viewModal} onClose={() => setViewModal(null)} />
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   LESSON PLANS TAB
═══════════════════════════════════════════════════════════════ */
function LessonPlansTab() {
  const [lpSub, setLpSub] = useState('view');
  const [showLessonPlanOnboarding, setShowLessonPlanOnboarding] = useState(
    !localStorage.getItem('lesson_plan_visited')
  );

  return (
    <div>
      {/* Lesson Plans Onboarding */}
      {showLessonPlanOnboarding && (
        <div style={{
          position:'fixed', inset:0,
          background:'rgba(15,23,42,0.55)',
          backdropFilter:'blur(10px)',
          zIndex:2000, display:'flex',
          alignItems:'center', justifyContent:'center', padding:20
        }}>
          <div style={{
            background:'rgba(255,255,255,0.96)',
            backdropFilter:'blur(20px)',
            borderRadius:24, padding:'36px 32px',
            maxWidth:500, width:'100%',
            textAlign:'center',
            boxShadow:'0 25px 80px rgba(27,47,110,0.25)',
            animation:'scaleIn 0.3s ease-out',
          }}>
            <div style={{fontSize:64, marginBottom:12}}>📖</div>
            <h2 style={{fontSize:22, fontWeight:800, color:'#1B2F6E', margin:'0 0 8px'}}>
              Lesson Plans
            </h2>
            <p style={{color:'#64748b', fontSize:14, lineHeight:1.7, margin:'0 0 24px'}}>
              Plan your lessons professionally using AI assistance or manual creation.
            </p>
            {/* 4 sub-tabs as feature cards */}
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:24, textAlign:'left'}}>
              {[
                {icon:'⚙️', title:'Session & Term', desc:'Setup academic year'},
                {icon:'📅', title:'Term Breakup', desc:'Week-by-week plan'},
                {icon:'✏️', title:'Create Plan', desc:'Write lesson plans'},
                {icon:'👁️', title:'View Plans', desc:'Browse by class+subject'},
              ].map(f => (
                <div key={f.title} style={{
                  background:'#f8fafc', borderRadius:10, padding:'10px 12px',
                  border:'1px solid #e2e8f0', display:'flex', gap:8, alignItems:'flex-start'
                }}>
                  <span style={{fontSize:20}}>{f.icon}</span>
                  <div>
                    <div style={{fontWeight:700, fontSize:12, color:'#1e3a5f'}}>{f.title}</div>
                    <div style={{fontSize:11, color:'#64748b'}}>{f.desc}</div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{display:'flex', gap:10, justifyContent:'center'}}>
              <button
                onClick={() => {
                  localStorage.setItem('lesson_plan_visited', '1');
                  setShowLessonPlanOnboarding(false);
                }}
                style={{
                  background:'linear-gradient(135deg,#1B2F6E,#0073b7)',
                  color:'white', border:'none', borderRadius:999,
                  padding:'11px 28px', fontSize:14, fontWeight:700,
                  cursor:'pointer', boxShadow:'0 4px 16px rgba(27,47,110,0.35)'
                }}
              >
                Start Planning →
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        <button style={subTabBtn(lpSub === 'session')} onClick={() => setLpSub('session')}>Session &amp; Term Setting</button>
        <button style={subTabBtn(lpSub === 'breakup')} onClick={() => setLpSub('breakup')}>Term Breakup</button>
        <button style={subTabBtn(lpSub === 'create')}  onClick={() => setLpSub('create')}>Create Lesson Plan</button>
        <button style={subTabBtn(lpSub === 'view')}    onClick={() => setLpSub('view')}>View Lesson Plan</button>
      </div>
      {lpSub === 'session' && <SessionTermSettingTab />}
      {lpSub === 'breakup' && <TermBreakupTab />}
      {lpSub === 'create'  && <CreateLessonPlanTab />}
      {lpSub === 'view'    && <ViewLessonPlanTab />}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   ROOT ACADEMICS PAGE
   - Onboarding wizard on first visit
   - Animated tab switching (fade + slide)
   - Enhanced page header with AI-Powered badge
═══════════════════════════════════════════════════════════════ */
export default function SchoolMentorAcademicsPage() {
  // ── Onboarding ──
  const isFirstVisit = !localStorage.getItem('academics_visited');
  const [showOnboarding, setShowOnboarding] = useState(isFirstVisit);

  // ── Tab animation ──
  const [mainTab, setMainTab] = useState('scheme');
  const [tabAnim, setTabAnim] = useState(true);

  const handleTabChange = (tab) => {
    if (tab === mainTab) return;
    setTabAnim(false);
    setTimeout(() => {
      setMainTab(tab);
      setTabAnim(true);
    }, 150);
  };

  return (
    <div className="page-content fade-in">
      {/* ── Onboarding Modal ── */}
      {showOnboarding && (
        <OnboardingModal
          onClose={() => {
            localStorage.setItem('academics_visited', '1');
            setShowOnboarding(false);
          }}
        />
      )}

      {/* ── Page Header ── */}
      <div className="ilm-page-header" style={{ marginBottom: 20 }}>
        <div>
          <h1 className="ilm-page-title">📚 Curriculum Planner</h1>
          <p className="ilm-page-subtitle">
            Lesson Plans · Teaching Journal · Class Calendar · Textbooks
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{
            background: 'rgba(255,255,255,0.15)',
            borderRadius: 999, padding: '6px 14px',
            fontSize: 12, color: 'white', fontWeight: 600,
            border: '1px solid rgba(255,255,255,0.25)',
          }}>
            ✨ AI-Powered
          </div>
        </div>
      </div>

      {/* ── Main Tabs — IlmForge underline style ── */}
      <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap', borderBottom: '2px solid #e2e8f0', marginBottom: 24, position: 'relative' }}>
        <button style={mainTabBtn(mainTab === 'scheme')} onClick={() => handleTabChange('scheme')}>
          Scheme of Studies
        </button>
        <button style={mainTabBtn(mainTab === 'lesson')} onClick={() => handleTabChange('lesson')}>
          Lesson Plans
        </button>
      </div>

      {/* ── Tab Content with fade/slide animation ── */}
      <div style={{
        opacity: tabAnim ? 1 : 0,
        transform: tabAnim ? 'translateY(0)' : 'translateY(8px)',
        transition: 'opacity 0.2s ease, transform 0.2s ease',
      }}>
        {mainTab === 'scheme' && <SchemeOfStudiesTab />}
        {mainTab === 'lesson' && <LessonPlansTab />}
      </div>
    </div>
  );
}
