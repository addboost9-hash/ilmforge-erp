/**
 * AI for a school, from whichever keys it has: the ones its admin added in
 * Settings → AI keys (Gemini, Groq, OpenRouter, Qwen, ChatGPT, Grok,
 * DeepSeek, Claude, or any OpenAI-style service), in the order the admin put
 * them, then the server's own (ANTHROPIC_API_KEY, GEMINI_API_KEY). When one
 * fails (its free limit used up, the key expired, the model renamed, the
 * service down) the next is asked, and the failure is noted on the settings
 * page so the admin sees which key needs changing.
 *
 *   askAI(schoolId, { system, prompt, schema, toolName, pages, json })
 *       -> { data } (JSON asked for) or { text }, plus { provider, kind, model }
 *   status(schoolId)   -> { enabled, vision, pdf, names }
 *   testOne(entry)     -> { ok, ms, reply } or { ok: false, why }
 *
 * pages: [{ mime, kind: 'image'|'pdf', data (base64) }]. Photos go to the
 * services that read images; a PDF only to Gemini and Claude.
 * Keys are kept sealed (utils/secretBox.js) in School.settingsJson.ai.
 */
const { readSettings, mergeSettings } = require('../utils/schoolSettings');
const { open } = require('../utils/secretBox');

const anthropicBase = () => (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
const geminiBase = () => (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');

/* The services a school can add. Free ones first. The model can be changed
   on the settings page (services rename their models from time to time). */
const CATALOG = [
  { kind: 'gemini', label: 'Google Gemini', api: 'gemini', model: 'gemini-2.5-flash', vision: true, pdf: true, cost: 'free', note: 'Free key from Google AI Studio, no card needed. Reads photos and PDFs.', keyUrl: 'https://aistudio.google.com/apikey' },
  { kind: 'groq', label: 'Groq', api: 'openai', base: 'https://api.groq.com/openai/v1', model: 'meta-llama/llama-4-scout-17b-16e-instruct', vision: true, maxImages: 5, cost: 'free', note: 'Free key, no card needed; very fast. Reads photos (5 pages at a time).', keyUrl: 'https://console.groq.com/keys' },
  { kind: 'openrouter', label: 'OpenRouter', api: 'openai', base: 'https://openrouter.ai/api/v1', model: 'qwen/qwen2.5-vl-72b-instruct:free', vision: true, cost: 'free', note: 'One key for many models; those ending in ":free" cost nothing (Qwen, Llama, Gemma…). Reads photos with a vision model.', keyUrl: 'https://openrouter.ai/keys' },
  { kind: 'qwen', label: 'Qwen (Alibaba Model Studio)', api: 'openai', base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-max', vision: true, cost: 'free quota', note: 'Free quota for new accounts, then paid. Reads photos.', keyUrl: 'https://modelstudio.console.alibabacloud.com/' },
  { kind: 'openai', label: 'ChatGPT (OpenAI)', api: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', vision: true, cost: 'paid', note: 'Paid by use (an API key, not a ChatGPT Plus subscription). Reads photos.', keyUrl: 'https://platform.openai.com/api-keys' },
  { kind: 'xai', label: 'Grok (xAI)', api: 'openai', base: 'https://api.x.ai/v1', model: 'grok-4', vision: true, cost: 'paid', note: 'Paid by use. Check the model name on docs.x.ai. Reads photos.', keyUrl: 'https://console.x.ai/' },
  { kind: 'deepseek', label: 'DeepSeek', api: 'openai', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', vision: false, cost: 'low cost', note: 'Low cost; text only: suggests questions and plans, cannot read photos.', keyUrl: 'https://platform.deepseek.com/api_keys' },
  { kind: 'claude', label: 'Claude (Anthropic)', api: 'claude', model: 'claude-sonnet-5-5', vision: true, pdf: true, cost: 'paid', note: 'Paid by use; reads handwriting best. Reads photos and PDFs.', keyUrl: 'https://console.anthropic.com/settings/keys' },
  { kind: 'custom', label: 'Other (OpenAI-style service)', api: 'openai', model: '', vision: true, cost: '', note: 'Any service with an OpenAI-style API: give its address (ending /v1), the model and the key.', keyUrl: '' },
];
const BY_KIND = Object.fromEntries(CATALOG.map((c) => [c.kind, c]));

const fail = (msg, status = 400, extra = {}) => Object.assign(new Error(msg), { status }, extra);
const short = (s, n = 140) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/* Why a service failed, in words the admin can act on. */
const WHY = {
  quota: () => 'its limit is used up for now (free quota, rate limit or balance)',
  key: () => 'the key was refused (wrong, expired or switched off)',
  model: (p) => `the model "${p.model}" was not found: check its name`,
  down: () => 'the service is down just now',
  slow: () => 'it took too long to answer',
  unreachable: () => 'it could not be reached',
  answer: () => 'its answer could not be read',
  request: (p, msg) => `it refused the request${msg ? ` (${short(msg)})` : ''}`,
};
function classify(status, message) {
  const m = String(message || '').toLowerCase();
  if (status === 429 || status === 402 || /quota|rate.?limit|exhausted|insufficient|balance|credit|billing|allocationquota|too many requests/.test(m)) return 'quota';
  if (status === 401 || status === 403) return 'key';
  if (status === 404 || (/model/.test(m) && /not (be )?found|does not exist|not exist|invalid model|unknown model|no endpoints|decommissioned|deprecated|not supported/.test(m))) return 'model';
  if (status >= 500) return 'down';
  return 'request';
}

async function post(p, url, headers, body, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const text = await r.text();
    let json = {};
    try { json = JSON.parse(text); } catch { json = {}; }
    if (!r.ok) {
      const msg = json?.error?.message || json?.message || (typeof json?.error === 'string' ? json.error : '') || text.slice(0, 200);
      const cls = classify(r.status, `${msg} ${json?.error?.code || ''} ${json?.error?.status || ''}`);
      console.error('[ai]', p.label, r.status, short(msg, 200));
      throw fail(WHY[cls](p, msg), 502, { cls });
    }
    return json;
  } catch (e) {
    if (e.cls) throw e;
    if (e.name === 'AbortError') throw fail(WHY.slow(p), 504, { cls: 'slow' });
    throw fail(WHY.unreachable(p), 502, { cls: 'unreachable' });
  } finally {
    clearTimeout(timer);
  }
}

/* A JSON answer out of text: code fences, a model's <think> notes, words around it. */
function extractJSON(text) {
  let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch { /* look inside */ }
  const start = t.search(/[{[]/);
  if (start >= 0) {
    const end = t.lastIndexOf(t[start] === '{' ? '}' : ']');
    if (end > start) { try { return JSON.parse(t.slice(start, end + 1)); } catch { /* not JSON */ } }
  }
  throw fail('its answer could not be read', 502, { cls: 'answer' });
}

const jsonAsk = (schema) => (schema
  ? `\n\nAnswer with one JSON object only (no other text) matching this JSON schema:\n${JSON.stringify(schema)}`
  : '\n\nAnswer with JSON only (no other text).');

async function callClaude(p, o) {
  const content = o.pages.map((pg) => (pg.kind === 'pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pg.data } }
    : { type: 'image', source: { type: 'base64', media_type: pg.mime, data: pg.data } }));
  content.push({ type: 'text', text: o.schema ? o.prompt : `${o.prompt}${o.json ? jsonAsk() : ''}` });
  const body = { model: p.model, max_tokens: o.maxTokens, system: o.system, messages: [{ role: 'user', content }] };
  if (o.schema) {
    body.tools = [{ name: o.toolName, description: 'The answer.', input_schema: o.schema }];
    body.tool_choice = { type: 'tool', name: o.toolName };
  }
  const json = await post(p, `${p.base || anthropicBase()}/v1/messages`, { 'x-api-key': p.key, 'anthropic-version': '2023-06-01' }, body, o.timeoutMs);
  if (o.schema) {
    const use = (json.content || []).find((c) => c.type === 'tool_use');
    if (!use) throw fail(WHY.answer(p), 502, { cls: 'answer' });
    return { data: use.input || {} };
  }
  const text = (json.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  return o.json ? { data: extractJSON(text) } : { text };
}

async function callGemini(p, o) {
  const parts = o.pages.map((pg) => ({ inline_data: { mime_type: pg.mime, data: pg.data } }));
  parts.push({ text: `${o.prompt}${o.schema || o.json ? jsonAsk(o.schema) : ''}` });
  const json = await post(p, `${p.base || geminiBase()}/v1beta/models/${encodeURIComponent(p.model)}:generateContent?key=${encodeURIComponent(p.key)}`, {}, {
    ...(o.system && { systemInstruction: { parts: [{ text: o.system }] } }),
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: o.temperature, ...(o.schema || o.json ? { responseMimeType: 'application/json' } : {}) },
  }, o.timeoutMs);
  const text = json?.candidates?.[0]?.content?.parts?.map((x) => x.text || '').join('') || '';
  if (!text) throw fail(WHY.answer(p), 502, { cls: 'answer' });
  return o.schema || o.json ? { data: extractJSON(text) } : { text };
}

async function callOpenAI(p, o) {
  const words = `${o.prompt}${o.schema || o.json ? jsonAsk(o.schema) : ''}`;
  const user = o.pages.length
    ? [...o.pages.map((pg) => ({ type: 'image_url', image_url: { url: `data:${pg.mime};base64,${pg.data}` } })), { type: 'text', text: words }]
    : words;
  const json = await post(p, `${p.base}/chat/completions`, {
    Authorization: `Bearer ${p.key}`,
    ...(p.kind === 'openrouter' && { 'X-Title': 'IlmForge' }),
  }, {
    model: p.model,
    messages: [...(o.system ? [{ role: 'system', content: o.system }] : []), { role: 'user', content: user }],
    temperature: o.temperature,
    max_tokens: o.maxTokens,
  }, o.timeoutMs);
  const c = json?.choices?.[0]?.message?.content;
  const text = Array.isArray(c) ? c.map((x) => x.text || '').join('') : String(c || '');
  if (!text.trim()) throw fail(WHY.answer(p), 502, { cls: 'answer' });
  return o.schema || o.json ? { data: extractJSON(text) } : { text };
}

const CALL = { claude: callClaude, gemini: callGemini, openai: callOpenAI };

/* The server's own keys, as the services used them before schools could add theirs. */
function serverChain(purposeEnv) {
  const out = [];
  if (process.env.ANTHROPIC_API_KEY) {
    out.push({ id: 'server-claude', source: 'server', kind: 'claude', api: 'claude', label: 'Claude (the server\'s key)', key: process.env.ANTHROPIC_API_KEY,
      model: (purposeEnv && process.env[purposeEnv]) || process.env.AI_MODEL || process.env.FORM_READER_MODEL || 'claude-opus-5-5', vision: true, pdf: true });
  }
  if (process.env.GEMINI_API_KEY) {
    out.push({ id: 'server-gemini', source: 'server', kind: 'gemini', api: 'gemini', label: 'Gemini (the server\'s key)', key: process.env.GEMINI_API_KEY,
      model: (purposeEnv && process.env[purposeEnv] && !/^claude/.test(process.env[purposeEnv]) && process.env[purposeEnv]) || process.env.GEMINI_MODEL || 'gemini-2.5-flash', vision: true, pdf: true });
  }
  return out;
}

/** One saved entry of a school, ready to call (the key unsealed). */
function entryOf(e) {
  const cat = BY_KIND[e.kind];
  if (!cat) return null;
  const key = e.key !== undefined ? e.key : open(e.keyEnc);
  return {
    id: e.id, source: 'school', kind: e.kind, api: cat.api, label: e.kind === 'custom' && e.name ? e.name : cat.label,
    base: e.kind === 'custom' ? String(e.baseUrl || '').replace(/\/$/, '') : cat.base,
    model: e.model || cat.model, vision: e.kind === 'custom' ? e.vision !== false : cat.vision, pdf: !!cat.pdf, maxImages: cat.maxImages,
    key, keyUnreadable: !key,
  };
}

async function chainFor(schoolId, purposeEnv) {
  let ai = {};
  if (schoolId) ai = (await readSettings(schoolId)).ai || {};
  const own = (ai.providers || []).filter((e) => e.enabled !== false).map(entryOf).filter(Boolean);
  return [...own, ...(ai.useServerKeys === false ? [] : serverChain(purposeEnv))];
}

/* What happened, on the settings page: last worked, or why it last failed. */
const serverStatus = {};
async function note(schoolId, p, err) {
  const patch = err
    ? { lastError: err.message, lastErrorKind: err.cls || 'request', lastErrorAt: new Date().toISOString() }
    : { lastOkAt: new Date().toISOString(), lastError: null, lastErrorKind: null, lastErrorAt: null };
  if (p.source === 'server') { serverStatus[p.id] = { ...(serverStatus[p.id] || {}), ...patch }; return; }
  if (!schoolId) return;
  try {
    const ai = (await readSettings(schoolId)).ai || {};
    const list = (ai.providers || []).map((e) => (e.id === p.id ? { ...e, ...patch } : e));
    await mergeSettings(schoolId, { ai: { ...ai, providers: list } });
  } catch (e) { console.error('[ai] status not saved', e.message); }
}

const NO_KEY = 'AI is not switched on for this school yet: add a free AI key (Gemini, Groq or OpenRouter) in Settings → AI keys.';

/** Ask the school's AI; the first that answers wins. */
async function askAI(schoolId, opts = {}) {
  const o = {
    system: opts.system || '', prompt: String(opts.prompt || ''), schema: opts.schema || null, json: !!opts.json,
    toolName: opts.toolName || 'answer', pages: Array.isArray(opts.pages) ? opts.pages : [],
    maxTokens: opts.maxTokens || 8000, temperature: opts.temperature ?? 0.3, timeoutMs: opts.timeoutMs || 120_000,
  };
  const chain = await chainFor(schoolId, opts.purposeEnv);
  if (!chain.length) throw fail(NO_KEY, 503);
  let usable = o.pages.length ? chain.filter((p) => p.vision) : chain;
  if (!usable.length) throw fail('The AI keys added cannot read photos (DeepSeek reads text only). Add a Gemini, Groq, OpenRouter, Qwen, ChatGPT, Grok or Claude key in Settings → AI keys.', 503);
  if (o.pages.some((pg) => pg.kind === 'pdf')) {
    usable = usable.filter((p) => p.pdf);
    if (!usable.length) throw fail('A PDF can be read by Gemini or Claude only: send photos of the pages instead, or add a Gemini key in Settings → AI keys.', 400);
  }
  const tried = [];
  for (const p of usable) {
    if (p.maxImages && o.pages.length > p.maxImages) { tried.push(`${p.label}: it takes ${p.maxImages} pages at a time`); continue; }
    if (!p.key) {
      const e = fail('the saved key could not be read: enter it again', 502, { cls: 'key' });
      tried.push(`${p.label}: ${e.message}`);
      await note(schoolId, p, e);
      continue;
    }
    try {
      const out = await CALL[p.api](p, o);
      await note(schoolId, p, null);
      return { ...out, provider: p.label, kind: p.kind, model: p.model };
    } catch (e) {
      if (!e.cls) throw e;
      tried.push(`${p.label}: ${e.message}`);
      await note(schoolId, p, e);
    }
  }
  const all = tried.join('; ');
  throw fail(`No AI could answer. ${all}. ${usable.some((p) => p.source === 'school') ? 'Change or add a key in Settings → AI keys.' : 'Add a free AI key in Settings → AI keys.'}`, /limit is used up/.test(all) && !/refused|not found/.test(all) ? 503 : 502);
}

async function status(schoolId) {
  const chain = await chainFor(schoolId);
  return { enabled: chain.length > 0, vision: chain.some((p) => p.vision), pdf: chain.some((p) => p.pdf), names: chain.map((p) => p.label) };
}

/** Try one service with a tiny question (the settings page's Test button). */
async function testOne(entry) {
  const p = entry.source === 'server' ? entry : entryOf(entry);
  if (!p) return { ok: false, why: 'Choose a service.' };
  if (!p.key) return { ok: false, why: 'Enter the key first.' };
  if (p.api === 'openai' && !p.base) return { ok: false, why: 'Enter the service\'s address.' };
  if (!p.model) return { ok: false, why: 'Enter the model\'s name.' };
  const t0 = Date.now();
  try {
    const out = await CALL[p.api](p, { system: '', prompt: 'Reply with the one word: ready', schema: null, json: false, toolName: 'answer', pages: [], maxTokens: 20, temperature: 0, timeoutMs: 45_000 });
    return { ok: true, ms: Date.now() - t0, reply: short(out.text, 60) };
  } catch (e) {
    if (!e.cls) throw e;
    return { ok: false, why: e.message, kind: e.cls };
  }
}

module.exports = { askAI, status, testOne, chainFor, note, CALL, CATALOG, BY_KIND, extractJSON, classify, serverChain, serverStatus, entryOf, NO_KEY };
