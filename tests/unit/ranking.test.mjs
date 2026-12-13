// "Recommended" on /jobs and "For you" on the home page (src/lib/ranking.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENDING_SOON_LIFT, SAME_POSTER_RUN, SPREAD_WINDOW, endingSoon, forYou, liftEndingSoon, newestFirst, recommended, spread } from '../../src/lib/ranking.js';

const NOW = Date.parse('2026-12-13T10:00:00Z');
const HOUR = 3600000;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
// A live job: n hours old, posted by `poster`, in `category`, listed for 30
// more days unless `ends` (days from now) says otherwise.
function job(id, { hoursOld, poster = 'p', category = 'other', ends = 30, example = false } = {}) {
  return {
    id,
    published_at: iso(NOW - hoursOld * HOUR),
    created_at: iso(NOW - (hoursOld + 1) * HOUR),
    expires_at: iso(NOW + ends * DAY),
    category,
    is_example: example,
    companies: { id: poster, is_example: example }
  };
}
// Newest first by construction: the first job in the list is the newest.
const batch = (specs) => specs.map((s, i) => job(s.id || 'j' + String(i).padStart(2, '0'), { hoursOld: i + 1, ...s }));
const ids = (jobs) => jobs.map((j) => j.id);
// How far each job moved: positive is down.
const moves = (before, after) => before.map((j, i) => after.findIndex((x) => x.id === j.id) - i);
const posterOf = (j) => j.companies.id;
// Never 3 in a row from one poster while a job from another poster is left.
function runsOk(out) {
  for (let i = 2; i < out.length; i++) {
    const p = posterOf(out[i]);
    if (posterOf(out[i - 1]) === p && posterOf(out[i - 2]) === p && out.slice(i).some((j) => posterOf(j) !== p)) return false;
  }
  return true;
}

test('a batch of tutoring jobs with one events job: the events job comes up into the first 5', () => {
  // Expected orders worked out with these functions (src/lib/ranking.js).
  const jobs = batch([
    ...Array.from({ length: 7 }, (_, i) => ({ id: 'tutor' + i, poster: 'school', category: 'tutoring_education' })),
    { id: 'events', poster: 'gallery', category: 'events' },
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'tutor' + (7 + i), poster: 'school', category: 'tutoring_education' }))
  ]);
  assert.equal(ids(jobs).indexOf('events'), 7, 'eighth by date');
  const out = recommended(jobs, NOW);
  assert.ok(ids(out).indexOf('events') < 5, 'in the first 5: ' + ids(out).join(' '));
  assert.equal(ids(out).indexOf('events'), 1, 'right after the first tutoring job');
  // The tutoring jobs keep their order around it.
  assert.deepEqual(ids(out).filter((x) => x !== 'events'), ids(jobs).filter((x) => x !== 'events'));
  // Many tutors posting at once (different posters, same category): the same.
  const many = batch([
    ...Array.from({ length: 6 }, (_, i) => ({ id: 'tutor' + i, poster: 'parent' + i, category: 'tutoring_education' })),
    { id: 'events', poster: 'gallery', category: 'events' }
  ]);
  assert.equal(ids(recommended(many, NOW)).indexOf('events'), 1);
  // Beyond the 8 looked at (thirteenth by date): the poster rule still brings
  // it up after two tutoring jobs.
  const far = batch([
    ...Array.from({ length: 12 }, (_, i) => ({ id: 'tutor' + i, poster: 'school', category: 'tutoring_education' })),
    { id: 'events', poster: 'gallery', category: 'events' }
  ]);
  assert.equal(ids(recommended(far, NOW)).indexOf('events'), 2);
});

test('two posters with several jobs each alternate', () => {
  const jobs = batch([
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'bar' + i, poster: 'bar', category: 'hospitality' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'shop' + i, poster: 'shop', category: 'retail' }))
  ]);
  assert.deepEqual(ids(recommended(jobs, NOW)), ['bar0', 'shop0', 'bar1', 'shop1', 'bar2', 'shop2', 'bar3', 'shop3']);
  // Same category, different posters: the category alone keeps them apart.
  const sameCategory = batch([
    { id: 'a0', poster: 'a', category: 'events' }, { id: 'a1', poster: 'a', category: 'events' },
    { id: 'b0', poster: 'b', category: 'events' }, { id: 'b1', poster: 'b', category: 'events' }
  ]);
  assert.deepEqual(ids(recommended(sameCategory, NOW)), ['a0', 'a1', 'b0', 'b1'], 'category and poster must both differ');
  // ... but never 3 in a row from one poster while another is left.
  const threeOfA = batch([
    { id: 'a0', poster: 'a', category: 'events' }, { id: 'a1', poster: 'a', category: 'events' }, { id: 'a2', poster: 'a', category: 'events' },
    { id: 'b0', poster: 'b', category: 'events' }, { id: 'b1', poster: 'b', category: 'events' }
  ]);
  assert.deepEqual(ids(recommended(threeOfA, NOW)), ['a0', 'a1', 'b0', 'a2', 'b1']);
  // Same poster, different categories: the poster alone keeps them apart.
  const samePoster = batch([
    { id: 'x0', poster: 'x', category: 'retail' }, { id: 'x1', poster: 'x', category: 'events' }, { id: 'y0', poster: 'y', category: 'tech' }
  ]);
  assert.deepEqual(ids(recommended(samePoster, NOW)), ['x0', 'y0', 'x1']);
});

test('one poster posts 6 jobs together: the top 5 hold at least 2 other posters', () => {
  assert.equal(SAME_POSTER_RUN, 2);
  const jobs = batch([
    ...Array.from({ length: 6 }, (_, i) => ({ id: 'agency' + i, poster: 'agency', category: 'tutoring_education' })),
    { id: 'cafe', poster: 'cafe', category: 'hospitality' },
    { id: 'shop', poster: 'shop', category: 'retail' },
    { id: 'gallery', poster: 'gallery', category: 'events' },
    { id: 'office', poster: 'office', category: 'office_admin' }
  ]);
  const out = recommended(jobs, NOW);
  const others = new Set(out.slice(0, 5).map(posterOf).filter((p) => p !== 'agency'));
  assert.ok(others.size >= 2, 'other posters in the top 5: ' + [...others].join(', '));
  assert.deepEqual(ids(out), ['agency0', 'cafe', 'agency1', 'shop', 'agency2', 'gallery', 'agency3', 'office', 'agency4', 'agency5']);
  assert.ok(runsOk(out));
  // The others in the same category as the batch: only the poster rule
  // applies, so 2 of the batch, 1 other, 2 of the batch...
  const sameKind = batch([
    ...Array.from({ length: 6 }, (_, i) => ({ id: 'agency' + i, poster: 'agency', category: 'tutoring_education' })),
    ...['x', 'y', 'z'].map((p) => ({ id: p, poster: p, category: 'tutoring_education' }))
  ]);
  assert.deepEqual(ids(recommended(sameKind, NOW)), ['agency0', 'agency1', 'x', 'agency2', 'agency3', 'y', 'agency4', 'agency5', 'z']);
});

// Every job different from the one before it, so spreading changes nothing
// and only the ending-soon lift shows.
const distinct = (n, ends = {}) => batch(Array.from({ length: n }, (_, i) => ({ id: 'j' + i, poster: 'p' + i, category: 'c' + i, ends: ends[i] ?? 30 })));

test('ending soon: up 3 places, once, never above the top', () => {
  assert.equal(ENDING_SOON_LIFT, 3);
  assert.deepEqual(ids(recommended(distinct(8), NOW)), ['j0', 'j1', 'j2', 'j3', 'j4', 'j5', 'j6', 'j7'], 'nothing ending soon: newest first');
  assert.deepEqual(ids(recommended(distinct(8, { 5: 2 }), NOW)), ['j0', 'j1', 'j5', 'j2', 'j3', 'j4', 'j6', 'j7'], 'sixth, ending in 2 days: third');
  assert.deepEqual(ids(recommended(distinct(8, { 1: 1 }), NOW)), ['j1', 'j0', 'j2', 'j3', 'j4', 'j5', 'j6', 'j7'], 'second: first, no higher');
  assert.deepEqual(ids(recommended(distinct(8, { 0: 1 }), NOW)), ids(distinct(8)), 'first: stays first');
  assert.deepEqual(ids(recommended(distinct(8, { 4: 1, 5: 2 }), NOW)), ['j0', 'j4', 'j5', 'j1', 'j2', 'j3', 'j6', 'j7'], 'two in a row: each up 3, in their order');
  assert.deepEqual(ids(recommended(distinct(8, { 2: 1, 3: 2 }), NOW)), ['j2', 'j3', 'j0', 'j1', 'j4', 'j5', 'j6', 'j7'], 'two wanting the top: the second right under the first');
  // Once: a job lifted isn't lifted again when the list is ranked again.
  const once = recommended(distinct(8, { 6: 1 }), NOW);
  assert.deepEqual(ids(once), ['j0', 'j1', 'j2', 'j6', 'j3', 'j4', 'j5', 'j7']);
  assert.deepEqual(ids(recommended([...once].reverse(), NOW)), ids(once), 'ranking again gives the same list');
  // Exactly 3 days counts; a minute more doesn't; ended jobs don't.
  assert.equal(endingSoon({ expires_at: iso(NOW + 3 * DAY) }, NOW), true);
  assert.equal(endingSoon({ expires_at: iso(NOW + 3 * DAY + 60000) }, NOW), false);
  assert.equal(endingSoon({ expires_at: iso(NOW - 1) }, NOW), false);
  assert.equal(endingSoon({ expires_at: null }, NOW), false);
  assert.deepEqual(ids(liftEndingSoon(distinct(5, { 4: 4 }), NOW)), ['j0', 'j1', 'j2', 'j3', 'j4'], '4 days left: not lifted');
});

test('spreading moves no job more than 8 places, up or down', () => {
  assert.equal(SPREAD_WINDOW, 8);
  // A job that differs from none of the jobs picked around it: every job
  // after it differs from the one before, so without a limit it would wait
  // for ever. It waits 8 places, then comes.
  const stuck = [
    job('first', { hoursOld: 1, poster: 'p', category: 'a' }),
    job('stuck', { hoursOld: 2, poster: 'x', category: 'a' }),
    ...Array.from({ length: 16 }, (_, i) =>
      job('b' + String(i).padStart(2, '0'), { hoursOld: 3 + i, poster: i % 2 ? 'q' + i : 'x', category: i % 2 ? 'a' : 'c' + i }))
  ];
  const out = spread(stuck);
  assert.equal(ids(out).indexOf('stuck'), 9, 'second by date, tenth at most: ' + ids(out).join(' '));
  for (const m of moves(stuck, out)) assert.ok(m <= 8 && m >= -7, 'moved ' + m);
  // Many lists where the poster rule never applies (every job its own
  // poster): every job within 8 places of where newest-first puts it.
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const list = Array.from({ length: 2 + rnd(40) }, (_, i) =>
      job('r' + String(i).padStart(2, '0'), { hoursOld: i + 1, poster: 'p' + i, category: 'c' + rnd(3), ends: rnd(10) ? 30 : 1 }));
    const before = liftEndingSoon(newestFirst(list), NOW);
    for (const m of moves(before, spread(before))) assert.ok(m <= 8 && m >= -7, `round ${round}: moved ${m}`);
    for (const m of moves(newestFirst(list), before)) assert.ok(m >= -ENDING_SOON_LIFT, `round ${round}: lifted ${-m}`);
  }
});

test('never more than 2 from one poster in a row while another poster has a job left', () => {
  // The poster rule wins over the 8-place limit: after 12 jobs posted
  // together, the one job from someone else comes third (10 places up).
  const big = batch([
    ...Array.from({ length: 12 }, (_, i) => ({ id: 'big' + String(i).padStart(2, '0'), poster: 'big', category: 'events' })),
    { id: 'other', poster: 'small', category: 'retail' }
  ]);
  const out = recommended(big, NOW);
  assert.equal(ids(out).indexOf('other'), 2);
  // Once no other poster is left, the rest come in their order.
  assert.deepEqual(ids(out).slice(3), ids(big).slice(2, 12));
  // Many lists with few posters: the rule always holds, and every job is kept.
  let seed = 3;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const list = Array.from({ length: 1 + rnd(40) }, (_, i) =>
      job('r' + String(i).padStart(2, '0'), { hoursOld: i + 1, poster: 'p' + rnd(1 + (round % 4)), category: 'c' + rnd(3), ends: rnd(10) ? 30 : 1 }));
    const ranked = recommended(list, NOW);
    assert.ok(runsOk(ranked), `round ${round}: ` + ranked.map(posterOf).join(' '));
    assert.deepEqual([...ids(ranked)].sort(), [...ids(list)].sort(), `round ${round}: same jobs`);
    assert.ok(runsOk(forYou(list)), `round ${round}: For you`);
  }
});

test('the same jobs always come out in the same order', () => {
  const jobs = batch([
    { poster: 'a', category: 'events' }, { poster: 'a', category: 'events' }, { poster: 'b', category: 'retail', ends: 2 },
    { poster: 'c', category: 'events' }, { poster: 'a', category: 'tech' }, { poster: 'b', category: 'retail' }
  ]);
  // Two jobs published at the same moment: by id.
  jobs.push({ ...job('tie-b', { hoursOld: 3, poster: 'd', category: 'tech' }) }, { ...job('tie-a', { hoursOld: 3, poster: 'e', category: 'tech' }) });
  const given = ids(jobs);
  const first = ids(recommended(jobs, NOW));
  for (const order of [[...jobs].reverse(), [...jobs.slice(3), ...jobs.slice(0, 3)], [jobs[5], jobs[0], ...jobs.slice(1, 5), ...jobs.slice(6)]]) {
    assert.deepEqual(ids(recommended(order, NOW)), first, 'whatever order they arrive in');
  }
  assert.deepEqual(ids(recommended(jobs, NOW)), first, 'again');
  assert.ok(ids(newestFirst(jobs)).indexOf('tie-a') < ids(newestFirst(jobs)).indexOf('tie-b'), 'ties by id');
  assert.deepEqual(ids(jobs), given, 'the list given is left as it was');
});

test('empty and one-job lists', () => {
  assert.deepEqual(recommended([], NOW), []);
  assert.deepEqual(forYou([]), []);
  const one = [job('only', { hoursOld: 5, ends: 1 })];
  assert.deepEqual(ids(recommended(one, NOW)), ['only']);
  assert.deepEqual(ids(forYou(one)), ['only']);
});

test('newest first, as the database orders "Newest"', () => {
  const a = job('a', { hoursOld: 1 });
  const b = { ...job('b', { hoursOld: 2 }), published_at: null, created_at: iso(NOW) };
  const c = job('c', { hoursOld: 3 });
  const d = { ...job('d', { hoursOld: 2 }), published_at: null, created_at: iso(NOW - 5 * HOUR) };
  assert.deepEqual(ids(newestFirst([d, c, b, a])), ['a', 'c', 'b', 'd'], 'published ones first, then the others by when they were written');
});

test('real listings before example ones, each ranked on its own', () => {
  const jobs = batch([
    { id: 'ex0', example: true, poster: 'ex', category: 'hospitality' },
    { id: 'real0', poster: 'a', category: 'tutoring_education' },
    { id: 'ex1', example: true, poster: 'ex', category: 'hospitality' },
    { id: 'real1', poster: 'a', category: 'tutoring_education' },
    { id: 'real2', poster: 'b', category: 'events', ends: 1 }
  ]);
  const out = ids(recommended(jobs, NOW));
  assert.deepEqual(out, ['real2', 'real0', 'real1', 'ex0', 'ex1']);
  assert.deepEqual(ids(forYou(jobs)), ['real0', 'real2', 'real1', 'ex0', 'ex1']);
});

test('"For you": spread out, no ending-soon lift, from every match', () => {
  // No lift for ending soon.
  assert.deepEqual(ids(forYou(distinct(6, { 5: 1 }))), ids(distinct(6)));
  // The poster rule looks at every job left: a match far down still makes
  // the third place, so the home page gives it every match.
  const list = batch([
    ...Array.from({ length: 10 }, (_, i) => ({ id: 'big' + i, poster: 'big', category: 'events' })),
    { id: 'other', poster: 'small', category: 'events' }
  ]);
  assert.deepEqual(ids(forYou(list)).slice(0, 3), ['big0', 'big1', 'other']);
});
