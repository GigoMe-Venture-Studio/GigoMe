// node --test tests/unit
// public/.well-known/security.txt (RFC 9116): where to report a security
// problem. The last test starts failing 30 days before the file expires, so
// it gets renewed in time.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const text = readFileSync(new URL('public/.well-known/security.txt', root), 'utf8');
const lines = text.split('\n').filter((l) => l && !l.startsWith('#'));
const all = (name) => lines.filter((l) => l.startsWith(name + ': ')).map((l) => l.slice(name.length + 2));
const DAY = 24 * 60 * 60 * 1000;
const expires = new Date(all('Expires')[0]);
const updated = new Date(text.match(/^# Updated: (\d{4}-\d{2}-\d{2})$/m)?.[1]);

test('security.txt: the contacts, the languages, its own address and SECURITY.md', () => {
  assert.deepEqual(all('Contact'), [
    'mailto:hello@gigome.org',
    'https://github.com/GigoMe-Venture-Studio/GigoMe/security/advisories/new'
  ]);
  assert.deepEqual(all('Preferred-Languages'), ['en, it']);
  assert.deepEqual(all('Canonical'), ['https://gigome.org/.well-known/security.txt']);
  assert.deepEqual(all('Policy'), ['https://github.com/GigoMe-Venture-Studio/GigoMe/blob/main/SECURITY.md']);
  assert.ok(existsSync(new URL('SECURITY.md', root)), 'SECURITY.md, which Policy links to');
  assert.equal(all('Expires').length, 1, 'exactly one Expires line');
  for (const l of lines) assert.match(l, /^(Contact|Expires|Preferred-Languages|Canonical|Policy): \S/, l);
});

test('security.txt: Expires is a real date, at most about a year after "# Updated:"', () => {
  assert.match(all('Expires')[0], /^\d{4}-\d{2}-\d{2}T00:00:00Z$/);
  assert.ok(!Number.isNaN(+expires), 'Expires is a date');
  assert.ok(!Number.isNaN(+updated), 'a "# Updated: YYYY-MM-DD" line');
  const days = (expires - updated) / DAY;
  assert.ok(days > 0 && days <= 370, `Expires is ${Math.round(days)} days after "# Updated:" (at most 370)`);
});

test('security.txt: at least 30 days left before it expires', () => {
  const left = Math.floor((expires - Date.now()) / DAY);
  assert.ok(
    left >= 30,
    `public/.well-known/security.txt expires in ${left} days (${all('Expires')[0]}). Nothing is broken: it is time ` +
      'to renew it. Check that both contacts still work, then set "# Updated:" to today and "Expires:" to about a ' +
      'year from now (HANDOVER.md, section 4).'
  );
});
