const { OUT } = require('./lib/browser.js');
const { chromium, devices } = require('./lib/browser.js');
const { amock, login, ID } = require('./lib/amock.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const desk = { viewport: { width: 1280, height: 900 } };
const txt = (p, s) => p.innerText(s).catch(() => '');
const frames = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const SEL = "main a:not(.role-row),main button,main input,main select,main textarea,.site-footer a,.site-footer button:not(.footer-link-btn),.menu-panel a,.menu-panel button,.maplibregl-ctrl-attrib";
const probe = (sel) => { const b = document.querySelector('.feedback-fab'); const r = b.getBoundingClientRect(); const shown = !b.hasAttribute('data-away'); const hits = [];
  for (const el of document.querySelectorAll(sel)) { const q = el.getBoundingClientRect(); if (q.width && q.height && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) hits.push((el.textContent || el.name || '').trim().slice(0, 20)); }
  return { shown, hits }; };

(async () => {
  const b = await chromium.launch();

  // ---- report this job
  { const ctx = await b.newContext(desk); const { log } = await amock(ctx); const p = await ctx.newPage();
    await p.goto(E + '/jobs/' + ID(1)); await p.waitForTimeout(500);
    const out = p.locator('.report-job-out a');
    ok(await out.getAttribute('href') === '/login?next=%2Fjobs%2F' + ID(1), 'logged out: "Log in to report it" back to this job');
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/jobs/' + ID(1)); await p.waitForTimeout(500);
    await p.click('button:has-text("Report this job")');
    const reasons = await p.$$eval('.report-reasons label', (els) => els.map((e) => e.textContent.trim()));
    ok(reasons.join('|') === 'Scam, or payment demanded from students|Illegal or unsafe|Misleading pay or hours|Discriminatory|Something else', 'five reasons: ' + reasons.join('|'));
    await p.click('button:has-text("Send report")'); await p.waitForTimeout(200);
    ok((await txt(p, '.report-form')).includes('Choose a reason.') && !log.reportPosts, 'reason required, nothing sent');
    await p.check('input[name=reason][value=scam]'); await p.fill('textarea[name=details]', '  They want €50 first.  ');
    await p.screenshot({ path: OUT + '/report-form.png', fullPage: true });
    await p.click('button:has-text("Send report")'); await p.waitForTimeout(500);
    ok(JSON.stringify(log.reportPosts[0]) === JSON.stringify({ job_id: ID(1), reason: 'scam', details: 'They want €50 first.' }), 'report sent with job, reason, trimmed details: ' + JSON.stringify(log.reportPosts[0]));
    ok((await txt(p, 'main')).includes("Thanks for telling us. We'll look into it."), 'thanks shown');
    await p.reload(); await p.waitForTimeout(500);
    await p.click('button:has-text("Report this job")'); await p.check('input[name=reason][value=other]'); await p.click('button:has-text("Send report")'); await p.waitForTimeout(500);
    ok((await txt(p, 'main')).includes("You've already reported this job."), 'second report: already reported');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); await amock(ctx, { reportFail: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/jobs/' + ID(1)); await p.waitForTimeout(500);
    await p.click('button:has-text("Report this job")'); await p.check('input[name=reason][value=misleading]'); await p.click('button:has-text("Send report")'); await p.waitForTimeout(500);
    ok((await txt(p, '.report-form')).includes("We couldn't send your report"), 'report error shown, form kept');
    await ctx.close(); }

  // ---- /admin is a 404 for everyone but admins
  { const ctx = await b.newContext(desk); const { log } = await amock(ctx); const p = await ctx.newPage();
    await p.goto(E + '/admin'); await p.waitForTimeout(500);
    ok((await txt(p, 'main')).includes('Page not found') && (await p.title()).startsWith('Page not found'), 'logged out /admin: 404 page, with its title: ' + await p.title());
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(500);
    ok((await txt(p, 'main')).includes('Page not found') && log.rpcs.some((x) => x[0] === 'is_admin'), 'logged-in non-admin /admin: 404 page (after asking is_admin)');
    ok(!log.rpcs.some((x) => x[0].startsWith('admin_')), 'non-admin: no admin data requested');
    await ctx.close(); }

  // ---- admin
  { const ctx = await b.newContext(desk); const { log, db } = await amock(ctx, { admin: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(800);
    const t = await txt(p, 'main');
    ok(t.includes('Moderation') && t.includes('2 companies, 2 jobs and 1 open report waiting.'), 'admin: summary of the queue');
    const c1 = p.locator('.admin-item', { hasText: 'Nebbia Coffee Bar' }).first();
    const c1t = await c1.innerText();
    ok(c1t.includes('hiring@nebbia.it') && c1t.includes('owner@nebbia.it') && c1t.includes('nebbia.it') && c1t.includes('Specialty coffee.'), 'company: website, description, contact and login email');
    ok((await c1.locator('.admin-promise').innerText()).replace(/\s+/g, ' ').trim() === 'Check before approving Login email, website and description match'
       && await c1.locator('.admin-promise input').count() === 0, 'company: what /how-it-works and /safety promise we check, display only (no box to tick)');
    await c1.locator('button:has-text("Approve")').click(); await p.waitForTimeout(600);
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_set_company_status').pop()[1]) === JSON.stringify({ p_company_id: 'c1', p_status: 'approved' }), 'approve company');
    ok(!(await txt(p, '#admin-companies')).includes('Nebbia Coffee Bar') && (await txt(p, 'main')).includes('1 company,'), 'approved company leaves the queue');
    p.once('dialog', (d) => d.accept());
    await p.locator('.admin-item', { hasText: 'Fintra' }).locator('button:has-text("Reject")').click(); await p.waitForTimeout(600);
    ok(db.companies.find((c) => c.id === 'c2').status === 'rejected', 'reject company');

    const j1 = p.locator('#admin-jobs .admin-item', { hasText: 'Weekend barista' });
    const j1t = await j1.innerText();
    ok(j1t.includes('Approved Co') && j1t.includes('€11/h') && j1t.includes('https://nebbia.it/jobs') && j1t.includes('Serve coffee.'), 'job: company, pay, how to apply, description');
    ok((await j1.locator('.admin-checklist label').count()) === 5, 'job: five-item review checklist');
    const items = (await j1.locator('.admin-checklist label').allInnerTexts()).map((x) => x.trim());
    ok(JSON.stringify(items) === JSON.stringify(['Company: login email, website and description match', 'Role clearly described', 'Pay and hours stated', 'Nothing asked of students up front (fees, deposits, documents)', 'Nothing discriminatory or unlawful']),
       'job checklist: the same words /how-it-works and /safety promise: ' + JSON.stringify(items));
    const pub = j1.locator('button:has-text("Publish")');
    ok(await pub.isDisabled(), 'Publish disabled until the checklist is ticked');
    for (const box of await j1.locator('.admin-checklist input').all()) await box.check();
    ok(!(await pub.isDisabled()), 'all ticked: Publish enabled');
    const j2 = p.locator('#admin-jobs .admin-item', { hasText: 'Promoter' });
    ok((await j2.innerText()).includes('25 h/week (over 20)') && (await j2.innerText()).includes('Not stated') && (await j2.innerText()).includes('Earlier note: "Add pay."'), 'job 2: hours over 20 flagged, pay not stated, earlier note');
    const before = log.rpcs.length;
    await j2.locator('button:has-text("Request changes")').click(); await p.waitForTimeout(200);
    ok((await j2.innerText()).includes('Write a note for the employer first') && log.rpcs.length === before, 'request changes needs a note (no call)');
    await j2.locator('textarea').fill('Remove the joining fee and state the pay.');
    await p.screenshot({ path: OUT + '/admin.png', fullPage: true });
    await j2.locator('button:has-text("Request changes")').click(); await p.waitForTimeout(600);
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_review_job').pop()[1]) === JSON.stringify({ p_job_id: 'pj2', p_status: 'changes_requested', p_note: 'Remove the joining fee and state the pay.' }), 'request changes with the note');
    await pub.click(); await p.waitForTimeout(600);
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_review_job').pop()[1]) === JSON.stringify({ p_job_id: 'pj1', p_status: 'published', p_note: null }), 'publish');
    ok((await txt(p, '#admin-jobs')).includes('None.'), 'job queue empty');

    const r1 = p.locator('#admin-reports .admin-item').first();
    const r1t = await r1.innerText();
    ok(r1t.includes('Scam, or payment demanded from students') && r1t.includes('They asked me for a €50 fee.') && r1t.includes('Marco Bianchi (student)') && r1t.includes('Weekend barista (live)') && r1t.includes('https://nebbia.it/apply'), 'report: reason, details, reporter, job and its contact');
    await r1.locator('button:has-text("Resolve the report")').click(); await p.waitForTimeout(200);
    ok((await r1.innerText()).includes('Write a note first'), 'resolve needs a note');
    await r1.locator('textarea').fill('Asked for a fee: unpublished.');
    p.once('dialog', (d) => d.accept());
    await r1.locator('button:has-text("Unpublish the job")').click(); await p.waitForTimeout(700);
    ok(db.jobs.find((x) => x.id === ID(1)).status === 'closed' && JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_review_job').pop()[1]) === JSON.stringify({ p_job_id: ID(1), p_status: 'closed', p_note: 'Asked for a fee: unpublished.' }), 'unpublish = admin_review_job closed with the note');
    const r1b = p.locator('#admin-reports .admin-item').first();
    ok(await r1b.locator('button:has-text("Unpublish the job")').count() === 0 && (await r1b.innerText()).includes('Closed'), 'after unpublishing: job shown as Closed, report still open');
    ok(await r1b.locator('textarea').inputValue() === 'Asked for a fee: unpublished.' && !(await r1b.locator('button:has-text("Resolve the report")').isDisabled()), 'note kept, Resolve still usable');
    p.once('dialog', (d) => { log.rejectDialog = d.message(); d.accept(); });
    await r1b.locator('button:has-text("Reject the company")').click(); await p.waitForTimeout(700);
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_set_company_status').pop()[1]) === JSON.stringify({ p_company_id: 'c3', p_status: 'rejected' }) && /All its jobs disappear/.test(log.rejectDialog || ''), 'report: "Reject the company" rejects the company of the job (logged function), after a warning');
    const r1c = p.locator('#admin-reports .admin-item').first();
    ok(await r1c.locator('button:has-text("Reject the company")').count() === 0, 'company already rejected: button gone');
    await r1c.locator('button:has-text("Resolve the report")').click(); await p.waitForTimeout(700);
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_resolve_report').pop()[1]) === JSON.stringify({ p_report_id: 'r1', p_note: 'Asked for a fee: unpublished.' }), 'resolve the report with the note');
    const lg = await txt(p, '.admin-log');
    ok(['Company approved', 'Company rejected', 'Changes requested', 'Job published', 'Job unpublished', 'Report resolved'].every((w) => lg.includes(w)) && lg.includes('Ana Rossi') && /\d{1,2} \w{3} \d{4}/.test(lg), 'recent decisions: every decision with who and when');
    ok(lg.includes('"Asked for a fee: unpublished."'), 'log shows notes');
    await ctx.close(); }

  // ---- the account lists: read only, newest first, search and pages
  { const ctx = await b.newContext(desk); const { log } = await amock(ctx, { admin: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('#admin-accounts tbody tr');
    const sec = p.locator('#admin-accounts');
    ok((await sec.locator('.admin-accounts-note').innerText()).trim() === "For running GigoMe only. Don't use these emails for newsletters or promotion without consent.", 'accounts: the note above the lists');
    const st = sec.locator('.admin-accounts-list').nth(0), em = sec.locator('.admin-accounts-list').nth(1);
    ok((await st.locator('thead').innerText()).replace(/\s+/g, ' ').trim() === 'Email Name University Signed up with Signed up Last login', 'students: the columns');
    ok(await st.locator('tbody tr').count() === 25 && (await st.locator('tbody tr').first().innerText()).includes('student0@studbocconi.it'), 'students: first page of 25, newest first');
    const s1 = await st.locator('tbody tr').nth(1).innerText(), s2 = await st.locator('tbody tr').nth(2).innerText(), s3 = await st.locator('tbody tr').nth(3).innerText();
    ok(s1.includes('No name yet') && s2.includes('Other: Accademia di Brera') && s2.includes('Told us (any email)') && s3.includes('Never') && /University email/.test(s1), 'students: no name, "Other", method and "Never"');
    ok((await st.locator('.admin-pager').innerText()).includes('1–25 of 30'), 'students: range shown');
    // Sign-ups that never entered their code: listed, marked, not counted (as admin_stats()).
    const unfinished = await st.locator('tbody tr:has(.admin-unfinished)').evaluateAll((trs) => trs.map((tr) => tr.querySelector('td').innerText.replace(/\s+/g, ' ').trim()));
    ok(unfinished.join(' | ') === "student4@studbocconi.it Didn't finish sign-up | student7@studbocconi.it Didn't finish sign-up", 'students: sign-ups without their code marked "Didn\'t finish sign-up": ' + unfinished.join(' | '));
    ok((await st.locator('.admin-accounts-counted').innerText()).trim() === 'Counted: 28 students who entered their code. Not counted: 2 sign-ups that never entered their code.', 'students: only those who entered their code are counted');
    ok((await p.locator('#admin-students').innerText()).includes('Only students who entered their code are counted.'), 'students table: says who is counted');
    ok(await st.locator('button:has-text("Previous")').isDisabled(), 'students: Previous off on the first page');
    await st.locator('button:has-text("Next")').click(); await p.waitForTimeout(400);
    ok(await st.locator('tbody tr').count() === 5 && (await st.locator('.admin-pager').innerText()).includes('26–30 of 30') && await st.locator('button:has-text("Next")').isDisabled(), 'students: second page of 5');
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_list_students').pop()[1]) === JSON.stringify({ p_search: null, p_offset: 25, p_limit: 25 }), 'students: page asked of the database');
    await st.locator('input[type=search]').fill('  BRERA '); await p.waitForTimeout(800);
    ok(await st.locator('tbody tr').count() === 1 && (await st.locator('tbody').innerText()).includes('student2@studbocconi.it') && await st.locator('.admin-pager').count() === 0
       && (await st.innerText()).includes('1 account'), 'students: search from the first page, one match');
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_list_students').pop()[1]) === JSON.stringify({ p_search: 'BRERA', p_offset: 0, p_limit: 25 }), 'students: search sent to the database, trimmed');
    await st.locator('input[type=search]').fill('nobody-here'); await p.waitForTimeout(800);
    ok((await st.innerText()).includes('No accounts match.'), 'students: no match');
    ok((await em.locator('thead').innerText()).replace(/\s+/g, ' ').trim() === 'Company Email Company status Jobs Signed up Last login', 'employers: the columns');
    const e1 = await em.locator('tbody tr').nth(0).innerText(), e2 = await em.locator('tbody tr').nth(1).innerText();
    ok(e1.includes('Nebbia Coffee Bar') && e1.includes('owner@nebbia.it') && e1.includes('Approved') && e1.includes('3 (1 live)'), 'employers: company, email, status, jobs');
    ok(e2.includes('No company yet') && e2.includes('new@gmail.example') && e2.includes('Never'), 'employers: an account without a company');
    ok(await sec.locator('input:not([type=search]), textarea, select, a[download]').count() === 0
       && (await sec.locator('button').allInnerTexts()).every((x) => /^(Previous|Next)$/.test(x.trim())), 'accounts: nothing to edit or export, only Previous and Next');
    await em.locator('input[type=search]').fill('nebbia'); await p.waitForTimeout(800);
    ok(await em.locator('tbody tr').count() === 1, 'employers: search');
    await p.screenshot({ path: OUT + '/admin-accounts.png', fullPage: true });
    await ctx.close(); }

  // ---- 320px and 375px: the review lists are not cut off
  for (const width of [320, 375]) {
    const ctx = await b.newContext({ viewport: { width, height: 640 }, isMobile: true, hasTouch: true }); await amock(ctx, { admin: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('.admin-promise');
    const cut = await p.$$eval('.admin-promise, .admin-promise *, .admin-checklist, .admin-checklist *', (els) => els.filter((e) => e.offsetParent !== null).filter((e) => {
      const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.left < -0.5 || r.right > innerWidth + 0.5; }).map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 30)));
    ok(cut.length === 0 && !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${width}px /admin: review lists not cut off, no sideways scroll: ${cut.join(', ')}`);
    await ctx.close();
  }

  // ---- phones
  for (const [name, dev] of [['iPhone SE', { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['iPhone 13', devices['iPhone 13']]]) {
    const ctx = await b.newContext(dev); await amock(ctx, { admin: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p);
    for (const [u, open] of [['/admin', false], ['/jobs/' + ID(1), true]]) {
      await p.goto(E + u); await p.waitForTimeout(800);
      if (open) await p.click('button:has-text("Report this job")');
      ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${name} ${u}: no sideways scroll`);
      const max = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight); let bad = 0;
      for (let y = 0; y <= max + 30; y += 31) { await p.evaluate((yy) => scrollTo(0, yy), y); await frames(p); const r = await p.evaluate(probe, SEL); if (r.shown && r.hits.length) { bad++; if (bad < 3) console.log('  overlap', u, y, r.hits); } }
      ok(bad === 0, `${name} ${u}: feedback button never covers a control`);
      if (name === 'iPhone 13' && u === '/admin') await p.screenshot({ path: OUT + '/phone-admin.png', fullPage: true });
    }
    await ctx.close();
  }

  // ---- a report whose job was deleted: kept, with the job title and company name only
  { const ctx = await b.newContext(desk); await amock(ctx, { admin: true, goneReport: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(800);
    const r2 = p.locator('#admin-reports .admin-item', { hasText: 'Pay was half.' });
    const t2 = await r2.innerText().catch(() => '');
    ok(t2.includes('The job no longer exists: "Night shift" at Gone Ltd.') && t2.includes('A deleted account'), 'report on a deleted job: its kept title and company, reporter deleted: ' + t2.slice(0, 200));
    ok(await r2.locator('button:has-text("Unpublish the job")').count() === 0 && await r2.locator('button:has-text("Reject the company")').count() === 0
       && await r2.locator('button:has-text("Resolve the report")').count() === 1, 'only "Resolve the report" is offered for it');
    await ctx.close();
  }

  // ---- Example listings: realistic names, so /admin tags them
  { const ctx = await b.newContext(desk); await amock(ctx, { admin: true, exampleReport: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('#admin-reports .admin-item');
    const exItem = p.locator('#admin-reports .admin-item', { hasText: 'Testing the report button.' });
    const realItem = p.locator('#admin-reports .admin-item', { hasText: 'They asked me for a €50 fee.' });
    ok(await exItem.locator('.tag-example').count() === 1 && (await exItem.locator('.tag-example').textContent()) === 'Example listing, not a real job', 'admin: a report on an example job shows the "Example" tag');
    ok(await realItem.locator('.tag-example').count() === 0, 'admin: a report on a real job has none');
    const ex = p.locator('.admin-log li', { hasText: 'Barista, weekend mornings' });
    ok(await ex.locator('.tag-example').count() === 1 && await p.locator('.admin-log li', { hasText: 'Approved Co' }).locator('.tag-example').count() === 0, 'admin: recent decisions tag the example, not the real company');
    await ctx.close(); }

  // ---- /admin/analytics: admins only, one call per period, nothing written
  { const ctx = await b.newContext(desk); const { log } = await amock(ctx); const p = await ctx.newPage();
    await p.goto(E + '/admin/analytics'); await p.waitForTimeout(800);
    ok((await txt(p, 'main')).includes('Page not found'), 'logged out /admin/analytics: 404 page');
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin/analytics'); await p.waitForTimeout(800);
    ok((await txt(p, 'main')).includes('Page not found') && !log.rpcs.some((x) => x[0] === 'admin_analytics'), 'non-admin /admin/analytics: 404 page, no analytics requested');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); const { log } = await amock(ctx, { admin: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(800);
    await p.click('a[href="/admin/analytics"]'); await p.waitForSelector('.analytics-tiles');
    ok(p.url().endsWith('/admin/analytics') && (await p.title()).startsWith('Analytics'), '/admin links to /admin/analytics, titled Analytics: ' + await p.title());
    ok(JSON.stringify(log.analytics) === JSON.stringify([{ p_days: 30 }]), 'one call, the last 30 days by default: ' + JSON.stringify(log.analytics));
    const tiles = await p.$$eval('.analytics-tiles >> nth=0 >> dt', (els) => els.map((e) => e.textContent));
    ok(tiles.join('|') === 'Visits|Page views|Job page views|Student sign-ups|Employer sign-ups|Jobs published|Live jobs now|Apply clicks|Students who clicked Apply|Jobs saved|Companies followed|Searches saved', 'overview tiles: ' + tiles.join('|'));
    const main = await txt(p, 'main');
    ok(main.includes('1 with a university email, 0 with another email') && main.includes('2 businesses, 1 private people'), 'sign-ups split by kind');
    ok(/Visits last updated: \d/.test(main), 'when the visits were last updated');
    ok(await p.locator('.analytics-chart').count() === 4 && await p.locator('.analytics-chart').first().locator('.analytics-bar').count() === 30, 'four charts, one bar per day');
    const sr = await p.locator('.analytics-chart').first().locator('table.sr-only tbody tr').count();
    ok(sr === 30, 'each chart has its numbers in a table for screen readers: ' + sr);
    const row = p.locator('.analytics-listings tbody tr', { hasText: 'Weekend barista (live)' });
    const cells = await row.locator('td').allInnerTexts();
    ok(cells.join('|') === '40|2|1|5%|3|5', 'listing row: views, clicks, students, apply rate, saves, all time: ' + cells.join('|'));
    ok(await row.locator('a').getAttribute('href') === '/jobs/' + ID(1), 'the listing links to its job page');
    const ex = p.locator('.analytics-listings tbody tr', { hasText: 'Christmas gift wrapping' });
    ok(await ex.locator('.tag-example').count() === 1 && (await ex.locator('td').nth(3).innerText()) === '0%', 'an example listing is tagged; 0 clicks on 24 views is 0%');
    const priv = p.locator('.analytics-listings tbody tr', { hasText: 'Night shift' });
    ok(await priv.locator('.tag-private').count() === 1 && (await priv.locator('td').nth(3).innerText()) === '–' && (await priv.innerText()).includes('Not live'), 'a private poster is tagged; no views, no rate; not live');
    const sources = await p.$$eval('#an-src ~ table tbody th .analytics-share-name', (els) => els.map((e) => e.textContent));
    ok(sources.join('|') === 'Direct or app|Instagram|blog.example', 'sources grouped (both Instagram hosts together), most visits first: ' + sources.join('|'));
    const countries = await p.$$eval('#an-ctry ~ table tbody th .analytics-share-name', (els) => els.map((e) => e.textContent));
    ok(countries.join('|') === 'Italy|Germany|Unknown', 'countries by name: ' + countries.join('|'));
    const pages = await p.$$eval('#an-pages-table ~ table tbody th .analytics-share-name', (els) => els.map((e) => e.textContent));
    ok(pages.join('|') === 'Home page|Job: Weekend barista (live)|/employers', 'pages named, job pages by title: ' + pages.join('|'));
    ok(main.includes('1.1 GB') && main.includes('33,924') && main.includes('266'), 'what Cloudflare served');
    await p.screenshot({ path: OUT + '/admin-analytics.png', fullPage: true });
    await p.click('.analytics-period button:has-text("Last 7 days")'); await p.waitForTimeout(600);
    ok(JSON.stringify(log.analytics[1]) === JSON.stringify({ p_days: 7 }) && await p.locator('.analytics-chart').first().locator('.analytics-bar').count() === 7
       && await p.getAttribute('.analytics-period button:has-text("Last 7 days")', 'aria-pressed') === 'true', 'Last 7 days: asked again, 7 bars, pressed');
    ok(!log.rpcs.some((x) => x[0] !== 'is_admin' && !/^admin_(analytics|stats|student_counts|other_universities|list_students|list_employers|company_contact|job_contact|pending_logos)$/.test(x[0])), 'the page only reads');
    await ctx.close(); }
  // never updated, a failed update, a failed load, and a phone
  { const ctx = await b.newContext(desk); await amock(ctx, { admin: true, analyticsNeverUpdated: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin/analytics'); await p.waitForSelector('.analytics-tiles');
    ok((await txt(p, '.analytics-updated')).includes("Visits haven't been fetched yet."), 'never updated: says so');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); await amock(ctx, { admin: true, analyticsNoEdge: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin/analytics'); await p.waitForSelector('.analytics-tiles');
    ok((await txt(p, '#an-edge ~ .analytics-edge-missing')).includes('Not available') && await p.locator('.analytics-tiles').count() === 1,
      'a token without Zone Analytics: the edge box says so instead of showing zeros');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); await amock(ctx, { admin: true, analyticsError: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin/analytics'); await p.waitForSelector('.analytics-tiles');
    const u = await txt(p, '.analytics-updated');
    ok(u.includes('Visits last updated') && u.includes('The last update of the visits failed') && u.includes('Authentication error'), 'a failed update after a good one: both shown: ' + u);
    await ctx.close(); }
  { const ctx = await b.newContext(desk); const { log } = await amock(ctx, { admin: true, analyticsFail: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin/analytics'); await p.waitForTimeout(800);
    ok((await txt(p, 'main')).includes("The analytics couldn't be loaded."), 'load error shown');
    await p.click('main button:has-text("Try again")'); await p.waitForTimeout(500);
    ok(log.analytics.length === 2, 'Try again asks again');
    await ctx.close(); }
  for (const [name, dev] of [['375', { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true }], ['320', { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }]]) {
    const ctx = await b.newContext(dev); await amock(ctx, { admin: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin/analytics'); await p.waitForSelector('.analytics-tiles');
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(wide <= 0, `${name}px: nothing wider than the screen (the listings table scrolls in its own box): ${wide}`);
    if (name === '375') await p.screenshot({ path: OUT + '/phone-admin-analytics.png', fullPage: true });
    await ctx.close();
  }
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
})();
