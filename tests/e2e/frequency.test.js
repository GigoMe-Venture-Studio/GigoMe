// "How often" (jobs.frequency): one-off or recurring. The tag on cards and
// job pages (with the date for a one-off), the /jobs filter (?freq=, in the
// folded panel, counted on the Filters button, also in map view), the job
// form (required to submit; for one-off the start date becomes "Date (or
// first day)" and is required), the preview, /admin's review and the
// dashboard's "Add how often this job happens". English and Italian.
const { chromium } = require('./lib/browser.js');
const { mock, JOBS } = require('./lib/mock.js');
const { emock, employerLogin } = require('./lib/emock.js');
const { amock, login: adminLogin } = require('./lib/amock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const desk = { viewport: { width: 1280, height: 900 } };
const phone = { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true };
const txt = (p, s) => p.innerText(s).catch(() => '');
const titles = (p) => p.$$eval('.jobs-list-col > .job-list .role-title', (e) => e.map((x) => x.textContent));
const freqTag = (p, title) => p.locator('.job-card', { hasText: title }).locator('.tag-freq').allInnerTexts();
// The logins are driven in English: switch afterwards, as i18n.test.js does.
const toLang = (p, lang) => p.evaluate((l) => localStorage.setItem('gigome-lang', l), lang);
const italian = (ctx) => ctx.addInitScript(() => { try { localStorage.setItem('gigome-lang', 'it'); } catch (e) { /* private mode */ } });

// The mock's jobs, with a date on the one-off (13 December 2026 is a Sunday).
const jobs = JOBS.map((j) => (j.title === 'Event host' ? { ...j, start_date: '2026-12-13' } : { ...j }));

(async () => {
  const b = await chromium.launch();

  // ---- Tags: cards and job pages, English and Italian
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk); if (lang === 'it') await italian(ctx);
    await mock(ctx, { jobs }); await stubMap(ctx, {}); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(300);
    const oneOff = lang === 'en' ? 'One-off, Sun 13 Dec' : 'Una tantum, dom 13 dic';
    const recurring = lang === 'en' ? 'Recurring' : 'Ricorrente';
    ok(JSON.stringify(await freqTag(p, 'Event host')) === JSON.stringify([oneOff]), `${lang}: one-off card tag with its date: ` + JSON.stringify(await freqTag(p, 'Event host')));
    ok(JSON.stringify(await freqTag(p, 'English tutor')) === JSON.stringify([recurring]), `${lang}: recurring card tag: ` + JSON.stringify(await freqTag(p, 'English tutor')));
    ok((await freqTag(p, 'Weekend barista')).length === 0 && (await freqTag(p, 'Finance assistant')).length === 0, `${lang}: no tag for jobs without a value`);
    // In the same row as the schedule tags, right after them.
    const order = await p.locator('.job-card', { hasText: 'Event host' }).locator('.role-tags .tag').evaluateAll((els) => els.map((e) => e.className));
    const w = order.findIndex((c) => /tag-when/.test(c)), f = order.findIndex((c) => /tag-freq/.test(c));
    ok(w >= 0 && f === w + 1, `${lang}: the tag sits right after the schedule tags: ` + order.join(' | '));
    const look = await p.$$eval('.tag-freq', (els) => els.map((e) => e.className + ' ' + (e.scrollWidth > e.clientWidth + 1 ? 'cut' : 'whole')));
    ok(look.every((x) => x === 'tag tag-freq whole'), `${lang}: the neutral tag style, nothing cut off: ` + look.join(', '));
    const host = jobs.find((j) => j.title === 'Event host'), tutor = jobs.find((j) => j.title === 'English tutor'), barista = jobs.find((j) => j.title === 'Weekend barista');
    await p.goto(E + '/jobs/' + host.id); await p.waitForSelector('.detail .tags');
    ok((await p.locator('.detail .tags .tag-freq').allInnerTexts()).join() === oneOff, `${lang}: job page: one-off tag with its date`);
    await p.goto(E + '/jobs/' + tutor.id); await p.waitForSelector('.detail .tags');
    ok((await p.locator('.detail .tags .tag-freq').allInnerTexts()).join() === recurring, `${lang}: job page: recurring tag`);
    await p.goto(E + '/jobs/' + barista.id); await p.waitForSelector('.detail .tags');
    ok(await p.locator('.detail .tags .tag-freq').count() === 0, `${lang}: job page: no tag without a value`);
    ok(errs.length === 0, `${lang}: no page errors: ` + errs.join('; '));
    await ctx.close();
  }

  // ---- The filter: ?freq=, in the folded panel, counted, jobs without a value never match
  { const ctx = await b.newContext(desk); const log = await mock(ctx, { jobs }); await stubMap(ctx, log); const p = await ctx.newPage();
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(300);
    const t = p.locator('.job-filters-toggle');
    ok(!(await p.locator('select[name=freq]').isVisible()), 'filter: folded behind "Filters"');
    await t.click(); await p.waitForTimeout(200);
    ok(await p.getByLabel('How often').count() === 1, 'filter: labelled "How often"');
    const opts = await p.$$eval('select[name=freq] option', (o) => o.map((x) => x.value + ':' + x.textContent));
    ok(opts.join('|') === ':Any|one_off:One-off|recurring:Recurring', 'filter: Any, One-off, Recurring: ' + opts.join('|'));
    await p.selectOption('select[name=freq]', 'one_off'); await p.waitForTimeout(600);
    ok(new URL(p.url()).searchParams.get('freq') === 'one_off', 'filter: freq=one_off in the URL: ' + p.url());
    ok((await titles(p)).join('|') === 'Event host', 'filter: only the one-off job (jobs without a value never match): ' + (await titles(p)).join('|'));
    ok(log.jobs.some((q) => new URLSearchParams(q).get('frequency') === 'eq.one_off'), 'filter: asked of the database as frequency=eq.one_off');
    ok((await p.innerText('.job-filters-toggle .filter-count')) === '1' && (await p.innerText('.job-filters-toggle .sr-only')).trim() === ', 1 active', 'filter: counted on the Filters button');
    await p.selectOption('select[name=freq]', 'recurring'); await p.waitForTimeout(600);
    ok((await titles(p)).join('|') === 'English tutor', 'filter: recurring: ' + (await titles(p)).join('|'));
    await p.click('button:has-text("Clear filters")'); await p.waitForTimeout(500);
    ok(!new URL(p.url()).searchParams.has('freq') && (await titles(p)).length === jobs.length, 'Clear filters removes it');
    // An unknown value is ignored.
    await p.goto(E + '/jobs?freq=weekly'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(300);
    ok((await titles(p)).length === jobs.length && (await t.innerText()).trim() === 'Filters', 'unknown value ignored, not counted');
    // Map view: the same jobs as the list.
    const n = log.jobs.length;
    await p.goto(E + '/jobs?freq=one_off&view=map'); await p.waitForTimeout(1200);
    ok(log.jobs.slice(n).some((q) => new URLSearchParams(q).get('frequency') === 'eq.one_off'), 'map view: the same filter');
    ok((await titles(p)).join('|') === 'Event host', 'map view: the list beside the map is filtered too: ' + (await titles(p)).join('|'));
    ok(await p.getAttribute('.job-filters-toggle', 'aria-expanded') === 'true', 'from a link with the filter: the panel starts open (768px and up)');
    await ctx.close(); }

  // phones: folded, the count includes it; Italian label
  { const ctx = await b.newContext(phone); await italian(ctx); await mock(ctx, { jobs }); const p = await ctx.newPage();
    await p.goto(E + '/jobs?freq=recurring'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(300);
    ok(await p.getAttribute('.job-filters-toggle', 'aria-expanded') === 'false' && (await p.innerText('.job-filters-toggle .filter-count')) === '1', 'phone: folded, counted');
    await p.click('.job-filters-toggle'); await p.waitForTimeout(200);
    ok(await p.getByLabel('Con che frequenza').count() === 1, 'Italian: "Con che frequenza"');
    const opts = await p.$$eval('select[name=freq] option', (o) => o.map((x) => x.textContent));
    ok(opts.join('|') === 'Qualsiasi|Una tantum|Ricorrente', 'Italian options: ' + opts.join('|'));
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'phone: no sideways scroll');
    await ctx.close(); }

  // ---- Job form: required to submit, the date label switch, the preview
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk);
    // The form refuses a one-off date in the past: a fixed day, before the date typed below.
    await ctx.clock.setFixedTime(new Date('2026-12-10T10:00:00Z'));
    const { log } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); await stubMap(ctx, {}); const p = await ctx.newPage();
    await employerLogin(p, E); await toLang(p, lang); await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=frequency]'); await p.waitForTimeout(300);
    const L = lang === 'en'
      ? { legend: 'How often', opts: ['One-off Happens once, on one day or a few days in a row', 'Recurring Happens regularly, e.g. every week'], start: 'Start date (optional)', date: 'Date (or first day) (required to submit)', errFreq: 'Choose how often the job happens.', errDate: 'Add the date of a one-off job, or its first day.', submit: 'Submit for review', preview: 'Preview', tag: 'One-off, Sat 19 Dec', recurring: 'Recurring' }
      : { legend: 'Con che frequenza', opts: ['Una tantum Si svolge una volta sola, in un giorno o in pochi giorni di fila', 'Ricorrente Si ripete con regolarità, ad esempio ogni settimana'], start: 'Data di inizio (opzionale)', date: 'Data (o primo giorno) (obbligatoria per inviarla)', errFreq: 'Scegli con che frequenza si lavora.', errDate: 'Indica la data del lavoro una tantum, o il suo primo giorno.', submit: 'Invia per la revisione', preview: 'Anteprima', tag: 'Una tantum, sab 19 dic', recurring: 'Ricorrente' };
    const group = p.locator('fieldset.check-group', { has: p.locator('input[name=frequency]') });
    ok((await group.locator('legend').innerText()).startsWith(L.legend), `${lang} form: "${L.legend}" group: ` + await group.locator('legend').innerText());
    // (": " between the two is for screen readers only.)
    const labels = (await group.locator('label').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').replace(' : ', ' ').trim());
    ok(JSON.stringify(labels) === JSON.stringify(L.opts), `${lang} form: two options, each saying what it means: ` + JSON.stringify(labels));
    ok(await p.locator('input[name=frequency]:checked').count() === 0, `${lang} form: nothing chosen at first`);
    const dateLabel = () => p.locator('label', { has: p.locator('input[name=start_date]') }).locator('span').first().innerText();
    ok((await dateLabel()).replace(/\s+/g, ' ') === L.start, `${lang} form: "${L.start}" before choosing: ` + await dateLabel());
    await p.fill('input[name=title]', 'Gallery opening host'); await p.selectOption('select[name=job_type]', 'gig'); await p.selectOption('select[name=category]', 'events');
    await p.fill('input[name=hours_per_week]', '6'); await p.selectOption('select[name=area_id]', '16'); await p.check('input[name=schedule][value=weekends]');
    await p.selectOption('select[name=pay_unit]', 'project'); await p.fill('input[name=pay_min]', '90'); await p.fill('input[name=apply_url]', 'nebbia.it/jobs');
    const n0 = log.req.length;
    await p.click(`button:has-text("${L.submit}")`); await p.waitForTimeout(300);
    ok((await txt(p, 'main')).includes(L.errFreq) && !log.req.slice(n0).some((x) => x.method === 'POST' && x.path === '/rest/v1/jobs'), `${lang} form: required to submit, nothing sent`);
    await p.check('input[name=frequency][value=one_off]'); await p.waitForTimeout(100);
    ok((await dateLabel()).replace(/\s+/g, ' ') === L.date, `${lang} form: one-off: "${L.date}": ` + await dateLabel());
    await p.click(`button:has-text("${L.submit}")`); await p.waitForTimeout(300);
    ok((await txt(p, 'main')).includes(L.errDate) && !(await txt(p, 'main')).includes(L.errFreq) && !log.req.slice(n0).some((x) => x.method === 'POST' && x.path === '/rest/v1/jobs'),
      `${lang} form: a one-off needs its date to be submitted`);
    ok(await p.getAttribute('input[name=start_date]', 'aria-invalid') === 'true', `${lang} form: the date field is marked`);
    await p.check('input[name=frequency][value=recurring]'); await p.waitForTimeout(100);
    ok((await dateLabel()).replace(/\s+/g, ' ') === L.start, `${lang} form: recurring: back to "${L.start}"`);
    await p.click(`button:has-text("${L.preview}")`); await p.waitForSelector('.preview-banner'); await p.waitForTimeout(300);
    ok((await p.locator('.detail .tags .tag-freq').allInnerTexts()).join() === L.recurring, `${lang} preview: the recurring tag`);
    await p.click('.preview-banner button'); await p.waitForTimeout(300);
    await p.check('input[name=frequency][value=one_off]'); await p.fill('input[name=start_date]', '2026-12-19');
    await p.click(`button:has-text("${L.preview}")`); await p.waitForSelector('.preview-banner'); await p.waitForTimeout(300);
    ok((await p.locator('.detail .tags .tag-freq').allInnerTexts()).join() === L.tag, `${lang} preview: "${L.tag}": ` + (await p.locator('.detail .tags .tag-freq').allInnerTexts()).join());
    await p.click('.preview-banner button'); await p.waitForTimeout(300);
    ok(await p.isChecked('input[name=frequency][value=one_off]'), `${lang} form: back from the preview, the choice is kept`);
    await p.click(`button:has-text("${L.submit}")`); await p.waitForTimeout(900);
    const post = log.req.slice(n0).find((x) => x.method === 'POST' && x.path === '/rest/v1/jobs');
    ok(post && post.body.frequency === 'one_off' && post.body.start_date === '2026-12-19', `${lang} form: sends frequency and the date: ` + JSON.stringify(post && [post.body.frequency, post.body.start_date]));
    await ctx.close();
  }

  // A draft can be saved without it; editing a job loads its value
  { const ctx = await b.newContext(desk);
    const { log } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' }, jobs: [{ title: 'One evening', job_type: 'gig', hours_per_week: 4, status: 'draft', area_id: 3, frequency: 'one_off', start_date: '2026-12-13' }] });
    await stubMap(ctx, {}); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard/jobs/j1/edit'); await p.waitForSelector('input[name=frequency]'); await p.waitForTimeout(300);
    ok(await p.isChecked('input[name=frequency][value=one_off]') && await p.inputValue('input[name=start_date]') === '2026-12-13', 'edit: the saved value and date are loaded');
    await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=frequency]'); await p.waitForTimeout(300);
    await p.fill('input[name=title]', 'Draft without how often'); await p.selectOption('select[name=job_type]', 'gig'); await p.fill('input[name=hours_per_week]', '4');
    const n0 = log.req.length;
    await p.click('button:has-text("Save as draft")'); await p.waitForTimeout(800);
    const post = log.req.slice(n0).find((x) => x.method === 'POST' && x.path === '/rest/v1/jobs');
    ok(post && post.body.frequency === null, 'a draft is saved without it: ' + JSON.stringify(post && post.body.frequency));
    await ctx.close(); }

  // ---- Dashboard: "Add how often this job happens" for jobs without a value
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk);
    await emock(ctx, { company: { name: 'Nebbia', status: 'approved' }, jobs: [
      { title: 'Old live job', job_type: 'gig', hours_per_week: 5, status: 'published', area_id: 3, frequency: null },
      { title: 'New live job', job_type: 'gig', hours_per_week: 5, status: 'published', area_id: 3, frequency: 'recurring' },
      { title: 'Old rejected job', job_type: 'gig', hours_per_week: 5, status: 'rejected', area_id: 3, frequency: null, review_note: 'No.' }
    ] });
    const p = await ctx.newPage(); await employerLogin(p, E); await toLang(p, lang); await p.goto(E + '/dashboard'); await p.waitForSelector('.dash-job'); await p.waitForTimeout(300);
    const line = lang === 'en' ? 'Add how often this job happens' : 'Indica con che frequenza si lavora';
    const old = p.locator('.dash-job', { hasText: 'Old live job' }).locator('.dash-freq a');
    ok((await old.innerText()) === line && (await old.getAttribute('href')) === '/dashboard/jobs/j1/edit', `${lang} dashboard: "${line}", linking to its edit page`);
    ok((await old.getAttribute('aria-label')).includes('Old live job'), `${lang} dashboard: the link names the job for screen readers`);
    ok(await p.locator('.dash-job', { hasText: 'New live job' }).locator('.dash-freq').count() === 0, `${lang} dashboard: no line for a job with a value`);
    ok(await p.locator('.dash-job', { hasText: 'Old rejected job' }).locator('.dash-freq').count() === 0, `${lang} dashboard: no line for a rejected job (it can't be edited)`);
    await old.click(); await p.waitForSelector('input[name=frequency]');
    ok(new URL(p.url()).pathname === '/dashboard/jobs/j1/edit' && await p.locator('input[name=frequency]:checked').count() === 0, `${lang} dashboard: the link opens the form, nothing chosen yet`);
    await ctx.close();
  }

  // ---- /admin: the review shows it; a pending job without it is flagged and can't be published
  { const ctx = await b.newContext(desk);
    await amock(ctx, { admin: true, extraJobs: [{ id: 'pj8', title: 'Pending without how often', description: 'x', job_type: 'gig', location: null, remote: false, hours_per_week: 5, pay: null, italian_level: 'none', start_date: null, expires_at: new Date(Date.now() + 864e5 * 30).toISOString(), status: 'pending', created_at: new Date().toISOString(), review_note: null, reviewed_at: null, company_id: 'c3', area_id: 2, areas: { name: 'Brera' }, schedule: ['weekends'], pay_unit: 'hour', pay_min: 10, pay_max: null }] });
    const p = await ctx.newPage(); await p.goto(E + '/login'); await adminLogin(p); await p.goto(E + '/admin'); await p.waitForSelector('#admin-jobs');
    const item = p.locator('#admin-jobs .admin-item', { hasText: 'Pending without how often' });
    ok((await item.innerText()).includes('No frequency.'), 'admin: a pending job without it is flagged: ' + (await item.innerText()).slice(0, 300));
    for (const c of await item.locator('.admin-checklist input').all()) await c.check();
    ok(await item.locator('button:has-text("Publish")').isDisabled(), 'admin: its Publish stays off');
    const other = p.locator('#admin-jobs .admin-item', { hasText: 'Weekend barista' }).first();
    ok((await other.innerText()).includes('How often') && (await other.innerText()).includes('Recurring') && !(await other.innerText()).includes('No frequency'), 'admin: the review lists how often');
    await ctx.close(); }

  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
