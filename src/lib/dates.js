// Dates the site shows: short day labels, and a job's deadline, the last day
// it is listed. A deadline is always a day in Milan (Europe/Rome), whatever
// the time zone of the device showing it, so a job that ends at 23:30 in
// Milan reads as that day everywhere. Only imports i18n.js; unit-tested
// (tests/unit/dates.test.mjs).
import { locale, t } from './i18n.js';

export const SITE_TIME_ZONE = 'Europe/Rome';

// "Sat 13 Dec" / "sab 13 dic": a short date for tags, in the current language.
// isoDate is a plain date (YYYY-MM-DD), read as that day.
export function shortDateLabel(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  if (!y || !m || !d) return '';
  const date = new Date(y, m - 1, d);
  // Each part on its own: toLocaleDateString would add a comma or a dot.
  const weekday = date.toLocaleDateString(locale(), { weekday: 'short' }).replace(/\.$/, '');
  const month = date.toLocaleDateString(locale(), { month: 'short' }).replace(/\.$/, '');
  return `${weekday} ${d} ${month}`; // i18n-ignore: a date built from its localised parts
}

// The day in Milan at a moment (milliseconds), as YYYY-MM-DD.
let dayParts = null;
export function romeDay(ms) {
  if (!dayParts) dayParts = new Intl.DateTimeFormat('en-GB', { timeZone: SITE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = {};
  for (const { type, value } of dayParts.formatToParts(new Date(ms))) p[type] = value;
  return `${p.year}-${p.month}-${p.day}`;
}

// Whole days from one YYYY-MM-DD to another (calendar days, so a change of
// clocks in spring or autumn doesn't count).
function daysFrom(from, to) {
  const utc = (day) => {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86400000);
}

// The last day (in Milan) a job is listed, as YYYY-MM-DD, from its
// expires_at; '' without one. A job is listed while expires_at is later than
// now, so its last moment is just before expires_at: one that ends exactly
// at midnight was last listed the day before.
export function lastListedDay(expiresAt) {
  const end = Date.parse(expiresAt || '');
  return Number.isFinite(end) ? romeDay(end - 1) : '';
}

// A job's deadline: { day: 'YYYY-MM-DD', daysLeft } with daysLeft 0 on its
// last day, or null when it has no expiry or has already ended.
export function deadline(job, now = Date.now()) {
  const end = Date.parse((job && job.expires_at) || '');
  if (!Number.isFinite(end) || end <= now) return null;
  const day = romeDay(end - 1);
  return { day, daysLeft: daysFrom(romeDay(now), day) };
}

// "Apply by Sat 20 Dec", "Apply by tomorrow" or "Last day to apply"; '' for
// a job without an expiry or past it. soon: today or tomorrow (shown as a tag).
export function deadlineInfo(job, now = Date.now()) {
  const d = deadline(job, now);
  if (!d) return null;
  if (d.daysLeft <= 0) return { text: t('deadline.today'), soon: true };
  if (d.daysLeft === 1) return { text: t('deadline.tomorrow'), soon: true };
  return { text: t('deadline.applyBy', { date: shortDateLabel(d.day) }), soon: false };
}
export const deadlineLabel = (job, now = Date.now()) => {
  const d = deadlineInfo(job, now);
  return d ? d.text : '';
};
