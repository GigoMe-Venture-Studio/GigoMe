// node --test tests/unit
// Company monograms (src/lib/monogram.js, src/styles/monogram.css): the
// letter, the tint picked from the name, and the letter's contrast on every
// tint (WCAG AA for normal text, 4.5:1).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MONOGRAM_TINTS, monogramLetter, monogramTint } from '../../src/lib/monogram.js';

const css = readFileSync(new URL('../../src/styles/monogram.css', import.meta.url), 'utf8');
const site = readFileSync(new URL('../../src/styles/site.css', import.meta.url), 'utf8');

test('the letter: the first letter or digit, in capitals', () => {
  assert.equal(monogramLetter('Nebbia Coffee Bar'), 'N');
  assert.equal(monogramLetter('caffè Lumetto'), 'C');
  assert.equal(monogramLetter('  élan studio'), 'É');
  assert.equal(monogramLetter('élan'), 'É', 'a decomposed accent is composed first');
  assert.equal(monogramLetter('3D Print Lab'), '3');
  assert.equal(monogramLetter('«Fintra»'), 'F');
  assert.equal(monogramLetter('(the) Bookshop'), 'T');
  assert.equal(monogramLetter('ßtudio'), 'ß', 'never two letters');
  assert.equal(monogramLetter('★'), '★', 'no letter: the first character');
  assert.equal(monogramLetter(''), '');
  assert.equal(monogramLetter(null), '');
});

test('the tint: always the same for the same name, one of the list', () => {
  for (const name of ['Nebbia Coffee Bar', 'Fintra', 'Caffè Lumetto', 'A', '']) {
    assert.ok(MONOGRAM_TINTS.includes(monogramTint(name)), name);
    assert.equal(monogramTint(name), monogramTint(name), name);
  }
  assert.equal(monogramTint('Nebbia Coffee Bar'), monogramTint('  nebbia   coffee bar '), 'spaces and case ignored');
  assert.equal(monogramTint('Caff\u00E8'), monogramTint('Caffe\u0300'), 'the same accent either way (composed or not)');
});

test('names spread over every tint', () => {
  const seen = new Map(MONOGRAM_TINTS.map((t) => [t, 0]));
  for (let i = 0; i < 500; i++) seen.set(monogramTint('Company ' + i), seen.get(monogramTint('Company ' + i)) + 1);
  for (const [tint, n] of seen) assert.ok(n > 500 / MONOGRAM_TINTS.length / 2, `${tint}: ${n} of 500`);
});

// WCAG 2 relative luminance and contrast ratio.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('every tint has its colours in monogram.css, letters at AA (4.5:1) or more', () => {
  for (const tint of MONOGRAM_TINTS) {
    const rule = css.match(new RegExp(`\\.monogram-${tint}\\s*\\{([^}]*)\\}`));
    assert.ok(rule, `.monogram-${tint} in monogram.css`);
    const bg = rule[1].match(/background:\s*(#[0-9A-Fa-f]{6})/)[1];
    const fg = rule[1].match(/[^-]color:\s*(#[0-9A-Fa-f]{6})/)[1];
    const ratio = contrast(bg, fg);
    assert.ok(ratio >= 4.5, `${tint}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
  }
});

test('the letters are graphite and the tints come from the palette', () => {
  const token = (name) => site.match(new RegExp(`--${name}:(#[0-9A-Fa-f]{6})`))[1].toUpperCase();
  const mix = (hex, share) => '#' + [1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * share).toString(16).padStart(2, '0')).join('').toUpperCase();
  const expected = {
    'purple-20': mix(token('purple'), 0.2), 'purple-40': mix(token('purple'), 0.4), 'purple-60': mix(token('purple'), 0.6),
    mist: token('mist'), 'slate-40': mix(token('slate'), 0.4)
  };
  for (const tint of MONOGRAM_TINTS) {
    const rule = css.match(new RegExp(`\\.monogram-${tint}\\s*\\{([^}]*)\\}`))[1];
    assert.equal(rule.match(/background:\s*(#[0-9A-Fa-f]{6})/)[1].toUpperCase(), expected[tint], tint + ' background');
    assert.equal(rule.match(/[^-]color:\s*(#[0-9A-Fa-f]{6})/)[1].toUpperCase(), token('graphite'), tint + ' letter');
  }
});
