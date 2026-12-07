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

test('visiblePartners() keeps only partners with visible: true', () => {
  const list = [
    { id: 'a', visible: true },
    { id: 'b', visible: false },
    { id: 'c' },
    { id: 'd', visible: 'true' },
    { id: 'e', visible: 1 },
    null,
    { id: 'f', visible: true }
  ];
  assert.deepEqual(visiblePartners(list).map((p) => p.id), ['a', 'f']);
  assert.deepEqual(visiblePartners([]), []);
  assert.deepEqual(visiblePartners(undefined).map((p) => p.id), visiblePartners(PARTNERS).map((p) => p.id), 'defaults to the shipped list');
  assert.deepEqual(visiblePartners(null), []);
});

test('Confcommercio Agroalimentare is listed but hidden until it gives written permission', () => {
  const c = PARTNERS.find((p) => p.id === 'confcommercio-agroalimentare');
  assert.ok(c, 'the entry exists');
  assert.equal(c.visible, false);
  assert.ok(!visiblePartners().some((p) => p.id === c.id), 'not shown');
  assert.match(read('src/lib/partners.js'), /TODO/, 'with a TODO for its details');
});

test('every partner has a unique id, a name, a logo path under /partners/ and a description in both languages', () => {
  const ids = PARTNERS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const p of PARTNERS) {
    assert.match(p.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'id: ' + p.id);
    assert.equal(typeof p.visible, 'boolean', p.id + ': visible is true or false');
    assert.ok(typeof p.name === 'string' && p.name.trim(), p.id + ': name');
    assert.match(p.logo, /^\/partners\/[a-z0-9-]+\.(png|webp|jpg|jpeg|svg)$/, p.id + ': the logo is our own file in public/partners/, never another host');
    for (const [lang, dict] of [['en', en], ['it', it]]) {
      assert.ok(dict[`partners.${p.id}`], `${p.id}: partners.${p.id} in ${lang}.json`);
    }
  }
});

test('a visible partner is complete: https website, logo file present', () => {
  for (const p of visiblePartners()) {
    assert.ok(safeHttpUrl(p.url) && p.url.startsWith('https://'), p.id + ': website ' + p.url);
    assert.ok(existsSync(new URL('public' + p.logo, root)), p.id + ': public' + p.logo + ' exists');
  }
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
