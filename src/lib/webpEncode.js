// A small lossless WebP (VP8L) encoder, for company logos: Safari (and so
// every browser on iPhones and iPads) can't make WebP from a canvas, it
// silently gives PNG. The browser draws the logo on a canvas as usual; this
// turns the canvas's pixels into a WebP file, in plain JavaScript (no
// WebAssembly, so no Content-Security-Policy change).
//
// Lossless keeps a logo's edges and flat colours crisp. It uses what logos
// need and nothing more: copies of the pixel to the left or above (runs of
// one colour) and Huffman codes. No transforms, no colour cache. No imports;
// unit-tested (tests/unit/webp-encode.test.mjs) and decoded by Chromium in
// the browser tests.

// Writes bits least significant first, as VP8L reads them.
class BitWriter {
  constructor() {
    this.bytes = [];
    this.acc = 0;
    this.n = 0;
  }
  put(value, nbits) {
    for (let i = 0; i < nbits; i++) {
      if ((value >>> i) & 1) this.acc |= 1 << this.n;
      if (++this.n === 8) {
        this.bytes.push(this.acc);
        this.acc = 0;
        this.n = 0;
      }
    }
  }
  // A Huffman code: its first bit is its most significant one.
  code(code, len) {
    for (let i = len - 1; i >= 0; i--) this.put((code >>> i) & 1, 1);
  }
  done() {
    if (this.n) this.bytes.push(this.acc);
    return Uint8Array.from(this.bytes);
  }
}

// Huffman code lengths for these symbol counts, none longer than maxLen.
// Symbols never used get 0. If counts are too uneven for maxLen, they are
// flattened and the code built again.
export function codeLengths(counts, maxLen) {
  const used = [];
  counts.forEach((c, s) => c > 0 && used.push(s));
  const lengths = new Array(counts.length).fill(0);
  if (used.length === 0) return lengths;
  if (used.length === 1) {
    lengths[used[0]] = 1;
    return lengths;
  }
  let weights = used.map((s) => counts[s]);
  for (;;) {
    // Plain Huffman: merge the two lightest nodes until one is left.
    let nodes = weights.map((w, i) => ({ w, leaf: i }));
    const parent = [];
    let next = used.length;
    while (nodes.length > 1) {
      nodes.sort((a, b) => a.w - b.w);
      const [a, b] = nodes.splice(0, 2);
      const id = next++;
      parent[a.leaf !== undefined ? a.leaf : a.id] = id;
      parent[b.leaf !== undefined ? b.leaf : b.id] = id;
      nodes.push({ w: a.w + b.w, id });
    }
    const root = next - 1;
    const depth = (i) => {
      let d = 0;
      for (let p = i; p !== root; p = parent[p]) d++;
      return d;
    };
    const lens = used.map((_, i) => depth(i));
    if (Math.max(...lens) <= maxLen) {
      used.forEach((s, i) => (lengths[s] = lens[i]));
      return lengths;
    }
    weights = weights.map((w) => Math.max(1, w >> 1));
  }
}

// Canonical codes for these lengths (shorter codes first, then by symbol).
export function canonicalCodes(lengths) {
  const maxLen = Math.max(0, ...lengths);
  const count = new Array(maxLen + 1).fill(0);
  lengths.forEach((l) => l && count[l]++);
  const next = new Array(maxLen + 2).fill(0);
  let code = 0;
  for (let len = 1; len <= maxLen; len++) {
    code = (code + count[len - 1]) << 1;
    next[len] = code;
  }
  return lengths.map((l) => (l ? next[l]++ : 0));
}

const CODE_LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

// One prefix code, as VP8L stores it. A code with one or two symbols below
// 256 is a "simple" code; any other is written length by length.
function writeCode(bw, lengths) {
  const used = [];
  lengths.forEach((l, s) => l && used.push(s));
  if (used.length === 0) used.push(0); // an unused alphabet still needs a code
  if (used.length <= 2 && used.every((s) => s < 256)) {
    bw.put(1, 1); // simple
    bw.put(used.length - 1, 1);
    const wide = used[0] > 1 ? 1 : 0;
    bw.put(wide, 1);
    bw.put(used[0], wide ? 8 : 1);
    if (used.length === 2) bw.put(used[1], 8);
    return;
  }
  bw.put(0, 1); // normal: the lengths, coded with a code of their own
  const lenCounts = new Array(19).fill(0);
  lengths.forEach((l) => lenCounts[l]++);
  const lenLengths = codeLengths(lenCounts, 7);
  const lenCodes = canonicalCodes(lenLengths);
  let num = 19;
  while (num > 4 && lenLengths[CODE_LENGTH_ORDER[num - 1]] === 0) num--;
  bw.put(num - 4, 4);
  for (let i = 0; i < num; i++) bw.put(lenLengths[CODE_LENGTH_ORDER[i]], 3);
  bw.put(0, 1); // every symbol's length follows (no max_symbol)
  // A length code with one symbol takes no bits (as the decoder reads it).
  if (lenLengths.filter(Boolean).length > 1) for (const l of lengths) bw.code(lenCodes[l], lenLengths[l]);
}

// VP8L's prefix coding of lengths and distances: [prefix, extra bits, extra value].
function prefixOf(value) {
  const v = value - 1;
  if (v < 4) return [v, 0, 0];
  const h = 31 - Math.clz32(v);
  const second = (v >>> (h - 1)) & 1;
  const extraBits = h - 1;
  return [2 * h + second, extraBits, v & ((1 << extraBits) - 1)];
}

const MAX_COPY = 4096;
const LEFT = 2; // VP8L distance code of the pixel to the left
const ABOVE = 1; // and of the pixel above

// rgba: width * height * 4 bytes (a canvas's ImageData.data). Returns the
// WebP file's bytes.
export function encodeLosslessWebp(rgba, width, height) {
  if (!(width >= 1 && height >= 1 && width <= 16384 && height <= 16384) || rgba.length !== width * height * 4) {
    throw new Error('encodeLosslessWebp: bad size'); // i18n-ignore: programming error, never shown
  }
  const n = width * height;
  const px = new Uint32Array(n);
  let opaque = true;
  for (let i = 0; i < n; i++) {
    const a = rgba[4 * i + 3];
    if (a !== 255) opaque = false;
    px[i] = ((a << 24) | (rgba[4 * i] << 16) | (rgba[4 * i + 1] << 8) | rgba[4 * i + 2]) >>> 0;
  }

  // The pixel stream: literals, and copies of the pixel to the left (runs)
  // or of the row above, whichever is longer (at least 3 pixels).
  const ops = [];
  for (let i = 0; i < n; ) {
    let left = 0;
    if (i >= 1) while (left < MAX_COPY && i + left < n && px[i + left] === px[i + left - 1]) left++;
    let above = 0;
    if (i >= width) while (above < MAX_COPY && i + above < n && px[i + above] === px[i + above - width]) above++;
    const len = Math.max(left, above);
    if (len >= 3) {
      ops.push({ copy: len, dist: left >= above ? LEFT : ABOVE });
      i += len;
    } else {
      ops.push({ lit: px[i] });
      i++;
    }
  }

  const green = new Array(256 + 24).fill(0);
  const red = new Array(256).fill(0);
  const blue = new Array(256).fill(0);
  const alpha = new Array(256).fill(0);
  const dist = new Array(40).fill(0);
  for (const op of ops) {
    if (op.copy) {
      green[256 + prefixOf(op.copy)[0]]++;
      dist[prefixOf(op.dist)[0]]++;
    } else {
      green[(op.lit >>> 8) & 255]++;
      red[(op.lit >>> 16) & 255]++;
      blue[op.lit & 255]++;
      alpha[op.lit >>> 24]++;
    }
  }
  const codes = [green, red, blue, alpha, dist].map((counts) => {
    const lengths = codeLengths(counts, 15);
    return { lengths, codes: canonicalCodes(lengths) };
  });

  const bw = new BitWriter();
  bw.put(0x2f, 8); // VP8L signature
  bw.put(width - 1, 14);
  bw.put(height - 1, 14);
  bw.put(opaque ? 0 : 1, 1);
  bw.put(0, 3); // version
  bw.put(0, 1); // no transforms
  bw.put(0, 1); // no colour cache
  bw.put(0, 1); // one set of prefix codes for the whole image
  for (const c of codes) writeCode(bw, c.lengths);
  // A code with a single symbol takes no bits: write nothing for it.
  const emit = (c, symbol) => {
    if (c.lengths.filter(Boolean).length > 1) bw.code(c.codes[symbol], c.lengths[symbol]);
  };
  const [G, R, B, A, D] = codes;
  for (const op of ops) {
    if (op.copy) {
      const [lp, lbits, lextra] = prefixOf(op.copy);
      emit(G, 256 + lp);
      bw.put(lextra, lbits);
      const [dp, dbits, dextra] = prefixOf(op.dist);
      emit(D, dp);
      bw.put(dextra, dbits);
    } else {
      emit(G, (op.lit >>> 8) & 255);
      emit(R, (op.lit >>> 16) & 255);
      emit(B, op.lit & 255);
      emit(A, op.lit >>> 24);
    }
  }
  return riff(bw.done());
}

// The RIFF container around a VP8L chunk.
function riff(vp8l) {
  const pad = vp8l.length & 1;
  const out = new Uint8Array(20 + vp8l.length + pad);
  const ascii = (s, at) => [...s].forEach((ch, i) => (out[at + i] = ch.charCodeAt(0)));
  const le32 = (v, at) => {
    out[at] = v & 255;
    out[at + 1] = (v >>> 8) & 255;
    out[at + 2] = (v >>> 16) & 255;
    out[at + 3] = (v >>> 24) & 255;
  };
  ascii('RIFF', 0); // i18n-ignore: file format tag
  le32(out.length - 8, 4);
  ascii('WEBPVP8L', 8); // i18n-ignore: file format tag
  le32(vp8l.length, 16);
  out.set(vp8l, 20);
  return out;
}
