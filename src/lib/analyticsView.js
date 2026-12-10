// What /admin/analytics does with admin_analytics()'s numbers before it
// shows them. No imports (unit-tested in tests/unit/analytics.test.mjs).

// The periods the page offers, in days (admin_analytics() takes 1 to 180).
export const PERIODS = [7, 30, 90];
export const DEFAULT_PERIOD = 30;

// "/jobs/<uuid>" (with or without a trailing slash) gives the job's id.
const JOB_PATH = /^\/jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/;
export function jobIdFromPath(path) {
  const m = JOB_PATH.exec(String(path || ''));
  return m ? m[1] : null;
}

// Apply clicks per 100 job page views, one decimal; null without views.
export function applyRate(clicks, views) {
  const c = Number(clicks) || 0;
  const v = Number(views) || 0;
  if (v <= 0) return null;
  return Math.round((c / v) * 1000) / 10;
}

// Each value's share of the largest, 0 to 100, for the bars.
export function shares(values) {
  const nums = values.map((v) => Math.max(0, Number(v) || 0));
  const top = Math.max(0, ...nums);
  return nums.map((v) => (top > 0 ? Math.round((v / top) * 1000) / 10 : 0));
}

// Referring sites, grouped the way the team talks about them. The key is the
// translation's last part (admin.analytics.source.<key>) for the ones with a
// name; anything else is shown as its host. '' = no referring site: typed in,
// a bookmark, or an app that doesn't pass one on.
const SOURCES = [
  ['instagram', /(^|\.)instagram\.com$/],
  ['linkedin', /(^|\.)(linkedin\.com|lnkd\.in)$/],
  ['facebook', /(^|\.)(facebook\.com|fb\.com|fb\.me)$/],
  ['whatsapp', /(^|\.)(whatsapp\.com|wa\.me)$/],
  ['google', /(^|\.)google\.[a-z.]+$/],
  ['bing', /(^|\.)bing\.com$/],
  ['x', /(^|\.)(t\.co|x\.com|twitter\.com)$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['telegram', /(^|\.)(t\.me|telegram\.org)$/]
];
export function sourceKey(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!h) return 'direct';
  for (const [key, re] of SOURCES) if (re.test(h)) return key;
  return null;
}

// Referrers grouped by sourceKey() (hosts without a name stay apart), most
// visits first: [{ key, host, visits }].
export function groupSources(rows) {
  const out = new Map();
  for (const r of rows || []) {
    const key = sourceKey(r.value);
    const id = key || 'host:' + String(r.value || '').toLowerCase();
    const prev = out.get(id) || { key, host: key ? null : String(r.value || '').toLowerCase(), visits: 0 };
    prev.visits += Number(r.visits) || 0;
    out.set(id, prev);
  }
  return [...out.values()].sort((a, b) => b.visits - a.visits || String(a.key || a.host).localeCompare(String(b.key || b.host)));
}

// The day labels under a chart: the first and the last day only.
export function edgeDays(daily) {
  const list = daily || [];
  return list.length ? [list[0].day, list[list.length - 1].day] : [];
}

// Sum of one field over the days.
export function total(daily, field) {
  return (daily || []).reduce((s, d) => s + (Number(d[field]) || 0), 0);
}

// Bytes as "1.2 GB" style: [number, unit key] (admin.analytics.unit.<key>).
export function sizeParts(bytes) {
  const b = Number(bytes) || 0;
  const units = [['gb', 1e9], ['mb', 1e6], ['kb', 1e3]];
  for (const [key, size] of units) if (b >= size) return [Math.round((b / size) * 10) / 10, key];
  return [b, 'b'];
}
