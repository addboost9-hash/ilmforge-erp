import axios from 'axios';
import toast from 'react-hot-toast';
import { clearSession } from '../utils/session';
import { takeArmed, holdBusy, releaseBusy, installBusyGuard } from '../utils/busyGuard';

installBusyGuard();

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';

// Remembers the last failure notice so parallel failures collapse into one.
let lastNotice = { msg: '', at: 0 };

/* One message for "the request got no proper answer". A page firing six
   parallel reads must not stack six identical toasts, so the same message
   is shown at most once per few seconds. */
function notifyNetworkProblem({ offline, isNetwork, isServer, isRateLimit }) {
  if (!(offline || isNetwork || isServer || isRateLimit)) return;
  const msg = offline
    ? 'You are offline. Check your internet connection.'
    : isRateLimit
      ? 'Too many requests. Please wait a moment and try again.'
      : isNetwork
        ? 'Could not reach the server. Check your connection, then try again.'
        : 'The server could not complete that request. Please try again.';
  const now = Date.now();
  if (lastNotice.msg !== msg || now - lastNotice.at > 4000) {
    lastNotice = { msg, at: now };
    toast.error(msg, { id: 'api-failure', duration: 5000 });
  }
}

const api = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

// Request interceptor — attach token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  const campusId = localStorage.getItem('campusId');
  if (campusId) config.headers['x-campus-id'] = campusId;
  // The button just pressed shows a spinner and ignores clicks until this
  // request is answered (utils/busyGuard.js). Reads and background calls
  // (`silent`) never lock a button. A retried request (token renewal)
  // already carries its button.
  const method = String(config.method || 'get').toLowerCase();
  if (!['get', 'head', 'options'].includes(method) && !config.silent && !config.noBusy) {
    const el = config._busyEl || takeArmed();
    if (el) { config._busyEl = holdBusy(el); config._busyHeld = true; }
  }
  return config;
});

// Registered before the interceptor below, so it runs first: the button is
// released for every answer, including the 401 that is retried after the
// token is renewed (the retry holds it again).
const releaseFor = (config) => {
  if (config && config._busyHeld) { config._busyHeld = false; releaseBusy(config._busyEl); }
};
api.interceptors.response.use(
  (res) => { releaseFor(res?.config); return res; },
  (err) => { releaseFor(err?.config); return Promise.reject(err); },
);

// Token refresh queue — prevents multiple simultaneous refresh calls
let isRefreshing = false;
let refreshQueue = [];

function processQueue(error, token = null) {
  refreshQueue.forEach(({ resolve, reject }) => error ? reject(error) : resolve(token));
  refreshQueue = [];
}

const clearAndRedirect = () => {
  clearSession();
  window.location.href = '/login';
};

// Response interceptor — handle 401 + school suspension
api.interceptors.response.use(
  (res) => {
    // A password change signs other devices out and returns this device's
    // new tokens: keep them, or this device would be signed out too.
    const d = res?.data?.data;
    if (/\/auth\/change-password$/.test(String(res?.config?.url || '')) && d?.accessToken) {
      try { localStorage.setItem('accessToken', d.accessToken); if (d.refreshToken) localStorage.setItem('refreshToken', d.refreshToken); } catch { /* not kept */ }
    }
    return res;
  },
  async (err) => {
    const status = err.response?.status;
    const code   = err.response?.data?.code;

    // The account must set a new password before anything else.
    if (status === 403 && code === 'MUST_CHANGE_PASSWORD' && !window.location.pathname.startsWith('/change-password-required')) {
      window.location.href = '/change-password-required';
      return Promise.reject(err);
    }

    // School suspended / inactive / expired
    if (status === 403 && ['SCHOOL_SUSPENDED','SCHOOL_INACTIVE','TRIAL_EXPIRED','LICENSE_EXPIRED'].includes(code)) {
      const msg = err.response.data;
      clearSession();
      // Which lock it is decides the page's wording (pages/public/SuspendedPage).
      const q = new URLSearchParams({ code, reason: msg.message || '', contact: msg.contact || msg.renew || msg.upgrade || '' });
      if (msg.reason) q.set('detail', msg.reason);
      if (msg.endedOn) q.set('ended', msg.endedOn);
      if (msg.school) q.set('school', msg.school);
      if (msg.schoolId) q.set('id', String(msg.schoolId));
      window.location.href = `/suspended?${q}`;
      return Promise.reject(err);
    }

    // Token expired — refresh with queue (only 1 refresh at a time)
    if (status === 401 && code === 'TOKEN_EXPIRED' && !err.config._retry) {
      err.config._retry = true;

      if (isRefreshing) {
        // Wait for existing refresh to complete
        return new Promise((resolve, reject) => {
          refreshQueue.push({ resolve, reject });
        }).then(token => {
          err.config.headers.Authorization = `Bearer ${token}`;
          return api.request(err.config);
        }).catch((e) => {
          // Only a server that refused the renewal ends the sign-in; no
          // answer at all (offline, weak signal) must not.
          if (e?.response) clearAndRedirect();
          return Promise.reject(e);
        });
      }

      isRefreshing = true;
      const refresh = localStorage.getItem('refreshToken');
      if (!refresh) { clearAndRedirect(); return Promise.reject(err); }

      try {
        const { data } = await axios.post(`${API_BASE}/auth/refresh`, { refreshToken: refresh });
        const newToken = data.data.accessToken;
        localStorage.setItem('accessToken', newToken);
        if (data.data.refreshToken) localStorage.setItem('refreshToken', data.data.refreshToken);
        api.defaults.headers.common.Authorization = `Bearer ${newToken}`;
        processQueue(null, newToken);
        err.config.headers.Authorization = `Bearer ${newToken}`;
        return api.request(err.config);
      } catch (refreshErr) {
        // 503 = server restarting (Render spin-up) — don't logout, just retry after delay
        if (refreshErr.response?.status === 503) {
          processQueue(null, localStorage.getItem('accessToken'));
          isRefreshing = false;
          return new Promise(resolve => setTimeout(() => resolve(api.request(err.config)), 4000));
        }
        processQueue(refreshErr, null);
        // No answer from the server: the sign-in is not wrong, the network
        // is. It used to sign the person out and wipe this device's saved
        // data whenever the renewal met a weak signal. Keep the session; the
        // next request renews it once the connection is back.
        if (!refreshErr.response) {
          notifyNetworkProblem({ offline: typeof navigator !== 'undefined' && navigator.onLine === false, isNetwork: true });
          return Promise.reject(refreshErr);
        }
        clearAndRedirect();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    /* ── Tell the user when the SERVER failed ────────────────────────
       Pages commonly end a read with `.catch(() => [])`, which turns a
       failed request into an empty list. The screen then shows "no
       students" when the truth is "the server did not answer" — measured
       across 20 pages, 18 of them said nothing at all when every call
       failed. This interceptor runs before those catches, so surfacing it
       here covers every page at once, including ones never touched.

       Pass `{ silent: true }` on a request to opt out (polling, probes). */
    if (!err.config?.silent) {
      notifyNetworkProblem({
        offline: typeof navigator !== 'undefined' && navigator.onLine === false,
        isNetwork: !err.response,
        isServer: status >= 500,
        isRateLimit: status === 429,
      });
    }

    // Any other 401 (invalid token, not just expired) → logout. Not for the
    // sign-in forms themselves: a wrong password is answered 401 too, and
    // reloading the page there wiped what was typed (and the school's link)
    // and hid the message. Nor when nobody is signed in on this device.
    const authForm = /\/auth\/(login|register|forgot-password|reset-password|verify-[a-z-]+|resend-otp|resend-credentials|change-password)(\?|$)/.test(String(err.config?.url || ''));
    if (status === 401 && !err.config?._retry && !authForm && localStorage.getItem('accessToken')) {
      clearAndRedirect();
    }

    return Promise.reject(err);
  }
);

export default api;
