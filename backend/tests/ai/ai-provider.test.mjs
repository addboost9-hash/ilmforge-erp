/**
 * The school's AI (services/aiProvider.service.js) and its keys
 * (utils/secretBox.js): keys sealed and never readable without the server's
 * secret; answers read from what each service sends; a service that fails
 * (limit used up, key refused, model renamed) handing over to the next; the
 * OpenAI-style call Groq, OpenRouter, Qwen, ChatGPT, Grok and DeepSeek use.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const box = require('../../src/utils/secretBox.js');
const ai = require('../../src/services/aiProvider.service.js');

const reply = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
const env = { ...process.env };
afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); });

describe('keys kept sealed', () => {
  it('seals and opens a key; shows only its last four characters', () => {
    const s = box.seal('gsk_abcdefghijklmnop1234');
    expect(s).toMatch(/^v1:/);
    expect(s).not.toContain('abcdefgh');
    expect(box.open(s)).toBe('gsk_abcdefghijklmnop1234');
    expect(box.hint('gsk_abcdefghijklmnop1234')).toBe('…1234');
    expect(box.seal('same')).not.toBe(box.seal('same')); // a fresh nonce each time
  });
  it('cannot be opened with another server secret, or when changed', () => {
    process.env.SETTINGS_SECRET = 'one';
    const s = box.seal('sk-secret-key-123456');
    process.env.SETTINGS_SECRET = 'two';
    expect(box.open(s)).toBeNull();
    process.env.SETTINGS_SECRET = 'one';
    expect(box.open(`${s.slice(0, -4)}AAAA`)).toBeNull();
    expect(box.open('not sealed')).toBeNull();
    expect(box.open(undefined)).toBeNull();
  });
});

describe('reading answers', () => {
  it('finds the JSON in what a model writes', () => {
    expect(ai.extractJSON('{"a":1}')).toEqual({ a: 1 });
    expect(ai.extractJSON('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(ai.extractJSON('<think>first I will…</think>Here it is: {"a":3} Hope this helps!')).toEqual({ a: 3 });
    expect(ai.extractJSON('Sure: [1, 2]')).toEqual([1, 2]);
    expect(() => ai.extractJSON('I cannot help with that.')).toThrow(/could not be read/);
  });
  it('tells a used-up limit, a refused key and a renamed model apart', () => {
    expect(ai.classify(429, '')).toBe('quota');
    expect(ai.classify(402, 'Insufficient balance')).toBe('quota');
    expect(ai.classify(403, 'AllocationQuota.FreeTierOnly')).toBe('quota');
    expect(ai.classify(400, 'RESOURCE_EXHAUSTED quota exceeded')).toBe('quota');
    expect(ai.classify(401, 'Invalid API key')).toBe('key');
    expect(ai.classify(404, '')).toBe('model');
    expect(ai.classify(400, 'The model `llama-old` has been decommissioned')).toBe('model');
    expect(ai.classify(503, 'overloaded')).toBe('down');
    expect(ai.classify(400, 'image too large')).toBe('request');
  });
});

describe('the services', () => {
  it('lists free ones first, and which read photos and PDFs', () => {
    expect(ai.CATALOG.slice(0, 3).map((c) => c.kind)).toEqual(['gemini', 'groq', 'openrouter']);
    expect(ai.BY_KIND.deepseek.vision).toBe(false);
    expect(ai.CATALOG.filter((c) => c.pdf).map((c) => c.kind).sort()).toEqual(['claude', 'gemini']);
    for (const c of ai.CATALOG.filter((x) => x.api === 'openai' && x.kind !== 'custom')) expect(c.base).toMatch(/^https:\/\/.+\/v1$/);
  });

  it('an OpenAI-style service (Groq): its address, the key as a bearer, photos as image parts, JSON read', async () => {
    let sent;
    vi.stubGlobal('fetch', async (url, init) => { sent = { url, headers: init.headers, body: JSON.parse(init.body) }; return reply({ choices: [{ message: { content: '```json\n{"questions":[]}\n```' } }] }); });
    const p = ai.entryOf({ id: 'x', kind: 'groq', key: 'gsk_test_key_1234567', model: 'meta-llama/llama-4-scout-17b-16e-instruct' });
    const out = await ai.CALL.openai(p, { system: 'Be exact.', prompt: 'Read it.', schema: { type: 'object' }, json: false, toolName: 'answer', pages: [{ mime: 'image/jpeg', kind: 'image', data: 'AAAA' }], maxTokens: 100, temperature: 0, timeoutMs: 5000 });
    expect(sent.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(sent.headers.Authorization).toBe('Bearer gsk_test_key_1234567');
    expect(sent.body.model).toBe('meta-llama/llama-4-scout-17b-16e-instruct');
    expect(sent.body.messages[0]).toEqual({ role: 'system', content: 'Be exact.' });
    expect(sent.body.messages[1].content[0]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
    expect(sent.body.messages[1].content[1].text).toMatch(/^Read it\.[\s\S]*JSON schema/);
    expect(out.data).toEqual({ questions: [] });
  });

  it('the Test button: a tiny question, and a clear reason when it fails', async () => {
    vi.stubGlobal('fetch', async () => reply({ choices: [{ message: { content: 'ready' } }] }));
    const ok = await ai.testOne({ kind: 'openrouter', key: 'sk-or-v1-abcdefgh', model: 'qwen/qwen2.5-vl-72b-instruct:free' });
    expect(ok).toMatchObject({ ok: true, reply: 'ready' });
    vi.stubGlobal('fetch', async () => reply({ error: { message: 'model not found' } }, 404));
    const bad = await ai.testOne({ kind: 'xai', key: 'xai-abcdefghijk', model: 'grok-old' });
    expect(bad).toMatchObject({ ok: false, kind: 'model' });
    expect(bad.why).toMatch(/"grok-old" was not found/);
    expect((await ai.testOne({ kind: 'groq', key: '', model: 'm' })).why).toMatch(/key/);
    expect((await ai.testOne({ kind: 'custom', key: 'sk-12345678901', model: 'm' })).why).toMatch(/address/);
  });

  it('when the first runs out, the next answers; when all fail, each one says why', async () => {
    process.env.ANTHROPIC_API_KEY = 'claude-key'; process.env.GEMINI_API_KEY = 'gemini-key';
    const asked = [];
    vi.stubGlobal('fetch', async (url) => {
      asked.push(url.includes('anthropic') ? 'claude' : 'gemini');
      if (url.includes('anthropic')) return reply({ error: { message: 'rate_limit_error' } }, 429);
      return reply({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] });
    });
    const out = await ai.askAI(undefined, { prompt: 'x', json: true });
    expect(asked).toEqual(['claude', 'gemini']);
    expect(out).toMatchObject({ data: { ok: true }, kind: 'gemini' });

    vi.stubGlobal('fetch', async (url) => (url.includes('anthropic') ? reply({}, 401) : reply({ error: { message: 'models/gemini-x is not found' } }, 404)));
    const e = await ai.askAI(undefined, { prompt: 'x' }).catch((x) => x);
    expect(e.status).toBe(502);
    expect(e.message).toMatch(/Claude \(the server's key\): the key was refused/);
    expect(e.message).toMatch(/Gemini \(the server's key\): the model "gemini-2.5-flash" was not found/);
    expect(e.message).toMatch(/Settings → AI keys/);
  });

  it('no key at all: says where to add a free one', async () => {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.GEMINI_API_KEY;
    const e = await ai.askAI(undefined, { prompt: 'x' }).catch((x) => x);
    expect(e.status).toBe(503);
    expect(e.message).toMatch(/Settings → AI keys/);
    expect((await ai.status(undefined)).enabled).toBe(false);
  });

  it('plain text answers for a worksheet', async () => {
    process.env.GEMINI_API_KEY = 'g'; delete process.env.ANTHROPIC_API_KEY;
    vi.stubGlobal('fetch', async () => reply({ candidates: [{ content: { parts: [{ text: 'Worksheet: 1. …' }] } }] }));
    expect((await ai.askAI(undefined, { prompt: 'a worksheet' })).text).toBe('Worksheet: 1. …');
  });
});
