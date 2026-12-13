// A student's preferences: "What you're looking for" on /account
// (#preferences), the home page's invitation and "For you", "Match my
// preferences" on /jobs (src/lib/preferences.js, src/lib/myPreferences.js).
// The preferences are one saved_searches row with is_preferences: never on
// /saved, never in the "Saved jobs" number. Company accounts and logged-out
// visitors see none of it, and nothing is asked for them.
const { OUT, chromium } = require('./lib/browser.js');
const { mock, login, ago } = require('./lib/mock.js');
const { emock, employerLogin } = require('./lib/emock.js');
const { stubMap } = require('./lib/stub.js');
const en = require('../../src/i18n/en.json');
const it = require('../../src/i18n/it.json');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const txt = (p, s) => p.innerText(s).catch(() => '');
const desk = { viewport: { width: 1280, height: 900 } };
const PHONES = [['320', { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }], ['375', { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true }]];
const TABLET = ['768', { viewport: { width: 768, height: 1024 } }];
async function ctxWith(b, dev, mopts = {}, lang = 'en') {
  const ctx = await b.newContext(dev);
  if (lang === 'it') await ctx.addInitScript(() => { try { localStorage.setItem('gigome-lang', 'it'); } catch {} });
  const log = await mock(ctx, mopts); await stubMap(ctx, log);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  return { ctx, p, log, errs };
}
const NAV = '.main-nav a[href="/saved"]';
const progress = (p, scope) => p.$eval(scope + ' progress', (e) => Number(e.value)).catch(() => null);
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
// Anything in these parts cut off or off screen (text for screen readers
// only, 1px wide on purpose, aside).
const cut = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => {
  const r = e.getBoundingClientRect();
  if (r.width <= 1 || e.closest('.sr-only')) return false;
  return e.scrollWidth > e.clientWidth + 1 || r.left < -0.5 || r.right > innerWidth + 0.5;
}).map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 30)));
const ALL = 'area=&category=&when=&freq=&italian=&minpay=&lang=';

(async () => {
  const b = await chromium.launch();

  // ---- A student without preferences: the invitation, then saving them
  { const { ctx, p, log, errs } = await ctxWith(b, desk, { searches: [] });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-list'); await p.waitForSelector('.prefs-nudge');
    const nudge = await txt(p, '.prefs-nudge');
    ok(nudge.includes("Your profile is 30% complete. Tell us what you're looking for and we'll show you matching jobs first."), 'home: the sentence with 30% (name, degree and year): ' + nudge);
    ok(await progress(p, '.prefs-nudge') === 30 && await p.$eval('.prefs-nudge progress', (e) => e.max) === 100, 'home: a native <progress> at 30 of 100');
    const add = p.locator('.prefs-nudge a', { hasText: 'Add preferences' });
    ok(await add.count() === 1 && await add.getAttribute('href') === '/account#preferences' && await add.evaluate((e) => e.classList.contains('btn-secondary')), 'home: "Add preferences", a secondary button to /account#preferences');
    ok(await p.locator('.prefs-nudge').evaluate((e) => e.compareDocumentPosition(document.querySelector('.home-newest')) & Node.DOCUMENT_POSITION_FOLLOWING) && await p.locator('.hero .prefs-nudge, .hero-band .prefs-nudge').count() === 0, 'home: above "Newest jobs", not in the hero');
    ok(await p.locator('.prefs-nudge .role-list, .prefs-nudge .role-row').count() === 0 && await p.locator('.role-row .prefs-nudge').count() === 0, 'home: not a card in a card');
    ok(await p.locator('.home-for-you').count() === 0, 'home: no "For you" without preferences');
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    ok(await p.locator('.prefs-match').count() === 0, '/jobs: no "Match my preferences" without preferences');
    // "Add preferences" opens /account at the section
    await p.goto(E + '/'); await p.waitForSelector('.prefs-nudge');
    await add.click(); await p.waitForSelector('#preferences form'); await p.waitForTimeout(400);
    ok(new URL(p.url()).pathname === '/account' && new URL(p.url()).hash === '#preferences', 'opens /account#preferences');
    const top = await p.$eval('#preferences', (e) => e.getBoundingClientRect().top);
    ok(top >= -2 && top < 200, 'the section is scrolled into view: ' + Math.round(top));
    ok((await txt(p, '#preferences h2')) === "What you're looking for", 'heading "What you\'re looking for"');
    ok((await txt(p, '#preferences .profile-progress-text')) === 'Your profile is 30% complete' && await progress(p, '#preferences') === 30, '/account: "Your profile is 30% complete" with the bar');
    ok((await txt(p, '#preferences .prefs-lead')) === 'Optional. We use this only to show you matching jobs first. Employers never see it.', 'the lead');
    // Seven fields, each with "No preference"
    for (const name of ['pref_area', 'pref_category', 'pref_freq', 'pref_italian', 'pref_minpay']) {
      ok(await p.locator(`select[name=${name}] option`, { hasText: 'No preference' }).count() === 1, name + ': "No preference"');
    }
    ok(await p.locator('#preferences fieldset').count() === 2 && await p.locator('#preferences fieldset .chip', { hasText: 'No preference' }).count() === 2, 'When and Languages at work: chips, each with "No preference"');
    ok(await p.locator('#preferences label', { hasText: 'How often' }).count() === 1 && await p.locator('select[name=pref_freq] option', { hasText: 'One-off' }).count() === 1 && await p.locator('select[name=pref_freq] option', { hasText: 'Recurring' }).count() === 1, '"How often": One-off, Recurring');
    ok(await p.locator('#preferences button', { hasText: 'Clear my preferences' }).count() === 0, 'nothing saved: no "Clear my preferences"');
    // Save some
    await p.selectOption('select[name=pref_area]', '3');
    await p.selectOption('select[name=pref_category]', '');
    await p.locator('#preferences fieldset').first().locator('.chip', { hasText: 'Weekends' }).click();
    await p.selectOption('select[name=pref_freq]', '');
    await p.selectOption('select[name=pref_italian]', 'none');
    await p.click('#preferences button[type=submit]'); await p.waitForTimeout(700);
    const post = (log.prefReq || []).find((x) => x.method === 'POST');
    ok(post && JSON.stringify(post.body) === JSON.stringify({ name: 'Preferences', params: 'area=3&category=&when=weekends&freq=&italian=none', is_preferences: true }), 'one row: a fixed name, the /jobs params with "No preference" as empty keys, is_preferences: ' + JSON.stringify(post && post.body));
    ok(!(log.searchReq || []).some((x) => x.method === 'POST'), 'not saved as a saved search');
    ok((await txt(p, '#preferences')).includes('Your preferences are saved.'), 'saved message');
    ok((await txt(p, '#preferences .profile-progress-text')) === 'Your profile is 80% complete' && await progress(p, '#preferences') === 80, 'five answered ("No preference" counts): 80%');
    ok(await p.locator('#preferences button', { hasText: 'Clear my preferences' }).count() === 1, 'saved: "Clear my preferences"');
    // Reload: as saved
    await p.reload(); await p.waitForSelector('#preferences form'); await p.waitForTimeout(300);
    ok(await p.inputValue('select[name=pref_area]') === '3' && await p.inputValue('select[name=pref_category]') === '' && await p.inputValue('select[name=pref_freq]') === '' && await p.inputValue('select[name=pref_italian]') === 'none' && await p.inputValue('select[name=pref_minpay]') === '-', 'after a reload: the answers, "No preference" and the unanswered as they were');
    ok(await p.locator('#preferences fieldset').first().locator('.chip', { hasText: 'Weekends' }).getAttribute('aria-pressed') === 'true', 'the When chip still pressed');
    ok(await progress(p, '#preferences') === 80, 'still 80%');
    // The rest: "No preference"; only params change
    await p.selectOption('select[name=pref_minpay]', '');
    await p.locator('#preferences fieldset').nth(1).locator('.chip', { hasText: 'No preference' }).click();
    await p.click('#preferences button[type=submit]'); await p.waitForTimeout(700);
    const patch = (log.prefReq || []).find((x) => x.method === 'PATCH');
    ok(patch && JSON.stringify(patch.body) === JSON.stringify({ params: 'area=3&category=&when=weekends&freq=&italian=none&minpay=&lang=' }) && /is_preferences=eq\.true/.test(patch.search), 'saved again: only params, on the preferences row: ' + JSON.stringify(patch));
    ok((log.prefReq || []).filter((x) => x.method === 'POST').length === 1, 'still one row');
    ok(await progress(p, '#preferences') === 100 && (await txt(p, '#preferences .profile-progress-text')) === 'Your profile is 100% complete', '100%');
    // Home at 100%: no invitation; "For you" with the matching job
    await p.goto(E + '/'); await p.waitForSelector('.home-for-you .job-list'); await p.waitForTimeout(300);
    ok(await p.locator('.prefs-nudge').count() === 0, 'home at 100%: no invitation');
    ok((await txt(p, '#for-you-title')) === 'For you', '"For you"');
    const forYou = await p.$$eval('.home-for-you .role-title', (e) => e.map((x) => x.textContent));
    ok(forYou.length === 1 && forYou[0] === 'Weekend barista', 'For you: the live job in Porta Venezia, at weekends, no Italian needed: ' + forYou.join());
    ok(await p.locator('.home-for-you .save-btn').count() === 0, 'For you: no Save buttons, as under Newest jobs');
    ok(await p.locator('.home-for-you').evaluate((e) => e.compareDocumentPosition(document.querySelector('.home-newest')) & Node.DOCUMENT_POSITION_FOLLOWING), '"For you" above "Newest jobs"');
    const seeAll = p.locator('.home-for-you a', { hasText: /^See all$/ });
    const href = await seeAll.getAttribute('href');
    ok(href && href.startsWith('/jobs?') && ['area', 'italian', 'when'].every((k) => new URLSearchParams(href.split('?')[1]).has(k)) && new URLSearchParams(href.split('?')[1]).get('when') === 'weekends' && !/=(&|$)/.test(href), '"See all": /jobs with the preferences that have a value: ' + href);
    // Spread out (src/lib/ranking.js): every match, as /jobs asks (up to 200), of which it shows 3 at most.
    const asked = log.jobs.find((s) => /area_id=eq\.3/.test(s) && /limit=200(&|$)/.test(s));
    ok(asked && /area_id=eq\.3/.test(asked) && /italian_level=eq\.none/.test(asked) && /status=eq\.published/.test(asked) && await p.locator('.home-for-you .job-card').count() <= 3, 'For you asks the /jobs question, live jobs only, 3 at most: ' + asked);
    await p.locator('.home-for-you').screenshot({ path: OUT + '/prefs-for-you.png' });
    await seeAll.click(); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(300);
    ok(new URL(p.url()).searchParams.get('area') === '3' && (await p.$$eval('.jobs-list-col > .job-list .role-title', (e) => e.map((x) => x.textContent))).join() === 'Weekend barista', '"See all" opens /jobs with those filters');
    // /jobs: "Match my preferences" next to the count
    await p.goto(E + '/jobs?q=tutor&sort=pay'); await p.waitForSelector('.prefs-match button'); await p.waitForTimeout(300);
    const match = p.locator('.jobs-status .prefs-match button');
    ok((await match.innerText()) === 'Match my preferences' && await match.evaluate((e) => e.classList.contains('btn-secondary')), '"Match my preferences", a secondary button in the count row');
    const cb = await p.locator('.jobs-status > span').first().boundingBox(); const mb = await match.boundingBox();
    ok(cb && mb && Math.abs((cb.y + cb.height / 2) - (mb.y + mb.height / 2)) < 20 && mb.x > cb.x, 'desktop: next to the count');
    await match.click(); await p.waitForTimeout(600);
    const qp = new URL(p.url()).searchParams;
    ok(qp.get('area') === '3' && qp.get('italian') === 'none' && qp.get('when') === 'weekends' && !qp.has('q') && qp.get('sort') === 'pay', 'applies them as the filters (the keyword goes, the order stays): ' + p.url());
    ok((await p.$$eval('.jobs-list-col > .job-list .role-title', (e) => e.map((x) => x.textContent))).join() === 'Weekend barista', 'the list follows');
    // Not a saved search: "Save this search" still offers to save them
    ok((await txt(p, '.save-search-open')) === 'Save this search to see new matches in Saved jobs.', 'not counted as a saved search by "Save this search"');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }

  // ---- Never on /saved, never in the "Saved jobs" number
  { const SEARCHES = [{ id: 's1', name: 'Barista', params: 'q=barista', created_at: ago(9), last_seen_at: new Date().toISOString() }];
    // The preferences match the barista job, published after they were saved.
    const { ctx, p, log } = await ctxWith(b, desk, { searches: SEARCHES, preferences: 'area=3&when=weekends' });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/saved'); await p.waitForSelector('#saved-searches .saved-row'); await p.waitForTimeout(600);
    const rows = await p.$$eval('#saved-searches .saved-row', (e) => e.map((x) => x.innerText));
    ok(rows.length === 1 && rows[0].includes('Barista') && !(await txt(p, 'main')).includes('Preferences'), '/saved: only the saved search, not the preferences: ' + JSON.stringify(rows));
    ok(await p.locator('.nav-badge').count() === 0 && await p.getAttribute(NAV, 'aria-label') === null, 'no number on "Saved jobs" for the preferences\' new job');
    const gets = (log.searchReq || []).filter((x) => x.method === 'GET');
    ok(gets.length >= 2 && gets.every((x) => /is_preferences=eq\.false/.test(x.search)), 'the saved-search lists ask for is_preferences=false: ' + gets.map((x) => x.search).join(' | '));
    // Download my data: the row, marked
    await p.goto(E + '/account'); await p.waitForSelector('.account-data-btn');
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('.account-data-btn')]);
    const data = JSON.parse(require('fs').readFileSync(await download.path(), 'utf8'));
    ok(Array.isArray(data.saved_searches) && data.saved_searches.some((s) => s.is_preferences === true && s.params === 'area=3&when=weekends') && data.saved_searches.some((s) => s.name === 'Barista'), '"Download my data": the preferences with is_preferences, and the saved search');
    // Clear my preferences
    await p.goto(E + '/account#preferences'); await p.waitForSelector('#preferences form'); await p.waitForTimeout(300);
    ok(await progress(p, '#preferences') === 50, 'two answered: 50%');
    await p.click('#preferences button:has-text("Clear my preferences")'); await p.waitForTimeout(700);
    ok((log.prefReq || []).some((x) => x.method === 'DELETE' && /is_preferences=eq\.true/.test(x.search)), 'deletes the preferences row');
    ok(!(log.searchReq || []).some((x) => x.method === 'DELETE'), 'the saved search stays');
    ok(await progress(p, '#preferences') === 30 && (await txt(p, '#preferences')).includes('Your preferences are cleared.') && await p.inputValue('select[name=pref_area]') === '-', 'cleared: 30%, the form empty');
    ok(await p.locator('#preferences button', { hasText: 'Clear my preferences' }).count() === 0, 'nothing left to clear');
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    ok(await p.locator('.prefs-match').count() === 0, '/jobs after clearing: no button');
    await ctx.close(); }

  // ---- No match; only "No preference": no "For you"
  { const { ctx, p } = await ctxWith(b, desk, { preferences: 'category=tech&italian=none' });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/'); await p.waitForSelector('.home-for-you .empty-state'); await p.waitForTimeout(300);
    ok((await txt(p, '.home-for-you')).includes('Nothing matches all your preferences right now.'), 'no match: "Nothing matches all your preferences right now."');
    const all = p.locator('.home-for-you a', { hasText: 'See all jobs' });
    ok(await all.count() === 1 && await all.getAttribute('href') === '/jobs', '"See all jobs" to /jobs');
    ok((await txt(p, '.prefs-nudge')).includes('Your profile is 50% complete.'), 'the invitation too, under 100%');
    await ctx.close(); }
  { const { ctx, p, log } = await ctxWith(b, desk, { preferences: ALL });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-list'); await p.waitForTimeout(800);
    ok(await p.locator('.home-for-you').count() === 0 && await p.locator('.prefs-nudge').count() === 0, 'all "No preference" at 100%: neither the invitation nor "For you"');
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    ok(await p.locator('.prefs-match').count() === 0, '/jobs: no button when nothing has a value');
    ok(!log.jobs.some((s) => /limit=3/.test(s)), 'no "For you" question');
    await ctx.close(); }

  // ---- The daily limit on saves
  { const { ctx, p } = await ctxWith(b, desk, { saveLimit: true });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/account#preferences'); await p.waitForSelector('#preferences form');
    await p.selectOption('select[name=pref_area]', '2'); await p.click('#preferences button[type=submit]'); await p.waitForTimeout(600);
    ok((await txt(p, '#preferences [role=alert]')).startsWith('Daily limit reached'), 'refused: the daily limit message: ' + await txt(p, '#preferences [role=alert]'));
    await ctx.close(); }

  // ---- Logged out and company accounts: none of it, nothing asked
  { const { ctx, p, log } = await ctxWith(b, desk, { preferences: 'area=3' });
    await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-list'); await p.waitForTimeout(600);
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    ok(await p.locator('.prefs-nudge, .home-for-you, .prefs-match').count() === 0 && !log.prefReq && !log.searchReq, 'logged out: nothing shown, nothing asked');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); const { log } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E);
    for (const path of ['/', '/jobs', '/account']) {
      await p.goto(E + path); await p.waitForTimeout(900);
      ok(await p.locator('.prefs-nudge, .home-for-you, .prefs-match, #preferences').count() === 0, 'company account ' + path + ': none of it');
    }
    ok(!(log.req || []).some((x) => x.path === '/rest/v1/saved_searches'), 'company account: no saved_searches request');
    await ctx.close(); }

  // ---- Phones and tablets, English and Italian: nothing cut off, no sideways scroll
  for (const lang of ['en', 'it']) {
    const T = lang === 'it' ? it : en;
    for (const [w, dev] of [...PHONES, TABLET, ['1280', desk]]) {
      const { ctx, p, errs } = await ctxWith(b, dev, { preferences: 'area=3&when=weekends' }, lang);
      await p.goto(E + '/login'); await login(p);
      await p.goto(E + '/'); await p.waitForSelector('.home-for-you .job-list'); await p.waitForSelector('.prefs-nudge'); await p.waitForTimeout(400);
      ok((await txt(p, '.prefs-nudge')).includes(T['prefs.homeNudge'].replace('{n}', '50')) && (await txt(p, '#for-you-title')) === T['prefs.forYou'], `${w} ${lang} home: the invitation and "For you" in the language`);
      ok(await p.locator('.feedback-fab').isVisible(), `${w} ${lang} home: the Feedback button is shown at first load`);
      const c1 = await cut(p, '.prefs-nudge, .prefs-nudge *, .home-for-you, .home-for-you .newest-head *, .home-for-you .see-all, .home-for-you .role-title');
      ok(c1.length === 0 && !(await sideways(p)), `${w} ${lang} home: nothing cut off, no sideways scroll: ${c1.join(' | ')}`);
      await p.locator('.prefs-nudge').screenshot({ path: `${OUT}/prefs-home-${w}-${lang}.png` });
      await p.goto(E + '/account#preferences'); await p.waitForSelector('#preferences form'); await p.waitForTimeout(400);
      const c2 = await cut(p, '#preferences, #preferences *');
      ok(c2.length === 0 && !(await sideways(p)), `${w} ${lang} /account: nothing cut off, no sideways scroll: ${c2.join(' | ')}`);
      await p.locator('#preferences').screenshot({ path: `${OUT}/prefs-account-${w}-${lang}.png` });
      await p.goto(E + '/jobs'); await p.waitForSelector('.prefs-match button'); await p.waitForTimeout(400);
      const c3 = await cut(p, '.jobs-status, .jobs-status *');
      ok(c3.length === 0 && !(await sideways(p)), `${w} ${lang} /jobs: the count row fits: ${c3.join(' | ')}`);
      const count = await p.locator('.jobs-status > span').first().boundingBox(); const btn = await p.locator('.prefs-match button').boundingBox();
      const view = await p.locator('.view-toggle').boundingBox(); const sort = await p.locator('.sort-select').boundingBox();
      const sameLine = Math.abs((btn.y + btn.height / 2) - (count.y + count.height / 2)) < 20;
      if (Number(w) < 768) {
        // Phones: the count and the button on the first line, the button right after the count; the sort and
        // List | Map together on the line under them, on the right.
        ok(sameLine && btn.x > count.x + count.width && btn.x - (count.x + count.width) < 24 && btn.height <= 36, `${w} ${lang} /jobs: a small button right after the count, on its line`);
        ok(sort.y >= btn.y + btn.height - 1 && view.y >= btn.y + btn.height - 1 && Math.abs(sort.y - view.y) < 4 && view.x + view.width > Number(w) - 17, `${w} ${lang} /jobs: the sort and List | Map together on the next line, on the right`);
      } else ok(sameLine, `${w} ${lang} /jobs: the button next to the count`);
      await p.locator('.jobs-status').screenshot({ path: `${OUT}/prefs-jobs-${w}-${lang}.png` });
      ok(errs.length === 0, `${w} ${lang}: no page errors: ` + errs.join('; '));
      await ctx.close();
    }
  }

  // ---- Phones, logged-in students: the first job starts on the first screen; the invitation goes under
  // "Newest jobs" there (from 768px it stays above them).
  for (const [name, dev] of [['375x667', PHONES[1][1]], ['390x844', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    for (const prefs of [null, 'area=3&when=weekends']) {
      for (const lang of ['en', 'it']) {
        const { ctx, p } = await ctxWith(b, dev, prefs ? { preferences: prefs } : { searches: [] }, lang);
        await p.goto(E + '/login'); await login(p);
        await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-list .role-row'); await p.waitForSelector('.prefs-nudge'); await p.waitForTimeout(300);
        const first = await p.$eval('main .role-row', (e) => e.getBoundingClientRect().top);
        const what = `${name} ${lang} ${prefs ? 'with preferences' : 'without preferences'}`;
        ok(first < dev.viewport.height, `${what}: the first job starts on the first screen: top ${Math.round(first)}`);
        ok(await p.locator('.prefs-nudge').evaluate((e) => Boolean(document.querySelector('.home-newest').compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)), `${what}: the invitation under "Newest jobs"`);
        if (prefs) ok(await p.locator('.home-for-you').evaluate((e) => Boolean(e.compareDocumentPosition(document.querySelector('.home-newest')) & Node.DOCUMENT_POSITION_FOLLOWING)), `${what}: "For you" stays above "Newest jobs"`);
        await ctx.close();
      }
    }
  }
  { const { ctx, p } = await ctxWith(b, TABLET[1], { searches: [] });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-list'); await p.waitForSelector('.prefs-nudge');
    ok(await p.locator('.prefs-nudge').evaluate((e) => Boolean(e.compareDocumentPosition(document.querySelector('.home-newest')) & Node.DOCUMENT_POSITION_FOLLOWING)), '768: the invitation above "Newest jobs"');
    await ctx.close(); }

  // ---- 320x568, logged out: the first job still fits (no button)
  { const { ctx, p } = await ctxWith(b, PHONES[0][1]);
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    const first = await p.locator('.job-list .role-row').first().boundingBox();
    ok(first && first.y + first.height <= 568, '320x568 logged out: the first job fits: bottom ' + Math.round(first.y + first.height));
    await ctx.close(); }

  // Cleared in another tab, then saved here: they're saved anew, not lost.
  { const { ctx, p, log } = await ctxWith(b, desk, { preferences: 'italian=none' });
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/account'); await p.waitForSelector('#preferences form');
    const other = await ctx.newPage(); await other.goto(E + '/account'); await other.waitForSelector('#preferences form');
    await other.click('#preferences button:has-text("Clear my preferences")'); await other.waitForTimeout(600);
    await p.bringToFront(); await p.selectOption('select[name=pref_category]', 'events');
    await p.click('#preferences button[type=submit]'); await p.waitForTimeout(800);
    ok(log.prefs && /category=events/.test(log.prefs.params) && (await txt(p, '#preferences')).includes('Your preferences are saved.'), 'cleared in another tab, saved here: stored again: ' + JSON.stringify(log.prefs));
    await ctx.close(); }

  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
  if (fail) process.exitCode = 1;
})();
