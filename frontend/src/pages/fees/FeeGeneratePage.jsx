/**
 * IlmForge — Fee Generate Page
 * 3 tabs: Generate Monthly Fee | Generate Custom Fee | Generate Transport Fee
 */
import { useState, useEffect, useId, isValidElement, cloneElement } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { toPaisa } from '../../utils/currency';
import useFeeTypes from '../../hooks/useFeeTypes';
import {
  DollarSign,
  Bus,
  FileText,
  Plus,
  CheckCircle,
  ChevronDown,
  ThumbsUp,
} from 'lucide-react';

/* ─── Constants ─────────────────────────────────────── */
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// The month and year it is now in Pakistan (UTC+5 all year), whatever zone
// the PC clock is set to. Read when a tab opens, not when the app loaded, so
// a screen left open into a new month still starts on the right one.
const pkNow = () => {
  const pk = new Date(Date.now() + 5 * 3600e3);
  return { month: MONTHS[pk.getUTCMonth()], year: String(pk.getUTCFullYear()) };
};

// A few years back for a school entering its old fees, and next year for
// billing ahead in December. A fixed list went stale every January.
const feeYears = () => {
  const y = Number(pkNow().year);
  return Array.from({ length: 7 }, (_, i) => y - 5 + i);
};


// The 10th of the fee month, as YYYY-MM-DD. Built as text: converting local
// midnight with toISOString() gave the 9th on a Pakistan clock.
function getDefaultDueDate(month, year) {
  const m = String(MONTHS.indexOf(month) + 1).padStart(2, '0');
  return `${year}-${m}-10`;
}

/* ─── Shared sub-components ─────────────────────────── */
// The label is tied to the field inside (htmlFor/id) so screen readers and
// voice control can find the field by its label.
function FormGroup({ label, children }) {
  const autoId = useId();
  const field = isValidElement(children) && typeof children.type === 'string' ? children : null;
  const fieldId = field ? (field.props.id || autoId) : undefined;
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={fieldId}>{label}</label>
      {field ? cloneElement(field, { id: fieldId }) : children}
    </div>
  );
}

// The school's own campuses. This offered three invented ones whose names
// the server could not read as a campus, so every choice billed all campuses.
function CampusSelect({ value, onChange }) {
  const { campuses } = useFeeTypes();
  if (campuses.length < 2) return null;
  return (
    <FormGroup label="Campus">
      <select className="form-select" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">All campuses</option>
        {campuses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </FormGroup>
  );
}

function ClassSelect({ classes, value, onChange }) {
  return (
    <FormGroup label="Class">
      <select className="form-select" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">-- Select Class --</option>
        {(classes || []).map(c => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
    </FormGroup>
  );
}

function SectionSelect({ sections, value, onChange, disabled }) {
  return (
    <FormGroup label="Section">
      <select
        className="form-select"
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
      >
        <option value="">-- Select Section --</option>
        {(sections || []).map(s => (
          <option key={s.id || s} value={s.id || s}>{s.name || s}</option>
        ))}
      </select>
    </FormGroup>
  );
}

/* ─── Tab button ─────────────────────────────────────── */
function TabBtn({ active, onClick, icon: Icon, label }) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '10px 20px',
        border: 'none',
        borderBottom: active ? '3px solid #0D9488' : '3px solid transparent',
        background: 'transparent',
        color: active ? '#0D9488' : '#64748B',
        fontWeight: active ? 700 : 500,
        fontSize: 13,
        cursor: 'pointer',
        transition: 'all 0.15s',
        whiteSpace: 'nowrap',
      }}
    >
      <Icon size={16} />
      {label}
    </button>
  );
}

/* ─── Generate button ────────────────────────────────── */
function GenerateBtn({ label, loading, disabled, onClick }) {
  return (
    <button
      className="btn"
      style={{
        width: '100%',
        justifyContent: 'center',
        background: loading || disabled ? '#9CA3AF' : 'linear-gradient(135deg,#16A34A,#15803D)',
        color: '#fff',
        border: 'none',
        padding: '12px 20px',
        borderRadius: 9,
        fontSize: 14,
        fontWeight: 700,
        cursor: loading || disabled ? 'not-allowed' : 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        marginTop: 8,
        transition: 'all 0.15s',
      }}
      onClick={onClick}
      disabled={loading || disabled}
    >
      <ThumbsUp size={16} />
      {loading ? 'Generating...' : label}
    </button>
  );
}

/* ─── Year select ────────────────────────────────────── */
function YearSelect({ value, onChange }) {
  return (
    <FormGroup label="Fee Year">
      <select className="form-select" value={value} onChange={e => onChange(e.target.value)}>
        {feeYears().map(y => <option key={y} value={y}>{y}</option>)}
      </select>
    </FormGroup>
  );
}

/* ─── What the server did ────────────────────────────── */
// Its own words ("12 invoices generated, 3 already billed for July 2026", or
// "no active students found"), after the class name. The message made up
// here hid the reason when nothing was billed.
function showResult(res, className, setBanner) {
  const made = res.data?.data?.generated || 0;
  const msg = `${className}: ${res.data?.message || `${made} invoices generated.`}`;
  setBanner({ message: msg, nothingMade: made === 0 });
  if (made === 0) toast(msg);
  else toast.success(msg);
}

/* ─── Result Banner ──────────────────────────────────── */
// Green when bills were made. Amber when nothing was: every student already
// had the bill, or the class has no active students. That is not a failure,
// but a green tick there read as "done" when no bill had been made.
function SuccessBanner({ message, onDismiss, nothingMade }) {
  if (!message) return null;
  const c = nothingMade
    ? { bg: '#FEF3C7', border: '#FCD34D', icon: '#B45309', text: '#92400E' }
    : { bg: '#DCFCE7', border: '#86EFAC', icon: '#16A34A', text: '#15803D' };
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      background: c.bg,
      border: `1px solid ${c.border}`,
      borderRadius: 9,
      padding: '12px 16px',
      marginTop: 12,
    }}>
      <CheckCircle size={18} color={c.icon} />
      <span style={{ color: c.text, fontWeight: 600, fontSize: 13 }}>{message}</span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: c.text, fontSize: 18, lineHeight: 1 }}
      >
        &times;
      </button>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   TAB 1 — Generate Monthly Fee
═══════════════════════════════════════════════════════ */
function MonthlyFeeTab({ classes }) {
  const [campus, setCampus]           = useState('');
  const [classId, setClassId]         = useState('');
  const [sectionId, setSectionId]     = useState('');
  const [month, setMonth]             = useState(() => pkNow().month);
  const [year, setYear]               = useState(() => pkNow().year);
  const [dueDate, setDueDate]         = useState(() => getDefaultDueDate(pkNow().month, pkNow().year));
  const [lateFee, setLateFee]         = useState('0');
  const [autoTransport, setAutoTransport] = useState(false);
  const [banner, setBanner]           = useState(null);

  /* sections: load from class object or use demo placeholders */
  const selectedClass = (classes || []).find(c => String(c.id) === String(classId));
  const sections = selectedClass?.sections || selectedClass?.Sections || [];

  /* update due date when month/year changes */
  useEffect(() => {
    setDueDate(getDefaultDueDate(month, year));
  }, [month, year]);

  /* clear section when class changes */
  useEffect(() => {
    setSectionId('');
  }, [classId]);

  const mutation = useMutation({
    mutationFn: body => api.post('/fees/generate', body),
    onSuccess: (res, variables) => {
      const cls = (classes || []).find(c => String(c.id) === String(variables.classId));
      const className = cls?.name || `Class ${variables.classId}`;
      showResult(res, className, setBanner);
    },
    onError: err => toast.error(err.response?.data?.message || 'Failed to generate fee. Please try again.'),
  });

  const handleGenerate = () => {
    if (!classId) return toast.error('Please select a class');
    if (Number(lateFee) < 0) return toast.error('Late fee cannot be negative.');
    // Convert month name to number (1-12)
    const monthNum = MONTHS.indexOf(month) + 1;
    mutation.mutate({
      type: 'monthly',
      campusId: campus || 'all',   // send campusId for filtering
      classId:  parseInt(classId, 10),
      sectionId: sectionId ? parseInt(sectionId, 10) : undefined,
      month:  monthNum,                // send number, not string
      year:   parseInt(year, 10),
      dueDate,
      // Typed in rupees, stored as sent: Rs 500 went in as 500 paisa (Rs 5).
      lateFee: toPaisa(lateFee),
      autoTransport,
    });
  };

  return (
    <div style={{ maxWidth: 560 }}>
      <CampusSelect value={campus} onChange={setCampus} />
      <ClassSelect classes={classes} value={classId} onChange={setClassId} />
      <SectionSelect
        sections={sections}
        value={sectionId}
        onChange={setSectionId}
        disabled={!classId}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <FormGroup label="Fee Month">
          <select className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
            {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </FormGroup>
        <YearSelect value={year} onChange={setYear} />
      </div>

      <FormGroup label="Due Date">
        <input
          className="form-input"
          type="date"
          value={dueDate}
          onChange={e => setDueDate(e.target.value)}
        />
      </FormGroup>

      <FormGroup label="Late Fee (Rs.)">
        <input
          className="form-input"
          type="number"
          min="0"
          value={lateFee}
          onChange={e => setLateFee(e.target.value)}
          placeholder="0"
        />
      </FormGroup>

      {/* Transport checkbox */}
      <div style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
        background: '#F8FAFC',
        border: '1px solid #E2E8F0',
        borderRadius: 8,
        padding: '10px 14px',
        marginBottom: 12,
        cursor: 'pointer',
      }}
        onClick={() => setAutoTransport(v => !v)}
      >
        <input
          type="checkbox"
          aria-label="Auto-generate transport fee"
          checked={autoTransport}
          onChange={e => setAutoTransport(e.target.checked)}
          style={{ marginTop: 2, cursor: 'pointer', accentColor: '#0D9488' }}
          onClick={e => e.stopPropagation()}
        />
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#1E3A5F', marginBottom: 2 }}>
            Auto-generate transport fee
          </div>
          <div style={{ fontSize: 12, color: '#64748B' }}>
            Auto-generate transport fee based on student route fare
          </div>
        </div>
      </div>

      <GenerateBtn
        label={`Generate Fee for ${month} ${year}`}
        loading={mutation.isPending}
        disabled={!classId}
        onClick={handleGenerate}
      />

      <SuccessBanner {...banner} onDismiss={() => setBanner(null)} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   TAB 2 — Generate Custom Fee
═══════════════════════════════════════════════════════ */
function CustomFeeTab({ classes }) {
  const [campus, setCampus]       = useState('');
  const [classId, setClassId]     = useState('');
  const [sectionId, setSectionId] = useState('');
  const [month, setMonth]         = useState(() => pkNow().month);
  const [year, setYear]           = useState(() => pkNow().year);
  const [feeType, setFeeType]     = useState('');
  const [amount, setAmount]       = useState('');
  const [banner, setBanner]       = useState(null);

  // The school's fee types (Fees → Fee Types), for this campus. This read
  // that page's list from this browser only, and drew it as text when it
  // held { name, campus } entries, which broke the page.
  const { types, isLoading: typesLoading } = useFeeTypes();
  const feeTypes = types.filter(t => t.campusId == null || !campus || String(t.campusId) === String(campus)).map(t => t.name);

  const selectedClass = (classes || []).find(c => String(c.id) === String(classId));
  const sections = selectedClass?.sections || selectedClass?.Sections || [];

  useEffect(() => { setSectionId(''); }, [classId]);

  const mutation = useMutation({
    mutationFn: body => api.post('/fees/generate', body),
    onSuccess: (res, variables) => {
      const cls = (classes || []).find(c => String(c.id) === String(variables.classId));
      showResult(res, cls?.name || `Class ${variables.classId}`, setBanner);
      setAmount('');
    },
    // A failed request is a failure. This used to announce "Custom fee
    // generated successfully!" whenever the server gave no message, such as
    // when the connection dropped and nothing had been billed.
    onError: err => toast.error(err.response?.data?.message || 'Failed to generate fee. Please try again.'),
  });

  const handleGenerate = () => {
    if (!classId)  return toast.error('Please select a class');
    if (!feeType)  return toast.error('Please select a fee type');
    if (!amount || parseFloat(amount) <= 0) return toast.error('Please enter a valid amount');
    const monthNum = MONTHS.indexOf(month) + 1;
    // FIX: POST /fees/generate requires { classId, month, year } and reads the amount
    // from `customAmount` / title from `feeTitle` (see fee.routes.js) — this used to
    // send { feeType, amount } with no month/year at all, so every "Generate Custom
    // Fee" submission failed with 400 "classId, month, year required." Money fields
    // are stored in paisa across this module, so the Rupee input is scaled by 100.
    mutation.mutate({
      type: 'custom',
      campusId: campus || 'all',
      classId: parseInt(classId, 10),
      sectionId: sectionId ? parseInt(sectionId, 10) : undefined,
      month: monthNum,
      year: parseInt(year, 10),
      dueDate: getDefaultDueDate(month, year),
      feeTitle: feeType,
      customAmount: toPaisa(amount),
    });
  };

  return (
    <div style={{ maxWidth: 560 }}>
      <CampusSelect value={campus} onChange={setCampus} />
      <ClassSelect classes={classes} value={classId} onChange={setClassId} />
      <SectionSelect
        sections={sections}
        value={sectionId}
        onChange={setSectionId}
        disabled={!classId}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <FormGroup label="Fee Month">
          <select className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
            {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </FormGroup>
        <YearSelect value={year} onChange={setYear} />
      </div>

      <FormGroup label="Fee Type">
        <select className="form-select" value={feeType} onChange={e => setFeeType(e.target.value)}>
          <option value="">{typesLoading ? 'Loading…' : feeTypes.length ? '-- Select Fee Type --' : '-- No fee types: add them under Fee Types --'}</option>
          {feeTypes.map(ft => <option key={ft} value={ft}>{ft}</option>)}
        </select>
      </FormGroup>

      {/* Info note */}
      <div style={{
        background: '#FFF5F5',
        border: '1px solid #FECACA',
        borderLeft: '4px solid #EF4444',
        borderRadius: 7,
        padding: '9px 13px',
        marginBottom: 14,
        fontSize: 12,
        color: '#B91C1C',
        fontWeight: 500,
        lineHeight: 1.5,
      }}>
        To Add A Fee Type, Kindly Goto &gt; Accounting &gt; Fee Types &gt; Add Details &gt; Save.
      </div>

      <FormGroup label="Amount — Enter Total Amount">
        <input
          className="form-input"
          type="number"
          min="0"
          value={amount}
          onChange={e => setAmount(e.target.value)}
          placeholder="Enter Total Amount"
        />
      </FormGroup>

      <GenerateBtn
        label="Generate Fee"
        loading={mutation.isPending}
        disabled={!classId || !feeType || !amount}
        onClick={handleGenerate}
      />

      <SuccessBanner {...banner} onDismiss={() => setBanner(null)} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   TAB 3 — Generate Transport Fee
═══════════════════════════════════════════════════════ */
function TransportFeeTab({ classes }) {
  const [campus, setCampus]       = useState('');
  const [classId, setClassId]     = useState('');
  const [sectionId, setSectionId] = useState('');
  const [month, setMonth]         = useState(() => pkNow().month);
  const [year, setYear]           = useState(() => pkNow().year);
  const [amount, setAmount]       = useState('');
  const [banner, setBanner]       = useState(null);

  const selectedClass = (classes || []).find(c => String(c.id) === String(classId));
  const sections = selectedClass?.sections || selectedClass?.Sections || [];

  useEffect(() => { setSectionId(''); }, [classId]);

  const mutation = useMutation({
    mutationFn: body => api.post('/fees/generate', body),
    onSuccess: (res, variables) => {
      const cls = (classes || []).find(c => String(c.id) === String(variables.classId));
      showResult(res, cls?.name || `Class ${variables.classId}`, setBanner);
    },
    onError: err => toast.error(err.response?.data?.message || 'Failed to generate fee. Please try again.'),
  });

  const handleGenerate = () => {
    if (!classId) return toast.error('Please select a class');
    if (!amount || parseFloat(amount) <= 0) return toast.error('Please enter the transport fee amount');
    const monthNum = MONTHS.indexOf(month) + 1;
    mutation.mutate({
      type:      'transport',
      feeTitle:  `Transport Fee Of ${month}`,
      campusId:  campus || 'all',
      classId:   parseInt(classId, 10),
      sectionId: sectionId ? parseInt(sectionId, 10) : undefined,
      month:     monthNum,
      year:      parseInt(year, 10),
      dueDate:   getDefaultDueDate(month, year),
      // The server bills whatever amount it is given; with none it fell back
      // to the class's monthly fee, so transport was billed at the tuition rate.
      customAmount: toPaisa(amount),
    });
  };

  return (
    <div style={{ maxWidth: 560 }}>
      <CampusSelect value={campus} onChange={setCampus} />
      <ClassSelect classes={classes} value={classId} onChange={setClassId} />
      <SectionSelect
        sections={sections}
        value={sectionId}
        onChange={setSectionId}
        disabled={!classId}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <FormGroup label="Fee Month">
          <select className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
            {MONTHS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </FormGroup>
        <YearSelect value={year} onChange={setYear} />
      </div>

      <FormGroup label="Transport Fee per Student (Rs.)">
        <input
          className="form-input"
          type="number"
          min="0"
          value={amount}
          onChange={e => setAmount(e.target.value)}
          placeholder="e.g. 2500"
        />
      </FormGroup>

      <GenerateBtn
        label={`Generate Transport Fee for ${month} ${year}`}
        loading={mutation.isPending}
        disabled={!classId || !amount}
        onClick={handleGenerate}
      />

      <SuccessBanner {...banner} onDismiss={() => setBanner(null)} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   Main Page
═══════════════════════════════════════════════════════ */
const TABS = [
  { id: 'monthly',   label: 'Generate Monthly Fee',    Icon: DollarSign },
  { id: 'custom',    label: 'Generate Custom Fee',      Icon: FileText   },
  { id: 'transport', label: 'Generate Transport Fee',   Icon: Bus        },
];

export default function FeeGeneratePage() {
  const [activeTab, setActiveTab] = useState('monthly');

  const { data: classes, isLoading: classesLoading } = useQuery({
    queryKey: ['classes'],
    queryFn: () => api.get('/classes').then(r => r.data.data),
  });

  return (
    <div className="page-content fade-in">
      {/* Page header */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          <div style={{
            width: 38, height: 38, borderRadius: 10,
            background: 'linear-gradient(135deg,#0D9488,#0F766E)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <DollarSign size={19} color="#fff" />
          </div>
          <h1 className="page-title" style={{ margin: 0 }}>Generate Fee</h1>
        </div>
        <p style={{ color: '#64748B', fontSize: 13, marginTop: 2 }}>
          Generate monthly, custom, or transport fee invoices for students
        </p>
      </div>

      {/* Card with tabs */}
      <div className="card" style={{ padding: 0 }}>

        {/* Tab bar */}
        <div style={{
          display: 'flex',
          borderBottom: '1px solid #E2E8F0',
          paddingLeft: 16,
          background: '#FAFBFC',
          borderRadius: '12px 12px 0 0',
          overflowX: 'auto',
          gap: 0,
        }}>
          {TABS.map(({ id, label, Icon }) => (
            <TabBtn
              key={id}
              active={activeTab === id}
              onClick={() => setActiveTab(id)}
              icon={Icon}
              label={label}
            />
          ))}
        </div>

        {/* Tab content */}
        <div style={{ padding: '24px 28px', paddingBottom: 32 }}>
          {classesLoading ? (
            <div style={{ color: '#94A3B8', fontSize: 14, padding: '20px 0' }}>
              Loading classes...
            </div>
          ) : (
            <>
              {activeTab === 'monthly'   && <MonthlyFeeTab   classes={classes} />}
              {activeTab === 'custom'    && <CustomFeeTab    classes={classes} />}
              {activeTab === 'transport' && <TransportFeeTab classes={classes} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
