/**
 * IlmForge — AI keys (Settings → AI keys, /settings/ai).
 *
 * The AI services the school uses to read written papers and admission
 * forms, suggest exam questions and write lesson plans. One or more keys,
 * tried in the order shown: when one runs out (a free daily limit) or stops
 * working, the next answers, and the list shows which one failed and why, so
 * the key can be changed here. Free ones first: Gemini, Groq, OpenRouter
 * (free models such as Qwen), Qwen; then ChatGPT, Grok, DeepSeek, Claude, or
 * any OpenAI-style service. Keys are kept sealed on the server and are never
 * shown again, only their last four characters.
 */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../api/client';
import { Bot, Save, Plus, Trash2, ArrowUp, ArrowDown, Eye, EyeOff, ExternalLink, CheckCircle2, XCircle, AlertTriangle, Zap } from 'lucide-react';

const NAVY = '#1B2F6E';
const COST = {
  free: { l: 'Free', bg: '#DCFCE7', fg: '#166534' },
  'free quota': { l: 'Free quota', bg: '#E0F2FE', fg: '#075985' },
  'low cost': { l: 'Low cost', bg: '#FEF3C7', fg: '#92400E' },
  paid: { l: 'Paid', bg: '#F1F5F9', fg: '#475569' },
};
const ago = (iso) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
let seq = 0;
const blank = (cat) => ({ tmp: `new-${(seq += 1)}`, kind: cat.kind, label: cat.label, model: '', key: '', baseUrl: '', name: '', vision: cat.vision, enabled: true, hasKey: false });

export default function AiKeysPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ['ai-settings'], queryFn: () => api.get('/settings/ai').then((r) => r.data.data) });
  const [list, setList] = useState(null);
  const [useServer, setUseServer] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tests, setTests] = useState({}); // row key -> { busy } | result
  useEffect(() => {
    if (data && !dirty) { setList(data.providers.map((p) => ({ ...p, key: '' }))); setUseServer(data.useServerKeys); }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const catalog = data?.catalog || [];
  const cat = useMemo(() => Object.fromEntries(catalog.map((c) => [c.kind, c])), [catalog]);
  const rowKey = (r) => r.id || r.tmp;

  const change = (i, patch) => { setList((l) => l.map((r, k) => (k === i ? { ...r, ...patch } : r))); setDirty(true); };
  const move = (i, d) => { setList((l) => { const x = [...l]; const j = i + d; if (j < 0 || j >= x.length) return l; [x[i], x[j]] = [x[j], x[i]]; return x; }); setDirty(true); };
  const add = (c) => { setList((l) => [...(l || []), blank(c)]); setDirty(true); setTimeout(() => document.querySelector('[data-ai-row]:last-of-type input[type="password"]')?.focus(), 50); };

  const save = async () => {
    setSaving(true);
    try {
      const body = { useServerKeys: useServer, providers: list.map((r) => ({ id: r.id, kind: r.kind, key: r.key.trim() || undefined, model: r.model.trim(), baseUrl: r.baseUrl, name: r.name, vision: r.vision, enabled: r.enabled })) };
      const res = await api.put('/settings/ai', body);
      toast.success(res.data.message);
      setDirty(false);
      setList(res.data.data.providers.map((p) => ({ ...p, key: '' })));
      qc.invalidateQueries({ queryKey: ['ai-settings'] });
      qc.invalidateQueries({ queryKey: ['paper-read-status'] });
      qc.invalidateQueries({ queryKey: ['read-form-status'] });
    } catch (e) {
      toast.error(e.response?.data?.message || 'Could not save.', { duration: 7000 });
    } finally { setSaving(false); }
  };

  const test = async (r) => {
    const k = rowKey(r);
    setTests((t) => ({ ...t, [k]: { busy: true } }));
    try {
      const res = await api.post('/settings/ai/test', { id: r.id, kind: r.kind, key: r.key.trim() || undefined, model: r.model.trim() || undefined, baseUrl: r.baseUrl, vision: r.vision, name: r.name }, { timeout: 60000 });
      setTests((t) => ({ ...t, [k]: res.data.data }));
      if (r.id && !r.key.trim()) qc.invalidateQueries({ queryKey: ['ai-settings'] });
    } catch (e) {
      setTests((t) => ({ ...t, [k]: { ok: false, why: e.response?.data?.message || 'Could not test.' } }));
    }
  };

  if (isError) return <div className="page-content"><div className="card" style={{ padding: 30, color: '#B91C1C' }}>The AI settings could not be opened (only the school's administrator can change them).</div></div>;
  if (isLoading || !list) return <div className="page-content"><div style={{ textAlign: 'center', padding: 40 }}><div className="spinner" /></div></div>;

  const working = list.filter((r) => r.enabled && (r.hasKey || r.key.trim()));
  const field = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#374151', minWidth: 0 };

  return (
    <div className="page-content fade-in" style={{ maxWidth: 1050 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
        <Bot size={26} color={NAVY} />
        <h1 className="page-title" style={{ flex: 1 }}>AI keys</h1>
        <button type="button" className="btn btn-teal" disabled={saving || !dirty} onClick={save}><Save size={15} /> {saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}</button>
      </div>
      <p style={{ color: '#475569', fontSize: 13.5, lineHeight: 1.6, marginBottom: 14, maxWidth: 820 }}>
        AI reads question papers the teachers wrote and filled admission forms from photos, suggests exam questions and writes lesson plans.
        Add one or more keys: they are <b>tried in this order</b>, and when one runs out (a free daily limit) or stops working, <b>the next one answers</b>. When a key stops working, paste a new one here.
      </p>

      {/* The school's keys, in order */}
      <div className="card" style={{ padding: 0, marginBottom: 14, overflow: 'hidden' }}>
        <div style={{ padding: '10px 14px', borderBottom: '1px solid #EEF2F7', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong style={{ color: NAVY }}>Your AI services, tried in this order</strong>
          <span style={{ fontSize: 12.5, color: working.length ? '#166534' : '#B45309' }}>{working.length ? `${working.length} on` : 'None yet: add a free one below'}</span>
          {dirty && <span style={{ fontSize: 12.5, color: '#B45309', marginLeft: 'auto' }}>Not saved yet</span>}
        </div>
        {!list.length && <div style={{ padding: 18, fontSize: 13, color: '#64748B' }}>No AI key added yet{data.server.length ? ': the server\'s own key is used (below)' : ''}. Add Google Gemini (free) to start.</div>}
        {list.map((r, i) => {
          const c = cat[r.kind] || {};
          const cost = COST[c.cost];
          const t = tests[rowKey(r)];
          return (
            <div key={rowKey(r)} data-ai-row={r.kind} aria-label={`${i + 1}. ${r.kind === 'custom' && r.name ? r.name : c.label}`} style={{ borderTop: i ? '1px solid #EEF2F7' : 0, padding: 14, display: 'grid', gap: 10, opacity: r.enabled ? 1 : 0.6 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ width: 26, height: 26, borderRadius: 99, background: NAVY, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 13 }}>{i + 1}</span>
                <b style={{ color: '#1E293B' }}>{r.kind === 'custom' && r.name ? r.name : c.label}</b>
                {cost && <span style={{ fontSize: 11, fontWeight: 700, background: cost.bg, color: cost.fg, borderRadius: 99, padding: '1px 8px' }}>{cost.l}</span>}
                <span style={{ fontSize: 11.5, color: r.vision ? '#166534' : '#92400E' }}>{r.vision ? `Reads photos${c.pdf ? ' and PDFs' : ''}` : 'Text only (not photos)'}</span>
                <span style={{ flex: 1 }} />
                <label style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 12.5 }}><input type="checkbox" checked={r.enabled} onChange={(e) => change(i, { enabled: e.target.checked })} aria-label={`Use ${c.label}`} /> On</label>
                <button type="button" className="btn btn-outline btn-sm" aria-label={`Move ${c.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                <button type="button" className="btn btn-outline btn-sm" aria-label={`Move ${c.label} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                <button type="button" className="btn btn-outline btn-sm" style={{ color: '#B91C1C' }} aria-label={`Remove ${c.label}`} onClick={() => { setList((l) => l.filter((_, k) => k !== i)); setDirty(true); }}><Trash2 size={13} /></button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
                {r.kind === 'custom' && (
                  <>
                    <label style={field}>Name
                      <input className="form-input" aria-label="Service name" value={r.name} placeholder="e.g. Together AI" onChange={(e) => change(i, { name: e.target.value })} />
                    </label>
                    <label style={field}>Address (ending /v1)
                      <input className="form-input" aria-label="Service address" value={r.baseUrl} placeholder="https://api.example.com/v1" onChange={(e) => change(i, { baseUrl: e.target.value })} />
                    </label>
                  </>
                )}
                <KeyField row={r} onChange={(key) => change(i, { key })} label={c.label} />
                <label style={field}>Model {c.model ? <span style={{ fontWeight: 400, color: '#94A3B8' }}>(empty: {c.model})</span> : null}
                  <input className="form-input" aria-label={`${c.label} model`} value={r.model} placeholder={c.model || 'model name'} onChange={(e) => change(i, { model: e.target.value })} />
                </label>
                {r.kind === 'custom' && (
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, alignSelf: 'end', paddingBottom: 8 }}>
                    <input type="checkbox" checked={r.vision} onChange={(e) => change(i, { vision: e.target.checked })} /> Its model reads photos
                  </label>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => test(r)} disabled={t?.busy || (!r.hasKey && !r.key.trim())}><Zap size={13} /> {t?.busy ? 'Testing…' : 'Test'}</button>
                {t && !t.busy && (t.ok
                  ? <span style={{ color: '#166534', display: 'inline-flex', gap: 4, alignItems: 'center' }}><CheckCircle2 size={14} /> Works ({(t.ms / 1000).toFixed(1)} s){r.key.trim() || r.model !== (data.providers.find((p) => p.id === r.id)?.model ?? r.model) ? ' — save to keep it' : ''}</span>
                  : <span style={{ color: '#B91C1C', display: 'inline-flex', gap: 4, alignItems: 'center' }}><XCircle size={14} /> {t.why}</span>)}
                {!t && r.hasKey && !r.keyReadable && <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: '#B91C1C' }}><AlertTriangle size={13} /> The saved key could not be read: paste it again.</span>}
                {!t && r.lastError && (!r.lastOkAt || r.lastErrorAt > r.lastOkAt) && <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: r.lastErrorKind === 'quota' ? '#92400E' : '#B91C1C' }}><AlertTriangle size={13} /> {ago(r.lastErrorAt)}: {r.lastError}{r.lastErrorKind === 'quota' ? ' — the next one answered meanwhile' : ''}</span>}
                {!t && r.lastOkAt && (!r.lastError || r.lastOkAt > r.lastErrorAt) && <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: '#166534' }}><CheckCircle2 size={13} /> Worked {ago(r.lastOkAt)}</span>}
                <span style={{ flex: 1 }} />
                {c.keyUrl && <a href={c.keyUrl} target="_blank" rel="noreferrer" style={{ color: NAVY, fontWeight: 600, display: 'inline-flex', gap: 4, alignItems: 'center' }}>Get a key <ExternalLink size={12} /></a>}
              </div>
            </div>
          );
        })}
        {data.server.length > 0 && (
          <div style={{ borderTop: '1px solid #EEF2F7', padding: '10px 14px', background: '#F8FAFC', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={useServer} onChange={(e) => { setUseServer(e.target.checked); setDirty(true); }} aria-label="Use the server's own keys after these" />
              After these, the server's own key{data.server.length === 1 ? '' : 's'}: <b>{data.server.map((s) => s.label.replace(/ \(the server's key\)/, '')).join(', ')}</b>
            </label>
            {data.server.map((s) => s.lastError && <span key={s.id} style={{ color: '#B45309', fontSize: 12 }}>{s.label}: {s.lastError} ({ago(s.lastErrorAt)})</span>)}
          </div>
        )}
      </div>

      {/* Adding one */}
      <div className="card" style={{ padding: 14, marginBottom: 14 }} aria-label="Add an AI service">
        <strong style={{ color: NAVY }}>Add an AI service</strong>
        <div style={{ fontSize: 12.5, color: '#64748B', margin: '4px 0 10px' }}>Tip: add two free ones (say Gemini and Groq). When one's daily limit is used up, the other answers.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {catalog.map((c) => {
            const cost = COST[c.cost];
            return (
              <div key={c.kind} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: 10, display: 'grid', gap: 6, alignContent: 'start' }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 13.5 }}>{c.label}</b>
                  {cost && <span style={{ fontSize: 10.5, fontWeight: 700, background: cost.bg, color: cost.fg, borderRadius: 99, padding: '1px 7px' }}>{cost.l}</span>}
                </div>
                <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.5 }}>{c.note}</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 'auto' }}>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => add(c)} aria-label={`Add ${c.label}`}><Plus size={13} /> Add</button>
                  {c.keyUrl && <a href={c.keyUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: NAVY, display: 'inline-flex', gap: 3, alignItems: 'center' }}>Get a key <ExternalLink size={11} /></a>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card" style={{ padding: 14, fontSize: 13, color: '#334155', lineHeight: 1.7 }} aria-label="How to get a free key">
        <strong style={{ color: NAVY }}>A free key in two minutes</strong>
        <ol style={{ margin: '6px 0 0 18px', padding: 0 }}>
          <li><b>Google Gemini</b>: open <i>aistudio.google.com/apikey</i>, sign in with a Google account, click <i>Create API key</i>, copy it, then <b>Add</b> Google Gemini above and paste it.</li>
          <li><b>Groq</b>: open <i>console.groq.com/keys</i>, sign in, <i>Create API Key</i>, copy and paste.</li>
          <li><b>OpenRouter</b>: open <i>openrouter.ai/keys</i>, <i>Create key</i>; keep a model ending in <i>:free</i> (such as Qwen).</li>
          <li>Click <b>Test</b>, then <b>Save</b>. A free key has a daily limit: when it is used up, the next key on the list answers until the next day.</li>
        </ol>
        <div style={{ marginTop: 6, fontSize: 12, color: '#64748B' }}>Keys are kept locked on the server and never shown again (only their last four characters). The photos sent for reading go to the service that answers.</div>
      </div>
    </div>
  );
}

function KeyField({ row, onChange, label }) {
  const [show, setShow] = useState(false);
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#374151', minWidth: 0 }}>
      Key {row.hasKey && <span style={{ fontWeight: 400, color: '#94A3B8' }}>(saved {row.keyHint}: paste a new one to change it)</span>}
      <span style={{ display: 'flex', gap: 4 }}>
        <input className="form-input" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} aria-label={`${label} key`} value={row.key}
          placeholder={row.hasKey ? `Saved ${row.keyHint}` : 'Paste the key'} onChange={(e) => onChange(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button type="button" className="btn btn-outline btn-sm" aria-label={show ? 'Hide the key' : 'Show the key'} onClick={() => setShow((v) => !v)}>{show ? <EyeOff size={13} /> : <Eye size={13} />}</button>
      </span>
    </label>
  );
}
