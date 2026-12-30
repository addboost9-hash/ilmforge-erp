/**
 * IlmForge — Video Tutorials
 *
 * Training videos for the school's staff. The list comes from the server
 * (/tutorials): IlmForge's own videos for every school, plus the ones this
 * school adds (for example its own recordings on YouTube). It used to be a
 * fixed list whose eight "Watch" links all opened youtube.com's home page,
 * with a made-up support number under it.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Play, ExternalLink, Clock, BookOpen, Plus, Trash2, Video, MessageCircle } from 'lucide-react';
import api from '../../api/client';
import useAuthStore from '../../store/auth.store';
import { confirmAction } from '../../components/ui/dialogs';
import { youTubeId } from '../../utils/youtube';

const SUPPORT_WA = 'https://wa.me/923465146609';
const SUPPORT_TEXT = '0346-5146609';
const SUGGESTED = ['Getting Started', 'Admissions', 'Attendance', 'Fees', 'Exams', 'Staff & Salary', 'Reports', 'Communication'];

const isWebLink = (s) => /^https?:\/\//i.test(String(s || '').trim());

function AddVideoForm({ categories, onDone }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ title: '', category: '', videoUrl: '', duration: '' });
  const [tried, setTried] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const titleBad = !f.title.trim();
  const linkBad = !isWebLink(f.videoUrl);

  const add = useMutation({
    mutationFn: () => api.post('/tutorials', { ...f, category: f.category.trim() || 'General' }),
    onSuccess: () => {
      toast.success('Video added. Your staff can watch it from here.');
      setF({ title: '', category: '', videoUrl: '', duration: '' });
      setTried(false);
      qc.invalidateQueries({ queryKey: ['video-tutorials'] });
      onDone?.();
    },
    onError: (e) => toast.error(e.response?.data?.message || 'The video could not be added. Try again.'),
  });

  const submit = (e) => {
    e.preventDefault();
    setTried(true);
    if (titleBad || linkBad) return;
    add.mutate();
  };

  return (
    <form className="card" onSubmit={submit} noValidate style={{ padding: 20, marginBottom: 20 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px', color: '#0F172A' }}>Add a video for your staff</h2>
      <p style={{ fontSize: 12.5, color: '#64748B', margin: '0 0 14px' }}>
        Paste a YouTube (or any web) link — for example a recording of how your school takes attendance.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div>
          <label className="form-label" htmlFor="vt-title">Title</label>
          <input id="vt-title" className="form-input" value={f.title} onChange={set('title')} placeholder="How to mark attendance" maxLength={150}
            aria-invalid={tried && titleBad ? 'true' : undefined} aria-describedby={tried && titleBad ? 'vt-title-err' : undefined} />
          {tried && titleBad ? <div id="vt-title-err" style={{ color: '#B91C1C', fontSize: 12, marginTop: 4 }}>Give the video a title.</div> : null}
        </div>
        <div>
          <label className="form-label" htmlFor="vt-link">Video link</label>
          <input id="vt-link" className="form-input" type="url" inputMode="url" value={f.videoUrl} onChange={set('videoUrl')} placeholder="https://youtu.be/…"
            aria-invalid={tried && linkBad ? 'true' : undefined} aria-describedby={tried && linkBad ? 'vt-link-err' : undefined} />
          {tried && linkBad ? <div id="vt-link-err" style={{ color: '#B91C1C', fontSize: 12, marginTop: 4 }}>Paste a link that starts with https://</div> : null}
        </div>
        <div>
          <label className="form-label" htmlFor="vt-cat">Topic</label>
          <input id="vt-cat" className="form-input" list="vt-cats" value={f.category} onChange={set('category')} placeholder="General" maxLength={60} />
          <datalist id="vt-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div>
          <label className="form-label" htmlFor="vt-dur">Length (optional)</label>
          <input id="vt-dur" className="form-input" value={f.duration} onChange={set('duration')} placeholder="5:30" maxLength={12} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14, flexWrap: 'wrap' }}>
        {onDone ? <button type="button" className="btn btn-secondary" onClick={onDone}>Cancel</button> : null}
        <button type="submit" className="btn btn-teal" disabled={add.isPending}><Plus size={15} aria-hidden="true" /> {add.isPending ? 'Adding…' : 'Add video'}</button>
      </div>
    </form>
  );
}

export default function VideoTutorialsPage() {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const canManage = ['admin', 'super_admin'].includes(user?.role);
  const [cat, setCat] = useState('All');
  const [adding, setAdding] = useState(false);

  const { data: videos = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['video-tutorials'],
    queryFn: () => api.get('/tutorials').then((r) => r.data.data || []),
    staleTime: 300_000,
  });

  const remove = useMutation({
    mutationFn: (id) => api.delete(`/tutorials/${id}`),
    onSuccess: () => { toast.success('Video removed.'); qc.invalidateQueries({ queryKey: ['video-tutorials'] }); },
    onError: (e) => toast.error(e.response?.data?.message || 'The video could not be removed.'),
  });

  const categories = useMemo(() => {
    const seen = [...new Set(videos.map((v) => v.category || 'General'))];
    return seen;
  }, [videos]);
  const suggestions = useMemo(() => [...new Set([...categories, ...SUGGESTED])], [categories]);
  const shown = cat === 'All' ? videos : videos.filter((v) => (v.category || 'General') === cat);

  return (
    <div className="page-content fade-up">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <div style={{ flex: '1 1 260px' }}>
          <h1 className="page-title">Video Tutorials</h1>
          <p className="page-subtitle">Training videos for your staff, and where to get help.</p>
        </div>
        {canManage && !adding && videos.length > 0 ? (
          <button type="button" className="btn btn-teal" onClick={() => setAdding(true)}><Plus size={15} aria-hidden="true" /> Add a video</button>
        ) : null}
      </div>

      {/* Where to start: the manual is always there, and a person answers on WhatsApp. */}
      <div className="card" style={{ marginBottom: 20, background: 'linear-gradient(135deg,#0F4C45,#0F766E)', color: '#fff', padding: '22px 24px', border: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
          <BookOpen size={40} aria-hidden="true" style={{ flexShrink: 0, opacity: 0.9 }} />
          <div style={{ flex: '1 1 260px' }}>
            <h2 style={{ fontSize: 17, fontWeight: 800, margin: '0 0 4px' }}>New to Daffodils ERP?</h2>
            <p style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.8)', margin: 0, lineHeight: 1.6 }}>
              The User Manual walks through every module step by step: admissions, attendance, fees, exams, salaries and reports.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/manual" className="btn btn-lg" style={{ background: '#fff', color: '#0F4C45', borderColor: '#fff' }}>
              <BookOpen size={16} aria-hidden="true" /> Open the User Manual
            </Link>
            <a href={SUPPORT_WA} target="_blank" rel="noopener noreferrer" className="btn btn-lg" style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.35)' }}>
              <MessageCircle size={16} aria-hidden="true" /> WhatsApp {SUPPORT_TEXT}
            </a>
          </div>
        </div>
      </div>

      {canManage && (adding || (!isLoading && !isError && videos.length === 0)) ? (
        <AddVideoForm categories={suggestions} onDone={videos.length > 0 ? () => setAdding(false) : undefined} />
      ) : null}

      {isLoading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 16 }} aria-busy="true" aria-label="Loading videos">
          {[0, 1, 2].map((i) => <div key={i} className="card skeleton" style={{ height: 230, margin: 0 }} />)}
        </div>
      ) : isError ? (
        <div className="card empty-state">
          <div className="empty-state-text">The videos could not be loaded.</div>
          <button type="button" className="btn btn-outline" style={{ marginTop: 12 }} onClick={() => refetch()}>Try again</button>
        </div>
      ) : videos.length === 0 ? (
        <div className="card empty-state">
          <Video size={40} aria-hidden="true" style={{ opacity: 0.35, marginBottom: 10 }} />
          <div className="empty-state-text">No videos yet</div>
          <div className="empty-state-sub">
            {canManage ? 'Add your first video above. Until then, the User Manual covers every module.' : 'Your school has not added any training videos yet. The User Manual covers every module.'}
          </div>
        </div>
      ) : (
        <>
          {categories.length > 1 ? (
            <div role="group" aria-label="Show videos about" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
              {['All', ...categories].map((c) => (
                <button key={c} type="button" aria-pressed={cat === c} className={`btn btn-sm ${cat === c ? 'btn-teal' : 'btn-outline'}`} onClick={() => setCat(c)}>{c}</button>
              ))}
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 16 }}>
            {shown.map((t) => {
              const yt = youTubeId(t.videoUrl);
              const safe = isWebLink(t.videoUrl);
              const own = t.schoolId != null;
              return (
                <article key={t.id} className="card" style={{ padding: 0, overflow: 'hidden', margin: 0, display: 'flex', flexDirection: 'column' }}>
                  <a href={safe ? t.videoUrl : undefined} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${t.title} (opens in a new tab)`}
                    style={{ position: 'relative', display: 'block', aspectRatio: '16 / 9', background: 'linear-gradient(135deg,#0F4C45,#0F766E)' }}>
                    {yt ? <img src={`https://i.ytimg.com/vi/${encodeURIComponent(yt)}/mqdefault.jpg`} alt="" loading="lazy" width="320" height="180" onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : null}
                    <span aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <span style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(255,255,255,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(0,0,0,0.25)' }}>
                        <Play size={20} color="#0F766E" fill="#0F766E" />
                      </span>
                    </span>
                    {t.duration ? (
                      <span style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(0,0,0,0.75)', color: '#fff', fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={11} aria-hidden="true" /> {t.duration}
                      </span>
                    ) : null}
                  </a>
                  <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                    <span className="badge badge-teal" style={{ alignSelf: 'flex-start' }}>{t.category || 'General'}</span>
                    <h2 style={{ fontWeight: 700, fontSize: 14, color: '#0F172A', margin: 0, lineHeight: 1.4 }}>{t.title}</h2>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 6, flexWrap: 'wrap' }}>
                      {safe ? (
                        <a href={t.videoUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline">
                          <Play size={13} aria-hidden="true" /> Watch <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      ) : null}
                      <span style={{ fontSize: 11.5, color: '#64748B' }}>{own ? 'Added by your school' : 'From Daffodils ERP'}</span>
                      {canManage && own ? (
                        <button type="button" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto', color: '#B91C1C' }}
                          aria-label={`Remove ${t.title}`}
                          onClick={async () => {
                            if (await confirmAction({ title: `Remove "${t.title}"?`, message: 'Staff will no longer see it here. The video itself stays where it is.', confirmLabel: 'Remove', danger: true })) remove.mutate(t.id);
                          }}>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
