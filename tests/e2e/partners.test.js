// /partners: "Partners" in the header, the phone menu and the footer (English
// and Italian), the page (title, lead, "Become a partner"), a partner that
// isn't visible yet never shows up (not its name, its line or its logo, not
// even as a request), and the header still fits at 768px with the extra
// link for every kind of account.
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

// The hidden partner (src/lib/partners.js, visible: false).
const HIDDEN_ID = 'confcommercio-agroalimentare';
const HIDDEN = [/confcommercio/i, /agroalimentare/i, new RegExp(`/partners/${HIDDEN_ID}`)];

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
  const b = await chromium.launch();

  // ---- Desktop, English: header and footer links, the page
  { const ctx = await b.newContext(desk); await mock(ctx); const p = await ctx.newPage();
    const urls = []; p.on('request', (r) => urls.push(r.url()));
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(E + '/'); await p.waitForTimeout(400);
    const navs = await p.$$eval('.main-nav a', (as) => as.map((a) => a.textContent.trim() + '->' + a.getAttribute('href')));
    ok(navs.join(', ') === 'Jobs->/jobs, Partners->/partners, For employers->/employers', 'header: Jobs, Partners, For employers: ' + navs.join(', '));
    ok((await txt(p, '.site-footer a[href="/partners"]')) === 'Partners', 'footer: Partners');
    await p.click('.main-nav a[href="/partners"]'); await p.waitForSelector('.partners h1');
    ok(path(p) === '/partners' && (await txt(p, '.partners h1')) === 'Partners', 'the header link opens /partners');
    ok(await p.getAttribute('.main-nav a[href="/partners"]', 'aria-current') === 'page', 'Partners marked as the current page');
    ok((await p.title()) === 'Partners | GigoMe' && await p.getAttribute('link[rel=canonical]', 'href') === 'https://gigome.org/partners', 'title and canonical link');
    ok(await p.getAttribute('meta[name="description"]', 'content') === en['seo.partners.description'] && await p.locator('meta[name="robots"]').count() === 0, 'description, indexable');
    ok((await txt(p, '.partners .page-head .lead')) === "Organisations that help GigoMe reach students and employers in Milan. They don't run GigoMe.", 'the lead, in the tint band');
    ok(await p.locator('.partner-row').count() === 0 && await p.locator('.partner-list').count() === 0, 'no visible partner yet: no rows, no empty list');
    ok((await txt(p, '#partner-join-title')) === 'Become a partner', '"Become a partner"');
    const join = await txt(p, '.partner-join');
    ok(join.includes('Associations, student groups and business networks') && join.includes('hello@gigome.org'), 'who can write, and where');
    ok(await p.getAttribute('.partner-join a', 'href') === 'mailto:hello@gigome.org', 'hello@gigome.org is a mail link');
    // The hidden partner: nowhere on the page, nothing requested for it.
    const html = await p.content();
    for (const re of HIDDEN) ok(!re.test(html), 'hidden partner not on the page: ' + re);
    for (const lang of ['en', 'it']) ok(!html.includes(T[lang][`partners.${HIDDEN_ID}`]), `hidden partner's line (${lang}) not on the page`);
    ok(!urls.some((u) => HIDDEN.some((re) => re.test(u))), 'nothing requested for the hidden partner: ' + urls.filter((u) => /partners\//.test(u)).join(', '));
    ok(await p.locator('.partners img').count() === 0, 'no logo at all');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    // From the footer, too.
    await p.goto(E + '/safety'); await p.waitForSelector('.info h1');
    await p.click('.site-footer a[href="/partners"]'); await p.waitForSelector('.partners h1');
    ok(path(p) === '/partners', 'the footer link opens /partners');
    await ctx.close(); }

  // ---- Desktop, Italian
  { const ctx = await b.newContext(desk); await setLang(ctx, 'it'); await mock(ctx); const p = await ctx.newPage();
    const urls = []; p.on('request', (r) => urls.push(r.url()));
    await p.goto(E + '/partners'); await p.waitForSelector('.partners h1'); await p.waitForTimeout(300);
    ok((await txt(p, '.main-nav a[href="/partners"]')) === 'Partner' && (await txt(p, '.site-footer a[href="/partners"]')) === 'Partner', 'IT: "Partner" in the header and the footer');
    ok((await txt(p, '.partners h1')) === 'Partner' && (await p.title()) === 'Partner | GigoMe', 'IT: title');
    ok((await txt(p, '.partners .lead')) === it['partners.lead'] && (await txt(p, '#partner-join-title')) === 'Diventa partner', 'IT: lead and "Diventa partner"');
    const html = await p.content();
    ok(!HIDDEN.some((re) => re.test(html)) && !html.includes(it[`partners.${HIDDEN_ID}`]) && !urls.some((u) => HIDDEN.some((re) => re.test(u))), 'IT: nothing about the hidden partner');
    await ctx.close(); }

  // ---- Phones: in the Menu panel, the page fits
  for (const lang of ['en', 'it']) {
    for (const width of [320, 375]) {
      const ctx = await b.newContext(phoneAt(width)); await setLang(ctx, lang); await mock(ctx); const p = await ctx.newPage();
      await p.goto(E + '/'); await p.waitForTimeout(400);
      ok(await p.locator('.main-nav').isHidden(), `${lang} ${width}px: the bar's links are in the menu`);
      await p.click('#menu-btn');
      const link = p.locator('#menu-panel a[href="/partners"]');
      ok((await link.innerText()) === T[lang]['header.partners'], `${lang} ${width}px: the menu has "${T[lang]['header.partners']}"`);
      const items = await p.$$eval('#menu-panel > a', (as) => as.map((a) => a.getAttribute('href')));
      ok(items.join(',') === '/jobs,/partners,/employers', `${lang} ${width}px: menu order Jobs, Partners, For employers: ${items.join(',')}`);
      await link.click(); await p.waitForSelector('.partners h1');
      ok(path(p) === '/partners' && await p.locator('#menu-panel').count() === 0, `${lang} ${width}px: opens /partners and closes the menu`);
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
      { const ctx = await b.newContext(view); await setLang(ctx, lang); await mock(ctx); const p = await ctx.newPage();
        await p.goto(E + '/partners'); await p.waitForSelector('.partners h1'); await p.waitForTimeout(300);
        const bad = await barProblems(p);
        ok(bad.length === 0, `${lang} ${width}px logged out: the header fits: ${bad.join('; ')}`);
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
