/**
 * Voice control: carrying out what was said.
 *
 * A spoken name is looked for in two places at once:
 *   - the admin pages (sidebar, search index and the everyday names in
 *     vocabulary.js), only those this user may open;
 *   - what is on the screen now (tabs, buttons, links, cards, form boxes).
 * Something on the screen wins a tie: if a page has a "Register" tab,
 * "register" means that tab. "Open …" prefers pages, "click …" the screen.
 *
 * Each handler returns `{ followUp, say, stop, failed }` for the engine:
 * listen again for an answer, words to read aloud, stop listening.
 */
import { NAV, MODULE_INDEX, canAccessItem, groupOf } from '../layouts/navigation';
import useAuthStore from '../store/auth.store';
import useLanguageStore from '../store/language.store';
import { PAGE_WORDS } from './vocabulary.js';
import { parseCommand, prepare, rank, decide, punctuate, stripWake } from './matcher.js';
import * as dom from './dom';
import { useVoice, runtime } from './store';
import { tone } from './feedback';

/* Roles that use their own portal, not the admin pages. */
const PORTAL_ROLES = new Set(['parent', 'student', 'teacher', 'accountant', 'gatekeeper']);
const TARGETED = new Set(['go', 'click', 'auto']);
/* Clicked by voice only after "yes", unless already inside a confirm box. */
const DANGER = /\b(?:delete|remove|void|reset|refund|deactivate|discard|erase|purge|wipe|terminate|reject|revoke|suspend|block|struck off|mark (?:as )?left|cancel (?:invoice|payment|admission|challan|receipt|fee))\b|حذف|ڈیلیٹ|مٹا/i;

const st = () => useVoice.getState();
const set = (patch) => useVoice.setState(patch);
const short = (s, n = 48) => {
  const t = String(s ?? '');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const once = (fn) => {
  let v;
  return () => {
    if (v === undefined) v = fn();
    return v;
  };
};

/* ── What the panel shows ─────────────────────────────────────────────── */

function show(kind, title, detail, chips) {
  set({ hud: true, feedback: { tone: kind, title, detail, chips } });
}
const done = (title, detail) => { show('ok', title, detail); tone('ok'); return { say: title }; };
const quiet = (title, detail) => { show('ok', title, detail); return {}; };
const info = (title, detail, followUp = false) => { show('info', title, detail); return { say: title, followUp }; };
const warn = (title, detail, followUp = false) => {
  show('warn', title, detail);
  tone('fail');
  return { say: title, followUp, failed: true };
};

/** For the engine: errors and notices. */
export function report(kind, title, detail) {
  show(kind, title, detail);
}

export function clearPending() {
  const { pending, numbers } = st();
  if (pending) set({ pending: null });
  if (numbers) {
    dom.hideNumbers();
    set({ numbers: false });
  }
}

/* ── Admin pages this user can open ───────────────────────────────────── */

const roleNow = () => useAuthStore.getState().user?.role || '';
let pageCache = { role: null, list: [] };

function pageTargets() {
  const role = roleNow();
  if (pageCache.role === role) return pageCache.list;
  const list = [];
  if (!PORTAL_ROLES.has(role)) {
    const byKey = new Map();
    const blocked = new Set();
    for (const g of NAV) for (const it of g.items) if (!canAccessItem(it, role)) blocked.add(it.to);
    const add = (path, label, words = [], weight = 1) => {
      if (blocked.has(path)) return;
      const key = `go:${path}`;
      let c = byKey.get(key);
      if (!c) {
        c = { key, kind: 'page', path, label: label.charAt(0).toUpperCase() + label.slice(1), phrases: [], weight };
        byKey.set(key, c);
        list.push(c);
      }
      for (const w of [label, ...words]) c.phrases.push(prepare(w));
    };
    for (const g of NAV) for (const it of g.items) add(it.to, it.label, PAGE_WORDS[it.to]);
    for (const m of MODULE_INDEX) add(m.path, m.label, [], 0.97);
    for (const [path, words] of Object.entries(PAGE_WORDS)) add(path, words[0], words);
  }
  pageCache = { role, list };
  return list;
}

/** For the help panel: the sidebar pages this user has. */
export function helpPages() {
  const role = roleNow();
  if (PORTAL_ROLES.has(role)) return [];
  return NAV.flatMap((g) => g.items.filter((i) => canAccessItem(i, role)).map((i) => ({ label: i.label, path: i.to })));
}

/* ── What is on the screen ────────────────────────────────────────────── */

function screenTargets(opts) {
  return dom.collectTargets(opts).map((t, i) => {
    let key = `el:${i}`;
    if (t.el.tagName === 'A' && !t.el.target) {
      try {
        const u = new URL(t.el.href, window.location.href);
        if (u.origin === window.location.origin) key = `go:${u.pathname}${u.search}`;
      } catch { /* not a web address */ }
    }
    const phrases = [prepare(t.name)];
    if (t.title && t.title !== t.name) phrases.push(prepare(t.title));
    return {
      key, kind: 'el', el: t.el, role: t.kind, label: t.name, phrases, visible: t.visible,
      weight: (t.visible ? 1 : 0.9) * (t.name.length > 60 ? 0.85 : 1),
      twin: `n:${phrases[0].norm}`,
    };
  });
}

/* "register tab", "ٹیب": the word itself is dropped from the name, but it
   says a tab on this page is meant rather than another page. */
const SAYS_TAB = /(?:^|\s)(?:tabs?|ٹیب)(?=\s|$)/i;

function findTarget(target, mode, screen, tab = false) {
  const q = prepare(target);
  if (!q.toks.length) return { action: 'none', items: [] };
  let results = mode === 'click' ? []
    : rank(q, pageTargets()).map((r) => ({ ...r, score: r.score * (mode === 'go' ? 1 : 0.98) * (tab ? 0.9 : 1) }));
  if (!(mode === 'go' && !tab && results[0]?.score >= 0.95)) {
    const onScreen = rank(q, screen()).map((r) => ({
      ...r,
      score: r.score + (mode === 'go' ? -0.06 : 0.03) + (tab && r.item.role === 'tab' ? 0.12 : 0),
    }));
    results = results.concat(onScreen).sort((a, b) => b.score - a.score);
  }
  const d = decide(results);
  // "click payroll" when the sidebar is hidden: open the page anyway.
  if (mode === 'click' && d.action === 'none') return findTarget(target, 'go', screen, tab);
  return d;
}

const currentField = () => {
  const a = document.activeElement;
  if (dom.isTextField(a)) return a;
  const f = runtime.lastField;
  return f && f.isConnected && dom.isTextField(f) ? f : null;
};

/* ── Acting ───────────────────────────────────────────────────────────── */

function press(item) {
  if (!item.el.isConnected) return warn('That is no longer on the screen');
  const how = dom.activate(item.el);
  const label = short(item.label);
  if (how === 'focused') {
    if (item.role === 'select') {
      set({ pending: { type: 'option', el: item.el } });
      return info(`“${label}” — say the option`, 'For example “Class 5”. Say “cancel” to leave it.', true);
    }
    runtime.lastField = item.el;
    return info(`Ready to type in “${label}”`, 'Say “type” and the words, or “dictation” for longer text.', true);
  }
  if (item.role === 'tab') return done(`Opened the “${label}” tab`);
  if (item.role === 'link') return done(`Opened “${label}”`);
  return done(`Clicked “${label}”`);
}

function act(item) {
  if (st().panel === 'help') set({ panel: null });
  if (item.kind === 'page') {
    const here = window.location.pathname + window.location.search;
    if (here === item.path) return info(`You are on ${item.label}`);
    runtime.navigate?.(item.path);
    return done(`Opening ${item.label}`);
  }
  if (DANGER.test(item.label) && !dom.inLayer(item.el)) {
    const yes = () => { set({ pending: null }); return press(item); };
    set({ pending: { type: 'confirm', run: yes } });
    show('warn', `Say “yes” to ${short(item.label)}`, 'Say “no” to cancel.', [
      { label: 'Yes', run: yes },
      { label: 'No', run: () => { set({ pending: null }); info('Cancelled'); } },
    ]);
    tone('fail');
    return { say: `Say yes to ${item.label}`, followUp: true };
  }
  return press(item);
}

/* What to do with the ranked guesses. */
function settle(d, said) {
  if (d.action === 'run') return act(d.best.item);
  if (d.action === 'pick') {
    const items = d.items.map((r) => r.item).filter((i) => i.el);
    const n = dom.showNumbers(items.map((i) => i.el));
    set({ numbers: true, pending: { type: 'pick', items: items.slice(0, n) } });
    return info(`${n} × “${short(items[0].label, 30)}” — which one?`, 'Say its number. Say “cancel” to stop.', true);
  }
  if (d.action === 'suggest') {
    const items = d.items.map((r) => r.item);
    set({ pending: { type: 'choose', items } });
    show('warn', 'Did you mean…', 'Say the number or the name.', items.map((it) => ({
      label: it.label,
      run: () => { set({ pending: null }); act(it); },
    })));
    tone('fail');
    return { say: `Did you mean ${items.map((i) => i.label).join(', or ')}?`, followUp: true };
  }
  return warn(`Couldn’t find “${short(said, 40)}”`, 'Say “help” for what you can say, or “show numbers” to click anything on screen.');
}

function chooseOption(selects, target) {
  const q = prepare(target);
  if (!q.toks.length) return null;
  const candidates = [];
  selects.forEach((el, i) => {
    const label = dom.labelOf(el);
    [...el.options].forEach((o, j) => {
      const text = o.text.replace(/\s+/g, ' ').trim();
      if (o.disabled || (!o.value && !text) || !o.value) return; // "Select…" placeholders
      candidates.push({
        key: `o:${i}:${j}`, el, value: o.value, text, label,
        phrases: [prepare(text), prepare(`${label} ${text}`)],
        weight: el === document.activeElement ? 1.05 : 1,
      });
    });
  });
  const d = decide(rank(q, candidates), { accept: 0.7 });
  if (d.action !== 'run') return null;
  const { el, value, text, label } = d.best.item;
  dom.setSelect(el, value);
  return done(`${label ? `${short(label, 30)}: ` : ''}${short(text, 40)}`);
}

function fill(fieldName, value) {
  const fields = dom.collectFields();
  const candidates = fields.map((f, i) => ({
    key: `f:${i}`, el: f.el, label: f.name || 'box', phrases: [prepare(f.name)], twin: `f:${prepare(f.name).norm}`,
  }));
  const d = decide(rank(prepare(fieldName), candidates), { accept: 0.6 });
  if (d.action === 'pick') {
    const items = d.items.map((r) => ({ ...r.item, kind: 'el', role: 'field' }));
    const n = dom.showNumbers(items.map((i) => i.el));
    set({ numbers: true, pending: { type: 'fill', items: items.slice(0, n), value } });
    return info(`${n} “${short(items[0].label, 30)}” boxes — which one?`, 'Say its number.', true);
  }
  const best = d.action === 'run' ? d.best : d.items?.[0];
  if (!best || best.score < 0.5) {
    return warn(`No “${short(fieldName, 30)}” box on this screen`, 'Click in the box and say “type …”, or say “show numbers”.');
  }
  return fillInto(best.item, value);
}

function fillInto(item, value) {
  const { el, label } = item;
  if (el.tagName === 'SELECT') return chooseOption([el], value) || warn(`“${short(value, 30)}” is not a choice in ${short(label, 30)}`);
  if (dom.isPassword(el)) return warn('Passwords are not typed by voice', 'Type it with the keyboard: anyone nearby would hear it.');
  dom.typeInto(el, value, { replace: true });
  runtime.lastField = el;
  return done(`${short(label, 30)}: ${short(value, 40)}`);
}

/* ── An answer to a question we asked ─────────────────────────────────── */

function answer(p, texts) {
  const numbersWanted = p.type === 'pick' || p.type === 'choose' || p.type === 'fill';
  const intents = texts.map((t) => parseCommand(t, { expectNumber: numbersWanted }));
  const intent = (numbersWanted && intents.find((i) => i.type === 'pick')) || intents[0];
  if (intent.type === 'stop') { clearPending(); return { stop: true }; }
  if (intent.type === 'no' || (intent.type === 'numbers' && !intent.show)) { clearPending(); return info('Cancelled'); }
  if (p.type === 'confirm') {
    clearPending();
    return intent.type === 'yes' ? p.run() : null; // anything else is a new command
  }
  if (numbersWanted && intent.type === 'pick') {
    const item = p.items[intent.n - 1];
    if (!item) return warn(`There is no ${intent.n} — say 1 to ${p.items.length}`, null, true);
    clearPending();
    return p.type === 'fill' ? fillInto(item, p.value) : act(item);
  }
  if (p.type === 'choose') {
    const d = decide(rank(prepare(intent.target ?? texts[0]), p.items), { accept: 0.55 });
    if (d.action === 'run') { clearPending(); return act(d.best.item); }
  }
  if (p.type === 'option') {
    clearPending();
    return chooseOption([p.el], intent.type === 'select' ? intent.target : texts[0]);
  }
  clearPending();
  return null;
}

/* ── Dictation: everything said is typed, until "stop dictation" ──────── */

function dictate(text) {
  const intent = parseCommand(text);
  if (intent.type === 'stop' || (intent.type === 'dictate' && !intent.on)) {
    set({ dictating: false });
    runtime.engine?.settingsChanged('dictating');
    return intent.type === 'stop' ? { stop: true } : done('Dictation finished');
  }
  const field = currentField();
  if (!field) {
    set({ dictating: false });
    runtime.engine?.settingsChanged('dictating');
    return warn('Dictation stopped', 'The text box is no longer on screen.');
  }
  dom.typeInto(field, punctuate(text));
  show('info', `“${short(text, 70)}”`, 'Dictating. Say “comma”, “full stop”, “new line”; “stop dictation” to finish.');
  return { followUp: true };
}

/* ── Commands that do not name something ──────────────────────────────── */

const SCROLLED = {
  down: 'Scrolled down', up: 'Scrolled up', top: 'Top of the page', bottom: 'Bottom of the page',
  pageDown: 'Next screen', pageUp: 'Previous screen',
};

function execute(intent, screen) {
  switch (intent.type) {
    case 'none':
      return {};
    case 'stop':
      return { stop: true };
    case 'help':
      set({ panel: 'help' });
      return info('Here is what you can say');
    case 'settings':
      set({ panel: 'settings' });
      return info('Voice settings');
    case 'back':
      if (window.history.length <= 1) return warn('Nothing to go back to');
      runtime.navigate?.(-1);
      return done('Going back');
    case 'forward':
      runtime.navigate?.(1);
      return done('Going forward');
    case 'scroll':
      return dom.scrollPage(intent.to)
        ? quiet(SCROLLED[intent.to])
        : info(/down|bottom/i.test(intent.to) ? 'Already at the bottom' : 'Already at the top');
    case 'refresh':
      runtime.queryClient?.invalidateQueries();
      return done('Refreshing this page’s data');
    case 'reload':
      setTimeout(() => window.location.reload(), 400);
      return info('Reloading the page…');
    case 'numbers': {
      if (!intent.show) {
        clearPending();
        return info('Numbers hidden');
      }
      const items = screenTargets({ onScreenOnly: true });
      if (!items.length) return warn('Nothing to click on this screen');
      const n = dom.showNumbers(items.map((i) => i.el));
      set({ numbers: true, pending: { type: 'pick', items: items.slice(0, n) } });
      return info(`Say a number, 1 to ${n}`, 'Say “hide numbers” to remove them.', true);
    }
    case 'dictate': {
      if (!intent.on) return info('Dictation is not on');
      const field = currentField();
      if (!field) return warn('Click in a text box first', 'Then say “dictation”.');
      if (dom.isPassword(field)) return warn('Passwords are not typed by voice');
      set({ dictating: true });
      runtime.engine?.settingsChanged('dictating');
      return info('Dictation on — speak now', 'Say “comma”, “full stop”, “new line”. Say “stop dictation” to finish.', true);
    }
    case 'close':
      dom.closeTop();
      return done('Closed');
    case 'where': {
      const title = document.title.split(' — ')[0] || 'this page';
      const group = groupOf(window.location.pathname);
      return info(`You are on ${title}`, group ? `${group} in the menu` : undefined);
    }
    case 'uiLang':
      useLanguageStore.getState().setLang(intent.lang);
      return done(intent.lang === 'ur' ? 'زبان: اردو' : 'Language: English');
    case 'handsFree':
      st().setSetting('handsFree', intent.on);
      return intent.on
        ? info('Hands-free on — I keep listening', 'Say “stop” to end. Voice settings has a wake word for busy rooms.', true)
        : info('Hands-free off');
    case 'clear': {
      const field = currentField();
      if (!field) return warn('Click in a box first');
      dom.typeInto(field, '', { replace: true });
      return quiet('Cleared');
    }
    case 'field': {
      const el = dom.stepField(currentField(), intent.step);
      if (!el) return warn('No boxes on this screen');
      if (dom.isTextField(el)) runtime.lastField = el;
      return quiet(`In “${short(dom.labelOf(el) || 'the next box', 40)}”`);
    }
    case 'search': {
      const box = dom.findSearchBox();
      if (!box) return warn('No search box on this screen');
      runtime.lastField = box;
      if (!intent.query) {
        box.focus();
        return info('Search box ready', 'Say “type” and the name.', true);
      }
      dom.typeInto(box, intent.query, { replace: true });
      return done(`Searching “${short(intent.query, 40)}”`);
    }
    case 'type': {
      const field = currentField();
      if (!field) return warn('Click in a box first', 'Or say “fill name with Ali”.');
      if (dom.isPassword(field)) return warn('Passwords are not typed by voice', 'Type it with the keyboard: anyone nearby would hear it.');
      dom.typeInto(field, punctuate(intent.value));
      return done(`Typed “${short(intent.value, 40)}”`);
    }
    case 'fill':
      return fill(intent.field, intent.value);
    case 'select': {
      const selects = dom.collectFields().map((f) => f.el).filter((el) => el.tagName === 'SELECT');
      return chooseOption(selects, intent.target) || settle(findTarget(intent.target, 'click', screen), intent.target);
    }
    // "yes", "cancel", "ok" or a number with nothing waiting: a button by that name.
    case 'yes':
    case 'no':
    case 'pick': {
      const d = findTarget(intent.text, 'click', screen);
      return d.action === 'none' ? info('Nothing is waiting for an answer') : settle(d, intent.text);
    }
    default:
      return settle(findTarget(intent.target ?? intent.text, intent.type, screen, SAYS_TAB.test(intent.text)), intent.target ?? intent.text);
  }
}

/* ── Entry point ──────────────────────────────────────────────────────── */

function run(texts) {
  const s = st();
  if (s.dictating) return dictate(texts[0]);
  if (s.pending) {
    const r = answer(s.pending, texts);
    if (r) return r;
  }
  const screen = once(() => screenTargets());
  const first = parseCommand(texts[0]);
  if (!TARGETED.has(first.type)) return execute(first, screen);
  // The recognizer's other hearings of the same words: use the one that
  // names something, the first one when they tie.
  let best = null;
  texts.slice(0, 4).forEach((t, i) => {
    const intent = i === 0 ? first : parseCommand(t);
    if (!TARGETED.has(intent.type)) return;
    const d = findTarget(intent.target, intent.type, screen, SAYS_TAB.test(intent.text));
    const strength = { run: 3, pick: 2, suggest: 1, none: 0 }[d.action];
    const score = ((d.best || d.items?.[0])?.score || 0) * (1 - 0.03 * i);
    if (!best || strength > best.strength || (strength === best.strength && score > best.score)) {
      best = { d, strength, score, intent };
    }
  });
  return settle(best.d, best.intent.target);
}

let armedUntil = 0;

/** A final result from the recognizer: `[{ text, confidence }]`, best first. */
export function handleSpeech(alts) {
  let texts = alts.map((a) => String(a.text || '').trim()).filter(Boolean);
  if (!texts.length) return {};
  const s = st();
  // Hands-free with a wake word: only "IlmForge, …" counts.
  if (s.settings.handsFree && s.settings.wakeWord && !s.dictating && !s.pending) {
    const hit = texts.map(stripWake).find((w) => w.woke);
    if (!hit && Date.now() > armedUntil) return {};
    if (hit && !hit.rest) {
      armedUntil = Date.now() + 8000;
      return info('Yes? Say a command');
    }
    if (hit) texts = [hit.rest];
    armedUntil = 0;
  }
  let out;
  try {
    out = run(texts) || {};
  } catch (err) {
    out = warn('That did not work', 'Something on this page did not respond. Try clicking it.');
    if (import.meta.env?.DEV) console.error(err); // eslint-disable-line no-console
  }
  set({ history: [{ said: texts[0], ok: !out.failed, at: Date.now() }, ...st().history].slice(0, 8) });
  return out;
}
