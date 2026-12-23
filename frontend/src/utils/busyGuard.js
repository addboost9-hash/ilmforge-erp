/* One click, one save.
 *
 * A button that saves, pays, deletes or sends something stays clickable
 * while its request is on the way, so a second click (or an impatient
 * double tap on a phone) sent the same payment or the same message twice.
 * This marks the button that was just pressed as busy for as long as the
 * request it started is running: it shows a spinner (index.css, the
 * [aria-busy] rule) and further clicks on it are ignored.
 *
 * It needs nothing from the pages. The click is remembered here, and the
 * API client (api/client.js) hands each request that changes data
 * (POST, PUT, PATCH, DELETE) to the button pressed just before it.
 * Reads (GET) never mark anything.
 */

// How long after a click a request still counts as started by that click.
// Handlers that ask for a confirmation re-arm the button when it is given
// (components/ui/dialogs.jsx), so a slow reader does not lose the link.
const ARM_MS = 1200;
// A request that never settles must not leave a button locked for good.
const MAX_BUSY_MS = 60000;

const PRESSABLE = 'button, [role="button"], input[type="submit"], input[type="button"], a.btn';

let armed = null; // { el, at }
const holds = new WeakMap(); // element -> number of requests it is waiting on
const timers = new WeakMap();

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const isBusy = (el) => !!el && el.getAttribute && el.getAttribute('aria-busy') === 'true';

/** Remember `el` as the control that the next data-changing request belongs to. */
export function armBusy(el) {
  if (el && el.nodeType === 1) armed = { el, at: now() };
}

/** The control pressed just now, if a request starting now belongs to it. */
export function takeArmed() {
  if (!armed) return null;
  if (now() - armed.at > ARM_MS || !armed.el.isConnected) { armed = null; return null; }
  return armed.el;
}

export function holdBusy(el) {
  if (!el) return null;
  const n = (holds.get(el) || 0) + 1;
  holds.set(el, n);
  if (n === 1) {
    el.setAttribute('aria-busy', 'true');
    timers.set(el, setTimeout(() => releaseBusy(el, true), MAX_BUSY_MS));
  }
  return el;
}

export function releaseBusy(el, all = false) {
  if (!el) return;
  const n = all ? 0 : Math.max(0, (holds.get(el) || 0) - 1);
  holds.set(el, n);
  if (n === 0) {
    clearTimeout(timers.get(el));
    timers.delete(el);
    el.removeAttribute('aria-busy');
  }
}

/** Listens for presses on the whole page. Safe to call more than once. */
export function installBusyGuard() {
  if (typeof window === 'undefined' || window.__ilmBusyGuard) return;
  window.__ilmBusyGuard = true;

  // Capture phase on window runs before React's own listeners, so a press
  // on a busy button never reaches the page's onClick.
  window.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest(PRESSABLE) : null;
    if (!el) return;
    if (isBusy(el)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    armBusy(el);
  }, true);

  // Enter in a form field submits without a click on the button.
  window.addEventListener('submit', (e) => {
    const form = e.target;
    const btn = e.submitter || (form && form.querySelector ? form.querySelector('[type="submit"], button:not([type])') : null);
    if (isBusy(btn)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (btn) armBusy(btn);
  }, true);
}
