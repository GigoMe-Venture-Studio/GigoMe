// node --test tests/unit
// /partners (src/lib/partners.js, src/pages/Partners.jsx): only partners
// marked visible: true are shown, and a visible partner is complete (a safe
// website, a logo file of our own, a description in both languages). A
// partner that isn't visible may still be a TODO.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PARTNERS, visiblePartners } from '../../src/lib/partners.js';
import { safeHttpUrl } from '../../src/lib/links.js';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const en = JSON.parse(read('src/i18n/en.json'));
const it = JSON.parse(read('src/i18n/it.json'));

// A made-up partner for the checks below, so they keep working whatever the
// shipped list holds (it may be empty).
const FIXTURE = { id: 'example-partner', name: 'Example Partner', url: 'https://example.org/', logo: '/partners/example-partner.png', visible: true };
const FIXTURE_TEXTS = { [`partners.${FIXTURE.id}`]: 'Helps students find their first job.' };
const fixtureOpts = { en: FIXTURE_TEXTS, it: FIXTURE_TEXTS, logoExists: (logo) => logo === FIXTURE.logo };

// What's wrong with a partner entry: the shape every entry needs (a logo
// path of our own, a line in both languages) and, for a visible one,
// everything the page shows (an https website, the logo file).
function problems(p, { en: enDict = en, it: itDict = it, logoExists = (logo) => existsSync(new URL('public' + logo, root)) } = {}) {
  const out = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id || '')) out.push('id');
  if (typeof p.visible !== 'boolean') out.push('visible is not true or false');
  if (!(typeof p.name === 'string' && p.name.trim())) out.push('name');
  if (!/^\/partners\/[a-z0-9-]+\.(png|webp|jpg|jpeg|svg)$/.test(p.logo || '')) out.push('logo is not our own file in public/partners/');
  for (const [lang, dict] of [['en', enDict], ['it', itDict]]) if (!dict[`partners.${p.id}`]) out.push(`no partners.${p.id} in ${lang}.json`);
  if (p.visible === true) {
    if (!(safeHttpUrl(p.url) && String(p.url).startsWith('https://'))) out.push('website ' + p.url);
    if (!logoExists(p.logo)) out.push('no file public' + p.logo);
  }
  return out;
}

test('visiblePartners() keeps only partners with visible: true', () => {
  const list = [
    { ...FIXTURE },
    { id: 'b', visible: false },
    { id: 'c' },
    { id: 'd', visible: 'true' },
    { id: 'e', visible: 1 },
    null,
    { id: 'f', visible: true }
  ];
  assert.deepEqual(visiblePartners(list).map((p) => p.id), ['example-partner', 'f']);
  assert.deepEqual(visiblePartners([]), []);
  assert.deepEqual(visiblePartners(undefined).map((p) => p.id), visiblePartners(PARTNERS).map((p) => p.id), 'defaults to the shipped list');
  assert.deepEqual(visiblePartners(null), []);
  assert.deepEqual(visiblePartners([{ ...FIXTURE, visible: false }]), [], 'a partner set back to visible: false disappears');
});

test('the checks pass a complete partner and catch each missing piece', () => {
  assert.deepEqual(problems(FIXTURE, fixtureOpts), []);
  const broken = (change, opts = fixtureOpts) => problems({ ...FIXTURE, ...change }, opts);
  assert.ok(broken({ url: 'http://example.org/' }).some((m) => m.startsWith('website')), 'not https');
  assert.ok(broken({ url: '' }).some((m) => m.startsWith('website')), 'no website');
  assert.ok(broken({ url: 'javascript:alert(1)' }).some((m) => m.startsWith('website')), 'not a web address');
  assert.ok(broken({ logo: '/partners/other.png' }).some((m) => m.startsWith('no file')), 'no logo file');
  assert.ok(broken({ logo: 'https://example.org/logo.png' }).some((m) => m.startsWith('logo')), 'a logo on another host');
  assert.ok(broken({ name: ' ' }).includes('name'), 'no name');
  assert.ok(broken({ id: 'Example Partner' }).includes('id'), 'a bad id');
  assert.ok(broken({ visible: 'yes' }).includes('visible is not true or false'), 'visible not a boolean');
  assert.ok(broken({}, { ...fixtureOpts, it: {} }).includes('no partners.example-partner in it.json'), 'no Italian line');
  assert.ok(broken({}, { ...fixtureOpts, en: {} }).includes('no partners.example-partner in en.json'), 'no English line');
  // A partner that isn't visible yet may still lack its website and logo file.
  assert.deepEqual(broken({ visible: false, url: '', logo: '/partners/other.png' }), []);
});

test('every shipped partner passes the checks (the list may be empty)', () => {
  const ids = PARTNERS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const p of PARTNERS) assert.deepEqual(problems(p), [], p.id);
});

test('the page shows the logo as supplied and opens websites safely', () => {
  const page = read('src/pages/Partners.jsx');
  assert.match(page, /visiblePartners\(\)/, 'renders only the visible partners');
  assert.match(page, /safeHttpUrl\(partner\.url\)/, 'websites go through safeHttpUrl');
  assert.match(page, /target="_blank"\s+rel="noopener noreferrer"/, 'a new tab, without telling them where from');
  const css = read('src/styles/partners.css');
  assert.doesNotMatch(css, /\bfilter\s*:|mix-blend-mode|opacity\s*:|grayscale/, 'logos are never recoloured or filtered');
  assert.match(css, /max-height:\s*64px/, 'at most 64px tall');
});

test('/partners is in the sitemap, PAGES and the review script', () => {
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/gigome\.org\/partners<\/loc>/);
  assert.match(read('src/lib/seo.js'), /\['\/partners', 'partners', true\]/);
  assert.match(read('scripts/i18n-review.mjs'), /\^partners/);
});
