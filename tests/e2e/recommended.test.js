// The order of /jobs: "Recommended" (the default, src/lib/ranking.js),
// "Newest" (?sort=newest, newest first exactly as before) and "Highest pay"
// (?sort=pay). The sort control in English and Italian, filters with both
// orders, the order kept through a reload and the back button, the home
// page's "Newest jobs" still newest first, and "For you" spread out.
const { chromium } = require('./lib/browser.js');
const { mock, login, JOBS, ago } = require('./lib/mock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const desk = { viewport: { width: 1280, height: 900 } };
const phone = { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true };
const italian = (ctx) => ctx.addInitScript(() => { try { localStorage.setItem('gigome-lang', 'it'); } catch (e) { /* private mode */ } });
const titles = (p) => p.$$eval('.jobs-list-col > .job-list .role-title', (e) => e.map((x) => x.textContent));
const qp = (p) => new URL(p.url()).searchParams;

// A batch of tutoring jobs posted together by one company, newer than every
// other job: newest first, they fill the top.
const TUTOR_LAB = { id: 'c0000000-0000-4000-8000-000000000003', name: 'Tutor Lab', status: 'approved', website: null, description: null };
const batch = (n) => Array.from({ length: n }, (_, i) => ({
  ...JOBS.find((j) => j.title === 'English tutor'), id: 'b0000000-0000-4000-8000-00000000000' + (i + 1), title: 'Maths tutor ' + (i + 1),
  companies: TUTOR_LAB, company_id: TUTOR_LAB.id, category: 'tutoring_education', italian_level: 'none',
  published_at: ago(0.1 + i * 0.01), created_at: ago(0.2 + i * 0.01), area_id: 2, areas: { name: 'Brera' }, frequency: 'recurring'
}));
const jobs = [...batch(6), ...JOBS];
const NEWEST = ['Maths tutor 1', 'Maths tutor 2', 'Maths tutor 3', 'Maths tutor 4', 'Maths tutor 5', 'Maths tutor 6', 'Weekend barista', 'Event host', 'English tutor', 'Finance assistant', 'Social media helper', 'Remote researcher'];
// Worked out with recommended() in src/lib/ranking.js: never more than 2 from
// Tutor Lab in a row while another poster has a job left.
const RECOMMENDED = ['Maths tutor 1', 'Weekend barista', 'Maths tutor 2', 'Event host', 'Maths tutor 3', 'Finance assistant', 'Maths tutor 4', 'Social media helper', 'Maths tutor 5', 'Remote researcher', 'Maths tutor 6', 'English tutor'];
const LABELS = { en: ['Recommended', 'Newest', 'Highest pay'], it: ['Consigliati', 'Più recenti', 'Paga più alta'] };

async function open(b, { lang = 'en', dev = desk, opts = {} } = {}) {
  const ctx = await b.newContext(dev); if (lang === 'it') await italian(ctx);
  const log = await mock(ctx, { jobs, ...opts }); await stubMap(ctx, log);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  return { ctx, p, log, errs };
}
const ready = (p) => p.waitForSelector('.job-list .role-row').then(() => p.waitForTimeout(400));

(async () => {
  const b = await chromium.launch();

  // ---- The control, both languages: Recommended by default, then Newest and Highest pay
  for (const lang of ['en', 'it']) {
    const { ctx, p, log, errs } = await open(b, { lang });
    await p.goto(E + '/jobs'); await ready(p);
    const sel = p.locator('.jobs-status select[name=sort]');
    const opts = await sel.locator('option').evaluateAll((o) => o.map((x) => [x.value, x.textContent]));
    ok(JSON.stringify(opts) === JSON.stringify([['', LABELS[lang][0]], ['newest', LABELS[lang][1]], ['pay', LABELS[lang][2]]]), `${lang}: the options: ` + JSON.stringify(opts));
    ok(await sel.inputValue() === '' && !qp(p).has('sort'), `${lang}: no ?sort=: "${LABELS[lang][0]}" chosen`);
    ok((await p.locator('.sort-select').innerText()).includes(lang === 'en' ? 'Sort' : 'Ordina'), `${lang}: still labelled "Sort"`);
    ok(JSON.stringify(await titles(p)) === JSON.stringify(RECOMMENDED), `${lang}: Recommended: the batch spread out: ` + (await titles(p)).join(' | '));
    // On the cards: never 3 in a row from one poster while another has a job left.
    const cos = await p.$$eval('.jobs-list-col > .job-list .role-co', (e) => e.map((x) => x.textContent));
    ok(cos.length === 12 && !cos.some((c, i) => i >= 2 && c === cos[i - 1] && c === cos[i - 2] && cos.slice(i).some((d) => d !== c)),
      `${lang}: never more than 2 from one poster in a row while others are left: ` + cos.join(' | '));
    // Every live job matching the filters, asked once, newest first; ranked on the page.
    const asked = log.jobs.filter((s) => /select=/.test(s) && /limit=200/.test(s));
    ok(asked.length >= 1 && asked.every((s) => /order=is_example\.asc,published_at\.desc\.nullslast,created_at\.desc/.test(decodeURIComponent(s))), `${lang}: one question for the whole list, newest first: ` + asked[0]);
    await sel.selectOption('newest'); await p.waitForTimeout(500);
    ok(qp(p).get('sort') === 'newest' && JSON.stringify(await titles(p)) === JSON.stringify(NEWEST), `${lang}: Newest: ?sort=newest, newest first exactly: ` + (await titles(p)).join(' | '));
    await sel.selectOption('pay'); await p.waitForTimeout(500);
    // By the hourly equivalent (the tutors all €15/h: newest first among them), then the jobs without one.
    ok(qp(p).get('sort') === 'pay' && (await titles(p)).join('|') === 'Maths tutor 1|Maths tutor 2|Maths tutor 3|Maths tutor 4|Maths tutor 5|Maths tutor 6|English tutor|Weekend barista|Remote researcher|Event host|Finance assistant|Social media helper', `${lang}: Highest pay unchanged: ` + (await titles(p)).join('|'));
    await sel.selectOption(''); await p.waitForTimeout(500);
    ok(!qp(p).has('sort') && JSON.stringify(await titles(p)) === JSON.stringify(RECOMMENDED), `${lang}: back to Recommended: no ?sort=`);
    ok(errs.length === 0, `${lang}: no page errors: ` + errs.join('; '));
    if (lang === 'en') await p.screenshot({ path: require('./lib/browser.js').OUT + '/recommended-desk.png' });
    await ctx.close();
  }

  // ---- Same jobs, same order: a reload gives the same list; an example stays after every real job
  { const { ctx, p } = await open(b, { opts: { examples: true } });
    await p.goto(E + '/jobs'); await ready(p);
    const first = await titles(p);
    await p.reload(); await ready(p);
    ok(JSON.stringify(await titles(p)) === JSON.stringify(first), 'reload: the same order');
    ok(JSON.stringify(first.slice(0, 12)) === JSON.stringify(RECOMMENDED) && first.slice(12).join('|') === 'Evening waiter or waitress|Online homework helper', 'examples after every real job: ' + first.join(' | '));
    await ctx.close(); }

  // ---- Filters work with both orders; the order survives a reload, the back button and "Clear filters"
  { const { ctx, p } = await open(b);
    await p.goto(E + '/jobs?sort=newest'); await ready(p);
    await p.click('.job-filters-toggle'); await p.selectOption('select[name=category]', 'tutoring_education'); await p.waitForTimeout(500);
    ok(qp(p).get('sort') === 'newest' && qp(p).get('category') === 'tutoring_education' && (await titles(p)).join('|') === 'Maths tutor 1|Maths tutor 2|Maths tutor 3|Maths tutor 4|Maths tutor 5|Maths tutor 6|English tutor', 'Newest + category: ' + (await titles(p)).join('|'));
    await p.reload(); await ready(p);
    ok(await p.inputValue('select[name=sort]') === 'newest' && (await titles(p))[6] === 'English tutor', 'reload keeps Newest and the filter');
    await p.click('.job-list .role-row'); await p.waitForURL(/\/jobs\/b0/); await p.waitForSelector('.detail');
    await p.goBack(); await ready(p);
    ok(qp(p).get('sort') === 'newest' && await p.inputValue('select[name=sort]') === 'newest' && (await titles(p)).length === 7, 'back button: Newest and the filter kept');
    await p.click('button:has-text("Clear filters")'); await p.waitForTimeout(500);
    ok(new URL(p.url()).search === '?sort=newest' && JSON.stringify(await titles(p)) === JSON.stringify(NEWEST), '"Clear filters" keeps the order');
    // Recommended with a filter: the filtered jobs, spread out.
    await p.goto(E + '/jobs?italian=none'); await ready(p);
    const rec = await titles(p);
    ok(rec.join('|') === 'Maths tutor 1|Weekend barista|Maths tutor 2|Social media helper|Maths tutor 3|Remote researcher|Maths tutor 4|Maths tutor 5|English tutor|Maths tutor 6', 'Recommended + "No Italian needed": ' + rec.join('|'));
    await p.goto(E + '/jobs?italian=none&sort=newest'); await ready(p);
    ok((await titles(p)).join('|') === 'Maths tutor 1|Maths tutor 2|Maths tutor 3|Maths tutor 4|Maths tutor 5|Maths tutor 6|Weekend barista|English tutor|Social media helper|Remote researcher', 'Newest + "No Italian needed"');
    // A keyword with both.
    await p.goto(E + '/jobs?q=tutor'); await ready(p);
    ok((await titles(p)).length === 7 && (await titles(p)).includes('English tutor'), 'Recommended + keyword: every match');
    await ctx.close(); }

  // ---- Phones: the control fits beside the count and List | Map, English and Italian as before
  // (at 320px with a one-digit count, as before "Recommended": the mock's 6 jobs)
  for (const [lang, w] of [['en', 320], ['en', 375], ['it', 375]]) {
    const { ctx, p } = await open(b, { lang, dev: { viewport: { width: w, height: 667 }, isMobile: true, hasTouch: true }, opts: w === 320 ? { jobs: JOBS } : {} });
    await p.goto(E + '/jobs'); await ready(p);
    const tops = await p.$$eval('.jobs-status > *', (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => Math.round(e.getBoundingClientRect().top)));
    const right = await p.$eval('.jobs-status .sort-select select', (e) => { const r = e.getBoundingClientRect(); return r.right <= innerWidth && e.scrollWidth <= e.clientWidth + 1; });
    ok(right && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} ${w}px: the control fits, no sideways scroll`);
    if (lang === 'en') ok(Math.max(...tops) - Math.min(...tops) < 12, `${lang} ${w}px: count, sort and List | Map on one line: ` + tops.join(','));
    await ctx.close();
  }

  // ---- Home: "Newest jobs" stays newest first; "For you" is spread out
  { const few = [...batch(3), ...JOBS];
    const { ctx, p, log } = await open(b, { opts: { jobs: few, preferences: 'italian=none' } });
    await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-list');
    const newest = await p.$$eval('.home-newest .role-title', (e) => e.map((x) => x.textContent));
    ok(newest.join('|') === 'Maths tutor 1|Maths tutor 2|Maths tutor 3|Weekend barista|Event host' && (await p.innerText('.home-newest h2')).trim() === 'Newest jobs', 'home, logged out: "Newest jobs", newest first: ' + newest.join('|'));
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/'); await p.waitForSelector('.home-for-you .job-list'); await p.waitForTimeout(300);
    const forYou = await p.$$eval('.home-for-you .role-title', (e) => e.map((x) => x.textContent));
    ok(forYou.join('|') === 'Maths tutor 1|Weekend barista|Maths tutor 2', '"For you": spread out, 3 jobs: ' + forYou.join('|'));
    ok((await p.$$eval('.home-newest .role-title', (e) => e.map((x) => x.textContent))).join('|') === newest.join('|'), 'home, logged in: "Newest jobs" unchanged');
    ok(log.jobs.some((s) => /italian_level=eq\.none/.test(s) && /limit=200(&|$)/.test(s)), '"For you" asks for every match, as /jobs does');
    await ctx.close(); }

  // ---- Saved searches: the badge still counts by posting date, whatever the order
  { const { ctx, p, log } = await open(b, { opts: { searches: [{ id: 's1', name: 'No Italian', params: 'italian=none', created_at: ago(5), last_seen_at: ago(1) }] } });
    await p.goto(E + '/login'); await login(p);
    await p.goto(E + '/jobs'); await ready(p); await p.waitForTimeout(500);
    await p.waitForSelector('.main-nav a[href="/saved"] .nav-badge');
    const badge = await p.locator('.main-nav a[href="/saved"] .nav-badge').innerText();
    // Published after last_seen_at (a day ago) with no Italian needed: the 6 tutors and the barista.
    ok(badge === '7' && await p.getAttribute('.main-nav a[href="/saved"]', 'aria-label') === 'Saved jobs, 7 new', 'the "Saved jobs" number: 7 new, by posting date: ' + badge);
    ok((log.counts || []).length >= 1 && log.counts.every((s) => /published_at\.gt\./.test(decodeURIComponent(s))), 'counted by posting date (published_at after the last visit)');
    await ctx.close(); }

  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
