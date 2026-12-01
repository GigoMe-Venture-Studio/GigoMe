// node --test tests/unit
// The lossless WebP encoder for company logos (src/lib/webpEncode.js): the
// files it makes are read back here with a small VP8L reader written from
// the format's specification (the part the encoder uses), pixel for pixel.
// The browser tests also have Chromium decode them (tests/e2e/logos.test.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalCodes, codeLengths, encodeLosslessWebp } from '../../src/lib/webpEncode.js';
import { isWebpLogo } from '../../src/lib/logos.js';

// ---- A small VP8L reader (no transforms, no colour cache, one set of codes)
function reader(bytes) {
  let pos = 0;
  return {
    read(n) {
      let v = 0;
      for (let i = 0; i < n; i++, pos++) {
        if (pos >> 3 >= bytes.length) throw new Error('read past the end');
        v |= ((bytes[pos >> 3] >> (pos & 7)) & 1) << i;
      }
      return v >>> 0;
    }
  };
}
const ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
function build(lengths) {
  const used = lengths.map((l, s) => [l, s]).filter(([l]) => l);
  if (used.length === 1) return { single: used[0][1] };
  let kraft = 0;
  for (const [l] of used) kraft += 2 ** -l;
  assert.equal(kraft, 1, 'a complete prefix code');
  const codes = canonicalCodes(lengths);
  const map = new Map(used.map(([l, s]) => [l + ':' + codes[s], s]));
  return { map };
}
function symbol(br, code) {
  if (code.single !== undefined) return code.single;
  let c = 0;
  for (let len = 1; len <= 15; len++) {
    c = (c << 1) | br.read(1);
    if (code.map.has(len + ':' + c)) return code.map.get(len + ':' + c);
  }
  throw new Error('no such code');
}
function readCode(br, n) {
  const lengths = new Array(n).fill(0);
  if (br.read(1)) {
    const num = br.read(1) + 1;
    lengths[br.read(br.read(1) ? 8 : 1)] = 1;
    if (num === 2) lengths[br.read(8)] = 1;
    return build(lengths);
  }
  const clen = new Array(19).fill(0);
  const count = br.read(4) + 4;
  for (let i = 0; i < count; i++) clen[ORDER[i]] = br.read(3);
  const lenCode = build(clen);
  let max = n;
  if (br.read(1)) max = 2 + br.read(2 + 2 * br.read(3));
  let prev = 8;
  for (let s = 0; s < n && max-- > 0; ) {
    const l = symbol(br, lenCode);
    if (l < 16) {
      lengths[s++] = l;
      if (l) prev = l;
    } else {
      const [rep, val] = l === 16 ? [3 + br.read(2), prev] : l === 17 ? [3 + br.read(3), 0] : [11 + br.read(7), 0];
      for (let k = 0; k < rep; k++) lengths[s++] = val;
    }
  }
  return build(lengths);
}
const prefixValue = (br, p) => (p < 4 ? p + 1 : ((2 + (p & 1)) << ((p - 2) >> 1)) + br.read((p - 2) >> 1) + 1);
function decode(file) {
  const le32 = (at) => (file[at] | (file[at + 1] << 8) | (file[at + 2] << 16) | (file[at + 3] << 24)) >>> 0;
  assert.equal(String.fromCharCode(...file.slice(0, 4)), 'RIFF');
  assert.equal(le32(4), file.length - 8, 'RIFF size');
  assert.equal(String.fromCharCode(...file.slice(8, 16)), 'WEBPVP8L');
  const size = le32(16);
  assert.ok(20 + size <= file.length && file.length - (20 + size) <= 1, 'chunk size (and padding)');
  const br = reader(file.subarray(20, 20 + size));
  assert.equal(br.read(8), 0x2f, 'VP8L signature');
  const w = br.read(14) + 1, h = br.read(14) + 1, alpha = br.read(1);
  assert.equal(br.read(3), 0, 'version 0');
  assert.equal(br.read(1), 0, 'no transforms');
  assert.equal(br.read(1), 0, 'no colour cache');
  assert.equal(br.read(1), 0, 'one set of prefix codes');
  const [G, R, B, A, D] = [280, 256, 256, 256, 40].map((n) => readCode(br, n));
  const px = new Uint32Array(w * h);
  for (let i = 0; i < w * h; ) {
    const g = symbol(br, G);
    if (g < 256) {
      const r = symbol(br, R), b = symbol(br, B), a = symbol(br, A);
      px[i++] = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
    } else {
      const len = prefixValue(br, g - 256);
      const dcode = prefixValue(br, symbol(br, D));
      const dist = dcode === 1 ? w : dcode === 2 ? 1 : assert.fail('unexpected distance code ' + dcode);
      assert.ok(i >= dist && i + len <= w * h, 'copy inside the image');
      for (let k = 0; k < len; k++, i++) px[i] = px[i - dist];
    }
  }
  return { w, h, alpha, px };
}
const toArgb = (rgba) => Uint32Array.from({ length: rgba.length / 4 }, (_, i) => ((rgba[4 * i + 3] << 24) | (rgba[4 * i] << 16) | (rgba[4 * i + 1] << 8) | rgba[4 * i + 2]) >>> 0);

function image(w, h, f) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), 4 * (y * w + x));
  return d;
}
let seed = 42;
const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 16) % n;

const CASES = {
  'one pixel': [1, 1, () => [164, 107, 214, 255]],
  'one colour': [128, 128, () => [255, 255, 255, 255]],
  'a logo': [128, 128, (x, y) => ((x - 64) ** 2 + (y - 64) ** 2 < 1600 ? [164, 107, 214, 255] : x > 100 ? [29, 27, 46, 255] : [255, 255, 255, 255])],
  'transparency': [128, 128, (x, y) => ((x - 64) ** 2 + (y - 64) ** 2 < 2500 ? [29, 27, 46, Math.min(255, x * 2)] : [0, 0, 0, 0])],
  'two colours, checkered': [7, 5, (x, y) => ((x + y) % 2 ? [0, 0, 0, 255] : [1, 1, 1, 255])],
  'odd sizes': [3, 17, (x, y) => [x * 80, y * 15, 7, 255 - y]],
  'every green value': [16, 16, (x, y) => [0, y * 16 + x, 0, 255]],
  'a gradient': [128, 128, (x, y) => [x * 2, y * 2, (x + y) & 255, 255]],
  'noise': [64, 64, () => [rnd(256), rnd(256), rnd(256), 255]],
  'stripes and runs over 4096 pixels': [128, 64, (x, y) => (y < 40 ? [9, 9, 9, 255] : [x & 1 ? 200 : 10, 0, 0, 255])],
  'a few colours at random': [50, 40, () => [[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 0, 0]][rnd(3)]]
};

for (const [name, [w, h, f]] of Object.entries(CASES)) {
  test(`encode, then read back: ${name}`, () => {
    const rgba = image(w, h, f);
    const file = encodeLosslessWebp(rgba, w, h);
    const out = decode(file);
    assert.equal(out.w, w);
    assert.equal(out.h, h);
    assert.equal(out.alpha, rgba.some((v, i) => i % 4 === 3 && v !== 255) ? 1 : 0, 'alpha bit');
    assert.deepEqual([...out.px], [...toArgb(rgba)], 'every pixel');
    assert.deepEqual(encodeLosslessWebp(rgba, w, h), file, 'the same file every time');
  });
}

test('a 128x128 logo is small; the database accepts it', () => {
  const [w, h, f] = CASES['a logo'];
  const file = encodeLosslessWebp(image(w, h, f), w, h);
  assert.ok(file.length < 1024, file.length + ' bytes');
  assert.ok(isWebpLogo(file));
});

test('Huffman code lengths: complete, and never longer than allowed', () => {
  for (let run = 0; run < 50; run++) {
    const n = 2 + rnd(300);
    const counts = Array.from({ length: n }, (_, i) => (rnd(4) ? 0 : 1 + rnd(1 << (1 + (i % 20)))));
    if (counts.filter(Boolean).length < 2) continue;
    for (const max of [7, 15]) {
      const lengths = codeLengths(counts, max);
      assert.ok(Math.max(...lengths) <= max, 'at most ' + max);
      assert.ok(lengths.every((l, i) => (l > 0) === (counts[i] > 0)), 'a length for every used symbol, none for the others');
      assert.equal(lengths.reduce((s, l) => s + (l ? 2 ** -l : 0), 0), 1, 'complete');
    }
  }
});

test('refuses a wrong size', () => {
  assert.throws(() => encodeLosslessWebp(new Uint8ClampedArray(12), 2, 2));
  assert.throws(() => encodeLosslessWebp(new Uint8ClampedArray(0), 0, 0));
});
