// Text contrast: every text colour and background pair the CSS uses is at
// least 4.5:1 (WCAG AA). The colours are read from the tokens in site.css, so
// a token change that breaks a pair fails here. A new pair in the CSS gets a
// line in PAIRS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const site = readFileSync(new URL('../../src/styles/site.css', import.meta.url), 'utf8');
const token = (name) => {
  const m = site.match(new RegExp(`--${name}:(#[0-9A-Fa-f]{6})`));
  assert.ok(m, `--${name} in site.css`);
  return m[1];
};
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [text, background, where]
const PAIRS = [
  ['graphite', 'white', 'body text, cards, dialogs'],
  ['graphite', 'tint', 'text in the hero and bands, neutral tags'],
  ['slate', 'white', 'secondary text'],
  ['slate', 'tint', 'hero subline and lead, band leads'],
  ['plum', 'tint', 'the hero accent word'],
  ['plum', 'white', 'pay on cards, secondary buttons'],
  ['white', 'purple', 'primary buttons'],
  ['white', 'plum', 'header bar links, footer, route stop numbers, primary button hover'],
  ['graphite', 'white', 'the header login pill'],
  ['graphite', 'lilac', '"No Italian needed", selected chips, pill hover'],
  ['lilac', 'plum', 'nothing smaller than an underline, but kept readable'],
  ['graphite', 'gold', '"New", the saved-jobs badge'],
  ['error', 'white', 'form errors'],
  ['error', 'tint', 'form errors in a band'],
  ['slate', 'tint', 'disabled primary buttons']
];

test('every text and background pair is at least 4.5:1', () => {
  for (const [fg, bg, where] of PAIRS) {
    const r = contrast(token(fg), token(bg));
    assert.ok(r >= 4.5, `${fg} on ${bg} (${where}): ${r.toFixed(2)}:1`);
  }
});

test('the old purples are gone from the CSS', () => {
  assert.ok(!/A46BD6|A8A2E6/i.test(site), 'site.css has no #A46BD6 or #A8A2E6');
});
