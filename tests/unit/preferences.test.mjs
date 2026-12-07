// node --test tests/unit
// A student's preferences (src/lib/preferences.js): the stored params, what
// /jobs gets from them, and how complete the profile is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  LIST_KEYS,
  MAX_MIN_PAY,
  PREF_KEYS,
  PREF_VALUES,
  cleanPreferences,
  completeness,
  hasPreferences,
  parsePreferences,
  serializePreferences,
  toJobsParams
} from '../../src/lib/preferences.js';

const src = (p) => readFileSync(new URL('../../src/' + p, import.meta.url), 'utf8');
const listIn = (text, name) => {
  const m = text.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
  assert.ok(m, name);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};

test('the seven keys, the same names as the /jobs filters', () => {
  assert.deepEqual(PREF_KEYS, ['area', 'category', 'when', 'freq', 'italian', 'minpay', 'lang']);
  assert.deepEqual(LIST_KEYS, ['when', 'lang']);
});

test('the values are the ones /jobs uses (jobs.js, schedules.js)', () => {
  const jobs = src('lib/jobs.js');
  assert.deepEqual(PREF_VALUES.category, listIn(jobs, 'CATEGORY_VALUES'));
  assert.deepEqual(PREF_VALUES.lang, listIn(jobs, 'LANGUAGE_VALUES'));
  assert.deepEqual(PREF_VALUES.when, listIn(src('lib/schedules.js'), 'VALUES').filter((v) => v !== 'flexible'), 'the four /jobs offers');
  assert.deepEqual(PREF_VALUES.italian, ['none', 'basic']);
  assert.deepEqual(PREF_VALUES.freq, ['one_off', 'recurring']);
  assert.equal(MAX_MIN_PAY, Number(jobs.match(/export const MAX_MIN_PAY = (\d+)/)[1]));
});

test('parse and serialize: a round trip, keys in order, lists in list order', () => {
  const text = 'area=3&category=events&when=weekday_evenings%2Cweekends&freq=recurring&italian=none&minpay=10&lang=en%2Cit';
  const prefs = parsePreferences(text);
  assert.deepEqual(prefs, { area: '3', category: 'events', when: ['weekday_evenings', 'weekends'], freq: 'recurring', italian: 'none', minpay: '10', lang: ['en', 'it'] });
  assert.equal(serializePreferences(prefs), text);
  assert.equal(serializePreferences(parsePreferences('lang=it,en&when=weekends,weekday_mornings&area=2')), 'area=2&when=weekday_mornings%2Cweekends&lang=en%2Cit');
  assert.deepEqual(parsePreferences(serializePreferences({ when: ['weekends', 'weekday_mornings'] })), { when: ['weekday_mornings', 'weekends'] });
  // What the database accepts in params.
  assert.match(serializePreferences(prefs), /^[A-Za-z0-9_=&%.+*-]*$/);
});

test('"No preference" is the key with an empty value: kept, and answered', () => {
  const prefs = parsePreferences('area=&category=&when=&freq=&italian=&minpay=&lang=');
  assert.deepEqual(prefs, { area: '', category: '', when: [], freq: '', italian: '', minpay: '', lang: [] });
  assert.equal(serializePreferences(prefs), 'area=&category=&when=&freq=&italian=&minpay=&lang=');
  assert.equal(serializePreferences({ area: '', when: [] }), 'area=&when=');
  assert.deepEqual(parsePreferences('area=&when=%2C'), { area: '', when: [] });
  assert.deepEqual(toJobsParams(prefs), {});
  assert.equal(hasPreferences(prefs), false);
});

test('nothing at all', () => {
  for (const v of ['', null, undefined]) assert.deepEqual(parsePreferences(v), {});
  assert.equal(serializePreferences({}), '');
  assert.equal(serializePreferences(null), '');
  assert.deepEqual(toJobsParams({}), {});
});

test('unknown keys are dropped', () => {
  assert.deepEqual(parsePreferences('q=barista&type=gig&remote=yes&hours=10&sort=pay&nohourly=yes&area=3&name=Ana'), { area: '3' });
  assert.equal(serializePreferences({ area: '3', q: 'barista', email: 'a@b.it' }), 'area=3');
  assert.deepEqual(cleanPreferences({ area: '3', extra: 'x' }), { area: '3' });
});

test('values /jobs doesn\'t know are dropped (not answered)', () => {
  assert.deepEqual(parsePreferences('area=0&category=cooking&freq=daily&italian=fluent&minpay=31'), {});
  assert.deepEqual(parsePreferences('area=3.5&minpay=-2'), {});
  assert.deepEqual(parsePreferences('area=40000&minpay=0'), {});
  assert.deepEqual(parsePreferences('area=abc&minpay=ten'), {});
  assert.deepEqual(parsePreferences('when=flexible'), {}, 'flexible jobs always match: not a choice');
  assert.deepEqual(parsePreferences('when=weekends%2Cnights&lang=xx%2Cde'), { when: ['weekends'], lang: ['de'] }, 'the known values of a list are kept');
  assert.deepEqual(parsePreferences('lang=xx'), {});
  assert.deepEqual(parsePreferences('area=007&minpay=30'), { area: '7', minpay: '30' });
  assert.deepEqual(parsePreferences('minpay=1'), { minpay: '1' });
});

test('toJobsParams: only the answers with a value, as the /jobs address writes them', () => {
  const prefs = { area: '', category: 'tech', when: ['weekends', 'weekday_mornings'], freq: '', italian: 'basic', minpay: '', lang: [] };
  assert.deepEqual(toJobsParams(prefs), { category: 'tech', when: 'weekday_mornings,weekends', italian: 'basic' });
  assert.equal(new URLSearchParams(toJobsParams(prefs)).toString(), 'category=tech&when=weekday_mornings%2Cweekends&italian=basic');
  assert.deepEqual(toJobsParams({ freq: 'one_off', minpay: '12', area: '3', lang: ['es'] }), { area: '3', freq: 'one_off', minpay: '12', lang: 'es' });
  assert.equal(hasPreferences(prefs), true);
  assert.equal(hasPreferences({ minpay: '9' }), true);
});

test('completeness: ten items, 10% each', () => {
  const none = { full_name: '', degree_level: null, graduation_year: null };
  const profile = { full_name: 'Ana Rossi', degree_level: 'master', graduation_year: 2028 };
  assert.equal(completeness(none, {}), 0);
  assert.equal(completeness(null, null), 0);
  assert.equal(completeness({ full_name: '   ' }, {}), 0, 'a blank name isn\'t a name');
  assert.equal(completeness({ full_name: 'Ana' }, {}), 10);
  assert.equal(completeness(none, { area: '' }), 10, '"No preference" counts');
  assert.equal(completeness(profile, {}), 30);
  assert.equal(completeness(profile, { area: '3', when: [] }), 50);
  assert.equal(completeness(profile, parsePreferences('area=&category=&when=&freq=&italian=&minpay=&lang=')), 100);
  assert.equal(completeness(profile, parsePreferences('area=2&category=tech&when=weekends&freq=one_off&italian=none&minpay=10&lang=en')), 100);
  assert.equal(completeness(profile, { area: 'nowhere', category: 'cooking' }), 30, 'unknown values aren\'t answers');
});
