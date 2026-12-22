// node --test tests/unit
// The home page's pictures (public/home): WebP files, 1600x1200 as Home.jsx
// says, and light enough for a home page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const MAX_BYTES = 250 * 1000;

// Width and height from a WebP's first chunk (VP8X or VP8), else null.
function webpSize(b) {
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.readUInt32LE(4) + 8 !== b.length || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  return null;
}

for (const name of ['hero', 'businesses', 'families']) {
  test(`${name}.webp is a 1600x1200 WebP under 250 KB`, () => {
    const file = readFileSync(new URL(`public/home/${name}.webp`, root));
    assert.deepEqual(webpSize(file), [1600, 1200]);
    assert.ok(file.length < MAX_BYTES, `${file.length} bytes`);
  });
}
