// The order of "Recommended", the default sort on /jobs, and of "For you" on
// the home page. Pure functions, no imports; unit-tested
// (tests/unit/ranking.test.mjs).
//
// Recommended, in plain words (README.md, HANDOVER.md):
//   a) Start from newest first, the same order as "Newest".
//   b) A job that stops being listed within the next 3 days moves up 3
//      places, once (never above the top).
//   c) Then the list is spread out: each next job is the first of the
//      following 8 whose category and poster both differ from the job just
//      before it; if none of the 8 differs in both, the next job comes
//      anyway. A job already pushed 8 places down comes next whatever it is,
//      so this alone moves no job more than 8 places, up or down.
//   d) The same jobs always come out in the same order: nothing random,
//      ties broken by the job's id.
//   e) On top of c): never more than 2 jobs from the same poster in a row
//      while a job from another poster is still left. When it applies, the
//      next job is the nearest one from another poster (one in the next 8
//      that also differs in category, if there is one). This rule wins over
//      the 8-place limit: after a big batch from one poster (more than 8
//      jobs at once), jobs from others come up from further down and the
//      batch's last jobs go further down.
// Real listings always come before example ones: each group is ranked on its
// own. "For you" uses a), c), d) and e), not b); "Newest jobs" on the home
// page, "Newest" and "Highest pay" on /jobs use none of it.

export const ENDING_SOON_MS = 3 * 86400000; // b) within the next 3 days
export const ENDING_SOON_LIFT = 3; // b) places up
export const SPREAD_WINDOW = 8; // c) jobs looked at, and the most a job is pushed down
export const SAME_POSTER_RUN = 2; // e) at most this many from one poster in a row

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

// c) and e). Each next job: the first of the next 8 whose category and
// poster both differ from the job before it, else the next one; a job
// already 8 places below where it was goes next whatever it is. e) After 2
// in a row from one poster, the next comes from another poster while one is
// left: the nearest, unless one in the next 8 also differs in category.
const NONE = Symbol('no run');
export function spread(jobs) {
  const rest = jobs.map((job, at) => ({ job, at }));
  const out = [];
  while (rest.length) {
    const prev = out.length ? out[out.length - 1] : null;
    const last = out.slice(-SAME_POSTER_RUN);
    const run = last.length === SAME_POSTER_RUN && last.every((j) => poster(j) === poster(prev)) ? poster(prev) : NONE;
    const fits = (r) => run === NONE || poster(r.job) !== run;
    const ok = rest.some(fits) ? fits : () => true;
    let pick = -1;
    // Pushed down 8 places already (the jobs that waited longest come first in rest).
    for (let i = 0; i < rest.length && out.length - rest[i].at >= SPREAD_WINDOW; i++) {
      if (ok(rest[i])) {
        pick = i;
        break;
      }
    }
    // Differing in poster from the job before also keeps e).
    if (pick < 0 && prev) pick = rest.slice(0, SPREAD_WINDOW).findIndex((r) => differs(r.job, prev));
    if (pick < 0) pick = rest.findIndex(ok);
    out.push(rest.splice(pick, 1)[0].job);
  }
  return out;
}

// An example listing: the job's or its company's is_example (as isExample()
// in jobs.js).
const isExample = (job) => Boolean(job.is_example || (job.companies && job.companies.is_example));
const realFirst = (jobs, rank) => [...rank(jobs.filter((j) => !isExample(j))), ...rank(jobs.filter(isExample))];

// /jobs, "Recommended": a) to e), on every live job matching the filters
// (fetchJobs() loads them all, up to 200, before this runs).
export function recommended(jobs, now = Date.now()) {
  return realFirst(jobs, (list) => spread(liftEndingSoon(newestFirst(list), now)));
}

// Home, "For you": newest first, spread out (a, c, d and e; no b). Rule e)
// looks at every job left, so the home page gives it every match, as /jobs
// does, and shows the first 3.
export function forYou(jobs) {
  return realFirst(jobs, (list) => spread(newestFirst(list)));
}
