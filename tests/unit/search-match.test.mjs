// node --test tests/unit
// The "Saved jobs" badge (src/lib/searchMatch.js): its text, and the one
// question that counts new jobs for all of a student's saved searches.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BADGE_MAX, badgeText, newMatchesFilter, searchConditions } from '../../src/lib/searchMatch.js';

const none = { q: '', area: '', category: '', type: '', remote: '', italian: '', hours: '', when: [], lang: [], freq: '', minpay: '', nohourly: '' };
const SEEN = '2026-12-01T10:00:00.123456+00:00';

test('the badge: nothing at 0, the number up to 9, then "9+"', () => {
  assert.equal(BADGE_MAX, 9);
  for (const n of [0, -1, NaN, null, undefined, '']) assert.equal(badgeText(n), '', String(n));
  assert.equal(badgeText(1), '1');
  assert.equal(badgeText(9), '9');
  assert.equal(badgeText(10), '9+');
  assert.equal(badgeText(250), '9+');
});

test('each filter as /jobs sends it, written for a logic tree', () => {
  const c = (f) => searchConditions({ ...none, ...f });
  assert.deepEqual(c({}), []);
  assert.deepEqual(c({ q: "barista d'arte" }), [`or(title.ilike."*barista d'arte*",description.ilike."*barista d'arte*")`]);
  assert.deepEqual(c({ area: '3' }), ['area_id.eq.3']);
  assert.deepEqual(c({ category: 'hospitality' }), ['category.eq.hospitality']);
  assert.deepEqual(c({ type: 'part_time' }), ['job_type.eq.part_time']);
  assert.deepEqual(c({ remote: 'yes' }), ['remote.eq.true']);
  assert.deepEqual(c({ remote: 'no' }), ['remote.eq.false']);
  assert.deepEqual(c({ italian: 'none' }), ['italian_level.eq.none']);
  assert.deepEqual(c({ italian: 'basic' }), ['italian_level.in.(none,basic)']);
  assert.deepEqual(c({ hours: '20' }), ['hours_per_week.lte.20']);
  assert.deepEqual(c({ when: ['weekends'] }), ['schedule.ov.{weekends,flexible}'], 'flexible jobs always fit');
  assert.deepEqual(c({ when: ['flexible'] }), ['schedule.ov.{flexible}']);
  assert.deepEqual(c({ lang: ['en', 'es'] }), ['languages.ov.{en,es}']);
  assert.deepEqual(c({ freq: 'one_off' }), ['frequency.eq.one_off'], 'jobs without a value never match');
  assert.deepEqual(c({ freq: 'recurring' }), ['frequency.eq.recurring']);
  assert.deepEqual(c({ minpay: '12' }), ['pay_hourly.gte.12']);
  assert.deepEqual(c({ minpay: '12', nohourly: 'yes' }), ['or(pay_hourly.gte.12,pay_hourly.is.null)']);
});

test('anything that could break the question leaves that search out', () => {
  const c = (f) => searchConditions({ ...none, ...f });
  assert.equal(c({ q: 'a"b' }), null);
  assert.equal(c({ q: 'a,b)' }), null);
  assert.equal(c({ category: 'x.eq.y' }), null);
  assert.equal(c({ when: ['weekends}'] }), null);
  assert.equal(c({ freq: 'one_off,x' }), null);
  assert.equal(c({ area: '3,4' }), null);
});

test('one and() per search, each with its own "published after"; one question for all', () => {
  const f = newMatchesFilter([
    { filters: { ...none, q: 'barista' }, since: SEEN },
    { filters: { ...none, area: '3', when: ['weekends'] }, since: '2026-11-20T08:00:00Z' }
  ]);
  assert.equal(f, `and(or(title.ilike."*barista*",description.ilike."*barista*"),published_at.gt."${SEEN}"),`
    + 'and(area_id.eq.3,schedule.ov.{weekends,flexible},published_at.gt."2026-11-20T08:00:00Z")');
  assert.equal(newMatchesFilter([{ filters: none, since: SEEN }]), `and(published_at.gt."${SEEN}")`);
  assert.equal(newMatchesFilter([{ filters: { ...none, q: 'x"' }, since: SEEN }, { filters: none, since: 'yesterday' }]), '', 'nothing safe to ask');
  assert.equal(newMatchesFilter([]), '');
});

// If /jobs gets a new filter, the badge must count it the same way.
test('every filter filtered() in jobs.js reads has a condition here', () => {
  const src = readFileSync(new URL('../../src/lib/jobs.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function filtered('), src.indexOf('\n}\n', src.indexOf('function filtered(')));
  const read = [...new Set([...body.matchAll(/filters\.(\w+)/g)].map((m) => m[1]))];
  // Not part of a saved search: /jobs never puts them in the address.
  const notSearches = ['companyId', 'companyIds', 'ids'];
  const SAMPLE = { q: 'tutor', area: '2', category: 'events', type: 'gig', remote: 'no', italian: 'basic', hours: '10', when: ['weekends'], lang: ['it'], freq: 'recurring', minpay: '9', nohourly: 'yes' };
  for (const key of read.filter((k) => !notSearches.includes(k))) {
    assert.ok(key in SAMPLE, `filtered() reads filters.${key}: add it to searchConditions() in src/lib/searchMatch.js (and here)`);
    const base = key === 'nohourly' ? { ...none, minpay: '9' } : none;
    assert.notDeepEqual(searchConditions({ ...base, [key]: SAMPLE[key] }), searchConditions(base), key + ' changes the question');
  }
  assert.ok(read.length >= 11, 'found the filters: ' + read.join());
});
