// Private posters (companies.advertiser_type 'private', migration
// 20261207130000): a parent looking for a tutor, say. The employer setup asks
// "Who's posting?" first; a private person's form asks for the name shown on
// their listings (no website, no logo); their job form offers tutoring only,
// the area only and a hint not to name their child; their listings carry a
// neutral "Private" tag (cards, job pages, company pages, /admin) and their
// job pages a safety line above "How to apply". Businesses see none of it
// except the first step. /employers has "Parents and private people can post
// too". Checked in English and Italian, at 320, 375, 768 and 1280px.
const { chromium } = require('./lib/browser.js');
const { mock, login, ID, JOBS } = require('./lib/mock.js');
const { emock, employerLogin, chooseWho } = require('./lib/emock.js');
const { amock } = require('./lib/amock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const desk = { viewport: { width: 1280, height: 900 } };
const at = (width) => ({ viewport: { width, height: 760 }, isMobile: width < 768, hasTouch: width < 768 });
const WIDTHS = [320, 375, 768, 1280];
const txt = (p, s) => p.innerText(s).catch(() => '');
const path = (p) => new URL(p.url()).pathname;
// Nothing wider than the screen, and nothing inside main cut off at its right edge.
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
// (The hero illustration's line runs off its edges on purpose: not counted.)
const cutOff = (p) => p.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => {
  if (e.closest('svg')) return false;
  const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1;
}).map((e) => String(e.className || e.tagName)).slice(0, 5));

const PRIVATE_CO = { id: 'c0000000-0000-4000-8000-000000000003', name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' };
const PRIVATE_JOB = { ...JOBS.find((j) => j.title === 'English tutor'), id: ID(7), title: 'Maths tutor for my son', location: null, show_exact_location: false,
  area_id: 3, areas: { name: 'Porta Venezia' }, latitude: 45.4745, longitude: 9.205, nearest_station_m: null, metro_stations: null,
  description: 'Two afternoons a week, maths homework.', companies: PRIVATE_CO, company_id: PRIVATE_CO.id, published_at: new Date().toISOString() };
const WITH_PRIVATE = { jobs: JOBS.concat([PRIVATE_JOB]), companies: [PRIVATE_CO] };
const SAFETY = "This is a private person, not a business. Tell someone where you're going, meet somewhere public first if you can, and never pay to get a job.";
const tagText = (loc) => loc.evaluate((e) => {
  const shown = e.cloneNode(true); shown.querySelectorAll('.sr-only').forEach((x) => x.remove());
  const s = getComputedStyle(e); return { visible: shown.textContent.trim(), full: e.textContent, cls: e.className, bg: s.backgroundColor };
});

(async () => {
  const b = await chromium.launch();

  // ---- Sign-up as a private person
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await employerLogin(p, E); await p.waitForSelector('.who-step');
    ok(path(p) === '/employers/setup' && (await txt(p, 'h1')) === "Who's posting?", 'the setup starts with "Who\'s posting?"');
    const options = await p.$$eval('.who-option', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    ok(options.join(' | ') === 'A business or organisation Shops, cafés, companies, associations. | A private person or family For example, a parent looking for a tutor for their child. You post as yourself, and we never show your address.',
      'two large choices, each with its line: ' + options.join(' | '));
    ok(await p.locator('.who-option input:checked').count() === 0 && await p.locator('input[name=company_name]').count() === 0, 'nothing chosen yet, no form yet');
    await p.click('.who-step button[type=submit]'); await p.waitForTimeout(150);
    ok((await txt(p, '.who-choice .err')) === "Choose who's posting." && await p.locator('input[name=company_name]').count() === 0, 'Continue without a choice: asks to choose');
    await chooseWho(p, 'private');
    ok((await txt(p, 'h1')) === 'Tell us about yourself' && (await txt(p, '.who-chosen')).includes('Posting as: A private person or family'), 'private: its own title and what was chosen');
    const label = await p.locator('label.field', { has: p.locator('input[name=company_name]') }).innerText();
    ok(label.includes('Name shown on your listings') && label.includes('Your first name and area, e.g. Giulia, Città Studi. Your full name stays private.'), 'the name field becomes "Name shown on your listings", with its hint: ' + label);
    ok(await p.locator('input[name=website]').count() === 0 && await p.locator('.logo-field').count() === 0, 'no website and no logo for a private person');
    ok(await p.locator('input[name=contact_email]').count() === 1 && await p.locator('input[name=accept_terms]').count() === 1, 'contact email and the Terms box as for businesses');
    await p.click('button:has-text("Save profile")'); await p.waitForTimeout(200);
    ok((await txt(p, 'main')).includes('Add the name shown on your listings.') && !db.company, 'no name: asked for it, nothing saved');
    await p.fill('input[name=company_name]', 'Giulia, Città Studi'); await p.check('input[name=accept_terms]');
    await p.click('button:has-text("Save profile")'); await p.waitForTimeout(800);
    const post = log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/companies');
    ok(post && post.body.advertiser_type === 'private' && post.body.website === null && db.company && db.company.status === 'pending', 'saved as private, no website, in review: ' + JSON.stringify(post && post.body));
    ok(db.logoCalls.length === 0, 'no logo sent');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }

  // ---- Sign-up as a business: as before, plus the first step
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx); const p = await ctx.newPage();
    await employerLogin(p, E); await chooseWho(p, 'private');
    await p.click('.who-chosen button:has-text("Change")'); await p.waitForSelector('.who-step');
    ok(await p.locator('.who-option input[value=private]:checked').count() === 1, '"Change" goes back to the choice, kept');
    await chooseWho(p, 'business');
    ok((await txt(p, 'h1')) === 'Tell us about your company' && (await p.locator('label.field', { has: p.locator('input[name=company_name]') }).innerText()).startsWith('Company name'), 'business: the form as before');
    ok(await p.locator('input[name=website]').count() === 1 && await p.locator('.logo-field').count() === 1, 'business: website and logo');
    await p.fill('input[name=company_name]', 'Nebbia Coffee'); await p.fill('input[name=website]', 'nebbia.it'); await p.check('input[name=accept_terms]');
    await p.click('button:has-text("Save company")'); await p.waitForTimeout(800);
    const post = log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/companies');
    ok(post && post.body.advertiser_type === 'business' && post.body.website === 'https://nebbia.it' && db.company, 'saved as a business: ' + JSON.stringify(post && post.body));
    await ctx.close(); }

  // ---- Dashboard of a private poster: no website, no logo; the choice while pending
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'pending', website: null, description: null, advertiser_type: 'private' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForTimeout(700);
    const facts = await txt(p, '.dash-card');
    ok(facts.includes("Who's posting") && facts.includes('A private person or family') && facts.includes('Name shown on your listings') && !/Website/.test(facts), 'dashboard: who is posting, the listing name, no website');
    ok(await p.locator('#logo-title, .logo-section').count() === 0, 'dashboard: no logo section for a private person');
    await p.click('text=Edit profile details'); await p.waitForTimeout(200);
    ok(await p.locator('.company-form .who-choice input[value=private]:checked').count() === 1, 'pending: the form shows "Who\'s posting?"');
    await p.check('.company-form input[name=advertiser_type][value=business]');
    ok(await p.locator('input[name=website]').count() === 1, 'switching to a business brings the website back');
    await p.fill('input[name=website]', 'nebbia.it'); await p.click('button:has-text("Save changes")'); await p.waitForTimeout(500);
    const patch = log.req.find((x) => x.method === 'PATCH' && x.path === '/rest/v1/companies');
    ok(patch && patch.body.advertiser_type === 'business' && db.company.advertiser_type === 'business', 'pending: the change is saved');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); const { log } = await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForTimeout(700);
    await p.click('text=Edit description and contact email'); await p.waitForTimeout(200);
    ok(await p.locator('.who-choice').count() === 0, 'approved: no choice in the form');
    await p.click('button:has-text("Save changes")'); await p.waitForTimeout(500);
    const patch = log.req.find((x) => x.method === 'PATCH' && x.path === '/rest/v1/companies');
    ok(patch && !('advertiser_type' in patch.body), 'approved: who is posting is not sent');
    await ctx.close(); }

  // ---- "Your profile", never "your company", for a private poster (English and
  // Italian): the confirmation after the setup, the dashboard in each status
  // and the job form. A business sees exactly the company wording as before.
  const COMPANY_WORD = /compan|aziend/i;
  const WORDS = {
    en: { submitted: 'Your profile is submitted', profile: 'Your profile', review: "We'll review your profile",
      rejected: "We couldn't approve your profile", draftsNote: 'once your profile is approved', followers: '3 students follow your profile',
      editor: 'You can submit jobs for review once your profile is approved.',
      bizSubmitted: 'Your company is submitted', bizTitle: 'Your company', bizReview: "We'll review your company" },
    it: { submitted: 'Il tuo profilo è stato inviato', profile: 'Il tuo profilo', review: 'Controlleremo il tuo profilo',
      rejected: 'Non abbiamo potuto approvare il tuo profilo', draftsNote: 'quando il tuo profilo sarà approvato', followers: '3 studenti seguono il tuo profilo',
      editor: 'Potrai inviare offerte per la revisione quando il tuo profilo sarà approvato.',
      bizSubmitted: 'La tua azienda è stata inviata', bizTitle: 'La tua azienda', bizReview: 'Controlleremo la tua azienda' }
  };
  const PRIV = { name: 'Giulia, Città Studi', website: null, description: null, advertiser_type: 'private' };
  for (const lang of ['en', 'it']) {
    const w = WORDS[lang];
    const setLang = async (p) => { if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); };
    // The confirmation right after the setup
    for (const type of ['private', 'business']) {
      const ctx = await b.newContext(desk); const { db } = await emock(ctx); const p = await ctx.newPage();
      await employerLogin(p, E); await setLang(p); await p.goto(E + '/employers/setup'); await chooseWho(p, type);
      await p.fill('input[name=company_name]', type === 'private' ? 'Giulia, Città Studi' : 'Nebbia Coffee'); await p.check('input[name=accept_terms]');
      await p.click('.company-form button[type=submit]'); await p.waitForSelector('.signup-done');
      const done = await txt(p, '.signup-done');
      if (type === 'private') {
        ok(db.company && (await txt(p, '.signup-done h1')) === w.submitted && done.includes(w.review) && !COMPANY_WORD.test(done),
          `${lang} private confirmation: "${w.submitted}", "your profile" throughout, never "company": ` + done.replace(/\s+/g, ' '));
      } else {
        ok(db.company && (await txt(p, '.signup-done h1')) === w.bizSubmitted && done.includes(w.bizReview),
          `${lang} business confirmation: "${w.bizSubmitted}" as before`);
      }
      await ctx.close();
    }
    // The dashboard, pending, approved and rejected, and the job form while pending
    for (const status of ['pending', 'approved', 'rejected']) {
      const ctx = await b.newContext(desk); await emock(ctx, { company: { ...PRIV, status } }); const p = await ctx.newPage();
      await employerLogin(p, E); await setLang(p); await p.goto(E + '/dashboard'); await p.waitForSelector('#company-title');
      await p.waitForTimeout(500);
      const main = await txt(p, 'main');
      ok((await txt(p, '#company-title')) === w.profile && !COMPANY_WORD.test(main), `${lang} private dashboard (${status}): "${w.profile}", never "company": ` + main.replace(/\s+/g, ' ').slice(0, 400));
      const want = status === 'pending' ? [w.review, w.draftsNote] : status === 'rejected' ? [w.rejected] : [w.followers];
      ok(want.every((x) => main.includes(x)), `${lang} private dashboard (${status}): ${want.join(' / ')}`);
      if (status === 'pending') {
        await stubMap(ctx); await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=title]');
        const form = await txt(p, 'main');
        ok(form.includes(w.editor) && !COMPANY_WORD.test(form), `${lang} private job form while in review: "${w.editor}", never "company"`);
      }
      await ctx.close();
    }
    // A business dashboard keeps the company wording.
    { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'pending', website: null, description: null } }); const p = await ctx.newPage();
      await employerLogin(p, E); await setLang(p); await p.goto(E + '/dashboard'); await p.waitForSelector('#company-title');
      ok((await txt(p, '#company-title')) === w.bizTitle && (await txt(p, 'main')).includes(w.bizReview), `${lang} business dashboard: "${w.bizTitle}" as before`);
      await ctx.close(); }
  }

  // ---- /account: a private poster reads "profile" wording, never "company" /
  // "azienda" (also once "Delete my account" is opened); a business reads
  // exactly what it read before.
  const ACCOUNT = {
    en: { private: ['None (you post as a private person)', 'your poster profile, its jobs with how to apply', 'Your poster profile, its jobs and how to apply for them are deleted too.'],
      business: ['None (company account)', 'your company with its logo, its jobs with how to apply', 'Your company, its jobs and how to apply for them are deleted too.'] },
    it: { private: ['Nessuna (pubblichi come privato)', 'il tuo profilo da inserzionista, le sue offerte', 'Verranno eliminati anche il tuo profilo da inserzionista, le sue offerte e le indicazioni per candidarsi.'],
      business: ['Nessuna (account aziendale)', 'la tua azienda con il suo logo, le sue offerte', 'Verranno eliminate anche la tua azienda, le sue offerte e le indicazioni per candidarsi.'] }
  };
  for (const lang of ['en', 'it']) {
    for (const type of ['private', 'business']) {
      const ctx = await b.newContext(desk);
      await emock(ctx, { company: { name: type === 'private' ? 'Giulia, Città Studi' : 'Nebbia', status: 'approved', website: null, description: null, advertiser_type: type } });
      const p = await ctx.newPage();
      await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
      await p.goto(E + '/account'); await p.waitForSelector('.account-danger');
      await p.click('.account-choice button:nth-child(2)'); await p.waitForSelector('input[name=confirm]');
      const main = await txt(p, 'main');
      const want = ACCOUNT[lang][type];
      ok(want.every((x) => main.includes(x)), `${lang} ${type} /account: ` + want.join(' / ') + (want.every((x) => main.includes(x)) ? '' : ': ' + main.replace(/\s+/g, ' ')));
      if (type === 'private') ok(!COMPANY_WORD.test(main), `${lang} private /account: never "company" / "azienda": ` + (main.match(/.{0,60}(compan|aziend).{0,60}/i) || [''])[0]);
      await ctx.close();
    }
  }

  // ---- The job form for a private poster
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' } });
    await stubMap(ctx); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await employerLogin(p, E); await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=title]');
    ok(await p.locator('select[name=category]').count() === 0 && (await txt(p, '.private-category')) === 'Category: Tutoring & education. As a private person you can post tutoring and education jobs.', 'no category picker, one line saying so');
    ok((await txt(p, '.private-hint')) === "Don't include your child's name, age, school or your address.", 'the hint under the description');
    ok((await p.getAttribute('textarea[name=description]', 'aria-describedby')).includes('description-private-hint'), 'the hint is tied to the description field');
    ok(await p.locator('input[name=location]').count() === 0, 'no place or address field');
    await p.selectOption('select[name=area_id]', '3'); await p.waitForTimeout(200);
    ok(await p.locator('input[name=only_area]').count() === 0 && await p.locator('text=Find address').count() === 0 && await p.locator('.picker-map, .maplibregl-map').count() === 0, 'area only: no exact-spot choice, address search or pin map');
    ok((await txt(p, 'form')).includes('Only the area is shown on your listing, never your address.'), 'says only the area is shown');
    await p.fill('input[name=title]', 'Maths tutor for my son'); await p.selectOption('select[name=job_type]', 'part_time');
    await p.check('input[name=schedule][value=weekday_afternoons]'); await p.check('input[name=frequency][value=recurring]');
    await p.fill('input[name=hours_per_week]', '3'); await p.selectOption('select[name=pay_unit]', 'hour'); await p.fill('input[name=pay_min]', '15');
    await p.fill('input[name=apply_email]', 'giulia@example.com');
    await p.click('button:has-text("Submit for review")'); await p.waitForTimeout(800);
    const sent = (log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/jobs') || {}).body || {};
    ok(sent.category === 'tutoring_education' && sent.location === null && sent.show_exact_location === false && sent.latitude === null && sent.area_id === 3,
      'sent: tutoring, the area only: ' + JSON.stringify({ c: sent.category, l: sent.location, e: sent.show_exact_location, lat: sent.latitude, a: sent.area_id }));
    ok(path(p) === '/dashboard' && db.jobs.some((j) => j.status === 'pending'), 'submitted');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }
  // A business keeps every field.
  { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'approved', website: null, description: null } });
    await stubMap(ctx); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=title]');
    ok(await p.locator('select[name=category]').count() === 1 && await p.locator('input[name=location]').count() === 1 && await p.locator('.private-hint, .private-category').count() === 0, 'business job form: category, place, no private hints');
    await ctx.close(); }

  // ---- The "Private" tag and the safety line; a business listing has neither
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk); await mock(ctx, WITH_PRIVATE); await stubMap(ctx); const p = await ctx.newPage();
    if (lang === 'it') { await p.goto(E + '/'); await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); }
    const TAG = lang === 'it' ? 'Privato' : 'Private';
    const FULL = lang === 'it' ? "Privato: una persona privata, non un'azienda" : 'Private: a private person, not a business';
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-card');
    const card = p.locator('.job-card', { hasText: 'Maths tutor for my son' });
    const t = await tagText(card.locator('.role-co-line .tag-private'));
    ok(t.visible === TAG && t.full === FULL && /\btag\b/.test(t.cls), `${lang} card: "${TAG}" next to the name, the whole label for screen readers: ` + JSON.stringify(t));
    ok(await p.locator('.job-card .tag-private').count() === 1, `${lang} cards: only the private listing has the tag`);
    const plain = await tagText(p.locator('.job-card', { hasText: 'Weekend barista' }).locator('.role-tags .tag-when').first());
    ok(t.bg === plain.bg, `${lang} card: the neutral tag style`);
    await p.goto(E + '/jobs/' + ID(7)); await p.waitForSelector('.detail-co');
    ok((await tagText(p.locator('.detail-co .tag-private'))).visible === TAG, `${lang} job page: the tag next to the name`);
    const line = await txt(p, '.private-safety');
    ok(lang === 'it' ? line.startsWith("Questa è una persona privata, non un'azienda.") : line.startsWith(SAFETY), `${lang} job page: the safety line: ` + line);
    ok(await p.getAttribute('.private-safety a', 'href') === '/safety', `${lang} job page: links to /safety`);
    const order = await p.evaluate(() => { const s = document.querySelector('.private-safety'), a = document.querySelector('.detail-apply .apply'); return s.closest('.detail-apply') && s.getBoundingClientRect().bottom <= a.getBoundingClientRect().top; });
    ok(order, `${lang} job page: the line is above "How to apply"`);
    await p.goto(E + '/companies/' + PRIVATE_CO.id); await p.waitForSelector('.company-ident');
    ok((await tagText(p.locator('.company-ident .tag-private'))).visible === TAG, `${lang} company page: the tag next to the name`);
    await p.goto(E + '/jobs/' + ID(1)); await p.waitForSelector('.detail-co');
    ok(await p.locator('.tag-private').count() === 0 && await p.locator('.private-safety').count() === 0, `${lang} business job page: no tag, no private safety line`);
    await p.goto(E + '/companies/' + JOBS[0].companies.id); await p.waitForSelector('.company-ident');
    ok(await p.locator('.tag-private').count() === 0, `${lang} business company page: no tag`);
    await ctx.close();
  }

  // ---- /admin: "Private" next to private posters in the review lists
  { const ctx = await b.newContext(desk); const { db } = await amock(ctx, { admin: true, extraJobs: [
      { id: 'pj3', title: 'Maths tutor for my son', description: 'Homework.', job_type: 'part_time', location: null, remote: false, hours_per_week: 3, pay: null, italian_level: 'basic', start_date: null, expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), status: 'pending', created_at: new Date().toISOString(), review_note: null, reviewed_at: null, company_id: 'c4', area_id: 3, areas: { name: 'Porta Venezia' }, schedule: ['weekday_afternoons'], frequency: 'recurring', languages: ['it'], pay_unit: 'hour', pay_min: 15, pay_max: null, category: 'tutoring_education', show_exact_location: false }] });
    db.companies.find((c) => c.id === 'c2').advertiser_type = 'private';
    db.companies.push({ id: 'c4', name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, created_at: new Date().toISOString(), advertiser_type: 'private' });
    const p = await ctx.newPage(); await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(900);
    const fintra = p.locator('.admin-item', { hasText: 'Fintra' }).first();
    ok((await tagText(fintra.locator('.admin-item-title .tag-private'))).visible === 'Private', 'admin: a pending private poster is marked "Private"');
    ok(await p.locator('.admin-item', { hasText: 'Nebbia Coffee Bar' }).first().locator('.tag-private').count() === 0, 'admin: a business is not');
    const job = p.locator('#admin-jobs .admin-item', { hasText: 'Maths tutor for my son' });
    ok(await job.locator('.admin-item-meta .tag-private').count() === 1, 'admin: a private poster\'s job in review is marked "Private"');
    ok(await p.locator('#admin-jobs .admin-item', { hasText: 'Weekend barista' }).locator('.tag-private').count() === 0, 'admin: a business\'s job is not');
    await ctx.close(); }

  // ---- /employers: "Parents and private people can post too"
  { const ctx = await b.newContext(at(375)); await mock(ctx); const p = await ctx.newPage();
    await p.goto(E + '/employers'); await p.waitForSelector('.employers-private-link:not(.is-pending)');
    const intro = await txt(p, '.employers-intro');
    ok(intro.includes('Parents and private people can post too') && intro.includes('Looking for a tutor for your child? You can post for free as a private person. Your listing shows your first name and area, never your address, and carries a "Private" tag so students know who they\'re dealing with. We check every poster before their first job goes live.'), '/employers: the section and its text');
    const before = await p.$$eval('.employers-intro h2', (h) => h.map((x) => x.textContent));
    ok(before.indexOf('Parents and private people can post too') === 1, 'near the top: right after "Free to list jobs": ' + before.join(' | '));
    await p.click('.employers-private-link button'); await p.waitForTimeout(800);
    ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'employer-login') && path(p) === '/employers', '"Sign up as a private person" brings the sign-up into view and focuses it');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/employers'); await p.waitForTimeout(600);
    ok(await p.locator('.employers-private-link').count() === 0 && (await txt(p, '.employers-intro')).includes('Parents and private people can post too'), '/employers logged in: the text, no sign-up link');
    await ctx.close(); }

  // ---- Layout: 320, 375, 768 and 1280px, English and Italian
  for (const lang of ['en', 'it']) {
    for (const width of WIDTHS) {
      const dev = at(width), w = `${lang} ${width}px`;
      const prep = async (p) => { if (lang === 'it') { await p.goto(E + '/'); await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); } };
      // Logged in in English (the login's own words), then the language set.
      const setLang = async (p) => { if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); };
      { const ctx = await b.newContext(dev); await emock(ctx); const p = await ctx.newPage();
        await employerLogin(p, E); await setLang(p); await p.goto(E + '/employers/setup'); await p.waitForSelector('.who-step');
        ok((await txt(p, 'h1')) === (lang === 'it' ? 'Chi pubblica?' : "Who's posting?"), `${w}: the page is in ${lang}`);
        let cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} "Who's posting?": nothing cut off: ${cut.join(', ')}`);
        ok(await p.$$eval('.who-option', (els) => els.every((e) => e.getBoundingClientRect().height >= 44)), `${w} "Who's posting?": large choices`);
        await chooseWho(p, 'private');
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private form: nothing cut off: ${cut.join(', ')}`);
        await ctx.close(); }
      { const ctx = await b.newContext(dev); await mock(ctx, WITH_PRIVATE); await stubMap(ctx); const p = await ctx.newPage(); await prep(p);
        await p.goto(E + '/jobs'); await p.waitForSelector('.job-card');
        let cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} /jobs with a private card: nothing cut off: ${cut.join(', ')}`);
        await p.goto(E + '/jobs/' + ID(7)); await p.waitForSelector('.private-safety');
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private job page: nothing cut off: ${cut.join(', ')}`);
        await p.goto(E + '/companies/' + PRIVATE_CO.id); await p.waitForSelector('.company-ident');
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private company page: nothing cut off: ${cut.join(', ')}`);
        await p.goto(E + '/employers'); await p.waitForSelector('.employers-intro');
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} /employers: nothing cut off: ${cut.join(', ')}`);
        await ctx.close(); }
      { const ctx = await b.newContext(dev); await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' } }); await stubMap(ctx); const p = await ctx.newPage();
        await employerLogin(p, E); await setLang(p); await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=title]');
        const cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private job form: nothing cut off: ${cut.join(', ')}`);
        await ctx.close(); }
    }
  }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
