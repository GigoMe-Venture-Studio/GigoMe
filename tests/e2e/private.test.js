// Private posters (companies.advertiser_type 'private', migration
// 20261207130000): a parent looking for a tutor, say. The employer setup asks
// "Who's posting?" first; a private person's form asks for the name shown on
// their listings (no website, no logo); their job form first asks what they
// need help with (childcare.test.js covers every kind but tutoring), the area only and a hint not to name their child; their listings carry a
// neutral "Private" tag (cards, job pages, company pages, /admin) and their
// job pages a safety line above "How to apply". Businesses see none of it
// except the first step. /employers has "Parents and private people can post
// too", linking to /private: the employer login in private people's words,
// which takes a new account to the setup with "A private person or family"
// already chosen (an existing account is never changed). A private poster's
// tutoring form asks only what a tutoring job needs and builds the rest; their
// dashboard shows name, area, status and one button; nobody can follow them.
// A private person must say who they are and what they're looking for (at
// least 30 characters; a business's description stays optional), and
// /admin shows that first on their card. Nothing promises that GigoMe writes
// to them.
// Checked in English and Italian, at 320, 375, 768 and 1280px.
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
const ABOUT = 'An American family in Centro Storico looking for a maths tutor, twice a week.';
const HINT = "For example: 'An American family in Centro Storico looking for an English-speaking maths tutor for high-school level, twice a week.' This is shown on your profile, so don't include your children's names, ages, school or anything about health.";
const SAFETY = "This is a private person, not a business. Tell someone where you're going, meet somewhere public first if you can, and never pay to get a job.";
// "What do you need help with?": the first question of a new private job.
const chooseKind = (p, kind = 'tutoring_education') => p.check(`input[name=private_kind][value=${kind}]`);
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
    ok(options.join(' | ') === 'A business or organisation Shops, cafés, companies, associations. | A private person or family For example, a parent looking for a tutor or a babysitter, or someone who needs a hand at home. You post as yourself, and we never show your address.',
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
    const about = await p.locator('label.field', { has: p.locator('textarea[name=company_description]') }).innerText();
    ok(about.startsWith("Who you are and what you're looking for") && !/optional/.test(about) && await p.getAttribute('textarea[name=company_description]', 'required') !== null,
      'the description is "Who you are and what you\'re looking for", required: ' + about);
    await p.fill('input[name=company_name]', 'Giulia, Città Studi'); await p.check('input[name=accept_terms]');
    const MISSING = "Tell us who you are and what you're looking for, in at least 30 characters.";
    await p.click('button:has-text("Save profile")'); await p.waitForTimeout(300);
    ok((await txt(p, 'label.field:has(textarea[name=company_description]) .err')) === MISSING && !db.company, 'empty description: asked for it, nothing saved');
    await p.fill('textarea[name=company_description]', '   Maths tutor wanted, thanks   '); // 26 characters once trimmed
    await p.click('button:has-text("Save profile")'); await p.waitForTimeout(300);
    ok((await txt(p, 'label.field:has(textarea[name=company_description]) .err')) === MISSING && !db.company, 'too short (29 characters or fewer): asked for more, nothing saved');
    await p.fill('textarea[name=company_description]', ABOUT);
    await p.click('button:has-text("Save profile")'); await p.waitForTimeout(800);
    const post = log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/companies');
    ok(post && post.body.advertiser_type === 'private' && post.body.website === null && post.body.description === ABOUT && db.company && db.company.status === 'pending', 'saved as private, with who they are, no website, in review: ' + JSON.stringify(post && post.body));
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
    const bizAbout = await p.locator('label.field', { has: p.locator('textarea[name=company_description]') }).innerText();
    ok(bizAbout.startsWith('Short description (optional)') && await p.getAttribute('textarea[name=company_description]', 'required') === null, 'business: the description as before, optional');
    await p.click('button:has-text("Save company")'); await p.waitForTimeout(800);
    const post = log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/companies');
    ok(post && post.body.advertiser_type === 'business' && post.body.website === 'https://nebbia.it' && post.body.description === null && db.company, 'saved as a business, without a description: ' + JSON.stringify(post && post.body));
    await ctx.close(); }

  // ---- Dashboard of a private poster: no website, no logo; the choice while pending
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'pending', website: null, description: null, advertiser_type: 'private' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForTimeout(700);
    const facts = await txt(p, '.dash-card:has(#company-title)');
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
    // An older profile without a description: asked for it when saved.
    await p.click('button:has-text("Save changes")'); await p.waitForTimeout(500);
    ok((await txt(p, 'label.field:has(textarea[name=company_description]) .err')) === "Tell us who you are and what you're looking for, in at least 30 characters."
      && !log.req.some((x) => x.method === 'PATCH' && x.path === '/rest/v1/companies'), 'an older private profile without a description: asked for it, nothing sent');
    await p.fill('textarea[name=company_description]', ABOUT);
    await p.click('button:has-text("Save changes")'); await p.waitForTimeout(500);
    const patch = log.req.find((x) => x.method === 'PATCH' && x.path === '/rest/v1/companies');
    ok(patch && !('advertiser_type' in patch.body) && patch.body.description === ABOUT, 'approved: saved with the description, who is posting is not sent');
    ok((await txt(p, '.dash-card:has(#company-title)')).includes("Who you are and what you're looking for\n" + ABOUT), 'the dashboard shows it under its private label');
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
      if (type === 'private') await p.fill('textarea[name=company_description]', ABOUT);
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
      const want = status === 'pending' ? [w.review, w.draftsNote] : status === 'rejected' ? [w.rejected] : [];
      ok(want.every((x) => main.includes(x)), `${lang} private dashboard (${status}): ${want.join(' / ')}`);
      ok(!main.includes(w.followers) && await p.locator('.dash-followers-hint').count() === 0, `${lang} private dashboard (${status}): no followers`);
      if (status === 'pending') {
        await stubMap(ctx); await p.goto(E + '/dashboard/jobs/new'); await chooseKind(p); await p.waitForSelector('input[name=subject]');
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

  // ---- The job form for a private poster: only what a tutoring job needs,
  // in this order; the rest is built and never shown.
  const PRIVATE_FIELDS = ['private_kind', 'subject', 'level', 'lesson_language', 'area_id', 'remote', 'frequency', 'schedule', 'hours_per_week', 'pay_min', 'pay_max', 'description', 'apply_email'];
  const fieldNames = (p) => p.$$eval('form.job-form [name]', (els) => [...new Set(els.map((e) => e.name))]);
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' } });
    await stubMap(ctx); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
    await p.goto(E + '/dashboard/jobs/new'); await chooseKind(p); await p.waitForSelector('input[name=subject]');
    const L = lang === 'it'
      ? { h1: 'Nuovo annuncio', empty: 'Aggiungi materia e livello per vedere il titolo del tuo annuncio.', title: 'Ripetizioni di matematica, scuola superiore', reply: "La vedono solo gli studenti che hanno effettuato l'accesso e si candidano.", hint: "Non scrivere il nome, l'età o la scuola di tuo figlio o tua figlia, né il tuo indirizzo.", subject: 'matematica' }
      : { h1: 'New job', empty: "Add the subject and level to see your listing's title.", title: 'Maths tutor, high school', reply: 'Shown only to logged-in students who apply.', hint: "Don't include your child's name, age, school or your address.", subject: 'maths' };
    ok((await txt(p, 'h1')) === L.h1, `${lang} private form: its own title`);
    const names = await fieldNames(p);
    ok(JSON.stringify(names) === JSON.stringify(PRIVATE_FIELDS), `${lang} private form: only the listed fields, in order: ` + names.join(', '));
    ok(await p.locator('input[name=title], select[name=job_type], select[name=category], select[name=pay_unit], input[name=pay], input[name=expires_at], input[name=apply_url], select[name=italian_level], input[name=languages], input[name=location], input[name=only_area]').count() === 0,
      `${lang} private form: no title, type, category, pay unit, pay note, "Show until", apply link, Italian level, languages or place`);
    const form = await txt(p, 'form.job-form');
    ok(!/compan|aziend/i.test(form) && !(await p.$$eval('form.job-form [placeholder]', (els) => els.map((e) => e.placeholder).join(' '))).match(/compan|aziend/i), `${lang} private form: no "company" anywhere, placeholders included`);
    ok((await txt(p, '.private-hint')) === L.hint && (await p.getAttribute('textarea[name=description]', 'aria-describedby')) === 'description-private-hint', `${lang} private form: the hint about the child, tied to the description`);
    ok(await p.inputValue('input[name=apply_email]') === 'owner@cafe.it' && (await txt(p, '#reply-email-hint')) === L.reply, `${lang} private form: replies go to the login email, with the hint`);
    ok((await txt(p, '.tutor-title-preview')) === L.empty, `${lang} private form: the title preview waits for subject and level`);
    await p.fill('input[name=subject]', L.subject); await p.selectOption('select[name=level]', 'high');
    ok((await txt(p, '.tutor-title-preview strong')) === L.title, `${lang} private form: the title previewed live: ` + await txt(p, '.tutor-title-preview'));
    // One-off: a date that isn't in the past; recurring: no date asked.
    ok(await p.locator('input[name=start_date]').count() === 0, `${lang} private form: no date until "One-off" is chosen`);
    await p.check('input[name=frequency][value=one_off]');
    ok(await p.getAttribute('input[name=start_date]', 'min') === new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10), `${lang} private form: one-off date starts today`);
    await p.fill('input[name=start_date]', '2020-01-01');
    await p.click('button:has-text("' + (lang === 'it' ? 'Invia per la revisione' : 'Submit for review') + '")'); await p.waitForTimeout(400);
    ok(!log.req.some((x) => x.path === '/rest/v1/jobs' && x.method === 'POST') && await p.locator('input[name=start_date][aria-invalid=true]').count() === 1
      && await p.locator('fieldset[aria-invalid=true] input[name=lesson_language]').count() === 3, `${lang} private form: a past date and no lesson language stop the submission`);
    await p.check('input[name=frequency][value=recurring]');
    ok(await p.locator('input[name=start_date]').count() === 0, `${lang} private form: recurring asks no date`);
    await p.check('input[name=lesson_language][value=en]'); await p.selectOption('select[name=area_id]', '3');
    await p.check('input[name=schedule][value=weekday_afternoons]'); await p.fill('input[name=hours_per_week]', '3');
    await p.fill('input[name=pay_min]', '15'); await p.fill('input[name=pay_max]', '18');
    await p.fill('textarea[name=description]', 'Homework help, twice a week.');
    await p.click('button:has-text("' + (lang === 'it' ? 'Invia per la revisione' : 'Submit for review') + '")'); await p.waitForTimeout(900);
    const sent = (log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/jobs') || {}).body || {};
    ok(sent.title === L.title && sent.job_type === 'gig' && sent.category === 'tutoring_education' && sent.pay_unit === 'hour' && sent.pay_min === 15 && sent.pay_max === 18
      && JSON.stringify(sent.languages) === '["en"]' && sent.italian_level === 'none' && sent.pay === null && !('expires_at' in sent)
      && sent.location === null && sent.show_exact_location === false && sent.latitude === null && sent.area_id === 3 && sent.frequency === 'recurring' && sent.hours_per_week === 3,
      `${lang} private form: saved with the built title, a gig, tutoring, by the hour, English lessons = no Italian needed, no pay note, the default expiry: ` + JSON.stringify(sent));
    const contact = log.req.find((x) => x.path === '/rest/v1/rpc/set_job_contact');
    ok(contact && contact.body.p_apply_email === 'owner@cafe.it' && !contact.body.p_apply_url, `${lang} private form: replies by email only: ` + JSON.stringify(contact && contact.body));
    ok(path(p) === '/dashboard' && db.jobs.some((j) => j.status === 'pending'), `${lang} private form: submitted for review as usual`);
    ok(errs.length === 0, `${lang} private form: no page errors: ` + errs.join('; '));
    await ctx.close();
  }
  // The lesson language: Italian and either. Editing reads the subject and
  // level back from the title, in either language; a title written before
  // this form is shown until the new one is filled in.
  { const jobs = [
      { id: 'j1', title: 'Physics tutor, university', status: 'draft', job_type: 'gig', category: 'tutoring_education', hours_per_week: 2, area_id: 3, languages: ['it'], italian_level: 'fluent', show_exact_location: false },
      { id: 'j2', title: 'Ripetizioni di latino, scuola media', status: 'draft', job_type: 'gig', category: 'tutoring_education', hours_per_week: 2, area_id: 3, languages: ['en', 'it'], italian_level: 'none', show_exact_location: false },
      { id: 'j3', title: 'Maths tutor for my son', status: 'draft', job_type: 'part_time', category: 'tutoring_education', hours_per_week: 2, area_id: 3, languages: [], italian_level: 'basic', show_exact_location: false, expires_at: new Date(Date.now() - 3 * 864e5).toISOString() }];
    const ctx = await b.newContext(desk); const { log } = await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' }, jobs, contacts: { j1: { url: '', email: 'giulia@example.com' } } });
    await stubMap(ctx); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await employerLogin(p, E);
    await p.goto(E + '/dashboard/jobs/j1/edit'); await p.waitForSelector('input[name=subject]'); await p.waitForTimeout(300);
    ok(await p.inputValue('input[name=subject]') === 'Physics' && await p.inputValue('select[name=level]') === 'university' && await p.isChecked('input[name=lesson_language][value=it]')
      && await p.inputValue('input[name=apply_email]') === 'giulia@example.com', 'edit: subject, level, lesson language and email read back');
    await p.click('button:has-text("Save as draft")'); await p.waitForTimeout(700);
    let patch = log.req.filter((x) => x.method === 'PATCH' && x.path === '/rest/v1/jobs').pop();
    ok(patch && patch.body.title === 'Physics tutor, university' && JSON.stringify(patch.body.languages) === '["it"]' && patch.body.italian_level === 'fluent' && !('expires_at' in patch.body),
      'edit: Italian lessons = fluent Italian; the title and expiry unchanged: ' + JSON.stringify(patch && patch.body));
    await p.goto(E + '/dashboard/jobs/j2/edit'); await p.waitForSelector('input[name=subject]'); await p.waitForTimeout(600);
    ok(await p.inputValue('input[name=subject]') === 'latino' && await p.inputValue('select[name=level]') === 'middle' && await p.isChecked('input[name=lesson_language][value=either]'),
      'edit in English: an Italian title is read back too');
    ok((await txt(p, '.tutor-title-preview strong')) === 'Latino tutor, middle school', 'edit in English: the new title in English');
    await p.click('button:has-text("Save as draft")'); await p.waitForTimeout(700);
    patch = log.req.filter((x) => x.method === 'PATCH' && x.path === '/rest/v1/jobs').pop();
    ok(patch && JSON.stringify(patch.body.languages) === '["en","it"]' && patch.body.italian_level === 'none', 'either language: both languages, no Italian needed');
    await p.goto(E + '/dashboard/jobs/j3/edit'); await p.waitForSelector('input[name=subject]'); await p.waitForTimeout(600);
    ok((await txt(p, '.tutor-old-title')).includes('"Maths tutor for my son"') && await p.inputValue('input[name=subject]') === '', 'an older title: shown, subject and level to fill in');
    await p.click('button:has-text("Save as draft")'); await p.waitForTimeout(400);
    ok(await p.locator('input[name=subject][aria-invalid=true]').count() === 1 && await p.locator('select[name=level][aria-invalid=true]').count() === 1, 'an older title: asked for the subject and level before saving');
    await p.fill('input[name=subject]', 'Maths'); await p.selectOption('select[name=level]', 'middle');
    await p.click('button:has-text("Save as draft")'); await p.waitForTimeout(700);
    patch = log.req.filter((x) => x.method === 'PATCH' && x.path === '/rest/v1/jobs').pop();
    ok(patch && patch.body.title === 'Maths tutor, middle school' && patch.body.job_type === 'gig' && patch.body.expires_at && new Date(patch.body.expires_at) > Date.now() + 59 * 864e5,
      'an older title: the new title, a gig, and an expired date moved 60 days on: ' + JSON.stringify(patch && patch.body));
    ok(errs.length === 0, 'edit: no page errors: ' + errs.join('; '));
    await ctx.close(); }
  // A business keeps every field.
  { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'approved', website: null, description: null } });
    await stubMap(ctx); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=title]');
    ok(await p.locator('select[name=category]').count() === 1 && await p.locator('input[name=location]').count() === 1 && await p.locator('.private-hint, .private-category').count() === 0, 'business job form: category, place, no private hints');
    const names = await fieldNames(p);
    ok(JSON.stringify(names) === JSON.stringify(['title', 'job_type', 'category', 'description', 'italian_level', 'languages', 'location', 'remote', 'area_id', 'schedule', 'frequency', 'hours_per_week', 'pay_unit', 'pay', 'start_date', 'expires_at', 'apply_url', 'apply_email']),
      'business job form: every field as before, in the same order: ' + names.join(', '));
    ok((await txt(p, 'h1')) === 'New job' && await p.locator('input[name=subject], .tutor-title-preview').count() === 0 && await p.inputValue('input[name=apply_email]') === '', 'business job form: no tutoring fields, nothing filled in');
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
    Object.assign(db.companies.find((c) => c.id === 'c2'), { advertiser_type: 'private', description: ABOUT });
    db.companies.push({ id: 'c4', name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, created_at: new Date().toISOString(), advertiser_type: 'private' });
    const p = await ctx.newPage(); await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(900);
    const fintra = p.locator('.admin-item', { hasText: 'Fintra' }).first();
    ok((await tagText(fintra.locator('.admin-item-title .tag-private'))).visible === 'Private', 'admin: a pending private poster is marked "Private"');
    ok(await p.locator('.admin-item', { hasText: 'Nebbia Coffee Bar' }).first().locator('.tag-private').count() === 0, 'admin: a business is not');
    // What they told us about themselves comes first, under its own label.
    const first = await fintra.evaluate((li) => { const kids = [...li.children]; const about = li.querySelector('.admin-private-about'); return { index: kids.indexOf(about), text: about && about.innerText.split('\n').filter(Boolean).join('\n') }; });
    ok(first.index === 1 && first.text === "Who they are and what they're looking for\n" + ABOUT, 'admin: a private poster\'s card shows who they are first, right under the name: ' + JSON.stringify(first));
    ok(await fintra.locator('dt', { hasText: /^(Website|Description)$/ }).count() === 0, 'admin: no website or second description for a private poster');
    ok((await fintra.locator('.admin-promise').innerText()).includes("Who they are and what they're looking for makes sense and fits their jobs"), 'admin: the private checks');
    const biz = p.locator('.admin-item', { hasText: 'Nebbia Coffee Bar' }).first();
    ok(await biz.locator('.admin-private-about').count() === 0 && await biz.locator('dt', { hasText: /^Website$/ }).count() === 1 && await biz.locator('dt', { hasText: /^Description$/ }).count() === 1
      && (await biz.locator('.admin-promise').innerText()).includes('Login email, website and description match'), 'admin: a business card as before');
    const job = p.locator('#admin-jobs .admin-item', { hasText: 'Maths tutor for my son' });
    ok(await job.locator('.admin-item-meta .tag-private').count() === 1, 'admin: a private poster\'s job in review is marked "Private"');
    ok(await p.locator('#admin-jobs .admin-item', { hasText: 'Weekend barista' }).locator('.tag-private').count() === 0, 'admin: a business\'s job is not');
    await ctx.close(); }

  // ---- /employers: "Parents and private people can post too", linking to
  // /private; "How review works" for both; the business login's line.
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(at(375)); await mock(ctx); const p = await ctx.newPage();
    if (lang === 'it') { await p.goto(E + '/'); await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); }
    await p.goto(E + '/employers'); await p.waitForSelector('.employers-private-link:not(.is-pending)');
    const intro = await txt(p, '.employers-intro');
    const W = lang === 'it' ? {
      title: 'Anche genitori e privati possono pubblicare',
      text: 'Ti servono ripetizioni, una babysitter o una mano in casa? Puoi pubblicare gratis come persona privata.',
      hello: "Quando ti registri, ci dici chi sei e cosa cerchi. Una persona di GigoMe lo legge e controlla il tuo profilo e ogni annuncio prima che vada online. Non ti chiediamo documenti d'identità.",
      steps: ['Azienda: accedi con la tua email di lavoro e raccontaci della tua azienda.', 'Privato: accedi con qualsiasi email su /private e raccontaci qualcosa di te.', 'Controlliamo il tuo profilo, di solito entro 2 giorni lavorativi.'],
      step2: 'Scrivi le tue offerte. Puoi preparare delle bozze mentre controlliamo il tuo profilo.',
      hint: 'Pubblichi come privato? Va bene qualsiasi email: usa questa pagina.', label: 'Email di lavoro'
    } : {
      title: 'Parents and private people can post too',
      text: 'Need a tutor, a babysitter or a hand at home? You can post for free as a private person. Your listing shows your first name and area, never your address, and carries a "Private" tag so students know who they\'re dealing with. We check every poster before their first job goes live.',
      hello: "When you sign up, you tell us who you are and what you're looking for. A person at GigoMe reads it and reviews your profile and every job before it goes live. We don't ask for ID.",
      steps: ['Business: log in with your work email and tell us about your company.', 'Private person: log in with any email at /private and tell us a little about yourself.', 'We review it, usually within 2 working days.'],
      step2: 'Write your jobs. You can prepare drafts while we review your profile.',
      hint: 'Posting as a private person? Any email works: use this page.', label: 'Work email'
    };
    ok(intro.includes(W.title) && intro.includes(W.text), `${lang} /employers: the private section and its text`);
    const before = await p.$$eval('.employers-intro h2', (h) => h.map((x) => x.textContent));
    ok(before.indexOf(W.title) === 1, `${lang} /employers: near the top, right after "Free to list jobs": ` + before.join(' | '));
    ok(await p.getAttribute('.employers-private-link a', 'href') === '/private' && await p.getAttribute('.employers-private-tips a', 'href') === '/safety#for-parents', `${lang} /employers: links to /private and to the tips for parents`);
    const last = await p.evaluate(() => { const h = [...document.querySelectorAll('.employers-intro h2')][1]; let e = h.nextElementSibling, l = null; while (e && e.tagName !== 'H2') { l = e; e = e.nextElementSibling; } return l && l.textContent; });
    ok(last === W.hello, `${lang} /employers: the private section ends with what the review covers: ` + last);
    ok(!/writes to you|ti scrive|say hello|per salutarti/.test(await txt(p, 'main')), `${lang} /employers: no promise that GigoMe writes to private posters`);
    const step1 = await p.$$eval('.employers-steps .route-step:first-child .step-line', (els) => els.map((e) => e.textContent));
    ok(JSON.stringify(step1) === JSON.stringify(W.steps), `${lang} /employers step 1: business, private person, then the review: ` + step1.join(' / '));
    ok(await p.getAttribute('.employers-steps .route-step:first-child a', 'href') === '/private', `${lang} /employers step 1: /private is a link`);
    ok((await txt(p, '.employers-steps .route-step:nth-child(2) .route-text')) === W.step2, `${lang} /employers step 2: "your profile"`);
    const label = await p.locator('label.field', { has: p.locator('input[name=email]') }).innerText();
    ok(label.startsWith(W.label) && (await txt(p, '.login-private-hint')) === W.hint && await p.getAttribute('.login-private-hint a', 'href') === '/private',
      `${lang} business login: "${W.label}", with the line for private people under it`);
    ok((await p.getAttribute('input[name=email]', 'aria-describedby')).includes('login-private-hint'), `${lang} business login: the line describes the field`);
    await p.click('.employers-private-link a'); await p.waitForSelector('.auth-card h1');
    ok(path(p) === '/private', `${lang} "Sign up as a private person" opens /private`);
    await ctx.close();
  }
  { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/employers'); await p.waitForTimeout(600);
    ok(await p.locator('.employers-private-link').count() === 0 && (await txt(p, '.employers-intro')).includes('Parents and private people can post too'), '/employers logged in: the text, no sign-up link');
    await ctx.close(); }

  // ---- /private: the login in private people's words
  const privateLogin = async (p, email = 'owner@cafe.it') => {
    await p.goto(E + '/private'); await p.waitForSelector('input[name=email]');
    await p.fill('input[name=email]', email); await p.click('.login-code-option button'); await p.waitForTimeout(300);
    await p.fill('input[name=code]', '123456'); await p.waitForTimeout(900);
  };
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk); await mock(ctx); const p = await ctx.newPage();
    if (lang === 'it') { await p.goto(E + '/'); await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); }
    await p.goto(E + '/private'); await p.waitForSelector('.auth-card h1');
    const W = lang === 'it'
      ? { title: 'Pubblica come privato', for: 'Per genitori e privati che cercano una mano: ripetizioni, babysitting, cura degli animali, aiuto in casa o a una festa.', lead: 'Va bene qualsiasi email che controlli, anche Gmail. Pubblichi a tuo nome: mostriamo il tuo nome e la zona, mai il tuo indirizzo.', tips: 'Prima di incontrare uno studente, leggi i nostri consigli per i genitori.' }
      : { title: 'Post as a private person', for: 'For parents and private people who need a hand: tutoring, babysitting, pet care, help at home or at a party.', lead: 'Any email you check is fine, Gmail included. You post as yourself: we show your first name and area, never your address.', tips: 'Before you meet a student, read our tips for parents.' };
    ok((await txt(p, 'h1')) === W.title && (await p.title()) === W.title + ' | GigoMe', `${lang} /private: title and page title`);
    ok((await txt(p, '.login-for')) === W.for && (await txt(p, '.auth-card .lead')) === W.lead, `${lang} /private: who it's for, above the lead, and the lead`);
    ok(await p.evaluate(() => document.querySelector('.login-for').getBoundingClientRect().bottom <= document.querySelector('.auth-card .lead').getBoundingClientRect().top), `${lang} /private: "${W.for}" above the lead`);
    const label = await p.locator('label.field', { has: p.locator('input[name=email]') }).innerText();
    // (Only the line pointing businesses to their own login names them.)
    const words = await p.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('.login-switch').forEach((e) => e.remove()); return m.innerText; });
    ok(label.trim() === 'Email' && !/work|lavoro|compan|aziend/i.test(words), `${lang} /private: the field is "Email", nothing about work or companies`);
    ok(await p.locator('.login-private-hint').count() === 0 && await p.getAttribute('.login-switch a', 'href') === '/employers', `${lang} /private: a line to the business login instead`);
    ok((await txt(p, '.login-tips')) === W.tips && await p.getAttribute('.login-tips a', 'href') === '/safety#for-parents', `${lang} /private: links to the tips for parents`);
    ok(await p.$eval('link[rel=canonical]', (l) => l.href) === 'https://gigome.org/private' && await p.locator('meta[name=robots]').count() === 0, `${lang} /private: indexable, with its canonical link`);
    await ctx.close();
  }
  // A new account from /private: straight to the private profile form, still changeable.
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await privateLogin(p); await p.waitForSelector('input[name=company_name]');
    ok(path(p) === '/employers/setup' && new URL(p.url()).search === '?who=private', 'new account from /private: the setup with who=private: ' + p.url());
    ok((await txt(p, 'h1')) === 'Tell us about yourself' && (await txt(p, '.who-chosen')).includes('Posting as: A private person or family') && await p.locator('input[name=website]').count() === 0, 'new account from /private: the private form, choice already made');
    ok((await txt(p, '#company-description-hint')) === HINT
      && await p.getAttribute('textarea[name=company_description]', 'aria-describedby') === 'company-description-hint' && !(await p.getAttribute('textarea[name=company_description]', 'placeholder')), 'private profile form: the description hint, no business placeholder');
    await p.click('.who-chosen button'); await p.waitForSelector('.who-step');
    ok(await p.locator('.who-option input[value=private]:checked').count() === 1, '"Change" still works: the choice, kept');
    await chooseWho(p, 'business');
    ok((await txt(p, 'h1')) === 'Tell us about your company' && await p.locator('input[name=website]').count() === 1 && await p.locator('#company-description-hint').count() === 0, 'and a business can still be chosen');
    await p.click('.who-chosen button'); await chooseWho(p, 'private');
    await p.fill('input[name=company_name]', 'Giulia, Città Studi'); await p.fill('textarea[name=company_description]', ABOUT); await p.check('input[name=accept_terms]');
    await p.click('button:has-text("Save profile")'); await p.waitForSelector('.signup-done');
    const post = log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/companies');
    ok(post && post.body.advertiser_type === 'private' && db.company.status === 'pending', 'saved as a private poster, in review');
    const done = await txt(p, '.signup-done');
    ok(done.includes("A person at GigoMe reads what you told us about yourself and reviews your profile and every job before it goes live. We don't ask for ID.") && !/writes to you|hello@gigome\.org/.test(done),
      'the confirmation says what the review covers, and no promise to write to them');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }
  // An existing business account logging in from /private stays a business.
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, { company: { name: 'Nebbia Coffee', status: 'approved', website: 'https://nebbia.it', description: null, advertiser_type: 'business' } }); const p = await ctx.newPage();
    await privateLogin(p); await p.waitForSelector('#company-title');
    ok(path(p) === '/dashboard' && (await txt(p, '#company-title')) === 'Your company' && db.company.advertiser_type === 'business', 'existing business from /private: its own dashboard, still a business');
    ok(!log.req.some((x) => x.path === '/rest/v1/companies' && x.method !== 'GET'), 'existing business from /private: nothing about the company is sent');
    await p.goto(E + '/private'); await p.waitForSelector('.employers-login-title');
    ok((await txt(p, 'h1')) === "You're logged in" && await p.getAttribute('.auth-card a.btn', 'href') === '/dashboard', '/private logged in: the dashboard, nothing else');
    await ctx.close(); }
  // A company account without a company, logged in, on /private: the setup with the choice made.
  { const ctx = await b.newContext(desk); await emock(ctx); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/private'); await p.waitForSelector('.employers-login-title');
    ok(await p.getAttribute('.auth-card a.btn', 'href') === '/employers/setup?who=private', '/private logged in without a profile: the setup, private already chosen');
    await ctx.close(); }

  // ---- A private poster's dashboard: name, area, status, one button; no
  // followers, logo or website. A business dashboard as before.
  for (const lang of ['en', 'it']) {
    for (const status of ['pending', 'approved']) {
      const ctx = await b.newContext(desk);
      await emock(ctx, { company: { name: 'Giulia, Città Studi', status, website: null, description: null, advertiser_type: 'private' },
        jobs: status === 'approved' ? [{ title: 'Maths tutor, high school', status: 'published', job_type: 'gig', category: 'tutoring_education', hours_per_week: 3, area_id: 3 }, { title: 'Physics tutor, high school', status: 'draft', job_type: 'gig', category: 'tutoring_education', hours_per_week: 2, area_id: 3 }] : [] });
      const p = await ctx.newPage();
      await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
      await p.goto(E + '/dashboard'); await p.waitForSelector('.dash-top'); await p.waitForTimeout(600);
      const W = lang === 'it'
        ? { area: status === 'approved' ? 'Zona: Porta Venezia' : 'Zona: la scegli in ogni annuncio. Non mostriamo mai il tuo indirizzo.', button: 'Pubblica un annuncio', status: status === 'pending' ? 'In revisione' : 'Approvata', hello: 'Una persona di GigoMe legge quello che ci hai detto di te e controlla il tuo profilo e ogni annuncio prima che vada online.' }
        : { area: status === 'approved' ? 'Area: Porta Venezia' : 'Area: you choose it on each job. We never show your address.', button: 'Post a job', status: status === 'pending' ? 'In review' : 'Approved', hello: 'A person at GigoMe reads what you told us about yourself and reviews your profile and every job before it goes live.' };
      ok((await txt(p, '.dash-top h1')) === 'Giulia, Città Studi' && (await txt(p, '.dash-top-area')) === W.area, `${lang} private dashboard (${status}): name and area on top: ` + await txt(p, '.dash-top-area'));
      ok((await txt(p, '.dash-top-status .status-tag')).length > 0 && (await txt(p, '.dash-top-status')).length > 10, `${lang} private dashboard (${status}): the review status on top: ` + await txt(p, '.dash-top-status'));
      ok(((await txt(p, '.dash-top')).includes(W.hello)) === (status === 'pending'), `${lang} private dashboard (${status}): what the review covers ${status === 'pending' ? 'while in review' : 'not once approved'}`);
      ok(!/writes to you|ti scrive|hello@gigome\.org/.test(await txt(p, '.dash-top')), `${lang} private dashboard (${status}): no promise that GigoMe writes to them`);
      ok(await p.locator('main a.btn-primary, main button.btn-primary').count() === 1 && (await txt(p, '.dash-top a.btn-primary')) === W.button && await p.getAttribute('.dash-top a.btn-primary', 'href') === '/dashboard/jobs/new',
        `${lang} private dashboard (${status}): one primary button, "${W.button}"`);
      const order = await p.evaluate(() => { const top = document.querySelector('.dash-top'), jobs = document.querySelector('#jobs-title'), prof = document.querySelector('#company-title'); return top.getBoundingClientRect().bottom <= jobs.getBoundingClientRect().top && jobs.getBoundingClientRect().top < prof.getBoundingClientRect().top; });
      ok(order, `${lang} private dashboard (${status}): the top, then the listings, then the profile`);
      if (status === 'approved') ok(await p.locator('.dash-job').count() === 2, `${lang} private dashboard: the listings as before`);
      const main = await txt(p, 'main');
      ok(await p.locator('.dash-followers-hint, #logo-title, .logo-section').count() === 0 && !/Website|Sito web|follow|segu/i.test(main), `${lang} private dashboard (${status}): no followers, logo or website`);
      await ctx.close();
    }
  }
  { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'approved', website: null, description: null } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('#company-title'); await p.waitForTimeout(600);
    ok(await p.locator('.dash-top').count() === 0 && await p.locator('a.btn:has-text("New job")').count() === 1 && await p.locator('.dash-followers-hint').count() === 1 && await p.locator('#logo-title').count() === 1,
      'business dashboard as before: "New job", followers, logo');
    await ctx.close(); }

  // ---- No Follow button for a private poster (logged out and as a student)
  for (const student of [false, true]) {
    const ctx = await b.newContext(desk); await mock(ctx, WITH_PRIVATE); await stubMap(ctx); const p = await ctx.newPage();
    if (student) { await p.goto(E + '/login'); await login(p); }
    await p.goto(E + '/companies/' + PRIVATE_CO.id); await p.waitForSelector('.company-ident'); await p.waitForTimeout(500);
    ok(await p.locator('.follow-btn, .follow').count() === 0, `${student ? 'student' : 'logged out'}: no Follow on a private poster's page`);
    await p.goto(E + '/jobs/' + ID(7)); await p.waitForSelector('.detail-co'); await p.waitForTimeout(300);
    ok(await p.locator('.follow-btn, .follow').count() === 0, `${student ? 'student' : 'logged out'}: no Follow on a private poster's job page`);
    await p.goto(E + '/companies/' + JOBS[0].companies.id); await p.waitForSelector('.company-ident'); await p.waitForTimeout(500);
    ok(await p.locator('.follow-btn').count() === 1, `${student ? 'student' : 'logged out'}: a business still has Follow`);
    await ctx.close();
  }

  // ---- /safety: employers are businesses or private people; tips for parents
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(desk); await mock(ctx); const p = await ctx.newPage();
    if (lang === 'it') { await p.goto(E + '/'); await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); }
    await p.goto(E + '/safety'); await p.waitForSelector('.info h1');
    const t = await txt(p, '.info');
    const W = lang === 'it' ? {
      check: "Ogni datore di lavoro, azienda o persona privata, viene controllato da una persona di GigoMe prima che le sue offerte possano andare online. Per le aziende confrontiamo l'email di accesso, il sito web e la descrizione. Per i privati leggiamo quello che ci dicono di sé e controlliamo ogni annuncio che pubblicano, ma non possiamo confermare chi sono: fai particolare attenzione ai lavori a casa di qualcuno.",
      report: 'rimuovere un datore di lavoro e tutte le sue offerte', business: "Informati sull'attività prima di andare", meet: "Primo incontro a un indirizzo? Di' a qualcuno dove vai e quando torni.",
      home: "Vai a casa di qualcuno? Conosci prima la famiglia, con una videochiamata o in un luogo pubblico se puoi. Di' a qualcuno l'indirizzo e quando torni, e vattene se qualcosa non ti convince.",
      parents: 'Per genitori e privati', opening: /orario di apertura/,
      items: ['Chiedi allo studente di scriverti dalla sua email universitaria, o di mostrarti la tessera universitaria.', 'Parla con lo studente, al telefono o in videochiamata, prima che inizi.', 'Concordate per iscritto cosa farà, gli orari e la paga.', 'Gli annunci di babysitting sono aperti solo agli studenti che si sono registrati con l\'email universitaria. GigoMe non controlla referenze né precedenti penali, quindi conosci prima lo studente, chiedi delle referenze e resta in casa la prima volta.', 'Non pagare mai prima che il lavoro sia stato fatto.', 'Usa "Segnala questa offerta" su qualsiasi annuncio che non ti convince, e scrivi a hello@gigome.org per qualsiasi messaggio che non ti convince.']
    } : {
      check: 'Every employer, business or private person, is reviewed by a person at GigoMe before their jobs can go live. For businesses we compare the login email, website and description. For private people we read what they tell us about themselves and check every job they post, but we can\'t confirm who they are, so take extra care with jobs in someone\'s home.',
      report: 'remove an employer and all their jobs', business: 'Look the business up before you go', meet: "Meeting at an address for the first time? Tell someone where you're going and when you'll be back.",
      home: "Going to someone's home? Meet the family first, by video call or somewhere public if you can. Tell someone the address and when you'll be back, and leave if anything feels wrong.",
      parents: 'For parents and private people', opening: /opening hours/,
      items: ['Ask the student to write to you from their university email, or to show you their student card.', 'Talk to them, by phone or video, before they start.', 'Agree in writing what they\'ll do, the times and the pay.', 'Childcare jobs are open only to students who signed up with their university email. GigoMe doesn\'t check references or criminal records, so meet the student first, ask for references, and stay at home for the first session.', 'Never pay before the work is done.', 'Use "Report this job" on any listing that seems wrong, and write to hello@gigome.org about any message that does.']
    };
    ok(t.includes(W.check) && t.includes(W.report), `${lang} /safety: both kinds of employer and both checks; "remove an employer"`);
    ok(t.includes(W.business) && t.includes(W.meet) && !W.opening.test(t), `${lang} /safety: "look the business up" kept, no opening hours`);
    ok(t.includes(W.home) && await p.$eval('.info li strong', () => true), `${lang} /safety: the tip for going to someone's home`);
    const homeBold = await p.$$eval('.info li strong', (els) => els.map((e) => e.textContent));
    ok(homeBold.includes(lang === 'it' ? 'Vai a casa di qualcuno?' : "Going to someone's home?"), `${lang} /safety: its first words in bold`);
    const sections = await p.$$eval('.info section', (els) => els.map((e) => e.id || e.querySelector('h2').textContent));
    ok(sections[sections.length - 1] === 'for-parents' && (await txt(p, '#for-parents h2')) === W.parents, `${lang} /safety: "${W.parents}" is the last section: ` + sections.join(' | '));
    const items = await p.$$eval('#for-parents li', (els) => els.map((e) => e.textContent));
    ok(JSON.stringify(items) === JSON.stringify(W.items), `${lang} /safety: the tips for parents: ` + items.join(' / '));
    ok(!/\bverified\b|\bare safe\b|\bis safe\b/i.test(t), `${lang} /safety: still never "verified" or "safe"`);
    await p.goto(E + '/safety#for-parents'); await p.waitForTimeout(600);
    ok(await p.evaluate(() => { const r = document.getElementById('for-parents').getBoundingClientRect(); return r.top >= -2 && r.top < window.innerHeight; }), `${lang} /safety#for-parents lands on the section`);
    await ctx.close();
  }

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
        const about = lang === 'it'
          ? { label: 'Chi sei e cosa cerchi', missing: 'Scrivi chi sei e cosa cerchi, in almeno 30 caratteri.' }
          : { label: "Who you are and what you're looking for", missing: "Tell us who you are and what you're looking for, in at least 30 characters." };
        ok((await p.locator('label.field', { has: p.locator('textarea[name=company_description]') }).innerText()).startsWith(about.label), `${w} private form: "${about.label}"`);
        await p.fill('input[name=company_name]', 'Giulia, Città Studi'); await p.fill('textarea[name=company_description]', 'Too short.');
        await p.click('.company-form button[type=submit]'); await p.waitForTimeout(300);
        ok((await txt(p, 'label.field:has(textarea[name=company_description]) .err')) === about.missing, `${w} private form: too short, asked for more`);
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private form with the error: nothing cut off: ${cut.join(', ')}`);
        await ctx.close(); }
      { const ctx = await b.newContext(dev); const { db } = await amock(ctx, { admin: true });
        Object.assign(db.companies.find((c) => c.id === 'c2'), { advertiser_type: 'private', description: ABOUT });
        const p = await ctx.newPage(); await prep(p); await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('.admin-private-about');
        const label = await txt(p, '.admin-private-about .review-note-label');
        ok(label === (lang === 'it' ? 'Chi è e cosa cerca' : "Who they are and what they're looking for"), `${w} /admin private card: its label in ${lang}: ` + label);
        // (The stats tables above scroll sideways on narrow screens on purpose: only the card is checked.)
        const cut = await p.evaluate(() => [...document.querySelectorAll('.admin-item:has(.admin-private-about) *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1; }).map((e) => String(e.className || e.tagName)).slice(0, 5));
        ok(cut.length === 0 && !(await sideways(p)), `${w} /admin private card: nothing cut off: ${cut.join(', ')}`);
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
      { const ctx = await b.newContext(dev); await emock(ctx, { company: { name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' },
          jobs: [{ title: 'Maths tutor, high school', status: 'published', job_type: 'gig', category: 'tutoring_education', hours_per_week: 3, area_id: 3 }] }); await stubMap(ctx); const p = await ctx.newPage();
        await employerLogin(p, E); await setLang(p); await p.goto(E + '/dashboard/jobs/new'); await chooseKind(p); await p.waitForSelector('input[name=subject]');
        let cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private job form: nothing cut off: ${cut.join(', ')}`);
        await p.fill('input[name=subject]', 'Physics, chemistry and mathematics'); await p.selectOption('select[name=level]', 'university');
        await p.check('input[name=lesson_language][value=either]'); await p.check('input[name=frequency][value=one_off]');
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private job form, filled in: nothing cut off: ${cut.join(', ')}`);
        ok(await p.$$eval('form.job-form input[type=radio], form.job-form input[type=checkbox]', (els) => els.every((e) => e.closest('label').getBoundingClientRect().height >= 24)), `${w} private job form: choices big enough to tap`);
        await p.goto(E + '/dashboard'); await p.waitForSelector('.dash-top'); await p.waitForTimeout(400);
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} private dashboard: nothing cut off: ${cut.join(', ')}`);
        const btn = await p.locator('.dash-top-post').boundingBox();
        ok(btn && btn.height >= 44 && btn.y + btn.height <= 760 + (await p.evaluate(() => scrollY)), `${w} private dashboard: "Post a job" on the first screen`);
        await ctx.close(); }
      { const ctx = await b.newContext(dev); await mock(ctx); const p = await ctx.newPage(); await prep(p);
        await p.goto(E + '/private'); await p.waitForSelector('input[name=email]');
        let cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} /private: nothing cut off: ${cut.join(', ')}`);
        await p.goto(E + '/safety#for-parents'); await p.waitForSelector('#for-parents');
        cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${w} /safety: nothing cut off: ${cut.join(', ')}`);
        await ctx.close(); }
    }
  }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
