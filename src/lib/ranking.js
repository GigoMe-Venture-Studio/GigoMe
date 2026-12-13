// The order of "Recommended", the default sort on /jobs, and of "For you" on
// the home page. Pure functions, no imports; unit-tested
// (tests/unit/ranking.test.mjs).
//
// Recommended, in plain words (README.md, HANDOVER.md):
//   a) Start from newest first, the same order as "Newest".
//   b) A job that stops being listed within the next 3 days moves up 3
//      places, once (never above the top).
//   c) Then the list is spread out: each next job is the first of the
//      following 4 whose category and poster both differ from the job just
//      before it; if none of the 4 differs in both, the next job comes
//      anyway. No job moves more than 4 places because of this.
//   d) The same jobs always come out in the same order: nothing random,
//      ties broken by the job's id.
// Real listings always come before example ones: each group is ranked on its
// own. "For you" uses only a) and c); "Newest jobs" on the home page, "Newest"
// and "Highest pay" on /jobs use none of it.

export const ENDING_SOON_MS = 3 * 86400000; // b) within the next 3 days
export const ENDING_SOON_LIFT = 3; // b) places up
export const SPREAD_WINDOW = 4; // c) jobs looked at, and the most a job moves

const time = (iso) => {
  const v = Date.parse(iso || '');
  return Number.isFinite(v) ? v : null;
};
// Later first; without a value after every job with one.
const later = (a, b) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : b - a);
const byId = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);

// a) When each job went live (published_at), newest first; a job without one
// after them, by when it was written (created_at); then by id. The same order
// the database gives "Newest" (fetchJobs() in jobs.js), made complete.
export function newestFirst(jobs) {
  return [...jobs].sort((a, b) => later(time(a.published_at), time(b.published_at)) || later(time(a.created_at), time(b.created_at)) || byId(a, b));
}

// b) Stops being listed within the next 3 days (and hasn't yet).
export function endingSoon(job, now) {
  const end = time(job.expires_at);
  return end != null && end > now && end - now <= ENDING_SOON_MS;
}

// b) Each ending-soon job takes the place 3 above its own (the top at most).
// When two would take the same place, the later one goes right under the
// other, so ending-soon jobs keep their order and none moves down. The other
// jobs fill the remaining places in their order.
export function liftEndingSoon(jobs, now) {
  const places = new Array(jobs.length).fill(null);
  const others = [];
  let last = -1;
  jobs.forEach((job, i) => {
    if (endingSoon(job, now)) {
      last = Math.max(i - ENDING_SOON_LIFT, 0, last + 1);
      places[last] = job;
    } else others.push(job);
  });
  let next = 0;
  return places.map((job) => job || others[next++]);
}

// Who posted it: the company (a business or a private person).
const poster = (job) => (job.company_id != null ? job.company_id : job.companies ? job.companies.id : undefined);
const category = (job) => (job.category == null ? null : job.category);
const differs = (a, b) => category(a) !== category(b) && poster(a) !== poster(b);

// c) Each next job: the first of the next 4 whose category and poster both
// differ from the job before it; else the next one. A job already 4 places
// below where it was goes next whatever it is, so nothing moves more than 4
// places (up: at most 3).
export function spread(jobs) {
  const rest = jobs.map((job, at) => ({ job, at }));
  const out = [];
  while (rest.length) {
    const prev = out.length ? out[out.length - 1] : null;
    let pick = 0;
    if (prev && out.length - rest[0].at < SPREAD_WINDOW) {
      const k = rest.slice(0, SPREAD_WINDOW).findIndex((r) => differs(r.job, prev));
      if (k > 0) pick = k;
    }
    out.push(rest.splice(pick, 1)[0].job);
  }
  return out;
}

// An example listing: the job's or its company's is_example (as isExample()
// in jobs.js).
const isExample = (job) => Boolean(job.is_example || (job.companies && job.companies.is_example));
const realFirst = (jobs, rank) => [...rank(jobs.filter((j) => !isExample(j))), ...rank(jobs.filter(isExample))];

// /jobs, "Recommended": a), b), c) and d), on every live job matching the
// filters (fetchJobs() loads them all, up to 200, before this runs).
export function recommended(jobs, now = Date.now()) {
  return realFirst(jobs, (list) => spread(liftEndingSoon(newestFirst(list), now)));
}

// Home, "For you": newest first, spread out (a, c and d). The first n jobs
// depend only on the first n + SPREAD_WINDOW - 1, so the home page asks for
// that many (forYouPool()).
export function forYou(jobs) {
  return realFirst(jobs, (list) => spread(newestFirst(list)));
}
export const forYouPool = (shown) => shown + SPREAD_WINDOW - 1;
