// The design rules (CLAUDE.md, "Design rules"): patterns that make a site look
// generated stay out. Scans src/styles/*.css, the .jsx files and the
// translation files and names the file and line of anything that breaks one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const walk = (dir, ext) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(join(dir, d.name), ext) : d.name.endsWith(ext) ? [join(dir, d.name)] : []);

const CSS = walk('src/styles', '.css');
const JSX = walk('src', '.jsx');

// Colours written outside the token block in site.css, each with its reason.
const COLOUR_EXCEPTIONS = [
  // Company monograms: monogram.test.mjs checks each is the exact palette mix
  // it says (white with the purple or slate) and the letter's contrast.
  { file: 'src/styles/monogram.css', why: 'monogram tints, checked as palette mixes by monogram.test.mjs' },
  // index.html's message when JavaScript is off has no tokens to use.
  { file: 'src/styles/site.css', match: /\.noscript/, why: 'the no-JavaScript message' }
];
// Box shadows other than var(--float) and focus rings, each with its reason.
const SHADOW_EXCEPTIONS = [
  { file: 'src/styles/jobs.css', match: /\.you-dot/, why: 'the map\'s "You are here" dot: a halo so it reads on any tile' }
];

// Lines of a file with their numbers, comments blanked out (CSS and JS).
function lines(file) {
  const text = read(file).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return text.split('\n').map((l, i) => ({ n: i + 1, l: file.endsWith('.jsx') ? l.replace(/\/\/.*$/, '') : l }));
}

// The CSS rule (selector) each line belongs to.
function withSelectors(file) {
  let sel = '';
  return lines(file).map(({ n, l }) => {
    const open = l.lastIndexOf('{');
    if (open >= 0) sel = l.slice(0, open).trim() || sel;
    return { n, l, sel: open >= 0 ? l.slice(0, open).trim() : sel };
  });
}

function tokenBlock() {
  const s = read('src/styles/site.css');
  const start = s.indexOf(':root{');
  return [s.slice(0, start).split('\n').length, s.slice(0, s.indexOf('\n}', start)).split('\n').length + 1];
}

const found = [];
const flag = (file, n, what) => found.push(`${file}:${n}: ${what}`);

test('CSS: no gradients, blur, uppercase, keyframes, hover movement, stray fonts, colours or shadows', () => {
  found.length = 0;
  const [tokStart, tokEnd] = tokenBlock();
  for (const file of CSS) {
    for (const { n, l, sel } of withSelectors(file)) {
      if (/gradient\(/.test(l)) flag(file, n, 'gradient');
      if (/backdrop-filter/.test(l)) flag(file, n, 'backdrop-filter');
      if (/text-transform:\s*uppercase/.test(l)) flag(file, n, 'text-transform: uppercase');
      if (/@keyframes/.test(l)) flag(file, n, '@keyframes');
      if (/:hover/.test(sel) && /\b(transform|scale|translate|rotate)\s*:/.test(l)) flag(file, n, 'movement on hover');
      const ff = l.match(/font-family:\s*([^;}]*)/);
      if (ff && !/^var\(--font(-display)?\)$/.test(ff[1].trim()) && !(file.endsWith('site.css') && /\.noscript/.test(l))) flag(file, n, 'font-family other than the two tokens: ' + ff[1]);
      const fs = l.match(/(?:^|[;{\s])font:\s*([^;}]*)/);
      if (fs && !/var\(--font(-display)?\)|inherit/.test(fs[1])) flag(file, n, 'font shorthand without a font token: ' + fs[1]);
      const inTokens = file.endsWith('site.css') && n >= tokStart && n <= tokEnd;
      if (!inTokens && /#[0-9A-Fa-f]{3,8}\b|\b(rgba?|hsla?)\(/.test(l)) {
        const ok = COLOUR_EXCEPTIONS.some((x) => x.file === file && (!x.match || x.match.test(l) || x.match.test(sel)));
        if (!ok) flag(file, n, 'colour outside the tokens: ' + l.trim());
      }
      const sh = l.match(/box-shadow:\s*([^;}]*)/);
      if (sh && !inTokens) {
        const v = sh[1].trim();
        const ok = v === 'var(--float)' || v === 'none' || SHADOW_EXCEPTIONS.some((x) => x.file === file && (x.match.test(l) || x.match.test(sel)));
        if (!ok) flag(file, n, 'box-shadow other than var(--float): ' + v);
      }
    }
  }
  assert.deepEqual(found, []);
});

const BANNED_FONTS = /\b(Inter|Roboto|Geist|Space Grotesk|Instrument Serif|Fraunces|Syne)\b/;

test('No banned fonts anywhere, no inline colours or gradients in the .jsx files', () => {
  found.length = 0;
  for (const file of [...CSS, ...JSX, 'index.html']) {
    for (const { n, l } of lines(file)) {
      if (/font/i.test(l) && BANNED_FONTS.test(l)) flag(file, n, 'banned font');
    }
  }
  for (const file of JSX) {
    for (const { n, l } of lines(file)) {
      if (/gradient\(/.test(l)) flag(file, n, 'gradient');
      if (/style=\{\{[^}]*(#[0-9A-Fa-f]{3,8}\b|rgba?\()/.test(l)) flag(file, n, 'inline colour');
    }
  }
  assert.deepEqual(found, []);
});

test('Translations: no arrows (→ › ») added to links or buttons', () => {
  found.length = 0;
  for (const lang of ['en', 'it']) {
    const file = `src/i18n/${lang}.json`;
    read(file).split('\n').forEach((l, i) => { if (/[→›»]/.test(l)) flag(file, i + 1, 'arrow character'); });
  }
  assert.deepEqual(found, []);
});

// "No coloured stripes on card edges": a filled box (a background) with a thick
// left or right border. A quote's line (no background) is fine.
test('CSS: no coloured stripe on the edge of a filled box', () => {
  const bad = [];
  for (const file of CSS) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = m[2];
      const filled = /(^|[;\s])background(-color)?\s*:\s*(?!none|transparent)/.test(body);
      const stripe = /border-(left|right|inline-start|inline-end)\s*:\s*([2-9]|\d{2,})(\.\d+)?px\s+solid/.test(body);
      if (filled && stripe) bad.push(`${file}:${text.slice(0, m.index + m[1].length).split('\n').length}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(bad, [], 'filled boxes with a stripe on one edge:\n' + bad.join('\n'));
});
