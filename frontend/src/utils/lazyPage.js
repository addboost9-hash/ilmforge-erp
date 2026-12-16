import { lazy } from 'react';

/**
 * A page whose code is downloaded the first time someone opens it, so the
 * landing and login pages no longer download the whole app.
 *
 * After a new version is deployed, the old page files are gone. A tab that
 * is still running the old version then fails to open a page it has not
 * opened yet. Reload once to pick up the new version; if that also fails
 * (offline, server down), let the error reach the ErrorBoundary.
 */
const KEY = 'ilmforge:page-reload';

export function lazyPage(load) {
  return lazy(() =>
    load().catch((err) => {
      let last = 0;
      try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* storage blocked */ }
      if (Date.now() - last > 30_000) {
        try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ }
        window.location.reload();
        return new Promise(() => {}); // keep the loader up until the reload
      }
      throw err;
    }),
  );
}
