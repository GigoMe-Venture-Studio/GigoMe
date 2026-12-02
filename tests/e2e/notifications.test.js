// The number on "Saved jobs" (new jobs for the student's saved searches,
// src/lib/newMatches.js) and the "Save this search" hint on /jobs.
const { OUT, chromium } = require('./lib/browser.js');
const { mock, login, JOBS, ago } = require('./lib/mock.js');
const { emock, employerLogin } = require('./lib/emock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const txt = (p, s) => p.innerText(s).catch(() => '');
const desk = { viewport: { width: 1280, height: 900 } };
const phone = { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true };
async function ctxWith(b, dev, mopts = {}) {
  const ctx = await b.newContext(dev); const log = await mock(ctx, mopts); await stubMap(ctx, log);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  return { ctx, p, log, errs };
}
const NAV = '.main-nav a[href="/saved"]';
const badge = (p, scope = NAV) => p.locator(scope + ' .nav-badge').innerText().catch(() => '');
// Mock jobs' publication (lib/mock.js): Weekend barista 0.5 days ago (Porta
// Venezia, weekends), Finance assistant 5 (remote), Event host 2, Remote
// researcher 10 (remote), English tutor 4, Social media helper 6 (remote,
// "BARISTA" in its description).
const SEARCHES = [
  { id: 's1', name: 'Barista', params: 'q=barista', created_at: ago(9), last_seen_at: ago(1) },
  { id: 's2', name: 'Porta Venezia weekends', params: 'area=3&when=weekends', created_at: ago(9), last_seen_at: ago(1) },
  { id: 's3', name: 'Remote', params: 'remote=yes', created_at: ago(9), last_seen_at: ago(7) }
];
const countAsks = (log) => (log.counts || []).filter((s) => new URLSearchParams(s).get('or'));

(async () => {
  const b = await chromium.launch();

  // ---- The count: each new job once, however many searches it matches
  { const { ctx, p, log, errs } = await ctxWith(b, desk, { searches: SEARCHES });
    await p.goto(E + '/login'); await login(p); await p.waitForSelector(NAV + ' .nav-badge');
    ok((await badge(p)) === '3', 'barista (new for two searches) once, plus two new remote jobs: 3, not 4: ' + await badge(p));
    ok(await p.getAttribute(NAV, 'aria-label') === 'Saved jobs, 3 new' && await p.getByRole('link', { name: 'Saved jobs, 3 new' }).count() === 1, 'its name for screen readers: "Saved jobs, 3 new"');
    ok(await p.getAttribute(NAV + ' .nav-badge', 'aria-hidden') === 'true', 'the number itself is hidden from screen readers (the name says it)');
    const asks = countAsks(log);
    ok(log.searchReq.filter((x) => x.method === 'GET').length === 1 && asks.length === 1, 'two requests: the searches, then one count for all three (' + asks.length + ' counts)');
    const or = new URLSearchParams(asks[0] || '').get('or') || '';
    ok((or.match(/and\(/g) || []).length === 3 && /published_at\.gt\."/.test(or) && /status=eq\.published/.test(asks[0]) && /companies\.status=eq\.approved/.test(asks[0]), 'live jobs, one and() per search with its own "published after": ' + or.slice(0, 120));
    const bg = await p.$eval(NAV + ' .nav-badge', (e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, color: s.color }; });
    ok(bg.bg === 'rgb(255, 215, 0)' && bg.color === 'rgb(29, 27, 46)', 'gold like "New", graphite digits: ' + JSON.stringify(bg));
    ok(!(await p.locator('#menu-btn').isVisible()), 'desktop: no Menu button, so no dot');
    await p.locator('.site-header').screenshot({ path: OUT + '/badge-header.png' });
    // Moving around: asked once per page load
    await p.click('.main-nav a[href="/jobs"]'); await p.waitForSelector('.job-list .role-row'); await p.click('.site-logo'); await p.waitForTimeout(500);
    ok(countAsks(log).length === 1 && (await badge(p)) === '3', 'other pages: not asked again');
    // /saved: the counts per search, as before (they add up to more: the barista job is in two)
    await p.click(NAV); await p.waitForSelector('#saved-searches .saved-row'); await p.waitForTimeout(500);
    const rows = await p.$$eval('#saved-searches .saved-row', (e) => e.map((x) => x.innerText));
    ok(rows.length === 3 && rows[0].includes('1 new') && rows[1].includes('1 new') && rows[2].includes('2 new'), '/saved: 1, 1 and 2 new, as before: ' + JSON.stringify(rows.map((r) => r.split('\n').pop())));
    ok((await badge(p)) === '3' && await p.getAttribute(NAV, 'aria-current') === 'page', 'visiting /saved alone doesn\'t clear it');
    // Opening a search marks it seen; leaving /saved asks again
    await p.click('#saved-searches a:has-text("Remote")'); await p.waitForTimeout(1200);
    ok(log.searchReq.some((x) => x.method === 'PATCH' && x.search === '?id=eq.s3'), 'opening "Remote" marks it seen');
    ok((await badge(p)) === '1' && await p.getAttribute(NAV, 'aria-label') === 'Saved jobs, 1 new', 'after /saved: only the barista job is left: ' + await badge(p));
    ok(countAsks(log).length === 2, 'asked once more after /saved: ' + countAsks(log).length);
    // Deleting a search updates it at once
    await p.goto(E + '/saved'); await p.waitForSelector('#saved-searches .saved-row');
    await p.click('button[aria-label="Delete the saved search Barista"]'); await p.waitForTimeout(500);
    ok((await badge(p)) === '1', 'one of the two searches with the barista job deleted: still 1');
    await p.click('button[aria-label="Delete the saved search Porta Venezia weekends"]'); await p.waitForTimeout(700);
    ok(await p.locator(NAV + ' .nav-badge').count() === 0 && await p.getAttribute(NAV, 'aria-label') === null && (await txt(p, NAV)) === 'Saved jobs', 'nothing new left: no badge, just "Saved jobs"');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }

  // ---- 0 shows nothing; no searches: no count asked at all
  { const seen = SEARCHES.map((s) => ({ ...s, last_seen_at: new Date().toISOString() }));
    const { ctx, p, log } = await ctxWith(b, desk, { searches: seen });
    await p.goto(E + '/login'); await login(p); await p.waitForSelector(NAV); await p.waitForTimeout(800);
    ok(countAsks(log).length === 1 && await p.locator('.nav-badge').count() === 0 && await p.getAttribute(NAV, 'aria-label') === null, '0 new: no badge, the usual name');
    await ctx.close(); }
  { const { ctx, p, log } = await ctxWith(b, desk, {});
    await p.goto(E + '/login'); await login(p); await p.waitForSelector(NAV); await p.waitForTimeout(800);
    ok(!countAsks(log).length && log.searchReq.length === 1 && await p.locator('.nav-badge').count() === 0, 'no saved searches: one small request, no count, no badge');
    await ctx.close(); }

  // ---- Above 9: "9+", the real number for screen readers
  { const many = Array.from({ length: 12 }, (_, i) => ({ ...JOBS[0], id: '00000000-0000-4000-8000-0000000001' + String(i).padStart(2, '0'), title: 'Barista ' + (i + 1), published_at: ago(0.2 + i / 100) }));
    const { ctx, p } = await ctxWith(b, desk, { jobs: many, searches: [SEARCHES[0]] });
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/account'); await p.waitForSelector(NAV + ' .nav-badge');
    ok((await badge(p)) === '9+' && await p.getAttribute(NAV, 'aria-label') === 'Saved jobs, 12 new', '12 new: "9+", named "Saved jobs, 12 new"');
    await ctx.close(); }

  // ---- If the database doesn't take the combined question: each search on its own
  { const { ctx, p, log } = await ctxWith(b, desk, { searches: SEARCHES, logicTreeFail: true });
    await p.goto(E + '/login'); await login(p); await p.waitForSelector(NAV + ' .nav-badge');
    const per = log.jobs.map(decodeURIComponent).filter((s) => !s.includes('or=(and('));
    const tried = log.jobs.map(decodeURIComponent).filter((s) => s.includes('or=(and(')).length;
    ok((await badge(p)) === '3' && tried === 1 && ['title.ilike', 'area_id=eq.3', 'remote=eq.true'].every((k) => per.some((s) => s.includes(k))), 'refused: asked per search instead (as /saved does), still 3: ' + JSON.stringify({ badge: await badge(p), tried }));
    await ctx.close(); }

  // ---- Who sees it: logged out and company accounts never; nothing is asked for them
  { const { ctx, p, log } = await ctxWith(b, desk, { searches: SEARCHES });
    await p.goto(E + '/jobs?q=chef'); await p.waitForTimeout(800);
    ok(await p.locator('.nav-badge').count() === 0 && !log.searchReq && (await txt(p, 'main')).indexOf('Save this search') === -1, 'logged out: no badge, no hint, nothing asked');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); const { log } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/jobs?q=chef'); await p.waitForTimeout(800);
    ok(await p.locator('.nav-badge').count() === 0 && (await txt(p, 'main')).indexOf('Save this search') === -1 && !(log.req || []).some((x) => x.path === '/rest/v1/saved_searches'), 'company account: no badge, no hint, no saved-search request');
    await ctx.close(); }

  // ---- The hint on /jobs: only for filters that aren't a saved search yet
  { const { ctx, p, log } = await ctxWith(b, desk, { searches: SEARCHES });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    ok(await p.locator('.save-search-open').count() === 0, 'no filters: nothing to save, no hint');
    await p.goto(E + '/jobs?q=chef'); await p.waitForSelector('.save-search-open'); await p.waitForTimeout(300);
    ok((await txt(p, '.save-search-open')) === 'Save this search to see new matches in Saved jobs.' && await p.locator('.save-search-open button').innerText() === 'Save this search', 'not saved yet: "Save this search to see new matches in Saved jobs.", the first words the button');
    await p.locator('main .save-search-open').screenshot({ path: OUT + '/badge-hint.png' });
    for (const [q, what] of [['q=barista', 'a saved search'], ['when=weekends&area=3', 'the same search, its filters in another order'], ['q=barista&sort=pay', 'sorted differently']]) {
      await p.goto(E + '/jobs?' + q); await p.waitForSelector('.save-search-open'); await p.waitForTimeout(300);
      ok((await txt(p, '.save-search-open')) === 'Save this search' && await p.locator('.save-search-hint-line').count() === 0, what + ': just the button, no hint');
    }
    // Saving it: the hint goes, also when coming back
    await p.goto(E + '/jobs?q=chef'); await p.waitForSelector('.save-search-hint-line');
    await p.click('.save-search-open button'); await p.click('.save-search button[type=submit]'); await p.waitForTimeout(700);
    ok((await txt(p, '.save-search-done')).startsWith('Search saved'), 'saved from the hint\'s button');
    await p.goto(E + '/jobs?q=chef'); await p.waitForSelector('.save-search-open'); await p.waitForTimeout(400);
    ok(await p.locator('.save-search-hint-line').count() === 0, 'saved: no hint any more');
    ok(log.searchReq.filter((x) => x.method === 'GET').length >= 2, 'the list asked again after saving');
    await ctx.close(); }

  // ---- Phones: a dot on Menu while "Saved jobs" in it has a number
  const menuBox = (p) => p.$eval('#menu-btn', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height].join('x'); });
  let plainBox = '';
  { const seen = SEARCHES.map((s) => ({ ...s, last_seen_at: new Date().toISOString() }));
    const { ctx, p } = await ctxWith(b, phone, { searches: seen });
    await p.goto(E + '/login'); await login(p); await p.waitForSelector('#menu-btn'); await p.waitForTimeout(900);
    ok(await p.locator('.menu-btn-wrap .menu-dot').count() === 0 && await p.getAttribute('#menu-btn', 'aria-label') === null && await p.getByRole('button', { name: 'Menu', exact: true }).count() === 1, '0 new: no dot, just "Menu"');
    plainBox = await menuBox(p);
    await ctx.close(); }
  { const { ctx, p, errs } = await ctxWith(b, phone, { searches: SEARCHES });
    await p.goto(E + '/login'); await login(p); await p.waitForSelector('.menu-btn-wrap .menu-dot');
    const dot = await p.$eval('.menu-btn-wrap .menu-dot', (d) => { const r = d.getBoundingClientRect(); const s = getComputedStyle(d); return { w: r.width, bg: s.backgroundColor, ring: s.borderTopColor, onScreen: r.top >= 0 && r.right <= innerWidth, hidden: d.getAttribute('aria-hidden') }; });
    ok(dot.w === 12 && dot.bg === 'rgb(255, 215, 0)' && dot.ring === 'rgb(29, 27, 46)' && dot.onScreen && dot.hidden === 'true', 'a gold dot with a graphite ring on Menu, on screen, hidden from screen readers: ' + JSON.stringify(dot));
    ok(await p.getAttribute('#menu-btn', 'aria-label') === 'Menu, new saved-search matches' && await p.getByRole('button', { name: 'Menu, new saved-search matches' }).count() === 1, 'named "Menu, new saved-search matches"');
    ok((await menuBox(p)) === plainBox && plainBox !== '', 'the button keeps its size: ' + await menuBox(p) + ' / ' + plainBox);
    await p.locator('.site-header').screenshot({ path: OUT + '/badge-menu-dot.png' });
    await p.click('#menu-btn'); await p.waitForSelector('.menu-panel');
    ok(await p.locator('.menu-btn-wrap .menu-dot').count() === 0 && await p.getAttribute('#menu-btn', 'aria-label') === null && (await txt(p, '#menu-btn')) === 'Close', 'open: "Close" without a dot (the number is in the panel)');
    await p.click('#menu-btn'); await p.waitForTimeout(200);
    ok(await p.locator('.menu-btn-wrap .menu-dot').count() === 1, 'closed again: the dot is back');
    // Opening each search with new matches from /saved: the dot goes
    for (const name of ['Remote', 'Barista']) {
      await p.click('#menu-btn'); await p.click('.menu-panel a[href="/saved"]'); await p.waitForSelector('#saved-searches .saved-row'); await p.waitForTimeout(500);
      await p.click(`#saved-searches a:has-text("${name}")`); await p.waitForTimeout(1200);
    }
    ok(await p.locator('.menu-btn-wrap .menu-dot').count() === 1, 'the barista job is still new for "Porta Venezia weekends": the dot stays');
    await p.click('#menu-btn'); await p.click('.menu-panel a[href="/saved"]'); await p.waitForSelector('#saved-searches .saved-row'); await p.waitForTimeout(500);
    await p.click('#saved-searches a:has-text("Porta Venezia weekends")'); await p.waitForTimeout(1200);
    ok(new URL(p.url()).pathname === '/jobs' && await p.locator('.menu-btn-wrap .menu-dot').count() === 0 && await p.getAttribute('#menu-btn', 'aria-label') === null, 'every search with new matches opened: no dot, "Menu" again');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }
  { const { ctx, p } = await ctxWith(b, { ...phone, viewport: { width: 320, height: 640 } }, { searches: SEARCHES });
    await p.goto(E + '/login?hl=it'); await login(p); await p.waitForSelector('.menu-btn-wrap .menu-dot');
    const r = await p.$eval('.menu-btn-wrap .menu-dot', (d) => d.getBoundingClientRect().right);
    ok(await p.getAttribute('#menu-btn', 'aria-label') === 'Menu, nuove offerte per le ricerche salvate' && r <= 320 && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320px, Italian: "Menu, nuove offerte per le ricerche salvate", the dot on screen');
    await ctx.close(); }

  // ---- Phone: the badge in the Menu panel; Italian
  { const { ctx, p } = await ctxWith(b, phone, { searches: SEARCHES });
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/account'); await p.waitForTimeout(800);
    ok(!(await p.locator('.main-nav').isVisible()), 'phone: the header bar has no links');
    await p.click('#menu-btn'); await p.waitForSelector('.menu-panel a[href="/saved"] .nav-badge');
    ok((await badge(p, '.menu-panel a[href="/saved"]')) === '3' && await p.getAttribute('.menu-panel a[href="/saved"]', 'aria-label') === 'Saved jobs, 3 new', 'Menu: "Saved jobs" with 3, named "Saved jobs, 3 new"');
    const box = await p.$eval('.menu-panel a[href="/saved"] .nav-badge', (e) => { const r = e.getBoundingClientRect(); return { right: r.right, w: innerWidth }; });
    ok(box.right <= box.w, 'inside the screen');
    await p.screenshot({ path: OUT + '/badge-menu-phone.png' });
    await p.click('.menu-panel a[href="/saved"]'); await p.waitForSelector('#saved-searches .saved-row');
    ok(new URL(p.url()).pathname === '/saved', 'the link opens /saved');
    // Italian
    await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); await p.goto(E + '/account'); await p.waitForTimeout(800);
    await p.click('#menu-btn'); await p.waitForSelector('.menu-panel a[href="/saved"] .nav-badge');
    ok(await p.getAttribute('.menu-panel a[href="/saved"]', 'aria-label') === 'Offerte salvate, 3 nuove' && (await txt(p, '.menu-panel a[href="/saved"]')).startsWith('Offerte salvate') && (await badge(p, '.menu-panel a[href="/saved"]')) === '3', 'Italian: "Offerte salvate, 3 nuove"');
    await p.goto(E + '/jobs?q=chef'); await p.waitForSelector('.save-search-hint-line'); await p.waitForTimeout(300);
    ok((await txt(p, '.save-search-hint-line')) === 'Salva questa ricerca per vedere le nuove offerte corrispondenti in Offerte salvate.', 'Italian hint: ' + await txt(p, '.save-search-hint-line'));
    for (const w of [375, 320]) {
      await p.setViewportSize({ width: w, height: 740 }); await p.waitForTimeout(200);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'px, Italian: no sideways scroll with the hint');
    }
    await ctx.close(); }
  { const { ctx, p } = await ctxWith(b, desk, { searches: SEARCHES });
    await p.goto(E + '/login?hl=it'); await login(p); await p.goto(E + '/account'); await p.waitForSelector(NAV + ' .nav-badge');
    ok(await p.getAttribute(NAV, 'aria-label') === 'Offerte salvate, 3 nuove', 'desktop, Italian');
    ok(await p.locator('.site-header').evaluate((h) => [...h.querySelectorAll('a, button')].filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().right <= innerWidth)), '1280: everything in the header on screen');
    for (const w of [900, 768]) {
      await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(200);
      const fits = await p.locator('.site-header').evaluate((h) => [...h.querySelectorAll('a, button')].filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5));
      ok(fits && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'px, Italian, with the badge: the header fits');
    }
    await ctx.close(); }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
