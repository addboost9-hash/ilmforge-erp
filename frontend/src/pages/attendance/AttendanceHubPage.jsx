import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { confirmAction } from '../../components/ui/dialogs';
import { postOrQueue } from '../../utils/offlineQueue';

const OFFLINE_TOAST = { icon: '📴', duration: 7000 };
import { X, ChevronDown, ChevronUp, Download, Fingerprint, ScanFace, ScanLine } from 'lucide-react';
import { Link } from 'react-router-dom';
import useAuthStore from '../../store/auth.store';

/* ─── design tokens ─────────────────────────────────────────── */
import AttendanceRegisterPage from './AttendanceRegisterPage';

const TEAL = '#1B2F6E';
const TEAL_LIGHT = '#eff6ff';

const btnTeal = {
  background: TEAL,
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  padding: '7px 16px',
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: 13,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};
const btnOutline = {
  background: '#fff',
  color: '#374151',
  border: '1px solid #D1D5DB',
  borderRadius: 6,
  padding: '7px 14px',
  cursor: 'pointer',
  fontWeight: 500,
  fontSize: 13,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
};

const STATUS_CYCLE = ['Present', 'Absent', 'Leave', 'Not Marked'];
const STATUS_COLORS = {
  Present:    { bg: '#DCFCE7', color: '#15803D', border: '#BBF7D0' },
  Absent:     { bg: '#FEE2E2', color: '#B91C1C', border: '#FECACA' },
  Leave:      { bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  'Not Marked': { bg: '#F3F4F6', color: '#6B7280', border: '#E5E7EB' },
};

const today = () => new Date().toISOString().split('T')[0];

/* ─── StatusBadge ───────────────────────────────────────────── */
function StatusBadge({ status }) {
  const cfg = STATUS_COLORS[status] || STATUS_COLORS['Not Marked'];
  return (
    <span
      style={{
        background: cfg.bg,
        color: cfg.color,
        border: `1px solid ${cfg.border}`,
        borderRadius: 12,
        padding: '3px 10px',
        fontSize: 12,
        fontWeight: 600,
        display: 'inline-block',
      }}
    >
      {status}
    </span>
  );
}

/* ─── Mark Attendance Modal ──────────────────────────────────── */
function MarkAttendanceModal({ row, date, onClose, onSaved }) {
  const [statuses, setStatuses] = useState({});

  const { data: students = [], isLoading } = useQuery({
    queryKey: ['students-attend', row.classId, row.sectionId, date],
    queryFn: () =>
      api
        .get('/students', {
          params: {
            classId: row.classId,
            sectionId: row.sectionId || undefined,
            status: 'active',
            limit: 300,
          },
        })
        .then((r) => r.data.data || []),
    staleTime: 0,
  });

  // Pre-fill existing attendance if available
  const { data: existing = [] } = useQuery({
    queryKey: ['attendance-day', row.classId, row.sectionId, date],
    queryFn: () =>
      api.get('/attendance', { params: { classId: row.classId, sectionId: row.sectionId, date } })
        .then((r) => r.data.data || []),
    staleTime: 0,
  });

  // When students load, default all to Present (School Mentor behavior)
  useEffect(() => {
    if (students.length > 0) {
      setStatuses((prev) => {
        const m = { ...prev };
        students.forEach((s) => {
          if (!(s.id in m)) m[s.id] = 'Present';
        });
        return m;
      });
    }
  }, [students]);

  // Pre-fill existing attendance records if available
  useEffect(() => {
    if (existing.length) {
      const m = {};
      existing.forEach((s) => {
        if (s.attendance?.status) {
          const st = s.attendance.status;
          m[s.id] = st.charAt(0).toUpperCase() + st.slice(1);
        } else {
          m[s.id] = 'Present';
        }
      });
      setStatuses(m);
    }
  }, [existing]);

  const cycleStatus = (id) => {
    setStatuses((prev) => {
      const cur = prev[id] || 'Not Marked';
      const idx = STATUS_CYCLE.indexOf(cur);
      const next = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
      return { ...prev, [id]: next };
    });
  };

  const present = Object.values(statuses).filter((v) => v === 'Present').length;
  const absent  = Object.values(statuses).filter((v) => v === 'Absent').length;
  const leave   = Object.values(statuses).filter((v) => v === 'Leave').length;
  const total   = students.length;

  const save = useMutation({
    mutationFn: () =>
      postOrQueue('/attendance/save', {
        classId: row.classId,
        sectionId: row.sectionId || null,
        date,
        // Only the students marked: "Not marked" is not absent (it used to be
        // saved as absent, and their parents were texted).
        records: students
          .map((s) => ({ studentId: s.id, status: String(statuses[s.id] || 'present').toLowerCase() }))
          .filter((r) => r.status !== 'not marked'),
      }, { label: `${row.className}${row.sectionName ? ' ' + row.sectionName : ''}, ${date}` }),
    onSuccess: (res) => {
      if (res?.queued) toast(res.data.message, OFFLINE_TOAST);
      else toast.success('Attendance saved!');
      onSaved && onSaved();
      onClose();
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Save failed'),
  });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.45)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-attendance-modal-title"
        style={{
          background: '#fff',
          borderRadius: 10,
          width: '100%',
          maxWidth: 800,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            background: TEAL,
            color: '#fff',
            padding: '14px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span id="mark-attendance-modal-title" style={{ fontWeight: 700, fontSize: 15 }}>
            {row.className}{row.sectionName ? ` - ${row.sectionName}` : ''}
          </span>
          <button
            aria-label="Close attendance dialog"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Stats row */}
        <div
          style={{
            display: 'flex',
            gap: 12,
            padding: '12px 20px',
            borderBottom: '1px solid #E5E7EB',
            flexWrap: 'wrap',
            fontSize: 13,
          }}
        >
          {[
            { label: 'Total Students', val: total, color: '#1D4ED8', bg: '#EFF6FF' },
            { label: 'Present Students', val: present, color: '#15803D', bg: '#DCFCE7' },
            { label: 'Absent Students', val: absent, color: '#B91C1C', bg: '#FEE2E2' },
            { label: 'On Leave', val: leave, color: '#B45309', bg: '#FEF3C7' },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                background: item.bg,
                borderRadius: 7,
                padding: '7px 14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
            >
              <span style={{ fontWeight: 800, fontSize: 18, color: item.color }}>{item.val}</span>
              <span style={{ fontSize: 11, color: '#6B7280', fontWeight: 600 }}>{item.label}</span>
            </div>
          ))}
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflow: 'auto' }}>
          {isLoading ? (
            <div style={{ textAlign: 'center', padding: 40, color: '#9CA3AF' }}>Loading…</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#F9FAFB', borderBottom: '2px solid #E5E7EB', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 700 }}>Reg No</th>
                  <th style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 700 }}>Name</th>
                  <th style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 700 }}>F Name</th>
                  <th style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 700 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const status = statuses[s.id] || 'Not Marked';
                  return (
                    <tr key={s.id} style={{ borderBottom: '1px solid #F3F4F6' }}>
                      <td style={{ padding: '9px 14px', fontFamily: 'monospace', color: TEAL, fontWeight: 700 }}>
                        {s.rollNo || '—'}
                      </td>
                      <td style={{ padding: '9px 14px', fontWeight: 600 }}>{s.name}</td>
                      <td style={{ padding: '9px 14px', color: '#6B7280' }}>{s.fatherName || '—'}</td>
                      <td style={{ padding: '9px 14px' }}>
                        <button
                          onClick={() => cycleStatus(s.id)}
                          style={{
                            background: STATUS_COLORS[status]?.bg || '#F3F4F6',
                            color: STATUS_COLORS[status]?.color || '#6B7280',
                            border: `1px solid ${STATUS_COLORS[status]?.border || '#E5E7EB'}`,
                            borderRadius: 12,
                            padding: '3px 12px',
                            cursor: 'pointer',
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {status}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {students.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 32, color: '#9CA3AF' }}>
                      No students found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #E5E7EB',
            display: 'flex',
            gap: 10,
            justifyContent: 'flex-end',
          }}
        >
          <button style={btnOutline} onClick={onClose}>
            Cancel
          </button>
          <button
            style={{ ...btnTeal, opacity: save.isPending ? 0.7 : 1 }}
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Expanded Detail Row ────────────────────────────────────────
   Renders as a <tr> wrapping stats + student list for the expanded class row
────────────────────────────────────────────────────────────────── */
// FIX: this panel used to be pure read-only display (a StatusBadge with no
// click handler), so a class expanded here for marking looked interactive
// but did nothing — the only real way to mark attendance was the separate
// "Attendance Not Marked" button/modal, which wasn't discoverable. This now
// lets each row's status be clicked to cycle through it directly, with a
// Save button and a success toast, mirroring MarkAttendanceModal's save.
function ExpandedDetailRow({ row, students, loading, date, onSaved }) {
  const [statuses, setStatuses] = useState({});
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const m = {};
    students.forEach((s) => {
      const st = s.attendance?.status;
      m[s.id] = st ? st.charAt(0).toUpperCase() + st.slice(1) : 'Not Marked';
    });
    setStatuses(m);
    setDirty(false);
  }, [students]);

  const cycleStatus = (id) => {
    setStatuses((prev) => {
      const cur = prev[id] || 'Not Marked';
      const idx = STATUS_CYCLE.indexOf(cur);
      const next = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
      return { ...prev, [id]: next };
    });
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: () =>
      postOrQueue('/attendance/save', {
        classId: row.classId,
        sectionId: row.sectionId || null,
        date,
        // Only the students marked: "Not marked" is not absent (it used to be
        // saved as absent, and their parents were texted).
        records: students
          .map((s) => ({ studentId: s.id, status: String(statuses[s.id] || 'Not Marked').toLowerCase() }))
          .filter((r) => r.status !== 'not marked'),
      }, { label: `${row.className}${row.sectionName ? ' ' + row.sectionName : ''}, ${date}` }),
    onSuccess: (res) => {
      if (res?.queued) toast(res.data.message, OFFLINE_TOAST);
      else toast.success(`Attendance saved for ${row.className}${row.sectionName ? ' - ' + row.sectionName : ''}!`);
      setDirty(false);
      onSaved && onSaved();
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Failed to save attendance'),
  });

  const totalExp   = students.length;
  const presentExp = Object.values(statuses).filter(v => v === 'Present').length;
  const absentExp  = Object.values(statuses).filter(v => v === 'Absent').length;
  const leaveExp   = Object.values(statuses).filter(v => v === 'Leave').length;

  return (
    <tr>
      <td colSpan={5} style={{ padding: 0, background: TEAL_LIGHT }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 16, color: '#9CA3AF' }}>Loading…</div>
        ) : (
          <>
            {/* Stats row */}
            <div style={{ display: 'flex', gap: 16, padding: '10px 16px', borderBottom: '1px solid #dbeafe', flexWrap: 'wrap', fontSize: 13, color: '#374151', alignItems: 'center' }}>
              <span>Total Students: <strong>{totalExp}</strong></span>
              <span style={{ color: '#15803D' }}>Present Students: <strong>{presentExp}</strong></span>
              <span style={{ color: '#B91C1C' }}>Absent Students: <strong>{absentExp}</strong></span>
              <span style={{ color: '#B45309' }}>On Leave Students: <strong>{leaveExp}</strong></span>
              <span style={{ color: '#6B7280', fontSize: 12 }}>Click a status to change it</span>
              <button
                style={{ ...btnTeal, marginLeft: 'auto', opacity: dirty ? 1 : 0.6 }}
                disabled={save.isPending || totalExp === 0}
                onClick={async () => {
                  // Only marked students are saved (the save leaves "Not marked"
                  // out, and the server keeps no record for them): they are not
                  // made absent and no parent is texted. Say that, and ask.
                  const unmarked = students.filter((s) => !statuses[s.id] || statuses[s.id] === 'Not Marked').length;
                  if (unmarked && unmarked === students.length) {
                    toast('Mark at least one student, then save.');
                    return;
                  }
                  if (unmarked && !(await confirmAction({
                    title: `${unmarked} ${unmarked === 1 ? 'student is' : 'students are'} not marked`,
                    message: `Save the ${students.length - unmarked} marked now? ${unmarked === 1 ? 'The unmarked student stays' : 'The unmarked students stay'} blank (not absent, no message to parents) until you mark and save again.`,
                    confirmLabel: 'Save marked',
                    cancelLabel: 'Keep marking',
                  }))) return;
                  save.mutate();
                }}
              >
                {save.isPending ? 'Saving…' : 'Save Attendance'}
              </button>
            </div>
            {/* Student list */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#dbeafe' }}>
                  <th style={{ padding: '7px 14px', color: '#0073b7', fontWeight: 700, textAlign: 'left' }}>#</th>
                  <th style={{ padding: '7px 14px', color: '#0073b7', fontWeight: 700, textAlign: 'left' }}>Reg No</th>
                  <th style={{ padding: '7px 14px', color: '#0073b7', fontWeight: 700, textAlign: 'left' }}>Name</th>
                  <th style={{ padding: '7px 14px', color: '#0073b7', fontWeight: 700, textAlign: 'left' }}>Status (click to change)</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, i) => {
                  const label = statuses[s.id] || 'Not Marked';
                  return (
                    <tr key={s.id} style={{ borderBottom: '1px solid #dbeafe' }}>
                      <td style={{ padding: '7px 14px', color: '#9CA3AF' }}>{i + 1}</td>
                      <td style={{ padding: '7px 14px', fontFamily: 'monospace', color: TEAL, fontWeight: 700 }}>{s.rollNo || '—'}</td>
                      <td style={{ padding: '7px 14px', fontWeight: 600 }}>{s.name}</td>
                      <td style={{ padding: '7px 14px' }}>
                        <button
                          onClick={() => cycleStatus(s.id)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                          aria-label={`Cycle attendance status for ${s.name}`}
                        >
                          <StatusBadge status={label} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {students.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>No records</td>
                  </tr>
                )}
              </tbody>
            </table>
          </>
        )}
      </td>
    </tr>
  );
}

/* ─── Student Attendance Tab ──────────────────────────────────── */
function StudentAttendanceTab() {
  const [date, setDate] = useState(today());
  const [markModal, setMarkModal] = useState(null);
  const [expandedRow, setExpandedRow] = useState(null);
  const qc = useQueryClient();

  const { data: classSections = [], isLoading, refetch } = useQuery({
    queryKey: ['class-sections-attend'],
    queryFn: () => api.get('/students/class-sections').then((r) => r.data.data || []),
    staleTime: 120_000,
  });

  // Track which class-sections have attendance marked on selected date
  const { data: markedSections = [] } = useQuery({
    queryKey: ['attendance-marked-check', date],
    queryFn: async () => {
      // For each class-section, check if attendance exists
      // We use a lightweight approach: get all attendance for the date grouped
      const results = await Promise.all(
        classSections.map(async (row) => {
          try {
            const r = await api.get('/attendance', {
              params: { classId: row.classId, sectionId: row.sectionId, date },
            });
            const students = r.data.data || [];
            const hasRecord = students.some((s) => s.attendance !== null);
            return { key: `${row.classId}-${row.sectionId}`, marked: hasRecord };
          } catch {
            return { key: `${row.classId}-${row.sectionId}`, marked: false };
          }
        })
      );
      return results;
    },
    enabled: classSections.length > 0,
    staleTime: 0,
  });

  const markedSet = new Set(markedSections.filter((m) => m.marked).map((m) => m.key));

  // Expanded inline students
  const { data: expandedStudents = [], isLoading: loadingExpanded } = useQuery({
    queryKey: ['attend-expanded', expandedRow, date],
    enabled: !!expandedRow,
    queryFn: () => {
      const [classId, sectionId] = (expandedRow || '').split('-');
      return api
        .get('/attendance', { params: { classId, sectionId: sectionId !== 'null' ? sectionId : undefined, date } })
        .then((r) => r.data.data || []);
    },
    staleTime: 0,
  });

  return (
    <div>
      {/* Sub-tab label + date picker */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '12px 20px',
          borderBottom: '1px solid #E5E7EB',
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            fontWeight: 700,
            fontSize: 14,
            color: TEAL,
            borderBottom: `2px solid ${TEAL}`,
            paddingBottom: 2,
          }}
        >
          Class Wise Attendance
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
          <input aria-label="Attendance date"
            type="date"
            value={date}
            max={today()}
            onChange={(e) => { setDate(e.target.value); setExpandedRow(null); }}
            style={{
              border: '1px solid #D1D5DB',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 13,
            }}
          />
          <button style={btnTeal} onClick={() => refetch()}>
            Refresh
          </button>
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div style={{ textAlign: 'center', padding: 48, color: '#9CA3AF' }}>Loading…</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr style={{ background: TEAL }}>
              <th style={{ padding: '11px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>S.No.</th>
              <th style={{ padding: '11px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Class</th>
              <th style={{ padding: '11px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Section</th>
              <th style={{ padding: '11px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Actions</th>
              <th style={{ padding: '11px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Details</th>
            </tr>
          </thead>
          <tbody>
            {classSections.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 40, color: '#9CA3AF' }}>
                  No class data found
                </td>
              </tr>
            )}
            {classSections.map((row, idx) => {
              const rowKey = `${row.classId}-${row.sectionId}`;
              const isMarked = markedSet.has(rowKey);
              const isExpanded = expandedRow === rowKey;
              return (
                <>
                  <tr
                    key={rowKey}
                    style={{
                      borderBottom: '1px solid #F3F4F6',
                      background: isExpanded ? TEAL_LIGHT : idx % 2 === 0 ? '#fff' : '#FAFAFA',
                    }}
                  >
                    <td style={{ padding: '10px 14px', color: '#9CA3AF' }}>{idx + 1}</td>
                    <td style={{ padding: '10px 14px', fontWeight: 600 }}>{row.className}</td>
                    <td style={{ padding: '10px 14px', color: '#374151' }}>{row.sectionName || '—'}</td>
                    <td style={{ padding: '10px 14px' }}>
                      <button
                        style={isMarked ? {
                          background: TEAL,
                          color: '#fff',
                          border: `1px solid ${TEAL}`,
                          borderRadius: 6,
                          padding: '5px 14px',
                          cursor: 'pointer',
                          fontWeight: 600,
                          fontSize: 12,
                        } : {
                          background: '#fff',
                          color: '#6B7280',
                          border: '1px solid #D1D5DB',
                          borderRadius: 6,
                          padding: '5px 14px',
                          cursor: 'pointer',
                          fontWeight: 600,
                          fontSize: 12,
                        }}
                        onClick={() => setMarkModal(row)}
                      >
                        {isMarked ? 'Attendance Marked' : 'Attendance Not Marked'}
                      </button>
                    </td>
                    <td style={{ padding: '10px 14px' }}>
                      <button aria-label="Show more"
                        style={{
                          background: 'none',
                          border: '1px solid #D1D5DB',
                          borderRadius: 6,
                          padding: '5px 12px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 13,
                          color: '#374151',
                        }}
                        onClick={() => setExpandedRow(isExpanded ? null : rowKey)}
                      >
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <ExpandedDetailRow
                      row={row}
                      students={expandedStudents}
                      loading={loadingExpanded}
                      date={date}
                      onSaved={() => {
                        qc.invalidateQueries({ queryKey: ['attendance-marked-check'] });
                        qc.invalidateQueries({ queryKey: ['attend-expanded'] });
                      }}
                    />
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      )}

      {markModal && (
        <MarkAttendanceModal
          row={markModal}
          date={date}
          onClose={() => setMarkModal(null)}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ['attendance-marked-check'] });
            qc.invalidateQueries({ queryKey: ['attend-expanded'] });
          }}
        />
      )}
    </div>
  );
}

/* ─── Staff Attendance Tab ───────────────────────────────────── */
function StaffAttendanceTab() {
  const [date, setDate] = useState(today());
  const [staffStatus, setStaffStatus] = useState({});
  const [timeIn, setTimeIn] = useState({});
  const [timeOut, setTimeOut] = useState({});
  const [selectAll, setSelectAll] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState({});

  const { data: staff = [], isLoading } = useQuery({
    queryKey: ['staff-list'],
    queryFn: () => api.get('/staff').then((r) => r.data.data || []),
    staleTime: 300_000,
  });

  // What is already recorded for the day (fingerprint check-ins, earlier
  // saves). The tab used to start everyone as present with no times, so a
  // save turned absent staff present.
  const { data: saved } = useQuery({
    queryKey: ['staff-attendance-day', date],
    queryFn: () => api.get('/attendance/staff', { params: { date } }).then((r) => r.data.data || []),
  });
  useEffect(() => {
    if (!saved) return;
    const st = {}; const tin = {}; const tout = {};
    saved.forEach((r) => { st[r.staffId] = r.status; if (r.timeIn) tin[r.staffId] = r.timeIn; if (r.timeOut) tout[r.staffId] = r.timeOut; });
    setStaffStatus(st); setTimeIn(tin); setTimeOut(tout);
  }, [saved]);

  const toggleAll = (v) => {
    setSelectAll(v);
    const m = {};
    staff.forEach((s) => (m[s.id] = v));
    setSelectedStaff(m);
  };

  const save = useMutation({
    mutationFn: () =>
      postOrQueue('/attendance/staff', {
        date,
        records: staff.map((s) => ({
          staffId: s.id,
          status: staffStatus[s.id] || 'present',
          timeIn: timeIn[s.id] || null,
          timeOut: timeOut[s.id] || null,
        })),
      }, { label: `Staff attendance, ${date}` }),
    onSuccess: (res) => (res?.queued ? toast(res.data.message, OFFLINE_TOAST) : toast.success('Staff attendance saved!')),
    onError: (err) => toast.error(err.response?.data?.message || 'Save failed'),
  });

  return (
    <div>
      {/* Date picker */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 20px',
          borderBottom: '1px solid #E5E7EB',
          flexWrap: 'wrap',
        }}
      >
        <label htmlFor="ah-staff-date" style={{ fontSize: 13, fontWeight: 600, color: '#374151' }}>Date:</label>
        <input id="ah-staff-date"
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          style={{ border: '1px solid #D1D5DB', borderRadius: 6, padding: '6px 10px', fontSize: 13 }}
        />
      </div>

      {/* Table */}
      <div style={{ overflow: 'auto' }}>
        {isLoading ? (
          <div style={{ textAlign: 'center', padding: 40, color: '#9CA3AF' }}>Loading staff…</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: TEAL }}>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'center' }}>
                  <input aria-label="Select all staff"
                    type="checkbox"
                    checked={selectAll}
                    onChange={(e) => toggleAll(e.target.checked)}
                    style={{ accentColor: '#fff' }}
                  />
                </th>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Staff ID</th>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Name</th>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Father Name</th>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Status</th>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Time In</th>
                <th style={{ padding: '10px 12px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Time Out</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s, idx) => (
                <tr key={s.id} style={{ borderBottom: '1px solid #F3F4F6', background: idx % 2 === 0 ? '#fff' : '#FAFAFA' }}>
                  <td style={{ padding: '9px 12px', textAlign: 'center' }}>
                    <input aria-label={`Select ${s.name}`}
                      type="checkbox"
                      checked={!!selectedStaff[s.id]}
                      onChange={(e) => setSelectedStaff((p) => ({ ...p, [s.id]: e.target.checked }))}
                      style={{ accentColor: TEAL }}
                    />
                  </td>
                  <td style={{ padding: '9px 12px', fontFamily: 'monospace', color: TEAL, fontWeight: 700 }}>
                    {s.empCode || `STF-${s.id}`}
                  </td>
                  <td style={{ padding: '9px 12px', fontWeight: 600 }}>{s.name}</td>
                  <td style={{ padding: '9px 12px', color: '#6B7280' }}>{s.fatherName || '—'}</td>
                  <td style={{ padding: '9px 12px' }}>
                    <select aria-label={`Status for ${s.name}`}
                      value={staffStatus[s.id] || 'present'}
                      onChange={(e) => setStaffStatus((p) => ({ ...p, [s.id]: e.target.value }))}
                      style={{
                        border: '1px solid #D1D5DB',
                        borderRadius: 6,
                        padding: '5px 8px',
                        fontSize: 13,
                        background:
                          (staffStatus[s.id] || 'present') === 'present'
                            ? '#DCFCE7'
                            : '#FEE2E2',
                        color:
                          (staffStatus[s.id] || 'present') === 'present'
                            ? '#15803D'
                            : '#B91C1C',
                        fontWeight: 600,
                      }}
                    >
                      <option value="present">Present</option>
                      <option value="absent">Absent</option>
                      <option value="leave">Leave</option>
                      <option value="late">Late</option>
                    </select>
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    <input aria-label={`Time in for ${s.name}`}
                      type="time"
                      value={timeIn[s.id] || ''}
                      onChange={(e) => setTimeIn((p) => ({ ...p, [s.id]: e.target.value }))}
                      style={{ border: '1px solid #D1D5DB', borderRadius: 6, padding: '5px 8px', fontSize: 13 }}
                    />
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    <input aria-label={`Time out for ${s.name}`}
                      type="time"
                      value={timeOut[s.id] || ''}
                      onChange={(e) => setTimeOut((p) => ({ ...p, [s.id]: e.target.value }))}
                      style={{ border: '1px solid #D1D5DB', borderRadius: 6, padding: '5px 8px', fontSize: 13 }}
                    />
                  </td>
                </tr>
              ))}
              {staff.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 32, color: '#9CA3AF' }}>
                    No staff found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Footer */}
      {staff.length > 0 && (
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #E5E7EB',
            display: 'flex',
            gap: 10,
            justifyContent: 'flex-end',
          }}
        >
          <button
            style={btnOutline}
            onClick={() => {
              setStaffStatus({});
              setTimeIn({});
              setTimeOut({});
            }}
          >
            Cancel
          </button>
          <button
            style={{ ...btnTeal, opacity: save.isPending ? 0.7 : 1 }}
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? 'Saving…' : 'Save Attendance'}
          </button>
        </div>
      )}
    </div>
  );
}

/* ─── Reports Tab ─────────────────────────────────────────────── */
function ReportsTab() {
  const [reportType, setReportType] = useState('student');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(today());
  const [reportData, setReportData] = useState(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);

  const { data: classes = [] } = useQuery({
    queryKey: ['classes'],
    queryFn: () => api.get('/classes').then((r) => r.data.data || []),
  });

  const selectedClass = classes.find((c) => c.id === parseInt(classId));
  const sections = selectedClass?.sections || [];

  const loadReport = async () => {
    setIsLoadingReport(true);
    try {
      if (reportType === 'student') {
        const r = await api.get('/attendance', {
          params: { classId: classId || undefined, sectionId: sectionId || undefined, date },
        });
        setReportData(r.data.data || []);
      } else {
        const r = await api.get('/staff');
        setReportData(r.data.data || []);
      }
    } catch (err) {
      toast.error('Failed to load report');
      setReportData([]);
    } finally {
      setIsLoadingReport(false);
    }
  };

  const subTabStyle = (t) => ({
    padding: '8px 18px',
    border: 'none',
    borderBottom: reportType === t ? `3px solid ${TEAL}` : '3px solid transparent',
    background: 'none',
    cursor: 'pointer',
    fontWeight: reportType === t ? 700 : 500,
    color: reportType === t ? TEAL : '#6B7280',
    fontSize: 13,
  });

  return (
    <div>
      {/* Sub-tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #E5E7EB', padding: '0 12px' }}>
        <button style={subTabStyle('student')} onClick={() => { setReportType('student'); setReportData(null); }}>
          Student
        </button>
        <button style={subTabStyle('staff')} onClick={() => { setReportType('staff'); setReportData(null); }}>
          Staff
        </button>
      </div>

      {/* Filters */}
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #E5E7EB', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {reportType === 'student' && (
          <>
            <div>
              <label htmlFor="ah-rep-class" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Grade</label>
              <select id="ah-rep-class"
                value={classId}
                onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}
                style={{ border: '1px solid #D1D5DB', borderRadius: 6, padding: '7px 10px', fontSize: 13, minWidth: 140 }}
              >
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ah-rep-section" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Section</label>
              <select id="ah-rep-section"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                style={{ border: '1px solid #D1D5DB', borderRadius: 6, padding: '7px 10px', fontSize: 13, minWidth: 120 }}
              >
                <option value="">All</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </>
        )}
        <div>
          <label htmlFor="ah-rep-date" style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 }}>Select Date</label>
          <input id="ah-rep-date"
            type="date"
            value={date}
            max={today()}
            onChange={(e) => setDate(e.target.value)}
            style={{ border: '1px solid #D1D5DB', borderRadius: 6, padding: '7px 10px', fontSize: 13 }}
          />
        </div>
        <button style={{ ...btnTeal, alignSelf: 'flex-end' }} onClick={loadReport} disabled={isLoadingReport}>
          {isLoadingReport ? 'Loading…' : 'Load Report'}
        </button>
        <button
          style={{ ...btnOutline, alignSelf: 'flex-end' }}
          onClick={async () => {
            try {
              const d = date ? new Date(date) : new Date();
              const resp = await api.get('/attendance/excel', {
                params: { classId: classId || undefined, sectionId: sectionId || undefined, month: d.getMonth() + 1, year: d.getFullYear() },
                responseType: 'blob',
              });
              const url = URL.createObjectURL(new Blob([resp.data]));
              const link = document.createElement('a');
              link.href = url;
              link.download = `attendance-${d.getFullYear()}-${d.getMonth() + 1}.xlsx`;
              link.click();
              URL.revokeObjectURL(url);
            } catch (err) {
              toast.error(err.response?.data?.message || 'Download failed');
            }
          }}
        >
          <Download size={14} />
          Download
        </button>
      </div>

      {/* Report table */}
      {reportData !== null && (
        <div style={{ overflow: 'auto' }}>
          {isLoadingReport ? (
            <div style={{ textAlign: 'center', padding: 40, color: '#9CA3AF' }}>Loading…</div>
          ) : reportType === 'student' ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: TEAL }}>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Reg No</th>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Name</th>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>F Name</th>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {reportData.map((s, idx) => {
                  const st = s.attendance?.status;
                  const label = st ? st.charAt(0).toUpperCase() + st.slice(1) : 'Not Marked';
                  return (
                    <tr key={s.id} style={{ borderBottom: '1px solid #F3F4F6', background: idx % 2 === 0 ? '#fff' : '#FAFAFA' }}>
                      <td style={{ padding: '9px 14px', fontFamily: 'monospace', color: TEAL, fontWeight: 700 }}>{s.rollNo || '—'}</td>
                      <td style={{ padding: '9px 14px', fontWeight: 600 }}>{s.name}</td>
                      <td style={{ padding: '9px 14px', color: '#6B7280' }}>{s.fatherName || '—'}</td>
                      <td style={{ padding: '9px 14px' }}><StatusBadge status={label} /></td>
                    </tr>
                  );
                })}
                {reportData.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 32, color: '#9CA3AF' }}>No data found</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: TEAL }}>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Staff ID</th>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Name</th>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Designation</th>
                  <th style={{ padding: '10px 14px', color: '#fff', fontWeight: 700, textAlign: 'left' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {reportData.map((s, idx) => (
                  <tr key={s.id} style={{ borderBottom: '1px solid #F3F4F6', background: idx % 2 === 0 ? '#fff' : '#FAFAFA' }}>
                    <td style={{ padding: '9px 14px', fontFamily: 'monospace', color: TEAL, fontWeight: 700 }}>{s.empCode || `STF-${s.id}`}</td>
                    <td style={{ padding: '9px 14px', fontWeight: 600 }}>{s.name}</td>
                    <td style={{ padding: '9px 14px', color: '#6B7280' }}>{s.designation || '—'}</td>
                    <td style={{ padding: '9px 14px' }}><StatusBadge status="Present" /></td>
                  </tr>
                ))}
                {reportData.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 32, color: '#9CA3AF' }}>No data found</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Main Hub Page ───────────────────────────────────────────── */
/* The other ways attendance is marked, each on its own page: fingerprint and
   face machines (with the USB reader on Daffodils ERP Desktop), face attendance
   on a phone, and the kiosk for ID cards. */
function OtherWays() {
  const isAdmin = ['admin', 'super_admin', 'principal'].includes(useAuthStore((s) => s.user?.role));
  const links = [
    isAdmin && { to: '/attendance/biometric-attendance', label: 'Fingerprint Machines', Icon: Fingerprint },
    isAdmin && { to: '/attendance/face-attendance', label: 'Face Attendance', Icon: ScanFace },
    { to: '/attendance/barcode', label: 'Attendance Kiosk', Icon: ScanLine },
  ].filter(Boolean);
  return (
    <nav aria-label="Other ways to mark attendance" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {links.map(({ to, label, Icon }) => (
        <Link key={to} to={to} className="btn btn-sm btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon size={14} /> {label}
        </Link>
      ))}
    </nav>
  );
}

export default function AttendanceHubPage() {
  const [mainTab, setMainTab] = useState('student');
  const [showHubOnboarding, setShowHubOnboarding] = useState(!localStorage.getItem('att_hub_visited'));

  const mainTabStyle = (tab) => ({
    padding: '12px 24px',
    border: 'none',
    borderBottom: mainTab === tab ? `3px solid ${TEAL}` : '3px solid transparent',
    background: 'none',
    cursor: 'pointer',
    fontWeight: mainTab === tab ? 700 : 500,
    color: mainTab === tab ? TEAL : '#6B7280',
    fontSize: 14,
    transition: 'all 0.15s',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  });

  return (
    <div style={{ padding: 'clamp(10px, 3vw, 20px)', background: '#F9FAFB', minHeight: '100vh' }}>
      {/* Hub Onboarding Modal */}
      {showHubOnboarding && (
        <div style={{position:'fixed',inset:0,background:'rgba(15,23,42,0.55)',backdropFilter:'blur(10px)',zIndex:2000,display:'flex',alignItems:'center',justifyContent:'center',padding:20}}>
          <div role="dialog" aria-modal="true" aria-labelledby="attendance-hub-onboarding-title" style={{background:'rgba(255,255,255,0.96)',backdropFilter:'blur(20px)',borderRadius:24,padding:'36px 32px',maxWidth:500,width:'100%',textAlign:'center',boxShadow:'0 25px 80px rgba(27,47,110,0.25)',animation:'scaleIn 0.3s ease-out'}}>
            <div style={{fontSize:64,marginBottom:12}}>🏫</div>
            <h2 id="attendance-hub-onboarding-title" style={{fontSize:22,fontWeight:800,color:'#1B2F6E',margin:'0 0 8px'}}>Class Attendance Hub</h2>
            <p style={{color:'#64748b',fontSize:14,lineHeight:1.7,margin:'0 0 24px'}}>Manage all attendance from one place. Switch between students, staff, and reports using the tabs below.</p>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:10,marginBottom:24,textAlign:'left'}}>
              {[
                {icon:'👨‍🎓',t:'Student Attendance',d:'Class-wise daily attendance marking'},
                {icon:'👩‍🏫',t:'Staff Attendance',d:'Track teacher & staff presence'},
                {icon:'📊',t:'Reports',d:'Download & view attendance data'},
              ].map(f => (
                <div key={f.t} style={{background:'#f8fafc',borderRadius:10,padding:'12px 10px',border:'1px solid #e2e8f0',display:'flex',flexDirection:'column',alignItems:'center',gap:6,textAlign:'center'}}>
                  <span style={{fontSize:28}}>{f.icon}</span>
                  <div style={{fontWeight:700,fontSize:11,color:'#1e3a5f'}}>{f.t}</div>
                  <div style={{fontSize:10,color:'#64748b'}}>{f.d}</div>
                </div>
              ))}
            </div>
            <button
              onClick={() => { localStorage.setItem('att_hub_visited','1'); setShowHubOnboarding(false); }}
              style={{background:'linear-gradient(135deg,#1B2F6E,#0073b7)',color:'white',border:'none',borderRadius:999,padding:'12px 32px',fontSize:14,fontWeight:700,cursor:'pointer',boxShadow:'0 4px 16px rgba(27,47,110,0.35)'}}
            >
              Get Started →
            </button>
          </div>
        </div>
      )}
      {/* IlmForge Page header */}
      <div
        style={{
          background: '#fff',
          borderRadius: 8,
          padding: '14px 20px',
          marginBottom: 16,
          boxShadow: '0 1px 3px rgba(0,0,0,0.07)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: '#1B2F6E' }}>✅ Attendance Tracker</h1>
          <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>Mark attendance, view reports, track staff punctuality</span>
        </div>
        <OtherWays />
      </div>

      {/* Main tab panel */}
      <div
        style={{
          background: '#fff',
          borderRadius: 8,
          boxShadow: '0 1px 3px rgba(0,0,0,0.07)',
          overflow: 'hidden',
        }}
      >
        {/* Main tabs */}
        {/* Scrolls sideways on a phone instead of pushing the page wider. */}
        <div role="tablist" style={{ display: 'flex', borderBottom: '1px solid #E5E7EB', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <button role="tab" aria-selected={mainTab === 'student'} style={mainTabStyle('student')} onClick={() => setMainTab('student')}>
            Student Attendance
          </button>
          <button role="tab" aria-selected={mainTab === 'staff'} style={mainTabStyle('staff')} onClick={() => setMainTab('staff')}>
            Staff Attendance
          </button>
          <button role="tab" aria-selected={mainTab === 'register'} style={mainTabStyle('register')} onClick={() => setMainTab('register')}>
            Attendance Register
          </button>
          <button role="tab" aria-selected={mainTab === 'reports'} style={mainTabStyle('reports')} onClick={() => setMainTab('reports')}>
            Reports
          </button>
        </div>

        {/* Tab content */}
        {mainTab === 'student'  && <StudentAttendanceTab />}
        {mainTab === 'staff'    && <StaffAttendanceTab />}
        {mainTab === 'register' && <div style={{ padding: 16 }}><AttendanceRegisterPage /></div>}
        {mainTab === 'reports'  && <ReportsTab />}
      </div>
    </div>
  );
}
