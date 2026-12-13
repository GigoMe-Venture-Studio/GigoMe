// Deadlines (src/lib/dates.js): the last day a job is listed, as a day in
// Milan (Europe/Rome) whatever the device's time zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadline, deadlineInfo, deadlineLabel, lastListedDay, romeDay, shortDateLabel } from '../../src/lib/dates.js';
import { setLang } from '../../src/lib/i18n.js';

// Devices far east and far west of Milan, and the container's own.
const ZONES = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Europe/Rome'];
function inEveryZone(fn) {
  const before = process.env.TZ;
  try {
    for (const tz of ZONES) {
      process.env.TZ = tz;
      fn(tz);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}
const at = (iso) => Date.parse(iso);
const NOW = at('2026-12-13T10:00:00Z'); // Sun 13 Dec, 11:00 in Milan

test('a job ending late at night in Milan keeps its day, on any device', () => {
  inEveryZone((tz) => {
    // 23:30 in Milan (CET, UTC+1) on Sun 20 Dec.
    assert.equal(deadlineLabel({ expires_at: '2026-12-20T22:30:00Z' }, NOW), 'Apply by Sun 20 Dec', tz);
    assert.equal(deadlineLabel({ expires_at: '2026-12-20T22:30:00+00:00' }, NOW), 'Apply by Sun 20 Dec', tz + ' (PostgREST format)');
    // 23:59:59 in Milan: what "Show until" stores for a day chosen in Milan.
    assert.equal(deadlineLabel({ expires_at: '2026-12-20T22:59:59Z' }, NOW), 'Apply by Sun 20 Dec', tz);
    // 00:30 in Milan is already Mon 21 Dec (still the 20th in UTC).
    assert.equal(deadlineLabel({ expires_at: '2026-12-20T23:30:00Z' }, NOW), 'Apply by Mon 21 Dec', tz);
    // Summer time (CEST, UTC+2): 23:30 in Milan on Mon 20 Jul.
    assert.equal(deadlineLabel({ expires_at: '2026-07-20T21:30:00Z' }, at('2026-07-10T10:00:00Z')), 'Apply by Mon 20 Jul', tz);
  });
});

test('a job ending exactly at midnight was last listed the day before', () => {
  inEveryZone((tz) => {
    // 00:00 in Milan on Mon 21 Dec: listed while expires_at is later than now.
    assert.equal(deadlineLabel({ expires_at: '2026-12-20T23:00:00Z' }, NOW), 'Apply by Sun 20 Dec', tz);
    assert.equal(lastListedDay('2026-12-20T23:00:00Z'), '2026-12-20', tz);
    assert.equal(lastListedDay('2026-12-20T23:00:01Z'), '2026-12-21', tz);
  });
});

test('today and tomorrow are days in Milan, not on the device', () => {
  inEveryZone((tz) => {
    // 23:50 in Milan on Sun 13 Dec; the job ends at 23:59:59 that day.
    assert.equal(deadlineLabel({ expires_at: '2026-12-13T22:59:59Z' }, at('2026-12-13T22:50:00Z')), 'Last day to apply', tz);
    // Ten minutes after midnight in Milan (still the 13th in UTC): a job
    // ending that evening is on its last day, not "tomorrow".
    assert.equal(deadlineLabel({ expires_at: '2026-12-14T21:00:00Z' }, at('2026-12-13T23:10:00Z')), 'Last day to apply', tz);
    // The same job, seen at 23:50 the day before.
    assert.equal(deadlineLabel({ expires_at: '2026-12-14T21:00:00Z' }, at('2026-12-13T22:50:00Z')), 'Apply by tomorrow', tz);
    // Two days ahead: a date again.
    assert.equal(deadlineLabel({ expires_at: '2026-12-15T21:00:00Z' }, at('2026-12-13T22:50:00Z')), 'Apply by Tue 15 Dec', tz);
    assert.deepEqual(deadline({ expires_at: '2026-12-15T21:00:00Z' }, at('2026-12-13T22:50:00Z')), { day: '2026-12-15', daysLeft: 2 }, tz);
  });
});

test('"soon" only on the last two days, shown as a tag', () => {
  assert.equal(deadlineInfo({ expires_at: '2026-12-13T20:00:00Z' }, NOW).soon, true);
  assert.equal(deadlineInfo({ expires_at: '2026-12-14T20:00:00Z' }, NOW).soon, true);
  assert.equal(deadlineInfo({ expires_at: '2026-12-15T20:00:00Z' }, NOW).soon, false);
});

test('the clocks changing in between doesn\'t shift the day', () => {
  inEveryZone((tz) => {
    // Clocks go forward in Milan on Sun 29 Mar 2026.
    assert.deepEqual(deadline({ expires_at: '2026-03-30T21:00:00Z' }, at('2026-03-28T12:00:00Z')), { day: '2026-03-30', daysLeft: 2 }, tz);
    // And back on Sun 25 Oct 2026.
    assert.deepEqual(deadline({ expires_at: '2026-10-26T22:30:00Z' }, at('2026-10-24T12:00:00Z')), { day: '2026-10-26', daysLeft: 2 }, tz);
  });
});

test('no expiry, or already past: nothing', () => {
  for (const job of [{}, { expires_at: null }, { expires_at: '' }, { expires_at: 'soon' }, null]) {
    assert.equal(deadline(job, NOW), null);
    assert.equal(deadlineInfo(job, NOW), null);
    assert.equal(deadlineLabel(job, NOW), '');
  }
  assert.equal(deadlineLabel({ expires_at: '2026-12-13T09:59:59Z' }, NOW), '', 'ended a second ago');
  assert.equal(deadlineLabel({ expires_at: '2026-12-13T10:00:00Z' }, NOW), '', 'ends now: no longer listed');
  assert.equal(lastListedDay(null), '');
});

test('romeDay and shortDateLabel', () => {
  inEveryZone((tz) => {
    assert.equal(romeDay(at('2026-12-31T23:30:00Z')), '2027-01-01', tz);
    assert.equal(romeDay(at('2026-12-31T22:59:59Z')), '2026-12-31', tz);
    assert.equal(shortDateLabel('2026-12-20'), 'Sun 20 Dec', tz);
  });
  assert.equal(shortDateLabel('not a date'), '');
});

test('Italian', async () => {
  await setLang('it');
  try {
    assert.equal(deadlineLabel({ expires_at: '2026-12-20T22:30:00Z' }, NOW), 'Candidati entro dom 20 dic');
    assert.equal(deadlineLabel({ expires_at: '2026-12-14T21:00:00Z' }, NOW), 'Candidati entro domani');
    assert.equal(deadlineLabel({ expires_at: '2026-12-13T21:00:00Z' }, NOW), 'Ultimo giorno per candidarsi');
  } finally {
    await setLang('en');
  }
});
