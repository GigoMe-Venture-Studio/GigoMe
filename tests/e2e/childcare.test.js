// Every kind of help a private poster can ask for, and childcare jobs
// (migration 20261210120000_more_categories_childcare.sql).
//   * The private job form first asks "What do you need help with?".
//     Tutoring keeps its form (private.test.js); every other kind shows the
//     general fields (short title, languages they should speak, area, how
//     often, when, hours, pay per hour, description, email for replies) and
//     saves the right category, title, languages and Italian level.
//   * Childcare: the description hint and the line above the buttons; on the
//     job page, a babysitting safety line for everyone, and for a logged-in
//     self-declared student the reason instead of "Apply", with no apply
//     call. A student with a university email applies as usual.
//   * The new categories in the business form, the /jobs filter and the
//     preferences; /safety's new lines; /admin's extra checklist line.
// English and Italian; 320, 375, 768 and 1280px.
const { chromium } = require('./lib/browser.js');
const { mock, login, ID, JOBS } = require('./lib/mock.js');
const { emock, employerLogin } = require('./lib/emock.js');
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
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const cutOff = (p) => p.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => {
  if (e.closest('svg')) return false;
  const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1;
}).map((e) => String(e.className || e.tagName)).slice(0, 5));
const setIt = async (p) => { await p.goto(E + '/'); await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); };

const PRIVATE_CO = { id: 'c0000000-0000-4000-8000-000000000003', name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, advertiser_type: 'private' };
const CHILD_JOB = { ...JOBS.find((j) => j.title === 'English tutor'), id: ID(8), title: 'Babysitter for two evenings a week', category: 'childcare', job_type: 'gig',
  location: null, show_exact_location: false, area_id: 3, areas: { name: 'Porta Venezia' }, latitude: 45.4745, longitude: 9.205, nearest_station_m: null, metro_stations: null,
  description: 'Two children, primary-school age. Dinner and bedtime.', companies: PRIVATE_CO, company_id: PRIVATE_CO.id, published_at: new Date().toISOString() };
const JOBS_WITH = JOBS.concat([CHILD_JOB]);
const CONTACTS = { [CHILD_JOB.id]: { apply_url: null, apply_email: 'giulia@example.com' }, [ID(1)]: { apply_url: null, apply_email: 'jobs@nebbia-example.it' } };
const MOCK = { jobs: JOBS_WITH, companies: [PRIVATE_CO], contacts: CONTACTS };

const T = {
  en: {
    blocked: 'Childcare jobs are open only to students who signed up with their university email.',
    babysitting: "Babysitting? Meet the family first, agree on what to do in an emergency, and get their phone number before you're alone with the children.",
    apply: 'Apply', kind: 'What do you need help with?',
    kinds: ['Tutoring', 'Babysitting & childcare', 'Pet care', 'Help at home', 'Help at a party or event', 'Something else'],
    shortHint: "What students see first, e.g. 'Help serving at a dinner party for 12' or 'Babysitter for two evenings a week'",
    childHint: "Say roughly how old the children are (e.g. 'two children, primary-school age') and what the job involves. Don't include their names, exact ages, school, photos or anything about health.",
    childNote: 'Only students who signed up with their university email can apply to childcare jobs.',
    langs: 'Languages they should speak', submit: 'Submit for review', draft: 'Save as draft', kindErr: 'Choose what you need help with.',
    cats: ['Babysitting & childcare', 'Pet care', 'Help at home'],
    tip: "Babysitting? Meet the family first, agree on what to do in an emergency, and get their phone number before you're alone with the children.",
    parents: "Childcare jobs are open only to students who signed up with their university email. GigoMe doesn't check references or criminal records, so meet the student first, ask for references, and stay at home for the first session.",
    hours: 'Hours per week'
  },
  it: {
    blocked: "Gli annunci di babysitting sono aperti solo agli studenti che si sono registrati con l'email universitaria.",
    babysitting: 'Fai babysitting? Conosci prima la famiglia, concordate cosa fare in caso di emergenza e fatti dare il loro numero di telefono prima di stare con i bambini senza di loro.',
    apply: 'Candidati', kind: 'Per cosa ti serve una mano?',
    kinds: ['Ripetizioni', 'Babysitting e cura dei bambini', 'Cura degli animali', 'Aiuto in casa', 'Aiuto a una festa o a un evento', "Qualcos'altro"],
    shortHint: "La prima cosa che vedono gli studenti, per esempio 'Aiuto a servire a una cena per 12' o 'Babysitter per due sere a settimana'",
    childHint: "Indica più o meno quanti anni hanno i bambini (per esempio 'due bambini, età da scuola primaria') e in cosa consiste il lavoro. Non scrivere i loro nomi, l'età esatta, la scuola, foto o informazioni sulla salute.",
    childNote: "Possono candidarsi agli annunci di babysitting solo gli studenti che si sono registrati con l'email universitaria.",
    langs: 'Lingue che deve parlare', submit: 'Invia per la revisione', draft: 'Salva come bozza', kindErr: 'Scegli per cosa ti serve una mano.',
    cats: ['Babysitting e cura dei bambini', 'Cura degli animali', 'Aiuto in casa'],
    tip: 'Fai babysitting? Conosci prima la famiglia, concordate cosa fare in caso di emergenza e fatti dare il loro numero di telefono prima di stare con i bambini senza di loro.',
    parents: "Gli annunci di babysitting sono aperti solo agli studenti che si sono registrati con l'email universitaria. GigoMe non controlla referenze né precedenti penali, quindi conosci prima lo studente, chiedi delle referenze e resta in casa la prima volta."
  }
};
const HELP_FIELDS = ['private_kind', 'title', 'lesson_language', 'area_id', 'frequency', 'schedule', 'hours_per_week', 'pay_min', 'pay_max', 'description', 'apply_email'];
const fieldNames = (p) => p.$$eval('form.job-form [name]', (els) => [...new Set(els.map((e) => e.name))]);
const PRIVATE_EMOCK = { company: { name: PRIVATE_CO.name, status: 'approved', website: null, description: null, advertiser_type: 'private' } };

(async () => {
  const b = await chromium.launch();

  // ---- Job page of a childcare job
  for (const lang of ['en', 'it']) {
    const L = T[lang];
    // Logged out: the babysitting line above "How to apply", the usual login button.
    { const ctx = await b.newContext(desk); const log = await mock(ctx, MOCK); await stubMap(ctx); const p = await ctx.newPage();
      if (lang === 'it') await setIt(p);
      await p.goto(E + '/jobs/' + CHILD_JOB.id); await p.waitForSelector('.detail-apply .btn-primary');
      ok((await txt(p, '.childcare-safety')) === L.babysitting, `${lang} childcare page, logged out: the babysitting line`);
      ok(await p.evaluate(() => { const a = document.querySelector('.childcare-safety'), b = document.querySelector('.detail-apply .apply'); return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING; }), `${lang} childcare page: the line is above "How to apply"`);
      ok(await p.locator('.childcare-safety.private-safety').count() === 1, `${lang} childcare page: the existing small-line style`);
      ok(await p.locator('.apply-childcare').count() === 0 && (await txt(p, '.detail-apply .btn-primary')).length > 0, `${lang} childcare page, logged out: the usual login button`);
      await p.goto(E + '/jobs/' + ID(1)); await p.waitForSelector('.detail-apply .btn-primary');
      ok(await p.locator('.childcare-safety').count() === 0, `${lang} other jobs: no babysitting line`);
      ok(log.rpc.length === 0, `${lang} logged out: no apply call`);
      await ctx.close(); }

    // A self-declared student: the reason instead of "Apply", no apply call.
    for (const width of WIDTHS) {
      const ctx = await b.newContext(at(width)); const log = await mock(ctx, { ...MOCK, verification: 'self_declared' }); await stubMap(ctx); const p = await ctx.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      if (lang === 'it') await setIt(p);
      await p.goto(E + '/login'); await login(p, 'ana@gmail.com');
      await p.goto(E + '/jobs/' + CHILD_JOB.id); await p.waitForSelector('.apply-childcare'); await p.waitForTimeout(300);
      ok((await txt(p, '.apply-childcare')) === L.blocked, `${lang} ${width}px self-declared: the message: ` + await txt(p, '.detail-apply'));
      ok(await p.locator('.detail-apply button.btn-primary, .detail-apply a.btn-primary').count() === 0, `${lang} ${width}px self-declared: no Apply button`);
      ok((await txt(p, '.childcare-safety')) === L.babysitting, `${lang} ${width}px self-declared: the babysitting line too`);
      const cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${lang} ${width}px self-declared childcare page: nothing cut off: ${cut.join(', ')}`);
      if (width === 1280) {
        // Another category: "Apply" as before.
        await p.goto(E + '/jobs/' + ID(1)); await p.waitForSelector('.detail-apply button.btn-primary');
        ok((await txt(p, '.detail-apply button.btn-primary')) === L.apply && await p.locator('.apply-childcare').count() === 0, `${lang} self-declared: other jobs still have Apply`);
        await p.click('.detail-apply button.btn-primary'); await p.waitForSelector('.apply-contact');
        ok((await txt(p, '.apply-contact')).includes('jobs@nebbia-example.it'), `${lang} self-declared: other jobs reveal their contact as before`);
        ok(log.rpc.length === 1 && log.rpc[0].p_job_id === ID(1), `${lang} self-declared: only the other job was asked: ` + JSON.stringify(log.rpc));
      } else {
        ok(log.rpc.length === 0, `${lang} ${width}px self-declared: no apply call`);
      }
      ok(errs.length === 0, `${lang} ${width}px self-declared: no page errors: ` + errs.join('; '));
      await ctx.close();
    }

    // A student with a university email: Apply, and the contact.
    { const ctx = await b.newContext(at(375)); const log = await mock(ctx, MOCK); await stubMap(ctx); const p = await ctx.newPage();
      if (lang === 'it') await setIt(p);
      await p.goto(E + '/login'); await login(p);
      await p.goto(E + '/jobs/' + CHILD_JOB.id); await p.waitForSelector('.detail-apply button.btn-primary');
      ok((await txt(p, '.detail-apply button.btn-primary')) === L.apply && await p.locator('.apply-childcare').count() === 0, `${lang} verified student: Apply on a childcare job`);
      await p.click('.detail-apply button.btn-primary'); await p.waitForSelector('.apply-contact');
      ok((await txt(p, '.apply-contact')).includes('giulia@example.com') && log.rpc.length === 1 && log.rpc[0].p_job_id === CHILD_JOB.id, `${lang} verified student: gets the contact`);
      await ctx.close(); }
  }

  // The database refuses a self-declared student even if the page offered
  // Apply (the profile couldn't be read): its message is shown, nothing opens.
  { const ctx = await b.newContext(desk); const log = await mock(ctx, { ...MOCK, verification: 'self_declared' }); await stubMap(ctx);
    const p = await ctx.newPage(); await p.goto(E + '/login'); await login(p, 'ana@gmail.com');
    await p.route('https://testproj.supabase.co/rest/v1/profiles*', (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500, body: '{}' }) : r.fallback()));
    await p.goto(E + '/jobs/' + CHILD_JOB.id); await p.waitForSelector('.detail-apply button.btn-primary'); await p.waitForTimeout(300);
    await p.click('.detail-apply button.btn-primary'); await p.waitForSelector('.detail-apply .err');
    ok((await txt(p, '.detail-apply .err')) === T.en.blocked && await p.locator('.apply-contact').count() === 0, 'the database\'s refusal: its words, no contact: ' + await txt(p, '.detail-apply'));
    ok(log.rpc.length === 1, 'the database was asked once');
    await ctx.close(); }

  // ---- The private job form: "What do you need help with?"
  for (const lang of ['en', 'it']) {
    const L = T[lang];
    const ctx = await b.newContext(desk); const { log } = await emock(ctx, PRIVATE_EMOCK); await stubMap(ctx); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
    await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=private_kind]');
    ok((await txt(p, '.private-kind legend')) === L.kind, `${lang} private form: the first question`);
    const kinds = await p.$$eval('.private-kind label', (els) => els.map((e) => e.innerText.trim()));
    ok(JSON.stringify(kinds) === JSON.stringify(L.kinds), `${lang} private form: the six kinds, in order: ` + kinds.join(' | '));
    ok(await p.locator('input[name=private_kind]:checked').count() === 0 && JSON.stringify(await fieldNames(p)) === '["private_kind"]', `${lang} private form: nothing chosen, nothing else asked yet`);
    ok(await p.evaluate(() => { const k = document.querySelector('.private-kind'); return !k.previousElementSibling || !k.closest('form').contains(k.previousElementSibling); }), `${lang} private form: the question comes first`);
    await p.click('button:has-text("' + L.draft + '")'); await p.waitForTimeout(400);
    ok((await txt(p, '.private-kind .err')) === L.kindErr && !log.req.some((x) => x.path === '/rest/v1/jobs' && x.method === 'POST'), `${lang} private form: no kind, nothing saved`);
    // Tutoring: the tutoring form; any other kind: the general fields.
    await p.check('input[name=private_kind][value=tutoring_education]');
    ok(await p.locator('input[name=subject]').count() === 1 && await p.locator('input[name=title]').count() === 0, `${lang} tutoring: subject, no short title`);
    await p.check('input[name=private_kind][value=pet_care]');
    const names = await fieldNames(p);
    ok(JSON.stringify(names) === JSON.stringify(HELP_FIELDS), `${lang} pet care: the general fields, in order: ` + names.join(', '));
    ok(await p.locator('input[name=subject], select[name=level], input[name=remote], .tutor-title-preview').count() === 0, `${lang} pet care: no subject, level, online or built title`);
    ok((await txt(p, '#short-title-hint')) === L.shortHint && await p.getAttribute('input[name=title]', 'maxlength') === '120', `${lang} short title: the hint and at most 120 characters`);
    ok((await txt(p, 'fieldset.check-group:has(input[name=lesson_language]) > legend')).startsWith(L.langs), `${lang} "${L.langs}"`);
    if (lang === 'en') ok((await p.locator('label.field', { has: p.locator('input[name=hours_per_week]') }).innerText()).startsWith(T.en.hours), 'the hours field as on the business form');
    ok(await p.locator('.childcare-note').count() === 0, `${lang} pet care: no childcare line`);
    await p.check('input[name=private_kind][value=childcare]');
    ok((await txt(p, '#description-private-hint')) === L.childHint, `${lang} childcare: the description hint`);
    ok((await txt(p, '.childcare-note')) === L.childNote && await p.evaluate(() => document.querySelector('.childcare-note').compareDocumentPosition(document.querySelector('.form-buttons')) & Node.DOCUMENT_POSITION_FOLLOWING), `${lang} childcare: the line above the buttons`);
    // Submitting without the languages: asked for.
    await p.fill('input[name=title]', 'Babysitter'); await p.click('button:has-text("' + L.submit + '")'); await p.waitForTimeout(400);
    ok(await p.locator('fieldset[aria-invalid=true] input[name=lesson_language]').count() === 3 && !log.req.some((x) => x.path === '/rest/v1/jobs' && x.method === 'POST'), `${lang} childcare: the languages are needed to submit`);
    ok(errs.length === 0, `${lang} private form: no page errors: ` + errs.join('; '));
    await ctx.close();
  }

  // Each kind other than tutoring saves its category, title, languages and Italian level.
  const CASES = [
    ['childcare', 'Babysitter for two evenings a week', 'en', ['en'], 'none'],
    ['pet_care', 'Dog walks at lunchtime', 'it', ['it'], 'fluent'],
    ['home_help', 'Help tidying a flat after a move', 'either', ['en', 'it'], 'none'],
    ['events', 'Help serving at a dinner party for 12', 'en', ['en'], 'none'],
    ['other', 'Help carrying boxes to the cellar', 'it', ['it'], 'fluent']
  ];
  for (const [kind, title, language, langs, italian] of CASES) {
    const lang = kind === 'pet_care' || kind === 'events' ? 'it' : 'en';
    const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, PRIVATE_EMOCK); await stubMap(ctx); const p = await ctx.newPage();
    await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
    await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=private_kind]');
    await p.check(`input[name=private_kind][value=${kind}]`);
    await p.fill('input[name=title]', '  ' + title + '  '); await p.check(`input[name=lesson_language][value=${language}]`);
    await p.selectOption('select[name=area_id]', '3'); await p.check('input[name=frequency][value=recurring]');
    await p.check('input[name=schedule][value=weekends]'); await p.fill('input[name=hours_per_week]', '4');
    await p.fill('input[name=pay_min]', '12'); await p.fill('textarea[name=description]', 'What it involves.');
    await p.click('button:has-text("' + T[lang].submit + '")'); await p.waitForTimeout(900);
    const sent = (log.req.find((x) => x.method === 'POST' && x.path === '/rest/v1/jobs') || {}).body || {};
    ok(sent.category === kind && sent.title === title && JSON.stringify(sent.languages) === JSON.stringify(langs) && sent.italian_level === italian
      && sent.job_type === 'gig' && sent.pay_unit === 'hour' && sent.pay_min === 12 && sent.remote === false && sent.area_id === 3 && sent.location === null
      && sent.show_exact_location === false && sent.pay === null && !('expires_at' in sent) && sent.frequency === 'recurring' && sent.hours_per_week === 4,
      `${kind} (${lang}): saved with its category, title, languages and Italian level, a gig by the hour: ` + JSON.stringify(sent));
    const contact = log.req.find((x) => x.path === '/rest/v1/rpc/set_job_contact');
    ok(contact && contact.body.p_apply_email === 'owner@cafe.it' && !contact.body.p_apply_url, `${kind}: replies by email only`);
    ok(path(p) === '/dashboard' && db.jobs.some((j) => j.status === 'pending'), `${kind}: submitted for review`);
    await ctx.close();
  }

  // A saved job reopens with its kind chosen and its fields filled in.
  { const ctx = await b.newContext(desk); const { log } = await emock(ctx, { ...PRIVATE_EMOCK, jobs: [
      { id: 'k1', title: 'Dog walks at lunchtime', status: 'draft', job_type: 'gig', category: 'pet_care', hours_per_week: 4, area_id: 3, languages: ['it'], italian_level: 'fluent', show_exact_location: false, remote: false, pay_unit: 'hour', pay_min: 12, pay_max: 14, schedule: ['weekends'], frequency: 'recurring', description: 'Two dogs.', expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), apply_email: 'giulia@example.com' },
      { id: 'k2', title: 'Babysitter for two evenings a week', status: 'draft', job_type: 'gig', category: 'childcare', hours_per_week: 6, area_id: 3, languages: ['en', 'it'], italian_level: 'none', show_exact_location: false, remote: false, pay_unit: 'hour', pay_min: 13, pay_max: null, schedule: ['weekday_evenings'], frequency: 'recurring', description: 'Two children.', expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), apply_email: 'giulia@example.com' }],
    contacts: { k1: { url: null, email: 'giulia@example.com' }, k2: { url: null, email: 'giulia@example.com' } } });
    await stubMap(ctx); const p = await ctx.newPage(); await employerLogin(p, E);
    await p.goto(E + '/dashboard/jobs/k1/edit'); await p.waitForSelector('input[name=title]'); await p.waitForTimeout(300);
    ok(await p.isChecked('input[name=private_kind][value=pet_care]') && await p.inputValue('input[name=title]') === 'Dog walks at lunchtime' && await p.isChecked('input[name=lesson_language][value=it]')
      && await p.inputValue('select[name=area_id]') === '3' && await p.inputValue('input[name=pay_min]') === '12' && await p.inputValue('input[name=pay_max]') === '14' && await p.isChecked('input[name=schedule][value=weekends]')
      && await p.inputValue('textarea[name=description]') === 'Two dogs.' && await p.inputValue('input[name=apply_email]') === 'giulia@example.com', 'edit: pet care reopens with everything filled in');
    await p.fill('input[name=title]', 'Dog walks at lunch'); await p.click('button:has-text("Save as draft")'); await p.waitForTimeout(700);
    const patch = log.req.filter((x) => x.method === 'PATCH' && x.path === '/rest/v1/jobs').pop();
    ok(patch && patch.body.title === 'Dog walks at lunch' && patch.body.category === 'pet_care' && JSON.stringify(patch.body.languages) === '["it"]' && patch.body.italian_level === 'fluent' && !('expires_at' in patch.body),
      'edit: saved with the same category and languages: ' + JSON.stringify(patch && patch.body));
    await p.goto(E + '/dashboard/jobs/k2/edit'); await p.waitForSelector('input[name=title]'); await p.waitForTimeout(300);
    ok(await p.isChecked('input[name=private_kind][value=childcare]') && await p.isChecked('input[name=lesson_language][value=either]') && (await txt(p, '.childcare-note')) === T.en.childNote, 'edit: childcare reopens, with its line');
    await ctx.close(); }

  // ---- Layout: the question, and the form filled in for a party, at every width
  for (const lang of ['en', 'it']) {
    for (const width of WIDTHS) {
      const ctx = await b.newContext(at(width)); await emock(ctx, PRIVATE_EMOCK); await stubMap(ctx); const p = await ctx.newPage();
      await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
      await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('input[name=private_kind]'); await p.waitForTimeout(300);
      let cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${lang} ${width}px the question: nothing cut off: ${cut.join(', ')}`);
      ok(await p.$$eval('.private-kind label', (els) => els.every((e) => e.getBoundingClientRect().height >= 24)), `${lang} ${width}px the kinds are big enough to tap`);
      await p.check('input[name=private_kind][value=events]'); await p.fill('input[name=title]', 'Help serving at a dinner party for 12');
      await p.check('input[name=lesson_language][value=either]'); await p.check('input[name=frequency][value=one_off]');
      cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${lang} ${width}px a party, filled in: nothing cut off: ${cut.join(', ')}`);
      await p.check('input[name=private_kind][value=childcare]');
      cut = await cutOff(p); ok(cut.length === 0 && !(await sideways(p)), `${lang} ${width}px childcare: nothing cut off: ${cut.join(', ')}`);
      await ctx.close();
    }
  }

  // ---- The new categories: business form, /jobs filter, preferences
  for (const lang of ['en', 'it']) {
    const L = T[lang];
    { const ctx = await b.newContext(desk); await emock(ctx, { company: { name: 'Nebbia', status: 'approved', website: null, description: null } }); await stubMap(ctx); const p = await ctx.newPage();
      await employerLogin(p, E); if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
      await p.goto(E + '/dashboard/jobs/new'); await p.waitForSelector('select[name=category]');
      const opts = await p.$$eval('select[name=category] option', (els) => els.map((e) => [e.value, e.textContent]));
      ok(['childcare', 'pet_care', 'home_help'].every((v, i) => opts.some(([x, l]) => x === v && l === L.cats[i])) && opts.length === 12, `${lang} business form: the three new categories: ` + JSON.stringify(opts));
      ok(await p.locator('input[name=private_kind]').count() === 0, `${lang} business form: no "What do you need help with?"`);
      await ctx.close(); }
    { const ctx = await b.newContext(desk); const log = await mock(ctx, MOCK); await stubMap(ctx); const p = await ctx.newPage();
      if (lang === 'it') await setIt(p);
      await p.goto(E + '/jobs?category=childcare'); await p.waitForSelector('.job-list');
      await p.waitForTimeout(500);
      const opts = await p.$$eval('select[name=category] option', (els) => els.map((e) => [e.value, e.textContent]));
      ok(['childcare', 'pet_care', 'home_help'].every((v, i) => opts.some(([x, l]) => x === v && l === L.cats[i])), `${lang} /jobs filter: the three new categories`);
      ok(await p.inputValue('select[name=category]') === 'childcare' && log.jobs.some((q) => /category=eq\.childcare/.test(q)) && (await txt(p, '.job-list')).includes(CHILD_JOB.title), `${lang} /jobs?category=childcare filters on it`);
      ok((await p.locator('.job-list .role-row').count()) === 1, `${lang} /jobs?category=childcare: only the childcare job`);
      await ctx.close(); }
    { const ctx = await b.newContext(desk); await mock(ctx, MOCK); const p = await ctx.newPage();
      if (lang === 'it') await setIt(p);
      await p.goto(E + '/login'); await login(p); await p.goto(E + '/account#preferences'); await p.waitForSelector('select[name=pref_category]');
      const opts = await p.$$eval('select[name=pref_category] option', (els) => els.map((e) => [e.value, e.textContent]));
      ok(['childcare', 'pet_care', 'home_help'].every((v, i) => opts.some(([x, l]) => x === v && l === L.cats[i])), `${lang} preferences: the three new categories`);
      await ctx.close(); }
  }
  // The new category's label on a job card and a job page.
  { const ctx = await b.newContext(desk); await mock(ctx, MOCK); await stubMap(ctx); const p = await ctx.newPage();
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-card');
    ok((await txt(p, `.job-card:has-text("${CHILD_JOB.title}")`)).includes('Babysitting & childcare'), 'job card: the category label');
    await p.goto(E + '/jobs/' + CHILD_JOB.id); await p.waitForSelector('.detail-apply');
    ok((await txt(p, 'main')).includes('Babysitting & childcare'), 'job page: the category label');
    await ctx.close(); }

  // ---- /safety: the babysitting tip and the childcare line for parents
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext(at(375)); await mock(ctx); const p = await ctx.newPage();
    if (lang === 'it') await setIt(p);
    await p.goto(E + '/safety'); await p.waitForSelector('#for-parents');
    const tips = await p.$$eval('#tips-title + ul li', (els) => els.map((e) => e.textContent));
    ok(tips.includes(T[lang].tip), `${lang} /safety: the babysitting tip`);
    ok((await p.$$eval('.info li strong', (els) => els.map((e) => e.textContent))).includes(lang === 'it' ? 'Fai babysitting?' : 'Babysitting?'), `${lang} /safety: its first word in bold`);
    ok((await p.$$eval('#for-parents li', (els) => els.map((e) => e.textContent))).includes(T[lang].parents), `${lang} /safety: the childcare line for parents`);
    await ctx.close();
  }

  // ---- /admin: one more checklist line for childcare jobs
  { const ctx = await b.newContext(desk); const base = { description: 'x', job_type: 'gig', location: null, remote: false, hours_per_week: 3, pay: null, italian_level: 'none', start_date: null,
      expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), status: 'pending', created_at: new Date().toISOString(), review_note: null, reviewed_at: null, company_id: 'c4', area_id: 3,
      areas: { name: 'Porta Venezia' }, schedule: ['weekday_afternoons'], frequency: 'recurring', languages: ['en'], pay_unit: 'hour', pay_min: 13, pay_max: null, show_exact_location: false };
    const { db } = await amock(ctx, { admin: true, extraJobs: [{ ...base, id: 'cj1', title: 'Babysitter for two evenings a week', category: 'childcare' }, { ...base, id: 'cj2', title: 'Dog walks at lunchtime', category: 'pet_care' }] });
    db.companies.push({ id: 'c4', name: 'Giulia, Città Studi', status: 'approved', website: null, description: null, created_at: new Date().toISOString(), advertiser_type: 'private' });
    const p = await ctx.newPage(); await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForTimeout(900);
    const child = await p.locator('#admin-jobs .admin-item', { hasText: 'Babysitter for two evenings a week' }).locator('.admin-checklist label').allInnerTexts();
    const pet = await p.locator('#admin-jobs .admin-item', { hasText: 'Dog walks at lunchtime' }).locator('.admin-checklist label').allInnerTexts();
    ok(child.length === 6 && child[5].trim() === "No child's name, exact age, school, photo or health details.", 'admin: a childcare job has the extra line: ' + child.join(' | '));
    ok(pet.length === 5 && !pet.join(' ').includes("No child's name"), 'admin: other jobs keep the five lines: ' + pet.join(' | '));
    const job = p.locator('#admin-jobs .admin-item', { hasText: 'Babysitter for two evenings a week' });
    const boxes = job.locator('.admin-checklist input[type=checkbox]');
    for (let i = 0; i < 5; i++) await boxes.nth(i).check();
    ok(await job.locator('button', { hasText: /^Publish$/ }).isDisabled(), 'admin: Publish waits for the childcare line too');
    await boxes.nth(5).check();
    ok(!(await job.locator('button', { hasText: /^Publish$/ }).isDisabled()), 'admin: Publish once all six are ticked');
    await ctx.close(); }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
