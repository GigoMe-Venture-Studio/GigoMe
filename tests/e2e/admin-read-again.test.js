// /admin reads a job, a company or a logo again right before "Publish" or
// "Approve". Unchanged: the decision is sent. Otherwise the page says so and
// shows the item as it is now, with nothing ticked.
const { chromium } = require('./lib/browser.js');
const { amock, login } = require('./lib/amock.js');
const E = 'http://127.0.0.1:4402', SB = 'https://testproj.supabase.co';
const NOTE = { en: 'This changed while you were reading it. Check it again.', it: 'Questo contenuto è cambiato mentre lo leggevi. Ricontrollalo.' };
const GONE = "It's no longer waiting for review.";
// Two different pictures, as far as the page is concerned (a WebP header and some bytes).
const picture = (n) => { const b = Buffer.alloc(64, n); b.write('RIFF', 0); b.writeUInt32LE(56, 4); b.write('WEBPVP8L', 8); return b.toString('base64'); };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const scenario = (name, fn) => fn().catch((e) => ok(false, `${name}: ${String(e.message).split('\n')[0]}`));
const calls = (log, name) => log.rpcs.filter((x) => x[0] === name).map((x) => x[1]);

(async () => {
  const b = await chromium.launch();
  const open = async (opts = {}, lang = 'en') => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const { log, db } = await amock(ctx, { admin: true, ...opts });
    // Rows that aren't waiting for review any more, asked for by id alone.
    await ctx.route(SB + '/rest/v1/**', (r) => {
      const url = new URL(r.request().url()), id = (url.searchParams.get('id') || '').replace(/^eq\./, ''), table = url.pathname.split('/').pop();
      if (r.request().method() !== 'GET' || !id || url.searchParams.get('status') || !['jobs', 'companies'].includes(table) || !/^(pj|c)\d$/.test(id)) return r.fallback();
      const row = db[table].find((x) => x.id === id);
      const out = row && table === 'jobs' ? { ...row, companies: db.companies.find((c) => c.id === row.company_id) } : row;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out ? [out] : []) });
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    if (lang === 'it') await p.addInitScript(() => localStorage.setItem('gigome-lang', 'it'));
    await p.goto(E + '/login'); if (lang === 'en') await login(p); else { await p.fill('input[name=email]', 'ana@studbocconi.it'); await p.click('.login-code-option button'); await p.waitForSelector('input[name=code]'); await p.fill('input[name=code]', '123456'); await p.keyboard.press('Enter'); await p.waitForTimeout(600); }
    await p.goto(E + '/admin'); await p.waitForSelector('#admin-jobs .admin-item');
    return { ctx, log, db, p };
  };
  const job = (p, text) => p.locator('#admin-jobs .admin-item', { hasText: text });
  const tickAll = async (item) => { for (const box of await item.locator('.admin-checklist input').all()) await box.check(); };
  const ticked = (item) => item.locator('.admin-checklist input:checked').count();

  // ---- a job: each thing the employer can change
  const changes = {
    title: [(db) => { db.jobs[0].title = 'Weekend barista, evenings'; }, 'Weekend barista, evenings'],
    description: [(db) => { db.jobs[0].description = 'Serve coffee and cakes.'; }, 'Serve coffee and cakes.'],
    pay: [(db) => { db.jobs[0].pay_min = 9; }, '€9/h'],
    'the link to apply': [(db) => { db.jobContact.pj1 = ['https://nebbia.it/new', null]; }, 'https://nebbia.it/new'],
    'the email to apply': [(db) => { db.jobContact.pj1 = ['https://nebbia.it/jobs', 'work@nebbia.it'] ; }, 'work@nebbia.it'],
    "the company's name": [(db) => { db.companies[2].name = 'Approved Co Srl'; }, 'Approved Co Srl']
  };
  await Promise.all(Object.entries(changes).map(([what, [change, now]]) => scenario(`job, ${what} changed`, async () => {
    const { ctx, log, db, p } = await open(); const item = job(p, 'Weekend barista'), publish = item.locator('button:has-text("Publish")');
    ok(!(await item.innerText()).includes(NOTE.en), `${what}: no message at first`);
    await item.locator('textarea').fill('A note I was writing');
    await tickAll(item); change(db); await publish.click(); await item.getByText(NOTE.en).waitFor();
    ok(calls(log, 'admin_review_job').length === 0 && db.jobs[0].status === 'pending', `job, ${what} changed: nothing published`);
    ok((await item.innerText()).includes(now), `job, ${what} changed: the new version is shown`);
    ok(await ticked(item) === 0 && await publish.isDisabled(), `job, ${what} changed: nothing ticked, Publish off`);
    ok(await item.locator('textarea').inputValue() === 'A note I was writing', `job, ${what} changed: the note stays`);
    await tickAll(item); await publish.click(); await p.waitForTimeout(500);
    ok(JSON.stringify(calls(log, 'admin_review_job')) === JSON.stringify([{ p_job_id: 'pj1', p_status: 'published', p_note: null }]), `job, ${what} changed: published once checked again`);
    await ctx.close();
  })));

  await Promise.all([
    // ---- unchanged: published, after reading the job and how to apply again
    scenario('job, unchanged', async () => { const { ctx, log, p } = await open(); const item = job(p, 'Weekend barista'); const from = log.rpcs.length;
      await tickAll(item); await item.locator('button:has-text("Publish")').click(); await p.waitForTimeout(500);
      const names = log.rpcs.slice(from).map((x) => x[0]);
      ok(names[0] === 'admin_job_contact' && names[1] === 'admin_review_job', 'job, unchanged: how to apply is read, then it is published: ' + names.slice(0, 3).join(', '));
      ok(await item.count() === 0 && !(await p.locator('#admin-jobs').innerText()).includes(NOTE.en), 'job, unchanged: it leaves the queue, no message');
      await ctx.close(); }),

    // ---- no longer waiting: taken back, or deleted
    scenario('job taken back to draft', async () => { const { ctx, log, db, p } = await open(); const item = p.locator('#admin-jobs .admin-item').first();
      await tickAll(item); Object.assign(db.jobs[0], { status: 'draft', title: 'Weekend barista, not ready' }); await item.locator('button:has-text("Publish")').click(); await item.getByText(NOTE.en).waitFor();
      const text = await item.innerText();
      ok(text.includes('Weekend barista, not ready') && text.includes(GONE) && await item.locator('button, .admin-checklist').count() === 0, 'job taken back to draft: its new version, no buttons');
      ok(calls(log, 'admin_review_job').length === 0 && db.jobs[0].status === 'draft', 'job taken back to draft: not published');
      await ctx.close(); }),
    scenario('deleted job', async () => { const { ctx, log, db, p } = await open(); const item = p.locator('#admin-jobs .admin-item').first();
      await tickAll(item); db.jobs.splice(0, 1); await item.locator('button:has-text("Publish")').click(); await item.getByText(NOTE.en).waitFor();
      ok((await item.innerText()).includes(GONE) && await item.locator('button').count() === 0 && calls(log, 'admin_review_job').length === 0, 'deleted job: the message, no buttons, nothing sent');
      await ctx.close(); }),

    // ---- changed while another item was decided: the list reloads
    scenario('changed during a reload', async () => { const { ctx, db, p } = await open(); const item = job(p, 'Weekend barista'), other = job(p, 'Promoter');
      await tickAll(item); db.jobs[0].description = 'Serve coffee until midnight.';
      await other.locator('textarea').fill('Say who pays.'); await other.locator('button:has-text("Request changes")').click(); await item.getByText(NOTE.en).waitFor();
      ok((await item.innerText()).includes('Serve coffee until midnight.') && await ticked(item) === 0, 'changed during a reload of the list: the message, the new version, nothing ticked');
      await ctx.close(); }),
    scenario('unchanged during a reload', async () => { const { ctx, p } = await open(); const item = job(p, 'Weekend barista'), other = job(p, 'Promoter');
      await tickAll(item); await other.locator('textarea').fill('Say who pays.'); await other.locator('button:has-text("Request changes")').click(); await p.waitForTimeout(600);
      ok(await ticked(item) === 5 && !(await item.innerText()).includes(NOTE.en), 'unchanged during a reload of the list: the ticks stay, no message');
      await ctx.close(); }),

    // ---- the job can't be read again: nothing is sent
    scenario('job that cannot be read again', async () => { const { ctx, log, p } = await open(); const item = job(p, 'Weekend barista'); await tickAll(item);
      await ctx.route(SB + '/rest/v1/rpc/admin_job_contact', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }));
      await item.locator('button:has-text("Publish")').click(); await p.waitForTimeout(500);
      ok(calls(log, 'admin_review_job').length === 0 && await item.locator('[role=alert]').count() === 1 && await ticked(item) === 5, 'job that cannot be read again: an error, nothing sent, the ticks stay');
      await ctx.close(); }),

    // ---- request changes and reject are sent as before
    scenario('request changes', async () => { const { ctx, log, db, p } = await open(); const item = p.locator('#admin-jobs .admin-item').first();
      db.jobs[0].title = 'Weekend barista, new title'; await item.locator('textarea').fill('Say where.'); await item.locator('button:has-text("Request changes")').click(); await p.waitForTimeout(500);
      ok(calls(log, 'admin_review_job').length === 1 && db.jobs[0].status === 'changes_requested', 'request changes: sent without reading again');
      await ctx.close(); }),

    // ---- companies
    ...[['name', { name: 'Nebbia Coffee Roasters' }, 'Nebbia Coffee Roasters'], ['website', { website: 'nebbia.example' }, 'nebbia.example'], ['description', { description: 'Coffee and cakes.' }, 'Coffee and cakes.'], ['contact email', null, 'new@nebbia.it']].map(([what, fields, now]) => scenario(`company, ${what} changed`, async () => {
      const { ctx, log, db, p } = await open(); const item = p.locator('#admin-companies .admin-item').first();
      if (fields) Object.assign(db.companies[0], fields); else db.companyContact.c1 = ['new@nebbia.it', 'owner@nebbia.it'];
      await item.locator('button:has-text("Approve")').click(); await item.getByText(NOTE.en).waitFor();
      ok(calls(log, 'admin_set_company_status').length === 0 && (await item.innerText()).includes(now), `company, ${what} changed: not approved, the new version is shown`);
      await item.locator('button:has-text("Approve")').click(); await p.waitForTimeout(500);
      ok(JSON.stringify(calls(log, 'admin_set_company_status')) === JSON.stringify([{ p_company_id: 'c1', p_status: 'approved' }]), `company, ${what} changed: approved once checked again`);
      await ctx.close(); })),
    scenario('company decided meanwhile', async () => { const { ctx, log, db, p } = await open(); const item = p.locator('#admin-companies .admin-item').first();
      db.companies[0].status = 'rejected'; await item.locator('button:has-text("Approve")').click(); await item.getByText(NOTE.en).waitFor();
      ok((await item.innerText()).includes(GONE) && await item.locator('button').count() === 0 && calls(log, 'admin_set_company_status').length === 0, 'company decided by someone else meanwhile: the message, no buttons, nothing sent');
      await ctx.close(); }),

    // ---- logos: with a company, and on their own
    scenario('company with another logo', async () => { const { ctx, log, db, p } = await open({ pendingLogos: [{ company_id: 'c1', logo_pending: picture(1) }] }); const item = p.locator('#admin-companies .admin-item').first();
      const src = () => item.locator('.admin-logo-review img').getAttribute('src'); const before = await src();
      db.pendingLogos[0].logo_pending = picture(2); await item.locator('button:has-text("Approve")').click(); await item.getByText(NOTE.en).waitFor();
      ok(calls(log, 'admin_review_logo').length === 0 && calls(log, 'admin_set_company_status').length === 0 && await src() !== before, 'company with another logo: neither approved, the new logo is shown');
      await item.locator('button:has-text("Approve")').click(); await p.waitForTimeout(500);
      ok(calls(log, 'admin_review_logo').length === 1 && calls(log, 'admin_set_company_status').length === 1, 'company with another logo: both approved once checked again');
      await ctx.close(); }),
    scenario('company that sent a logo meanwhile', async () => { const { ctx, log, db, p } = await open(); const item = p.locator('#admin-companies .admin-item').first();
      db.pendingLogos.push({ company_id: 'c1', logo_pending: picture(3) }); await item.locator('button:has-text("Approve")').click(); await item.getByText(NOTE.en).waitFor();
      ok(calls(log, 'admin_set_company_status').length === 0 && await item.locator('.admin-logo-review img').count() === 1, 'company that sent a logo meanwhile: not approved, the logo is shown');
      await ctx.close(); }),
    scenario('another logo', async () => { const { ctx, log, db, p } = await open({ pendingLogos: [{ company_id: 'c3', logo_pending: picture(1) }] }); const item = p.locator('#admin-logos .admin-logo-item');
      const approve = item.locator('button.btn-primary');
      db.pendingLogos[0].logo_pending = picture(2); await approve.click(); await item.getByText(NOTE.en).waitFor();
      ok(calls(log, 'admin_review_logo').length === 0, 'another logo: not approved');
      await approve.click(); await p.waitForTimeout(500);
      ok(JSON.stringify(calls(log, 'admin_review_logo')) === JSON.stringify([{ p_company_id: 'c3', p_approve: true, p_note: null }]), 'another logo: approved once checked again');
      await ctx.close(); }),
    scenario('cancelled logo', async () => { const { ctx, log, db, p } = await open({ pendingLogos: [{ company_id: 'c3', logo_pending: picture(1) }] }); const item = p.locator('#admin-logos .admin-logo-item');
      db.pendingLogos.splice(0, 1); await item.locator('button.btn-primary').click(); await item.getByText(NOTE.en).waitFor();
      ok((await item.innerText()).includes(GONE) && await item.locator('button').count() === 0 && calls(log, 'admin_review_logo').length === 0, 'cancelled logo: the message, no buttons, nothing sent');
      await ctx.close(); }),

    scenario('logo of a company that is no longer approved', async () => { const { ctx, log, db, p } = await open({ pendingLogos: [{ company_id: 'c3', logo_pending: picture(1) }] }); const item = p.locator('#admin-logos .admin-logo-item');
      db.companies[2].status = 'rejected'; await item.locator('button.btn-primary').click(); await item.getByText(NOTE.en).waitFor();
      ok((await item.innerText()).includes(GONE) && await item.locator('button').count() === 0 && calls(log, 'admin_review_logo').length === 0, 'logo of a company that is no longer approved: the message, no buttons, nothing sent');
      await ctx.close(); }),

    // ---- Italian
    scenario('Italian', async () => { const { ctx, log, db, p } = await open({}, 'it'); const item = job(p, 'Weekend barista'); await tickAll(item);
      db.jobs[0].title = 'Weekend barista (sera)'; await item.locator('.admin-actions .btn-primary').click(); await item.getByText(NOTE.it).waitFor();
      ok(calls(log, 'admin_review_job').length === 0 && (await item.innerText()).includes('Weekend barista (sera)'), 'Italian: the message and the new version');
      await ctx.close(); })
  ]);

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
