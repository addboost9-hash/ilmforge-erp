/**
 * Voice control on the page itself: what can be clicked or typed in, by the
 * words written on it, and acting on it the way a hand would.
 *
 * Nothing on a page needs to be written for voice: buttons, tabs, links,
 * clickable cards and form boxes are found as they are. Only what a person
 * could click now counts: hidden things, things behind an open dialog and
 * voice control's own panel are left out.
 */

const ACTIONABLE = [
  'a[href]', 'button', 'summary', 'select', 'textarea', 'input:not([type="hidden"])',
  '[role="button"]', '[role="tab"]', '[role="link"]', '[role="menuitem"]', '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]', '[role="option"]', '[role="switch"]', '[role="checkbox"]', '[role="radio"]',
  '[role="treeitem"]', '[role="combobox"]', '[contenteditable="true"]', '[onclick]', 'label[for]',
].join(',');
const OURS = '[data-voice-ignore]';
const DIALOG = '[role="dialog"],[role="alertdialog"],[aria-modal="true"]';
const FIELDS = 'input:not([type="hidden"]), textarea, select, [contenteditable="true"]';

const clip = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export const isTextField = (el) => !!el && el.nodeType === 1 && (
  el.isContentEditable
  || el.tagName === 'TEXTAREA'
  || (el.tagName === 'INPUT' && /^(?:text|search|email|tel|url|number|password|)$/i.test(el.getAttribute('type') || ''))
);
export const isPassword = (el) => el?.tagName === 'INPUT' && /^password$/i.test(el.getAttribute('type') || '');

const inView = (r) => r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;

function shown(el) {
  if (el.closest(OURS)) return false;
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  if (el.closest('[aria-hidden="true"],[inert],[hidden]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0;
}

/* A layer fixed over most of the window: a pop-up, or its backdrop. */
function bigLayer(node) {
  for (let el = node; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.closest(OURS)) return null;
    if (getComputedStyle(el).position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width >= window.innerWidth * 0.6 && r.height >= window.innerHeight * 0.6) return el;
  }
  return null;
}

/* Hidden behind a pop-up nobody marked as a dialog. A sticky bar, a badge
   or a footer over a corner does not count: a person still sees and can
   click it, and so can voice. */
function covered(el, r) {
  const x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 2);
  const y = Math.min(Math.max(r.top + Math.min(r.height / 2, 12), 1), window.innerHeight - 2);
  const hit = document.elementFromPoint(x, y);
  if (!hit || hit === el || el.contains(hit) || hit.contains(el) || hit.closest(OURS)) return false;
  const layer = bigLayer(hit);
  return !!layer && !layer.contains(el);
}

/**
 * The open dialog, if there is one: a proper dialog, or a full-screen layer
 * fixed on top of the page (how most of this app's pop-ups are built).
 * Commands then act inside it only.
 */
export function topLayer() {
  const dialogs = [...document.querySelectorAll(DIALOG)].filter((d) => !d.closest(OURS) && shown(d));
  if (dialogs.length) return dialogs[dialogs.length - 1];
  const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
  for (let el = hit; el && el !== document.body; el = el.parentElement) {
    if (el.closest(OURS)) return null;
    if (getComputedStyle(el).position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    const big = r.width >= window.innerWidth * 0.6 && r.height >= window.innerHeight * 0.6;
    if (big && el.querySelector(ACTIONABLE)) return el;
  }
  return null;
}

export const inLayer = (el) => !!(el.closest(DIALOG) || (() => {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (getComputedStyle(p).position === 'fixed') {
      const r = p.getBoundingClientRect();
      if (r.width >= window.innerWidth * 0.6 && r.height >= window.innerHeight * 0.6) return true;
    }
  }
  return false;
})());

const textOf = (el) => clip(el.innerText || el.textContent || '');

/** The words that name a form box: its label, else what is written near it. */
export function labelOf(el) {
  const aria = clip(el.getAttribute('aria-label'));
  if (aria) return aria;
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = clip(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' '));
    if (t) return t;
  }
  if (el.id) {
    const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (l && textOf(l)) return textOf(l);
  }
  const wrap = el.closest('label');
  if (wrap && textOf(wrap)) return textOf(wrap);
  let box = el.parentElement;
  for (let i = 0; box && i < 3; i += 1, box = box.parentElement) {
    const before = [...box.querySelectorAll('label, .form-label, .label')]
      // eslint-disable-next-line no-bitwise
      .filter((l) => !l.contains(el) && (l.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    const t = before.length ? textOf(before[before.length - 1]) : '';
    if (t && t.length <= 60) return t;
  }
  return clip(el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('title') || '');
}

/* Words on buttons that are not part of their name: arrows, emoji,
   keyboard shortcuts ("Ctrl+D"), counts in a badge ("Notifications 3",
   "0 Complaints", "Pending (12)"). */
const SHORTCUT = /\b(?:ctrl|alt|shift|cmd|⌘)\s*\+\s*\S+/gi;
const DECOR = /[\p{Extended_Pictographic}\u2190-\u21ff\u2500-\u27bf\u2b00-\u2bff\ufe0f\u200d•·|]/gu;
function tidy(s) {
  return clip(String(s ?? '').replace(SHORTCUT, ' ').replace(DECOR, ' ').replace(/\(\s*\d+\s*\)/g, ' '));
}
const bare = (s) => clip(s.replace(/^\d[\d,.]*\s+(?=\p{L})/u, '').replace(/(?<=\p{L})\s+\d[\d,.]*$/u, ''));
/* A line that names nothing: a number, an amount, a date. */
const NAMELESS = /^(?:rs\.?|pkr|₨)?\s*[\d,.:/%+-]+\s*(?:rs|pkr|%)?$/i;

/* An icon with no words: what its picture means (lucide icons carry their
   name as a class, e.g. "lucide-trash-2"). */
const ICON_WORDS = {
  pencil: 'edit', pen: 'edit', 'pen-line': 'edit', 'pen-square': 'edit', 'square-pen': 'edit', edit: 'edit',
  'edit-2': 'edit', 'edit-3': 'edit', 'file-edit': 'edit', 'user-pen': 'edit', trash: 'delete', 'trash-2': 'delete',
  eye: 'view', 'eye-off': 'hide', printer: 'print', download: 'download', 'file-down': 'download', upload: 'upload',
  plus: 'add', 'plus-circle': 'add', 'circle-plus': 'add', 'user-plus': 'add', x: 'close', 'x-circle': 'close',
  'circle-x': 'close', search: 'search', 'refresh-cw': 'refresh', 'refresh-ccw': 'refresh', 'rotate-cw': 'refresh',
  'rotate-ccw': 'undo', 'more-vertical': 'more', 'more-horizontal': 'more', ellipsis: 'more',
  'ellipsis-vertical': 'more', filter: 'filter', send: 'send', save: 'save', check: 'done', 'check-circle': 'done',
  'chevron-left': 'previous', 'chevron-right': 'next', 'arrow-left': 'back', 'arrow-right': 'next', copy: 'copy',
  share: 'share', 'share-2': 'share', phone: 'call', 'message-circle': 'message', 'message-square': 'message',
  mail: 'email', settings: 'settings', 'log-out': 'logout', bell: 'notifications', 'bell-ring': 'notifications',
  menu: 'menu', calendar: 'calendar', 'file-text': 'document', paperclip: 'attach', 'qr-code': 'qr code',
  camera: 'camera', maximize: 'full screen', 'maximize-2': 'full screen', minimize: 'minimize', sun: 'light mode',
  moon: 'dark mode', info: 'info', 'help-circle': 'help', 'circle-help': 'help', lock: 'lock', unlock: 'unlock',
  archive: 'archive', star: 'star', home: 'home', list: 'list', 'layout-grid': 'grid', 'external-link': 'open',
};
function iconWords(el) {
  const svg = el.querySelector('svg[class*="lucide-"]');
  const m = svg && /\blucide-([a-z0-9-]+)/.exec(svg.getAttribute('class') || '');
  return (m && ICON_WORDS[m[1]]) || '';
}

/**
 * The names a person would say for something clickable, best first: its
 * label, the first line written on it (a card's title), all of its words.
 */
export function namesOf(el) {
  const names = [];
  const add = (s) => {
    const t = tidy(s);
    if (!t || !/[\p{L}\p{N}]/u.test(t)) return;
    for (const v of [t, bare(t)]) if (v && /\p{L}/u.test(v) && !names.includes(v)) names.push(v.length > 90 ? v.slice(0, 90) : v);
  };
  add(el.getAttribute('aria-label'));
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (/^(?:submit|button|reset)$/.test(type)) add(el.value || type);
    else add(labelOf(el));
    return names;
  }
  if (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable) {
    add(labelOf(el));
    return names;
  }
  const lines = String(el.innerText || el.textContent || '').split('\n').map(clip).filter(Boolean);
  const first = lines.find((l) => !NAMELESS.test(l) && /\p{L}/u.test(tidy(l)));
  if (first) add(first);
  if (lines.length > 1) add(lines.join(' '));
  add(el.getAttribute('title'));
  if (!names.length) {
    add(el.querySelector('img[alt]')?.getAttribute('alt'));
    add(el.querySelector('svg title')?.textContent);
    add(iconWords(el));
  }
  return names;
}

/** The words written on something clickable. */
export function nameOf(el) {
  return namesOf(el)[0] || '';
}

/**
 * The words around a button: its table row, list item or card. "Edit" on
 * every row is told apart by them ("edit Ali Khan").
 */
export function contextOf(el) {
  const own = textOf(el);
  let found = '';
  for (let p = el.parentElement, i = 0; p && p !== document.body && i < 8; p = p.parentElement, i += 1) {
    const t = textOf(p);
    if (p.matches('tr, [role="row"], li')) { found = t; break; }
    if (t.length > 400) break;
    if (!found && t.length > own.length + 2) found = t;
    if (found && t.length > found.length * 1.5) break;
  }
  return clip(found.replace(own, ' ')).slice(0, 300);
}

/* Many pages draw tabs as a plain row of buttons. Count it as a tab strip
   when the button or its row is named like one, or when three or more
   buttons sit alone on one line over a rule or in a sideways-scrolling row. */
const TAB_CLASS = /\btabs?\b/i;
const stripCache = new WeakMap();
function inTabStrip(el) {
  const row = el.parentElement;
  if (!row || el.tagName !== 'BUTTON') return false;
  if (TAB_CLASS.test(el.getAttribute('class') || '')) return true;
  // Edit / View / Delete in a table row are actions, not tabs.
  if (row.closest('td, th, [role="cell"], [role="gridcell"]')) return false;
  if (stripCache.has(row)) return stripCache.get(row);
  let yes = TAB_CLASS.test(row.getAttribute('class') || '');
  if (!yes) {
    const kids = [...row.children];
    if (kids.length >= 3 && kids.length <= 16 && kids.every((k) => k.tagName === 'BUTTON')) {
      const top = kids[0].getBoundingClientRect().top;
      const oneLine = kids.every((k) => Math.abs(k.getBoundingClientRect().top - top) < 6);
      const cs = getComputedStyle(row);
      yes = oneLine && (parseFloat(cs.borderBottomWidth) > 0 || /auto|scroll/.test(cs.overflowX));
    }
  }
  stripCache.set(row, yes);
  return yes;
}

function kindOf(el) {
  const role = el.getAttribute('role');
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (role === 'tab' || el.closest('[role="tablist"]') || inTabStrip(el)) return 'tab';
  if (el.tagName === 'SELECT') return 'select';
  if (isTextField(el)) return 'field';
  if (type === 'checkbox' || type === 'radio' || /^(?:checkbox|switch|radio)$/.test(role || '')) return 'check';
  if (el.tagName === 'A' || role === 'link') return 'link';
  return 'button';
}

/* Cards and rows made clickable with a mouse pointer but no button or link:
   the outermost element that shows the pointer hand. */
function pointerRoots(root, seen) {
  const found = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node.matches(OURS) || node.namespaceURI === 'http://www.w3.org/2000/svg') return NodeFilter.FILTER_REJECT;
      if (node.matches(ACTIONABLE)) return NodeFilter.FILTER_REJECT; // already counted, with all inside it
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n = 0;
  for (let el = walker.nextNode(); el && n < 6000; el = walker.nextNode()) {
    n += 1;
    if (seen.has(el) || getComputedStyle(el).cursor !== 'pointer') continue;
    const parent = el.parentElement;
    if (parent && getComputedStyle(parent).cursor === 'pointer') continue;
    found.push(el);
  }
  return found;
}

/**
 * Everything that can be clicked now: `[{ el, name, names, title, kind,
 * visible, chrome }]`, in page order, those on screen first. chrome: in the
 * sidebar or header, not the page itself.
 */
export function collectTargets({ max = 800, onScreenOnly = false } = {}) {
  const layer = topLayer();
  const root = layer || document.body;
  const seen = new Set();
  const onScreen = [];
  const below = [];
  let blocked = false;
  const take = (el) => {
    if (seen.has(el)) return;
    seen.add(el);
    if (!shown(el)) return;
    const r = el.getBoundingClientRect();
    const visible = inView(r);
    if (visible && covered(el, r)) { blocked = true; return; }
    if (!visible && onScreenOnly) return;
    const names = namesOf(el);
    if (!names.length) return;
    const t = {
      el, name: names[0], names, title: clip(el.getAttribute('title')), kind: kindOf(el), visible,
      chrome: !layer && !!el.closest('aside, nav, header, [role="navigation"], [role="banner"]'),
    };
    (visible ? onScreen : below).push(t);
  };
  root.querySelectorAll(ACTIONABLE).forEach(take);
  for (const el of pointerRoots(root, seen)) take(el);
  // A pop-up we could not identify covers the page: what is off screen is
  // behind it too.
  const list = blocked && !layer ? onScreen : onScreen.concat(below);
  // A clickable row named like the link inside it ("Student 1"): one thing
  // to a person, so only the link counts.
  const byName = new Map();
  for (const t of list) {
    const k = t.name.toLowerCase();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(t);
  }
  const outer = new Set();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    for (const a of group) if (group.some((b) => b !== a && a.el.contains(b.el))) outer.add(a);
  }
  return (outer.size ? list.filter((t) => !outer.has(t)) : list).slice(0, max);
}

/** Text boxes and drop-downs: `[{ el, name }]`. */
export function collectFields() {
  const root = topLayer() || document.body;
  return [...root.querySelectorAll(FIELDS)]
    .filter((el) => (isTextField(el) || el.tagName === 'SELECT') && shown(el))
    .map((el) => ({ el, name: labelOf(el) }));
}

/** The page's own search box, else the header's. */
export function findSearchBox() {
  const all = collectFields().filter(({ el }) => el.tagName !== 'SELECT' && !el.isContentEditable && !isPassword(el));
  const isSearch = ({ el, name }) => el.getAttribute('type') === 'search'
    || el.getAttribute('role') === 'searchbox'
    || /search|find|talash|تلاش|filter|look ?up/i.test(`${name} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''}`);
  const inPage = all.find((f) => isSearch(f) && f.el.closest('main') && !f.el.closest('header'));
  return (inPage || all.find(isSearch))?.el || null;
}

/* A short gold ring where voice control acted, so the eye follows. */
export function flash(el) {
  const r = el.getBoundingClientRect();
  if (!r.width || !inView(r)) return;
  const ring = document.createElement('div');
  ring.setAttribute('data-voice-ignore', '');
  ring.setAttribute('aria-hidden', 'true');
  Object.assign(ring.style, {
    position: 'fixed', left: `${r.left - 4}px`, top: `${r.top - 4}px`,
    width: `${r.width + 8}px`, height: `${r.height + 8}px`, borderRadius: '10px',
    border: '3px solid #D97706', boxShadow: '0 0 0 6px rgba(217,119,6,0.25)',
    pointerEvents: 'none', zIndex: '2147483000',
  });
  document.body.appendChild(ring);
  const anim = ring.animate?.([{ opacity: 1, transform: 'scale(1.04)' }, { opacity: 1, transform: 'scale(1)', offset: 0.3 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
  if (anim) anim.onfinish = () => ring.remove();
  else setTimeout(() => ring.remove(), 900);
}

/** Click it the way a hand does (some menus open on mouse-down). */
export function activate(el) {
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  flash(el);
  if (el.tagName === 'SELECT' || isTextField(el)) {
    el.focus();
    return 'focused';
  }
  const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
  const Pointer = window.PointerEvent || MouseEvent;
  el.dispatchEvent(new Pointer('pointerdown', opts));
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.focus?.({ preventScroll: true });
  el.dispatchEvent(new Pointer('pointerup', opts));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.click();
  return 'clicked';
}

/* Set a value so React sees it as typed. */
function setNative(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
    : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
}

/** Type into a box at the cursor (or replace what is in it). */
export function typeInto(el, text, { replace = false } = {}) {
  if (!el?.isConnected) return false;
  el.focus();
  if (el.isContentEditable) {
    if (replace) document.execCommand('selectAll');
    document.execCommand('insertText', false, text);
    return true;
  }
  const value = el.value || '';
  let start = value.length;
  let end = start;
  try {
    if (typeof el.selectionStart === 'number') { start = el.selectionStart; end = el.selectionEnd; }
  } catch { /* number boxes have no cursor position */ }
  let insert = text;
  if (!replace) {
    const before = value.slice(0, start);
    if (before && !/\s$/.test(before) && insert && !/^[\s.,?!:;،۔]/.test(insert)) insert = ` ${insert}`;
  }
  const next = replace ? text : value.slice(0, start) + insert + value.slice(end);
  setNative(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  try {
    const caret = replace ? next.length : start + insert.length;
    el.setSelectionRange?.(caret, caret);
  } catch { /* not every box has a cursor */ }
  flash(el);
  return true;
}

/** Choose an option of a drop-down. */
export function setSelect(el, value) {
  el.focus();
  setNative(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
  flash(el);
}

/** The next (or previous) text box after `from`. */
export function stepField(from, step) {
  const fields = collectFields().map((f) => f.el).filter((el) => el.tagName === 'SELECT' || isTextField(el));
  if (!fields.length) return null;
  const i = from ? fields.indexOf(from) : -1;
  const next = fields[(i + step + fields.length) % fields.length] || fields[0];
  next.scrollIntoView({ block: 'center' });
  next.focus();
  flash(next);
  return next;
}

/* The part of the page that scrolls: inside the open dialog, else what is
   in the middle of the screen, else the page. */
function scroller() {
  const layer = topLayer();
  const start = layer
    ? [...layer.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY)) || layer
    : document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
  for (let el = start; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.closest(OURS)) break;
    if (el.scrollHeight > el.clientHeight + 4 && /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) return el;
  }
  const main = document.querySelector('main');
  if (main && main.scrollHeight > main.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(main).overflowY)) return main;
  return document.scrollingElement || document.documentElement;
}

/** Scroll down / up / to the top / bottom. Returns false when already there. */
export function scrollPage(to) {
  const box = scroller();
  const page = box === document.scrollingElement || box === document.documentElement;
  const height = page ? window.innerHeight : box.clientHeight;
  const top = box.scrollTop;
  const max = box.scrollHeight - height;
  const down = to === 'down' || to === 'pageDown' || to === 'bottom';
  if (down ? top >= max - 2 : top <= 2) return false;
  const target = to === 'top' ? 0
    : to === 'bottom' ? max
      : top + (down ? 1 : -1) * height * (to.startsWith('page') ? 0.9 : 0.6);
  box.scrollTo({ top: target, behavior: 'smooth' });
  return true;
}

/** Close the open dialog: its Close/Cancel button, else the Escape key. */
export function closeTop() {
  const layer = topLayer();
  if (layer) {
    const btn = [...layer.querySelectorAll('button,[role="button"]')].filter(shown).find((b) => {
      const raw = clip(b.getAttribute('aria-label') || b.innerText || b.getAttribute('title') || '').toLowerCase();
      const n = (nameOf(b) || raw).toLowerCase();
      return /^(?:close|cancel|dismiss|done|×|✕|✖|x)$/.test(raw) || /^(?:close|cancel|dismiss|done|x)$/.test(n)
        || /\b(?:close|dismiss)\b/.test(n);
    });
    if (btn) { activate(btn); return true; }
  }
  const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
  for (const type of ['keydown', 'keyup']) {
    target.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
  }
  return !!layer;
}

/* ── Numbered badges: "show numbers", then say one ─────────────────────── */

let numbered = [];
let layerEl = null;
let frame = 0;
const BADGE = {
  position: 'absolute', minWidth: '20px', height: '20px', padding: '0 5px', borderRadius: '10px',
  background: '#1B2F6E', color: '#fff', font: "700 11px/20px Inter, 'Segoe UI', system-ui, sans-serif",
  textAlign: 'center', boxShadow: '0 2px 6px rgba(0,0,0,0.35), 0 0 0 2px #fff', boxSizing: 'border-box',
};

function placeBadges() {
  for (const it of numbered) {
    const r = it.el.getBoundingClientRect();
    const on = it.el.isConnected && r.width > 0 && inView(r);
    it.badge.style.display = on ? '' : 'none';
    if (on) {
      it.badge.style.left = `${Math.max(2, Math.min(r.left - 6, window.innerWidth - 26))}px`;
      it.badge.style.top = `${Math.max(2, r.top - 8)}px`;
    }
  }
}
const onMove = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(placeBadges); };

/** Put numbers 1…n on these elements. Returns how many. */
export function showNumbers(elements) {
  hideNumbers();
  layerEl = document.createElement('div');
  layerEl.setAttribute('data-voice-ignore', '');
  layerEl.setAttribute('aria-hidden', 'true');
  Object.assign(layerEl.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2147483000' });
  numbered = elements.slice(0, 99).map((el, i) => {
    const badge = document.createElement('span');
    badge.textContent = String(i + 1);
    Object.assign(badge.style, BADGE);
    layerEl.appendChild(badge);
    return { n: i + 1, el, badge };
  });
  document.body.appendChild(layerEl);
  placeBadges();
  window.addEventListener('scroll', onMove, true);
  window.addEventListener('resize', onMove);
  return numbered.length;
}

export function hideNumbers() {
  window.removeEventListener('scroll', onMove, true);
  window.removeEventListener('resize', onMove);
  cancelAnimationFrame(frame);
  layerEl?.remove();
  layerEl = null;
  numbered = [];
}
