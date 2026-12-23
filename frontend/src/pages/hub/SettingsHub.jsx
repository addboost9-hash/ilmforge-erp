/**
 * IlmForge — Settings Hub
 * Sidebar-nav layout with 4 category groups instead of horizontal tab strip.
 * All existing setting component integrations are preserved exactly.
 */
import { lazy, Suspense, useState, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Settings, Palette, School, Globe, Mail, MessageSquare,
  Fingerprint, Printer, CreditCard, Shield, FileText,
  Bell, BookOpen, Sliders, Building2,
  Calendar, Layers, Zap, Users, Key, ClipboardList,
  ChevronRight, Database, Smartphone, Search,
} from 'lucide-react';

/* ── Lazy-loaded setting pages ── */
const SchoolProfile     = lazy(() => import('../settings/SchoolProfilePage'));
const GeneralSettings   = lazy(() => import('../settings/GeneralSettingsPage'));
const SessionsPage      = lazy(() => import('../settings/SessionsPage'));
const CampusesPage      = lazy(() => import('../settings/CampusesPage'));
const AdminsPage        = lazy(() => import('../settings/AdminsPage'));
const SMSTemplates      = lazy(() => import('../settings/SMSTemplatesPage'));
const ChannelSettings   = lazy(() => import('../settings/ChannelSettingsPage'));
const ThemeSettings     = lazy(() => import('../settings/ThemeSettingsPage'));
const ExamSettings      = lazy(() => import('../settings/ExamSettingsPage'));
const PaymentSettings   = lazy(() => import('../settings/PaymentSettingsPage'));
const BiometricSettings = lazy(() => import('../settings/BiometricSettingsPage'));
const ThermalPrinter    = lazy(() => import('../settings/ThermalPrinterPage'));
const WebsiteSettings   = lazy(() => import('../settings/WebsiteManagementPage'));
const AutomationPage    = lazy(() => import('../settings/AutomationPage'));
const ProfilePage       = lazy(() => import('../settings/ProfilePage'));
const ClassesPage       = lazy(() => import('../settings/ClassesPage'));
const SubjectsPage      = lazy(() => import('../settings/SubjectsPage'));
const PermissionsMatrix = lazy(() => import('../settings/PermissionsMatrixPage'));
const AuditLogs         = lazy(() => import('../settings/AuditLogsPage'));
const NotificationConfig= lazy(() => import('../settings/NotificationConfigPage'));
const BackupPage        = lazy(() => import('../backup/BackupPage'));

const L = (C) => () => (
  <Suspense fallback={<div style={{ padding:'40px 20px', textAlign:'center', color:'#9CA3AF', fontSize:13 }}>Loading…</div>}>
    <C />
  </Suspense>
);

/* ── Category groups & their items ── */
const GROUPS = [
  {
    id: 'school-setup',
    label: 'School Setup',
    icon: School,
    color: '#0F766E',
    items: [
      { id: 'profile',   label: 'School Profile',   icon: School,       hint: 'Logo + basic info',   render: L(SchoolProfile) },
      { id: 'campuses',  label: 'Campuses',          icon: Building2,    hint: 'Multi-branch setup',  render: L(CampusesPage) },
      { id: 'sessions',  label: 'Sessions',          icon: Calendar,     hint: 'Academic years',      render: L(SessionsPage) },
      { id: 'classes',   label: 'Classes',           icon: Layers,       hint: 'Grade management',    render: L(ClassesPage) },
      { id: 'subjects',  label: 'Subjects',          icon: BookOpen,     hint: 'Subject catalogue',   render: L(SubjectsPage) },
      { id: 'general',   label: 'General Settings',  icon: Sliders,      hint: 'Preferences',         render: L(GeneralSettings) },
      { id: 'payment',   label: 'Payment Settings',  icon: CreditCard,   hint: 'Bank account, challan', render: L(PaymentSettings) },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    icon: Globe,
    color: '#7C3AED',
    items: [
      { id: 'channels',   label: 'Email/SMS/WhatsApp', icon: Mail,        hint: 'SMTP + SMS + WA config', render: L(ChannelSettings) },
      { id: 'smstpl',     label: 'SMS Templates',    icon: MessageSquare, hint: '15 auto templates',   render: L(SMSTemplates) },
      { id: 'automation', label: 'Automation Rules', icon: Zap,           hint: 'Auto triggers',       render: L(AutomationPage) },
      { id: 'website',    label: 'Website Mgmt.',    icon: Globe,         hint: 'School website',      render: L(WebsiteSettings) },
      { id: 'notifconfig',label: 'Notif. Config',    icon: Bell,          hint: 'Alert preferences',   render: L(NotificationConfig) },
    ],
  },
  {
    id: 'hardware',
    label: 'Hardware',
    icon: Printer,
    color: '#D97706',
    items: [
      { id: 'biometric', label: 'Biometric Devices', icon: Fingerprint,   hint: 'Device setup',        render: L(BiometricSettings) },
      { id: 'thermal',   label: 'Thermal Printer',   icon: Printer,       hint: 'Receipt printer',     render: L(ThermalPrinter) },
    ],
  },
  {
    id: 'system',
    label: 'System',
    icon: Shield,
    color: '#DC2626',
    items: [
      { id: 'admins',      label: 'Admins & Roles',      icon: Users,         hint: 'Accounts + permissions', render: L(AdminsPage) },
      { id: 'permissions', label: 'Permissions Matrix',  icon: Key,           hint: 'Role-based access',      render: L(PermissionsMatrix) },
      { id: 'auditlogs',   label: 'Audit Logs',          icon: ClipboardList, hint: 'Activity history',       render: L(AuditLogs) },
      { id: 'theme',       label: 'Theme & Branding',    icon: Palette,       hint: 'Colors + logo',          render: L(ThemeSettings) },
      { id: 'exam',        label: 'Exam Settings',       icon: FileText,      hint: 'Grading rules',          render: L(ExamSettings) },
      { id: 'backup',      label: 'Backup & Restore',    icon: Database,      hint: 'DB export/import',       render: L(BackupPage) },
      { id: 'myprofile',   label: 'My Profile',          icon: Users,         hint: 'Change password',        render: L(ProfilePage) },
    ],
  },
];

/* Flat list of all items for lookup */
const ALL_ITEMS = GROUPS.flatMap(g => g.items.map(item => ({ ...item, groupId: g.id, groupColor: g.color })));

const ACCENT = '#1B2F6E';

export default function SettingsHub() {
  const [params, setParams] = useSearchParams();
  const [searchQ, setSearchQ] = useState('');
  const activeId = params.get('tab') || ALL_ITEMS[0]?.id;

  const activeItem = useMemo(
    () => ALL_ITEMS.find(i => i.id === activeId) || ALL_ITEMS[0],
    [activeId]
  );

  const contentRef = useRef(null);
  const go = (id) => {
    setParams({ tab: id }, { replace: false }); setSearchQ('');
    // On a phone the menu sits above the page it opens: bring that page into view.
    if (window.matchMedia('(max-width: 768px)').matches) {
      requestAnimationFrame(() => contentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  // Search filter
  const filteredGroups = useMemo(() => {
    if (!searchQ.trim()) return GROUPS;
    const q = searchQ.toLowerCase();
    return GROUPS.map(g => ({
      ...g,
      items: g.items.filter(i => i.label.toLowerCase().includes(q) || (i.hint||'').toLowerCase().includes(q)),
    })).filter(g => g.items.length > 0);
  }, [searchQ]);

  const totalItems = GROUPS.flatMap(g => g.items).length;

  return (
    <div className="hub-shell">

      {/* ── Enhanced Hub Header ── */}
      <div style={{ background: `linear-gradient(135deg, ${ACCENT} 0%, #0073b7 100%)`, padding: '18px 24px', color: 'white' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12, marginBottom:14 }}>
          <div style={{ display:'flex', alignItems:'center', gap:12 }}>
            <div style={{ width:44, height:44, borderRadius:10, background:'rgba(255,255,255,0.15)', display:'flex', alignItems:'center', justifyContent:'center' }}>
              <Settings size={22} color="white"/>
            </div>
            <div>
              <div style={{ fontSize:20, fontWeight:800, letterSpacing:-0.3 }}>Settings Hub</div>
              <div style={{ fontSize:12.5, opacity:0.8, marginTop:2 }}>
                School profile, sessions, integrations, theme — the complete configuration in one place &nbsp;({totalItems} settings)
              </div>
            </div>
          </div>
          <div style={{ display:'flex', gap:8 }}>
            <button className="btn btn-sm" onClick={() => go('profile')} style={{ background:'white', color:ACCENT, border:'none', fontWeight:700 }}>
              <School size={13}/> School Profile
            </button>
            <button className="btn btn-sm" onClick={() => go('theme')} style={{ background:'rgba(255,255,255,0.15)', color:'white', border:'1px solid rgba(255,255,255,0.3)', fontWeight:600 }}>
              <Palette size={13}/> Theme
            </button>
            <button className="btn btn-sm" onClick={() => go('admins')} style={{ background:'rgba(255,255,255,0.15)', color:'white', border:'1px solid rgba(255,255,255,0.3)', fontWeight:600 }}>
              <Users size={13}/> Admins
            </button>
          </div>
        </div>

        {/* Search settings */}
        <div style={{ position:'relative', maxWidth:360 }}>
          <Search size={14} style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)', color:'rgba(255,255,255,0.6)' }}/>
          <input
            aria-label="Search settings"
            style={{ width:'100%', padding:'8px 12px 8px 32px', borderRadius:8, border:'1px solid rgba(255,255,255,0.25)', background:'rgba(255,255,255,0.12)', color:'white', fontSize:13, outline:'none', fontFamily:'inherit' }}
            placeholder="Search settings…"
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
          />
        </div>
      </div>

      {/* Main Layout: Sidebar + Content */}
      <div className="content-wrapper" style={{ paddingTop: 20 }}>
        <div className="side-layout" style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>

          {/* LEFT SIDEBAR NAV */}
          <aside className="side-panel" style={{
            width: 240, flexShrink: 0,
            background: 'var(--card-bg)',
            borderRadius: 'var(--card-radius)',
            border: 'var(--card-border)',
            boxShadow: 'var(--card-shadow)',
            overflow: 'hidden',
            position: 'sticky', top: 80,
          }}>
            {filteredGroups.map((group, gi) => {
              const GroupIcon = group.icon;
              const isGroupActive = group.items.some(i => i.id === activeId);
              return (
                <div key={group.id}>
                  {/* Group Header */}
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '10px 14px 6px',
                    borderTop: gi === 0 ? 'none' : '1px solid var(--border-light)',
                    background: gi === 0 ? 'transparent' : 'var(--surface-2)',
                  }}>
                    <div style={{
                      width: 22, height: 22, borderRadius: 6,
                      background: isGroupActive ? group.color + '22' : 'var(--content-bg)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      <GroupIcon size={12} style={{ color: isGroupActive ? group.color : 'var(--text-muted)' }} />
                    </div>
                    <span style={{
                      fontSize: 10, fontWeight: 800, letterSpacing: 1,
                      textTransform: 'uppercase',
                      color: isGroupActive ? group.color : 'var(--text-muted)',
                    }}>
                      {group.label}
                    </span>
                  </div>

                  {/* Group Items */}
                  <div style={{ padding: '2px 8px 6px' }}>
                    {group.items.map(item => {
                      const isActive = item.id === activeId;
                      const ItemIcon = item.icon;
                      return (
                        <button
                          key={item.id}
                          onClick={() => go(item.id)}
                          style={{
                            display: 'flex', alignItems: 'center', gap: 9,
                            width: '100%', padding: '7px 10px',
                            borderRadius: 'var(--r-lg)', border: 'none', cursor: 'pointer',
                            background: isActive ? group.color + '15' : 'transparent',
                            borderLeft: isActive ? `3px solid ${group.color}` : '3px solid transparent',
                            transition: 'all .13s', textAlign: 'left',
                            fontFamily: 'inherit',
                          }}
                          onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'var(--content-bg)'; }}
                          onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
                        >
                          <div style={{
                            width: 26, height: 26, borderRadius: 6,
                            background: isActive ? group.color + '22' : 'var(--content-bg)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            flexShrink: 0, transition: 'background .12s',
                          }}>
                            <ItemIcon size={13} style={{ color: isActive ? group.color : 'var(--text-muted)' }} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{
                              fontSize: 12.5, fontWeight: isActive ? 700 : 500,
                              color: isActive ? group.color : 'var(--text-primary)',
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}>
                              {item.label}
                            </div>
                            {item.hint && (
                              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 1 }}>
                                {item.hint}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </aside>

          {/* RIGHT CONTENT AREA */}
          <div ref={contentRef} style={{ flex: 1, minWidth: 0, scrollMarginTop: 12 }}>
            {/* Breadcrumb */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              fontSize: 12, color: 'var(--text-muted)', fontWeight: 600,
              marginBottom: 14, paddingLeft: 2,
            }}>
              <span style={{ color: 'var(--text-secondary)' }}>Settings</span>
              <ChevronRight size={12} />
              <span style={{ color: activeItem?.groupColor || ACCENT }}>{activeItem?.label}</span>
            </div>

            {/* Active component */}
            <div className="hub-content">
              {activeItem?.render?.()}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
