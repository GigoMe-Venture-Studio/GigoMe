// /admin/analytics: what the page does with admin_analytics()'s numbers
// (src/lib/analyticsView.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERIODS, DEFAULT_PERIOD, applyRate, edgeDays, groupSources, jobIdFromPath, shares, sizeParts, sourceKey, total } from '../../src/lib/analyticsView.js';

test('periods: 7, 30 and 90 days, 30 by default, all within what admin_analytics() takes', () => {
  assert.deepEqual(PERIODS, [7, 30, 90]);
  assert.ok(PERIODS.includes(DEFAULT_PERIOD));
  assert.ok(PERIODS.every((n) => n >= 1 && n <= 180));
});

test('jobIdFromPath: only a job page, with or without a trailing slash', () => {
  const id = '2ea4184b-c537-40d1-af32-f4610da38735';
  assert.equal(jobIdFromPath('/jobs/' + id), id);
  assert.equal(jobIdFromPath('/jobs/' + id + '/'), id);
  assert.equal(jobIdFromPath('/jobs'), null);
  assert.equal(jobIdFromPath('/jobs/' + id + '/edit'), null);
  assert.equal(jobIdFromPath('/dashboard/jobs/' + id + '/edit'), null);
  assert.equal(jobIdFromPath('/jobs/not-a-uuid'), null);
  assert.equal(jobIdFromPath(null), null);
});

test('applyRate: clicks per 100 views, one decimal, nothing without views', () => {
  assert.equal(applyRate(3, 40), 7.5);
  assert.equal(applyRate(1, 3), 33.3);
  assert.equal(applyRate(0, 10), 0);
  assert.equal(applyRate(2, 0), null);
  assert.equal(applyRate(undefined, undefined), null);
});

test('shares: the largest is 100, the rest in proportion; all zeros stay zero', () => {
  assert.deepEqual(shares([10, 5, 0]), [100, 50, 0]);
  assert.deepEqual(shares([0, 0]), [0, 0]);
  assert.deepEqual(shares([]), []);
  assert.deepEqual(shares(['3', null, -2]), [100, 0, 0]);
});

test('sourceKey: the referring sites the team talks about, "direct" for none, null for the rest', () => {
  assert.equal(sourceKey(''), 'direct');
  assert.equal(sourceKey(null), 'direct');
  assert.equal(sourceKey('l.instagram.com'), 'instagram');
  assert.equal(sourceKey('www.instagram.com'), 'instagram');
  assert.equal(sourceKey('lnkd.in'), 'linkedin');
  assert.equal(sourceKey('www.linkedin.com'), 'linkedin');
  assert.equal(sourceKey('www.google.it'), 'google');
  assert.equal(sourceKey('google.co.uk'), 'google');
  assert.equal(sourceKey('t.co'), 'x');
  assert.equal(sourceKey('wa.me'), 'whatsapp');
  assert.equal(sourceKey('notinstagram.com'), null);
  assert.equal(sourceKey('studbocconi.it'), null);
});

test('groupSources: one row per named source, other hosts apart, most visits first', () => {
  const rows = [
    { value: 'l.instagram.com', visits: 4 },
    { value: 'www.instagram.com', visits: 3 },
    { value: '', visits: 5 },
    { value: 'blog.example', visits: 1 },
    { value: 'www.linkedin.com', visits: 7 }
  ];
  assert.deepEqual(groupSources(rows), [
    { key: 'instagram', host: null, visits: 7 },
    { key: 'linkedin', host: null, visits: 7 },
    { key: 'direct', host: null, visits: 5 },
    { key: null, host: 'blog.example', visits: 1 }
  ]);
  assert.deepEqual(groupSources(null), []);
});

test('edgeDays and total', () => {
  const daily = [{ day: '2026-12-01', visits: 2 }, { day: '2026-12-02', visits: 3 }, { day: '2026-12-03', visits: null }];
  assert.deepEqual(edgeDays(daily), ['2026-12-01', '2026-12-03']);
  assert.deepEqual(edgeDays([]), []);
  assert.equal(total(daily, 'visits'), 5);
});

test('sizeParts: bytes in the largest unit that fits, one decimal', () => {
  assert.deepEqual(sizeParts(1115415806), [1.1, 'gb']);
  assert.deepEqual(sizeParts(54743319), [54.7, 'mb']);
  assert.deepEqual(sizeParts(1500), [1.5, 'kb']);
  assert.deepEqual(sizeParts(12), [12, 'b']);
  assert.deepEqual(sizeParts(null), [0, 'b']);
});
