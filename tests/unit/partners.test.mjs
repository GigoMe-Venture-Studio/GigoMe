// node --test tests/unit
// /partners (src/lib/partners.js, src/pages/Partners.jsx): only partners
// marked visible: true are shown, and a visible partner is complete (a logo
// file of our own, a description in both languages, and an https website if
// it has one). Member companies are company ids. A partner that isn't visible
// may still be a TODO.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PARTNERS, memberIds, visiblePartners } from '../../src/lib/partners.js';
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
// everything the page shows (the logo file, an https website if one is
// given). members, when there, is a list of company ids.
function problems(p, { en: enDict = en, it: itDict = it, logoExists = (logo) => existsSync(new URL('public' + logo, root)) } = {}) {
  const out = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id || '')) out.push('id');
  if (typeof p.visible !== 'boolean') out.push('visible is not true or false');
  if (!(typeof p.name === 'string' && p.name.trim())) out.push('name');
  if (!/^\/partners\/[a-z0-9-]+\.(png|webp|jpg|jpeg|svg)$/.test(p.logo || '')) out.push('logo is not our own file in public/partners/');
  for (const [lang, dict] of [['en', enDict], ['it', itDict]]) if (!dict[`partners.${p.id}`]) out.push(`no partners.${p.id} in ${lang}.json`);
  if (p.url !== undefined && typeof p.url !== 'string') out.push('website is not text');
  if (p.members !== undefined) {
    if (!Array.isArray(p.members)) out.push('members is not a list');
    else if (memberIds(p).length !== p.members.length) out.push('members: not company ids, or one twice');
  }
  if (p.visible === true) {
    const url = typeof p.url === 'string' ? p.url.trim() : '';
    if (url && !(safeHttpUrl(url) && url.startsWith('https://'))) out.push('website ' + p.url);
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
  // No website is fine: the row then has no "Visit website".
  assert.deepEqual(broken({ url: '' }), [], 'no website (empty)');
  assert.deepEqual(broken({ url: undefined }), [], 'no website (left out)');
  assert.ok(broken({ url: 'example.org' }).some((m) => m.startsWith('website')), 'a website without https://');
  assert.ok(broken({ url: 42 }).includes('website is not text'), 'a website that is not text');
  // Members: company ids, each once.
  const CO = 'd8416e92-3502-4edc-97fa-7d079b954721';
  assert.deepEqual(broken({ members: [CO] }), [], 'one member');
  assert.deepEqual(broken({ members: [] }), [], 'no members');
  assert.ok(broken({ members: CO }).includes('members is not a list'), 'members not a list');
  assert.ok(broken({ members: ['Frutteto Garibaldi'] }).some((m) => m.startsWith('members:')), 'a name, not an id');
  assert.ok(broken({ members: [CO, CO] }).some((m) => m.startsWith('members:')), 'a member twice');
  assert.ok(broken({ url: 'javascript:alert(1)' }).some((m) => m.startsWith('website')), 'not a web address');
  assert.ok(broken({ logo: '/partners/other.png' }).some((m) => m.startsWith('no file')), 'no logo file');
  assert.ok(broken({ logo: 'https://example.org/logo.png' }).some((m) => m.startsWith('logo')), 'a logo on another host');
  assert.ok(broken({ name: ' ' }).includes('name'), 'no name');
  assert.ok(broken({ id: 'Example Partner' }).includes('id'), 'a bad id');
  assert.ok(broken({ visible: 'yes' }).includes('visible is not true or false'), 'visible not a boolean');
  assert.ok(broken({}, { ...fixtureOpts, it: {} }).includes('no partners.example-partner in it.json'), 'no Italian line');
  assert.ok(broken({}, { ...fixtureOpts, en: {} }).includes('no partners.example-partner in en.json'), 'no English line');
  // A partner that isn't visible yet may still lack its logo file.
  assert.deepEqual(broken({ visible: false, url: '', logo: '/partners/other.png' }), []);
});

test('memberIds() keeps well-formed company ids, each once, in order', () => {
  const a = 'd8416e92-3502-4edc-97fa-7d079b954721', b = 'c0000000-0000-4000-8000-000000000001';
  assert.deepEqual(memberIds({ members: [b, a, b] }), [b, a]);
  assert.deepEqual(memberIds({ members: ['x', 1, null, a, ' ' + b] }), [a]);
  assert.deepEqual(memberIds({}), []);
  assert.deepEqual(memberIds({ members: a }), []);
  assert.deepEqual(memberIds(null), []);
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
  assert.match(page, /\{href && \(/, '"Visit website" only when there is a website');
  assert.match(page, /fetchCompany\(id\)/, 'member names read live with the public company query');
  const css = read('src/styles/partners.css');
  assert.doesNotMatch(css, /\bfilter\s*:|mix-blend-mode|opacity\s*:|grayscale/, 'logos are never recoloured or filtered');
  assert.match(css, /max-height:\s*64px/, 'at most 64px tall');
});

test('/partners is in the sitemap, PAGES and the review script', () => {
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/gigome\.org\/partners<\/loc>/);
  assert.match(read('src/lib/seo.js'), /\['\/partners', 'partners', true\]/);
  assert.match(read('scripts/i18n-review.mjs'), /\^partners/);
});
