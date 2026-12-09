// /partners: "Partners" in the header, the phone menu and the footer (English
// and Italian), the page (title, lead, the visible partners, "Become a
// partner"): each partner's row with its logo file, name, line and (only if
// it has one) "Visit website", and under it "On GigoMe:" with its member
// companies (logo or monogram, name read live, link to the company page),
// leaving out one that isn't approved or can't be read, without an error.
// That a partner that isn't visible never renders is checked in
// tests/unit/partners.test.mjs. The page fits at 320, 375, 768 and 1280px,
// and the header still fits at 768px with the extra link for every kind of
// account.
const { chromium } = require('./lib/browser.js');
const { mock, login } = require('./lib/mock.js');
const { emock, employerLogin } = require('./lib/emock.js');
const en = require('../../src/i18n/en.json');
const it = require('../../src/i18n/it.json');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const txt = (p, s) => p.innerText(s).catch(() => '');
const path = (p) => new URL(p.url()).pathname;
const desk = { viewport: { width: 1280, height: 900 } };
const phoneAt = (width, height = 640) => ({ viewport: { width, height }, isMobile: true, hasTouch: true });
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
const cutOff = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).filter((e) => {
  const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.left < -0.5 || r.right > innerWidth + 0.5;
}).map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 40)));
const setLang = (ctx, lang) => ctx.addInitScript((l) => { try { if (!localStorage.getItem('gigome-lang')) localStorage.setItem('gigome-lang', l); } catch {} }, lang);
const T = { en, it };

// The shipped partner and its member company (the company's row as the
// public company query returns it; the name is the mock's, read live).
const PARTNER_ID = 'filiera-agroalimentare';
const FRUTTETO = { id: 'd8416e92-3502-4edc-97fa-7d079b954721', name: 'Frutteto Garibaldi', status: 'approved', website: null, description: 'Fruit and vegetables.' };
const WEBP_HEX = '524946463600000057454250565038202a000000b001009d012a0200020001402625a00274ba0005d40000fea4d7ff3347f247e81741ff923bcf65f00000';
const row = (p) => p.locator(`.partner-row[data-partner="${PARTNER_ID}"]`);
const rtxt = (p, sel) => row(p).locator(sel).first().innerText().catch(() => '');
// The page has loaded its member companies (or given up on them).
const settled = (p) => p.waitForFunction(() => performance.getEntriesByType('resource').filter((r) => /\/rest\/v1\/companies/.test(r.name)).length > 0).then(() => p.waitForTimeout(300));

// The bar's links and buttons: on one line, inside the bar, not overlapping.
const barProblems = (p) => p.evaluate(() => {
  const bar = document.querySelector('.header-bar');
  const br = bar.getBoundingClientRect();
  const items = [...bar.querySelectorAll('.main-nav a, .header-actions > *')].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().width > 0);
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push('page wider than the screen');
  for (const e of items) {
    const r = e.getBoundingClientRect(); const name = e.textContent.trim();
    if (r.left < br.left - 0.5 || r.right > br.right + 0.5) out.push('outside the bar: ' + name);
    if (r.height > br.height) out.push('taller than the bar (wrapped?): ' + name);
    if (!e.matches('.header-user') && e.scrollWidth > e.clientWidth + 1) out.push('cut off: ' + name);
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].getBoundingClientRect(), b = items[j].getBoundingClientRect();
    if (a.right > b.left + 0.5 && b.right > a.left + 0.5 && a.bottom > b.top && b.bottom > a.top) out.push(`overlap: ${items[i].textContent.trim()} / ${items[j].textContent.trim()}`);
  }
  const user = bar.querySelector('.header-user');
  if (user && user.getBoundingClientRect().width < 40) out.push('the name has no room left');
  return out;
});

(async () => {
  const { PARTNERS } = await import('../../src/lib/partners.js');
  const partner = PARTNERS.find((x) => x.id === PARTNER_ID);
  ok(partner && partner.visible === true, 'Filiera Agroalimentare is in the list, visible');
  const b = await chromium.launch();

  // ---- Desktop, English: header and footer links, the page
  { const ctx = await b.newContext(desk); await mock(ctx); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(E + '/'); await p.waitForTimeout(400);
    const navs = await p.$$eval('.main-nav a', (as) => as.map((a) => a.textContent.trim() + '->' + a.getAttribute('href')));
    ok(navs.join(', ') === 'Jobs->/jobs, Partners->/partners, Post a job->/employers', 'header: Jobs, Partners, Post a job: ' + navs.join(', '));
    ok((await txt(p, '.site-footer a[href="/partners"]')) === 'Partners', 'footer: Partners');
    await p.click('.main-nav a[href="/partners"]'); await p.waitForSelector('.partners h1');
    ok(path(p) === '/partners' && (await txt(p, '.partners h1')) === 'Partners', 'the header link opens /partners');
    ok(await p.getAttribute('.main-nav a[href="/partners"]', 'aria-current') === 'page', 'Partners marked as the current page');
    ok((await p.title()) === 'Partners | GigoMe' && await p.getAttribute('link[rel=canonical]', 'href') === 'https://gigome.org/partners', 'title and canonical link');
    ok(await p.getAttribute('meta[name="description"]', 'content') === en['seo.partners.description'] && await p.locator('meta[name="robots"]').count() === 0, 'description, indexable');
    ok((await txt(p, '.partners .page-head .lead')) === "Organisations that help GigoMe reach students and employers in Milan. They don't run GigoMe.", 'the lead, in the tint band');
    // The partner's row: logo, name, line, website only if it has one.
    await settled(p);
    ok(await p.locator('.partner-row').count() === PARTNERS.filter((x) => x.visible === true).length, 'one row per visible partner');
    ok((await rtxt(p, '.partner-name')) === 'Filiera Agroalimentare', 'the name, as they write it');
    ok((await rtxt(p, '.partner-line')) === en['partners.filiera-agroalimentare'], 'the English line');
    const logo = row(p).locator('.partner-logo img');
    ok(await logo.getAttribute('src') === '/partners/filiera-agroalimentare.webp' && await logo.getAttribute('alt') === '', 'the logo is our own file, alt=""');
    await logo.scrollIntoViewIfNeeded();
    ok(await logo.evaluate((i) => i.complete && i.naturalWidth > 0), 'the logo file loads');
    const lb = await logo.boundingBox();
    ok(lb && lb.height <= 64.5 && lb.width <= 160.5, 'the logo at most 64px tall and 160px wide: ' + JSON.stringify(lb));
    ok(await logo.evaluate((i) => getComputedStyle(i).filter === 'none' && getComputedStyle(i).opacity === '1'), 'the logo is not filtered or faded');
    const visit = row(p).locator('.partner-visit');
    if (partner.url) ok(await visit.getAttribute('href') === partner.url && await visit.getAttribute('target') === '_blank' && await visit.getAttribute('rel') === 'noopener noreferrer', '"Visit website" opens the website in a new tab');
    else ok(await visit.count() === 0, 'no website given: no "Visit website"');
    // Its member company: not approved in this mock, so left out quietly.
    ok(await row(p).locator('.partner-members').count() === 0, 'a member company that can\'t be read is left out, and "On GigoMe:" with it');
    ok(!(await txt(p, 'main')).match(/error|went wrong|try again/i), 'no error shown');
    ok((await txt(p, '#partner-join-title')) === 'Become a partner', '"Become a partner"');
    const join = await txt(p, '.partner-join');
    ok(join.includes('Associations, student groups and business networks') && join.includes('hello@gigome.org'), 'who can write, and where');
    ok(await p.getAttribute('.partner-join a', 'href') === 'mailto:hello@gigome.org', 'hello@gigome.org is a mail link');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    // From the footer, too.
    await p.goto(E + '/safety'); await p.waitForSelector('.info h1');
    await p.click('.site-footer a[href="/partners"]'); await p.waitForSelector('.partners h1');
    ok(path(p) === '/partners', 'the footer link opens /partners');
    await ctx.close(); }

  // ---- Desktop, Italian
  { const ctx = await b.newContext(desk); await setLang(ctx, 'it'); await mock(ctx); const p = await ctx.newPage();
    await p.goto(E + '/partners'); await p.waitForSelector('.partners h1'); await p.waitForTimeout(300);
    ok((await txt(p, '.main-nav a[href="/partners"]')) === 'Partner' && (await txt(p, '.site-footer a[href="/partners"]')) === 'Partner', 'IT: "Partner" in the header and the footer');
    ok((await txt(p, '.partners h1')) === 'Partner' && (await p.title()) === 'Partner | GigoMe', 'IT: title');
    ok((await txt(p, '.partners .lead')) === it['partners.lead'] && (await txt(p, '#partner-join-title')) === 'Diventa partner', 'IT: lead and "Diventa partner"');
    await settled(p);
    ok((await rtxt(p, '.partner-name')) === 'Filiera Agroalimentare', 'IT: the name is never translated');
    ok((await rtxt(p, '.partner-line')) === it['partners.filiera-agroalimentare'], 'IT: the Italian line');
    ok(await row(p).locator('.partner-logo img').getAttribute('src') === '/partners/filiera-agroalimentare.webp', 'IT: the same logo');
    if (partner.url) ok((await rtxt(p, '.partner-visit')) === it['partners.visit'], 'IT: "Visita il sito"');
    else ok(await row(p).locator('.partner-visit').count() === 0, 'IT: no website, no link');
    await ctx.close(); }

  // ---- The member company, approved: "On GigoMe:" with its monogram and
  // name, a link to its company page. English and Italian.
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk); await setLang(ctx, lang);
    const log = await mock(ctx, { companies: [FRUTTETO] }); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(E + '/partners'); await p.waitForSelector('.partner-member');
    ok((await rtxt(p, '.partner-members-title')) === T[lang]['partners.members'], `${lang}: "${T[lang]['partners.members']}"`);
    const links = await row(p).locator('.partner-member-link').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.querySelector('.partner-member-name').textContent.trim()]));
    ok(JSON.stringify(links) === JSON.stringify([['/companies/' + FRUTTETO.id, 'Frutteto Garibaldi']]), `${lang}: Frutteto Garibaldi, linking to its page: ${JSON.stringify(links)}`);
    ok(await row(p).locator('.partner-member .monogram').count() === 1, `${lang}: no logo: its monogram`);
    ok((log.companyReads || []).every((sel) => !/contact_email/.test(sel)), `${lang}: the public company query, never the contact email`);
    ok(!(await rtxt(p, '.partner-members')).match(/\d+ (jobs?|offert)/i), `${lang}: no job count`);
    ok(errs.length === 0, `${lang}: no page errors: ` + errs.join('; '));
    if (lang === 'en') {
      await p.click('.partner-member-link'); await p.waitForSelector('.company-page h1, main h1');
      await p.waitForFunction(() => /Frutteto Garibaldi/.test(document.querySelector('main h1')?.textContent || ''));
      ok(path(p) === '/companies/' + FRUTTETO.id, 'the link opens its company page');
    }
    await ctx.close();
  }

  // ---- A rename shows by itself; a logo replaces the monogram.
  { const ctx = await b.newContext(desk);
    await mock(ctx, { companies: [{ ...FRUTTETO, name: 'Frutteto Garibaldi Bio' }], logos: { [FRUTTETO.id]: '\\x' + WEBP_HEX } }); const p = await ctx.newPage();
    await p.goto(E + '/partners'); await p.waitForSelector('.partner-member .company-logo img');
    ok((await txt(p, '.partner-member-name')) === 'Frutteto Garibaldi Bio', 'the name as it is on GigoMe now');
    ok(await p.locator('.partner-member .monogram').count() === 0, 'its logo instead of the monogram');
    await ctx.close(); }

  // ---- Not approved (pending, rejected), or the read fails: left out, no
  // error; an approved member still shows next to them.
  for (const [label, setup] of [
    ['pending', (ctx) => mock(ctx, { companies: [{ ...FRUTTETO, status: 'pending' }] })],
    ['rejected', (ctx) => mock(ctx, { companies: [{ ...FRUTTETO, status: 'rejected' }] })],
    ['read fails', async (ctx) => { await mock(ctx, { companies: [FRUTTETO] }); await ctx.route(/\/rest\/v1\/companies\?/, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' })); }]
  ]) {
    const ctx = await b.newContext(desk); await setup(ctx); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(E + '/partners'); await p.waitForSelector('.partner-row'); await settled(p);
    ok(await p.locator('.partner-member, .partner-members').count() === 0, `${label}: the member company is left out`);
    ok(await p.locator(`a[href="/companies/${FRUTTETO.id}"]`).count() === 0 && !(await txt(p, 'main')).includes('Frutteto'), `${label}: not named or linked`);
    ok(!(await txt(p, 'main')).match(/error|went wrong|try again|boom/i) && errs.length === 0, `${label}: no error shown`);
    ok((await rtxt(p, '.partner-name')) === 'Filiera Agroalimentare', `${label}: the partner row stays`);
    await ctx.close();
  }

  // ---- Phones: in the Menu panel, the page fits
  for (const lang of ['en', 'it']) {
    for (const width of [320, 375]) {
      const ctx = await b.newContext(phoneAt(width)); await setLang(ctx, lang); await mock(ctx, { companies: [FRUTTETO] }); const p = await ctx.newPage();
      await p.goto(E + '/'); await p.waitForTimeout(400);
      ok(await p.locator('.main-nav').isHidden(), `${lang} ${width}px: the bar's links are in the menu`);
      await p.click('#menu-btn');
      const link = p.locator('#menu-panel a[href="/partners"]');
      ok((await link.innerText()) === T[lang]['header.partners'], `${lang} ${width}px: the menu has "${T[lang]['header.partners']}"`);
      const items = await p.$$eval('#menu-panel > a', (as) => as.map((a) => a.getAttribute('href')));
      ok(items.join(',') === '/jobs,/partners,/employers', `${lang} ${width}px: menu order Jobs, Partners, Post a job: ${items.join(',')}`);
      await link.click(); await p.waitForSelector('.partners h1');
      ok(path(p) === '/partners' && await p.locator('#menu-panel').count() === 0, `${lang} ${width}px: opens /partners and closes the menu`);
      await settled(p);
      ok((await txt(p, '.partner-member-name')) === 'Frutteto Garibaldi', `${lang} ${width}px: Frutteto Garibaldi listed`);
      const cut = await cutOff(p, '.partners, .partners *, .site-header a, .site-header button');
      ok(cut.length === 0 && !(await sideways(p)), `${lang} ${width}px /partners: nothing cut off, no sideways scroll: ${cut.join(', ')}`);
      await ctx.close();
    }
  }

  // ---- The header at 768px (and 1280px) still fits with "Partners", for
  // visitors, students and companies, in English and Italian. Long names.
  for (const lang of ['en', 'it']) {
    for (const width of [768, 1280]) {
      const view = { viewport: { width, height: 800 } };
      { const ctx = await b.newContext(view); await setLang(ctx, lang); await mock(ctx, { companies: [FRUTTETO] }); const p = await ctx.newPage();
        await p.goto(E + '/partners'); await p.waitForSelector('.partner-member'); await p.waitForTimeout(300);
        const bad = await barProblems(p);
        ok(bad.length === 0, `${lang} ${width}px logged out: the header fits: ${bad.join('; ')}`);
        const cut = await cutOff(p, '.partners, .partners *');
        ok(cut.length === 0 && !(await sideways(p)), `${lang} ${width}px /partners: nothing cut off, no sideways scroll: ${cut.join(', ')}`);
        const lb = await p.locator('.partner-logo img').boundingBox();
        ok(lb && lb.height <= 64.5, `${lang} ${width}px: the logo at most 64px tall`);
        await ctx.close(); }
      { const ctx = await b.newContext(view); await mock(ctx, { fullName: 'Alessandra Mariagrazia Rossi-Bianchi' }); const p = await ctx.newPage();
        await p.goto(E + '/login?next=/partners'); await login(p);
        await p.evaluate((l) => localStorage.setItem('gigome-lang', l), lang);
        await p.goto(E + '/partners'); await p.waitForSelector('.partners h1'); await p.waitForTimeout(500);
        ok(await p.locator('.main-nav a[href="/saved"]').count() === 1 && await p.locator('.main-nav a[href="/partners"]').count() === 1, `${lang} ${width}px student: Partners and Saved jobs`);
        const bad = await barProblems(p);
        ok(bad.length === 0, `${lang} ${width}px student: the header fits: ${bad.join('; ')}`);
        await ctx.close(); }
      { const ctx = await b.newContext(view); await emock(ctx, { company: { name: 'Nebbia Coffee Bar Milano Centro', status: 'approved' } }); const p = await ctx.newPage();
        await employerLogin(p, E);
        await p.evaluate((l) => localStorage.setItem('gigome-lang', l), lang);
        await p.goto(E + '/partners'); await p.waitForSelector('.partners h1'); await p.waitForTimeout(500);
        ok(await p.locator('.main-nav a[href="/dashboard"]').count() === 1 && await p.locator('.main-nav a[href="/partners"]').count() === 1, `${lang} ${width}px company: Partners and Dashboard`);
        const bad = await barProblems(p);
        ok(bad.length === 0, `${lang} ${width}px company: the header fits: ${bad.join('; ')}`);
        await ctx.close(); }
    }
  }

  // ---- Sitemap (fetched, not opened: Chromium's XML viewer breaks the CSP)
  { const ctx = await b.newContext(desk);
    const s = await (await ctx.request.get(E + '/sitemap.xml')).text();
    ok(s.includes('<loc>https://gigome.org/partners</loc>'), '/partners in the sitemap');
    await ctx.close(); }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
