// "Recommended" on /jobs and "For you" on the home page (src/lib/ranking.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENDING_SOON_LIFT, SPREAD_WINDOW, endingSoon, forYou, forYouPool, liftEndingSoon, newestFirst, recommended, spread } from '../../src/lib/ranking.js';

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

test('a batch of tutoring jobs with one events job: the events job comes up into the first 5', () => {
  const jobs = batch([
    ...Array.from({ length: 7 }, (_, i) => ({ id: 'tutor' + i, poster: 'school', category: 'tutoring_education' })),
    { id: 'events', poster: 'gallery', category: 'events' },
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'tutor' + (7 + i), poster: 'school', category: 'tutoring_education' }))
  ]);
  assert.equal(ids(jobs).indexOf('events'), 7, 'eighth by date');
  const out = recommended(jobs, NOW);
  assert.ok(ids(out).indexOf('events') < 5, 'in the first 5: ' + ids(out).join(' '));
  assert.equal(ids(out).indexOf('events'), 4, 'as high as 4 places allow');
  // The tutoring jobs keep their order around it.
  assert.deepEqual(ids(out).filter((x) => x !== 'events'), ids(jobs).filter((x) => x !== 'events'));
  // Many tutors posting at once (different posters, same category): the same.
  const many = batch([
    ...Array.from({ length: 6 }, (_, i) => ({ id: 'tutor' + i, poster: 'parent' + i, category: 'tutoring_education' })),
    { id: 'events', poster: 'gallery', category: 'events' }
  ]);
  assert.equal(ids(recommended(many, NOW)).indexOf('events'), 3);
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
  // Same poster, different categories: the poster alone keeps them apart.
  const samePoster = batch([
    { id: 'x0', poster: 'x', category: 'retail' }, { id: 'x1', poster: 'x', category: 'events' }, { id: 'y0', poster: 'y', category: 'tech' }
  ]);
  assert.deepEqual(ids(recommended(samePoster, NOW)), ['x0', 'y0', 'x1']);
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

test('no job moves more than 4 places, up or down', () => {
  assert.equal(SPREAD_WINDOW, 4);
  // A job that differs from none of the jobs picked around it: every job
  // after it differs from the one before, so without a limit it would wait
  // for ever. It waits 4 places, then comes.
  const stuck = [
    job('first', { hoursOld: 1, poster: 'p', category: 'a' }),
    job('stuck', { hoursOld: 2, poster: 'x', category: 'a' }),
    ...Array.from({ length: 10 }, (_, i) =>
      job('b' + i, { hoursOld: 3 + i, poster: i % 2 ? 'q' + i : 'x', category: i % 2 ? 'a' : 'c' + i }))
  ];
  const out = spread(stuck);
  assert.equal(ids(out).indexOf('stuck'), 5, 'second by date, sixth at most: ' + ids(out).join(' '));
  for (const m of moves(stuck, out)) assert.ok(m <= 4 && m >= -3, 'moved ' + m);
  // Many lists: every job within 4 places of where newest-first puts it.
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const list = Array.from({ length: 2 + rnd(40) }, (_, i) =>
      job('r' + String(i).padStart(2, '0'), { hoursOld: i + 1, poster: 'p' + rnd(4), category: 'c' + rnd(3), ends: rnd(10) ? 30 : 1 }));
    const before = liftEndingSoon(newestFirst(list), NOW);
    for (const m of moves(before, spread(before))) assert.ok(m <= 4 && m >= -3, `round ${round}: moved ${m}`);
    for (const m of moves(newestFirst(list), before)) assert.ok(m >= -ENDING_SOON_LIFT, `round ${round}: lifted ${-m}`);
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

test('"For you": spread only, and its first jobs need only a few more', () => {
  // No lift for ending soon.
  assert.deepEqual(ids(forYou(distinct(6, { 5: 1 }))), ids(distinct(6)));
  assert.equal(forYouPool(3), 6);
  let seed = 11;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const list = Array.from({ length: 1 + rnd(30) }, (_, i) => job('f' + String(i).padStart(2, '0'), { hoursOld: i + 1, poster: 'p' + rnd(3), category: 'c' + rnd(3) }));
    for (const shown of [1, 3, 5]) {
      assert.deepEqual(ids(forYou(list.slice(0, forYouPool(shown))).slice(0, shown)), ids(forYou(list).slice(0, shown)), `round ${round}, ${shown} shown`);
    }
  }
});
