// node --test tests/unit
// GigoMe's LinkedIn and Instagram pages: set once in src/lib/social.js (the
// footer's icon links) and repeated as "sameAs" in index.html's WebSite
// JSON-LD, which is static. The two must always say the same.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SOCIAL_LINKS } from '../../src/lib/social.js';

const root = new URL('../../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');

test('index.html lists exactly the social pages in src/lib/social.js as sameAs', () => {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const site = blocks.filter((b) => b['@type'] === 'WebSite');
  assert.equal(site.length, 1, 'one WebSite block');
  assert.deepEqual(site[0].sameAs, SOCIAL_LINKS.map((s) => s.url));
});

test('the social links are plain https addresses on LinkedIn and Instagram', () => {
  assert.deepEqual(SOCIAL_LINKS.map((s) => s.key), ['linkedin', 'instagram']);
  for (const { key, url } of SOCIAL_LINKS) {
    const u = new URL(url);
    assert.equal(u.protocol, 'https:', url);
    assert.equal(u.hostname, key === 'linkedin' ? 'www.linkedin.com' : 'www.instagram.com', url);
    assert.ok(!u.search && !u.hash, 'no tracking parameters: ' + url);
  }
});

test('the footer opens them in a new tab without telling them where from', () => {
  const footer = readFileSync(new URL('src/components/SiteFooter.jsx', root), 'utf8');
  assert.match(footer, /href=\{url\} target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(footer, /linkedin\.com|instagram\.com/, 'addresses only in src/lib/social.js');
});
