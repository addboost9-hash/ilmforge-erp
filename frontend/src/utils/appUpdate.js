/**
 * New versions of the online app reaching pages that are already open.
 *
 * A new release's service worker takes over open pages (skipWaiting +
 * clientsClaim), but the browser only looks for one when a page is loaded,
 * so a tab left open all day (the Visitor Desk at reception) kept the old
 * version, and reloading on the hand-over threw away what was being typed.
 * Now:
 *   - an open tab asks for a new version every 15 minutes, and when it is
 *     looked at again;
 *   - when one takes over a page just opened, with nothing typed yet, the
 *     page reloads at once (as before); otherwise the "new version" banner
 *     (UpdateBanner) asks to refresh, so nothing typed is lost;
 *   - a page of the old version opened after the update (its code is no
 *     longer on the server) loads the new version instead of failing.
 */
const CHECK_EVERY = 15 * 60 * 1000;
const CHECK_GAP = 5 * 60 * 1000;      // never asks more often than this
const FRESH_PAGE = 60 * 1000;         // "just opened"
const RETRY_KEY = 'ilmforge.update.reloadedAt';

const openedAt = Date.now();
let typed = false;
let ready = false;
const listeners = new Set();

/** Whether a new version has taken over this page (the banner shows). */
export const updateReady = () => ready;

/** Called when a new version is ready; returns the unsubscribe. */
export function onUpdateReady(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const reloadNow = () => window.location.reload();

function announce() {
  ready = true;
  listeners.forEach((fn) => { try { fn(); } catch { /* one listener must not stop the rest */ } });
}

let started = false;
/** Started once, from main.jsx. */
export function watchForUpdates() {
  if (started || typeof window === 'undefined') return;
  started = true;

  // Anything typed in a box on this page since it opened.
  document.addEventListener('input', () => { typed = true; }, { capture: true, passive: true });

  // A page of the old version whose code is gone: open the new version.
  // Once in 30 seconds at most, so a page that really fails shows its error.
  window.addEventListener('vite:preloadError', () => {
    if (navigator.onLine === false) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(RETRY_KEY)) || 0; } catch { /* no storage */ }
    if (Date.now() - last < 30 * 1000) return;
    try { sessionStorage.setItem(RETRY_KEY, String(Date.now())); } catch { /* no storage */ }
    reloadNow();
  });

  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  let handled = false;
  sw.addEventListener('controllerchange', () => {
    // First install: there was no older version, the page is already current.
    if (!hadController || handled) return;
    handled = true;
    if (!typed && Date.now() - openedAt < FRESH_PAGE) { reloadNow(); return; }
    announce();
  });

  let lastCheck = 0;
  const check = () => {
    if (ready || navigator.onLine === false || Date.now() - lastCheck < CHECK_GAP) return;
    lastCheck = Date.now();
    sw.getRegistration().then((r) => r && r.update()).catch(() => { /* offline or no worker: next time */ });
  };
  setInterval(check, CHECK_EVERY);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}
