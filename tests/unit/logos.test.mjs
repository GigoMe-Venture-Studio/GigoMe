// node --test tests/unit
// Company logos' shared rules (src/lib/logos.js): what a file really is, what
// the database accepts, the conversions, the square, the dashboard statuses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LOGO_MAX_BYTES, base64ToBytes, bytesToBase64, imageKind, isWebpLogo, logoBytes, logoSrc, logoStatuses, squarePlacement } from '../../src/lib/logos.js';

const WEBP = Buffer.from('524946463600000057454250565038202a000000b001009d012a0200020001402625a00274ba0005d40000fea4d7ff3347f247e81741ff923bcf65f00000', 'hex');
const fakeWebp = (n) => {
  const b = Buffer.alloc(n);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(n - 8, 4); b.write('WEBPVP8 ', 8, 'latin1');
  return b;
};

test('what a file is comes from its first bytes', () => {
  assert.equal(imageKind(Buffer.from('89504e470d0a1a0a0000', 'hex')), 'png');
  assert.equal(imageKind(Buffer.from('ffd8ffe000104a464946', 'hex')), 'jpeg');
  assert.equal(imageKind(WEBP), 'webp');
  assert.equal(imageKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null, 'SVG');
  assert.equal(imageKind(Buffer.from('<?xml version="1.0"?><svg/>')), null, 'SVG with an XML header');
  assert.equal(imageKind(Buffer.from('GIF89a', 'latin1')), null, 'GIF');
  assert.equal(imageKind(Buffer.from('52494646240000005741564566', 'hex')), null, 'RIFF but WAVE');
  assert.equal(imageKind(Buffer.from('%PDF-1.7')), null, 'PDF');
  assert.equal(imageKind(new Uint8Array(0)), null);
});

test('a WebP logo as the database accepts it', () => {
  assert.ok(isWebpLogo(WEBP));
  assert.ok(isWebpLogo(fakeWebp(LOGO_MAX_BYTES)), 'exactly 12 KB');
  assert.ok(!isWebpLogo(fakeWebp(LOGO_MAX_BYTES + 1)), 'over 12 KB');
  const wrongSize = Buffer.from(WEBP); wrongSize[4] = 0;
  assert.ok(!isWebpLogo(wrongSize), 'the size in the header must be right');
  assert.ok(!isWebpLogo(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')), 'a PNG');
  assert.ok(!isWebpLogo(WEBP.subarray(0, 12)), 'too short');
  const migration = readFileSync(new URL('../../supabase/migrations/20261201120000_company_logos.sql', import.meta.url), 'utf8');
  assert.match(migration, /octet_length\(logo\) > 12288/, 'the same 12 KB as the database');
  assert.equal(LOGO_MAX_BYTES, 12288);
});

test('base64 both ways, like Node\'s', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 62, 1000]) {
    const bytes = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + n) & 255));
    assert.equal(bytesToBase64(bytes), bytes.toString('base64'));
    assert.deepEqual(Buffer.from(base64ToBytes(bytes.toString('base64'))), bytes);
  }
  assert.equal(base64ToBytes('not base64!'), null);
  assert.equal(base64ToBytes('abc'), null, 'length not a multiple of 4');
});

test('logos as the API gives them, and the img src: only ever a WebP data: URI', () => {
  const hex = '\\x' + WEBP.toString('hex');
  assert.deepEqual(Buffer.from(logoBytes(hex)), WEBP, 'the column, as PostgREST sends binary data');
  assert.deepEqual(Buffer.from(logoBytes(WEBP.toString('base64'))), WEBP, 'base64, from the functions');
  assert.equal(logoSrc(hex), 'data:image/webp;base64,' + WEBP.toString('base64'));
  assert.equal(logoSrc(WEBP.toString('base64')), 'data:image/webp;base64,' + WEBP.toString('base64'));
  assert.equal(logoSrc(null), null);
  assert.equal(logoSrc(''), null);
  assert.equal(logoSrc('\\x89504e470d0a1a0a0000000d49484452'), null, 'a PNG is never shown');
  assert.equal(logoSrc('\\xzz'), null);
  assert.equal(logoSrc(Buffer.from('<svg onload="alert(1)"/>').toString('base64')), null, 'an SVG is never shown');
  assert.equal(logoSrc('javascript:alert(1)'), null);
});

test('the square: cropped to fill it, or the whole picture on it', () => {
  assert.deepEqual(squarePlacement(400, 200, 'fill'), { sx: 100, sy: 0, sw: 200, sh: 200, dx: 0, dy: 0, dw: 128, dh: 128 });
  assert.deepEqual(squarePlacement(200, 400, 'fill'), { sx: 0, sy: 100, sw: 200, sh: 200, dx: 0, dy: 0, dw: 128, dh: 128 });
  assert.deepEqual(squarePlacement(400, 200, 'fit'), { sx: 0, sy: 0, sw: 400, sh: 200, dx: 0, dy: 32, dw: 128, dh: 64 });
  assert.deepEqual(squarePlacement(100, 100, 'fit'), { sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 128, dh: 128 });
});

test('the dashboard\'s statuses', () => {
  assert.deepEqual(logoStatuses({}), []);
  assert.deepEqual(logoStatuses({ logo: 'x' }), ['live']);
  assert.deepEqual(logoStatuses({ logo_pending: 'x' }), ['review']);
  assert.deepEqual(logoStatuses({ logo: 'x', logo_pending: 'y' }), ['live', 'review']);
  assert.deepEqual(logoStatuses({ review_note: 'Blurry' }), ['rejected']);
  assert.deepEqual(logoStatuses({ logo: 'x', review_note: 'Blurry' }), ['live', 'rejected']);
  assert.deepEqual(logoStatuses(null), []);
});

test('the upload form\'s Terms line points at clause 17, which holds 17.4 and 17.5', () => {
  const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const text = (n) => (typeof n === 'string' ? n : n.slice(2).map(text).join(''));
  assert.match(read('src/components/LogoPicker.jsx'), /to="\/terms#section-23"/);
  for (const [file, lang] of [['src/legal/terms.json', 'en'], ['src/legal/terms.it.json', 'it']]) {
    const body = JSON.parse(read(file)).body;
    const at = body.findIndex((b) => b[1] && b[1].id === 'section-23');
    const next = body.findIndex((b, i) => i > at && /^h[23]$/.test(b[0]));
    assert.match(text(body[at]), /^17\. /, file + ': #section-23 is clause 17');
    const clause = body.slice(at, next).map(text);
    assert.ok(clause.some((s) => s.startsWith('17.4. ')) && clause.some((s) => s.startsWith('17.5. ')), file + ': 17.4 and 17.5 are in it');
    assert.match(JSON.parse(read('src/i18n/' + lang + '.json'))['logo.terms'], /17\.4 .* 17\.5 /);
  }
});
