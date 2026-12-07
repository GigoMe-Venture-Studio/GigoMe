// "Download my data" (src/lib/myData.js) must export every job column a
// company writes in the job form (src/lib/employer.js reads them back for the
// editor). Generated columns (pay_hourly) are left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const REPO = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const cols = (file) => {
  const src = readFileSync(`${REPO}/${file}`, 'utf8');
  const m = src.match(/const JOB_COLUMNS =([\s\S]*?);/);
  return new Set([...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]).join('').split(',').map((s) => s.trim()).filter(Boolean));
};

test('Download my data exports every job column the employer form writes', () => {
  const exported = cols('src/lib/myData.js');
  const editor = cols('src/lib/employer.js');
  const missing = [...editor].filter((c) => !exported.has(c) && c !== 'pay_hourly');
  assert.deepEqual(missing, []);
});
