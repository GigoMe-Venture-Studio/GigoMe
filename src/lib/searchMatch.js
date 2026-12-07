// What the "Saved jobs" badge counts (src/lib/newMatches.js): live jobs that
// match any of a student's saved searches and were published after that
// search's last_seen_at, each job once. The database is asked once, with a
// PostgREST logic tree:
//
//   or=(and(<search 1's filters>,published_at.gt."<seen 1>"),and(<search 2's>...))
//
// Each condition is the one filtered() in src/lib/jobs.js sends for the same
// filter, written as a logic tree needs it. tests/unit/search-match.test.mjs
// fails if filtered() reads a filter that has no condition here.
// No imports (unit-tested).

export const BADGE_MAX = 9;

// The badge's text: nothing at 0, "9+" above 9.
export function badgeText(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 1) return '';
  return n > BADGE_MAX ? `${BADGE_MAX}+` : String(Math.floor(n));
}

// Keywords reach here cleaned (cleanKeyword() in jobs.js keeps letters,
// numbers, spaces, hyphens and apostrophes); anything else would break the
// tree, so such a search isn't counted.
const KEYWORD = /^[\p{L}\p{N}\s'-]+$/u;
const LIST_VALUE = /^[a-z_]+$/;
// A timestamp as the database gives it (2026-12-01T10:00:00.123456+00:00).
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

// The conditions for one search's filters (readFilters() output), or null
// when one of them can't be written safely.
export function searchConditions(f) {
  const c = [];
  if (f.q) {
    if (!KEYWORD.test(f.q)) return null;
    c.push(`or(title.ilike."*${f.q}*",description.ilike."*${f.q}*")`);
  }
  if (f.area) c.push(`area_id.eq.${Number(f.area)}`);
  if (f.category) c.push(`category.eq.${f.category}`);
  if (f.type) c.push(`job_type.eq.${f.type}`);
  if (f.remote === 'yes') c.push('remote.eq.true');
  if (f.remote === 'no') c.push('remote.eq.false');
  if (f.italian === 'none') c.push('italian_level.eq.none');
  if (f.italian === 'basic') c.push('italian_level.in.(none,basic)');
  if (f.hours) c.push(`hours_per_week.lte.${Number(f.hours)}`);
  // When: any chosen time, and flexible jobs always fit.
  if (f.when && f.when.length) c.push(`schedule.ov.{${[...new Set([...f.when, 'flexible'])].join(',')}}`);
  if (f.lang && f.lang.length) c.push(`languages.ov.{${f.lang.join(',')}}`);
  // How often: jobs without a value don't match.
  if (f.freq) c.push(`frequency.eq.${f.freq}`);
  if (f.minpay) {
    c.push(f.nohourly ? `or(pay_hourly.gte.${Number(f.minpay)},pay_hourly.is.null)` : `pay_hourly.gte.${Number(f.minpay)}`);
  }
  const values = [f.category, f.type, f.freq, ...(f.when || []), ...(f.lang || [])].filter(Boolean);
  if (!values.every((v) => LIST_VALUE.test(v))) return null;
  if ([f.area, f.hours, f.minpay].some((v) => v && !/^\d+$/.test(v))) return null;
  return c;
}

// The value for postgrest-js .or(): one and(...) per search ({ filters,
// since }), with its own "published after". Searches that can't be written
// are left out; '' when none is left.
export function newMatchesFilter(searches) {
  return searches
    .map(({ filters, since }) => {
      const c = searchConditions(filters);
      if (!c || !TIMESTAMP.test(String(since || ''))) return null;
      return `and(${[...c, `published_at.gt."${since}"`].join(',')})`;
    })
    .filter(Boolean)
    .join(',');
}
