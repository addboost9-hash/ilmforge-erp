/**
 * May a school sign in, and until when?
 *
 * One rule for the sign-in check (middleware/auth.middleware.js), the
 * school's own licence status (routes/license.routes.js) and Platform
 * Control (routes/platform.routes.js), so the panel never shows "active"
 * for a school that is locked out.
 *
 * Dates are Pakistan days: a subscription "until 16 March 2027" works to the
 * end of that day in Pakistan (UTC+5, no daylight saving).
 */
const DAY = 86_400_000;
const PK = 5 * 3_600_000;

const PLAN_LIMITS = { free: 100, starter: 300, standard: 800, premium: 999999 };
const PLANS = Object.keys(PLAN_LIMITS);

/** A free trial with an end date that has passed. */
const trialEnded = (s, now = new Date()) =>
  !!(s && s.trialEndsAt && new Date(s.trialEndsAt) < now && s.plan === 'free');

/** A subscription (licence) with an end date that has passed. */
const licenceEnded = (s, now = new Date()) =>
  !!(s && s.licenseKey && s.licenseExpiry && new Date(s.licenseExpiry) < now);

/** active | suspended | inactive | trial_ended | expired, in the order the sign-in check applies them. */
function accessOf(s, now = new Date()) {
  if (s.status === 'suspended') return 'suspended';
  if (s.status === 'inactive') return 'inactive';
  if (trialEnded(s, now)) return 'trial_ended';
  if (licenceEnded(s, now)) return 'expired';
  return 'active';
}

/** "2027-03-16": the Pakistan date of a moment. */
const pkDay = (d) => new Date(new Date(d).getTime() + PK).toISOString().slice(0, 10);

/**
 * Pakistan calendar days from today to the subscription's last day: 0 = it
 * ends today, 1 = tomorrow, -5 = it ended five days ago. null when it has no
 * end date.
 */
function daysLeft(s, now = new Date()) {
  if (!s || !s.licenseKey || !s.licenseExpiry) return null;
  return Math.round((Date.parse(pkDay(s.licenseExpiry)) - Date.parse(pkDay(now))) / DAY);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "16 March 2027": the Pakistan date of a moment, for messages. */
const pkLongDate = (d) => {
  const [y, m, day] = pkDay(d).split('-').map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
};

/** The last moment of a Pakistan day (month and day may overflow, as in Date.UTC). */
const endOfPkDay = (y, m, d) => new Date(Date.UTC(y, m, d, 23, 59, 59, 999) - PK);

/**
 * The new end of a subscription: `months` or `days` after `from`, or the
 * date `until` ("YYYY-MM-DD"); always the end of that day in Pakistan.
 * Month ends are kept: 31 January + 1 month is 28 (or 29) February.
 * Returns null for anything it cannot read.
 */
function renewalEnd({ from = new Date(), months, days, until } = {}) {
  if (until != null && until !== '') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(until));
    if (!m) return null;
    const end = endOfPkDay(+m[1], +m[2] - 1, +m[3]);
    return pkDay(end) === String(until) ? end : null; // 2027-02-30 is not a day
  }
  const p = new Date(new Date(from).getTime() + PK); // its UTC fields read as Pakistan time
  if (Number.isNaN(p.getTime())) return null;
  const y = p.getUTCFullYear(), mo = p.getUTCMonth(), d = p.getUTCDate();
  if (months != null) {
    const n = Number(months);
    if (!Number.isInteger(n) || n < 1 || n > 120) return null;
    const last = new Date(Date.UTC(y, mo + n + 1, 0)).getUTCDate();
    return endOfPkDay(y, mo + n, Math.min(d, last));
  }
  if (days != null) {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 3660) return null;
    return endOfPkDay(y, mo, d + n);
  }
  return null;
}

module.exports = { PLAN_LIMITS, PLANS, trialEnded, licenceEnded, accessOf, daysLeft, pkDay, pkLongDate, renewalEnd };
