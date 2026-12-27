// ?next= paths with dots in them: "/x/../jobs" is "/jobs". Every answer is a
// path on this site or ''.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isJobPath, safeNext } from '../../src/lib/links.js';

test('safeNext: dots in a path are resolved, and the result is a path on this site', () => {
  for (const [value, path] of [['/x/../jobs', '/jobs'], ['/./jobs?q=bar', '/jobs?q=bar'], ['/jobs/..', '/'], ['/x/..#top', '/#top']])
    assert.equal(safeNext(value), path, value);
});

test('safeNext: a result that starts with two slashes gives an empty path', () => {
  for (const value of ['/x/..//evil.example', '/.//evil.example', '/..//evil.example', '/x/y/../..//evil.example/jobs/1', '/%2e//evil.example',
    '/x/%2E%2e//evil.example', '/.///evil.example', '/.//', '/x/..//evil.example?a=1#b']) {
    assert.equal(safeNext(value), '', value);
    assert.equal(isJobPath(safeNext(value)), false, value);
  }
});

test('safeNext: two slashes further on in a path stay', () => {
  for (const value of ['/jobs//1', '/jobs?next=//x', '/jobs#//x']) assert.equal(safeNext(value), value, value);
});
