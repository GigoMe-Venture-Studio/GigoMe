// node --test tests/unit
// public/_headers: the Permissions-Policy names only features Chrome knows
// (an unknown one, like bluetooth, logs a warning on every page), with
// geolocation for our own pages and everything else off.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
const policy = headers.split('\n').map((l) => l.trim()).find((l) => l.startsWith('Permissions-Policy:'));

test('Permissions-Policy: location for our own pages, the rest off, no bluetooth', () => {
  assert.ok(policy, 'a Permissions-Policy line');
  assert.equal(
    policy,
    'Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=(), usb=(), serial=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), display-capture=(), browsing-topics=()'
  );
  assert.doesNotMatch(policy, /bluetooth/);
});
