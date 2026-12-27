// How /admin shows what people write: characters nobody sees are written out,
// and each text keeps to its own place on the line, whatever its direction.
const { chromium } = require('./lib/browser.js');
const { amock, login } = require('./lib/amock.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const hid = (code) => `[hidden character ${code}]`;
// Every character that takes no space or changes direction, but the two
// (U+2068, U+2069) the page itself puts around right-to-left texts.
const HIDDEN = '[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}]';
const RLO = '\u202E', RLM = '\u200F', ZW = '\u200B', ZWNJ = '\u200C', LRI = '\u2066', PDI = '\u2069', BOM = '\uFEFF', SHY = '\u00AD', BELL = '\u0007', LS = '\u2028';

(async () => {
  const b = await chromium.launch();
  const open = async (change = () => {}, opts = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const { log, db } = await amock(ctx, { admin: true, ...opts }); change(db);
    const p = await ctx.newPage(); await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('#admin-jobs .admin-item'); await p.waitForSelector('#admin-accounts tbody tr');
    return { ctx, log, db, p };
  };
  // The hidden characters still in the page's text (line breaks and tabs aside).
  const left = (p) => p.evaluate((re) => {
    const found = []; const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) for (const c of n.data.match(new RegExp(re, 'gu')) || []) if (!'\n\t\u2068\u2069'.includes(c)) found.push(c.codePointAt(0).toString(16) + ' in ' + n.data.slice(0, 40));
    return found;
  }, HIDDEN);
  // Where a piece of text is drawn (its first match inside an element).
  const box = (loc, text) => loc.evaluate((el, t) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) { const i = n.data.indexOf(t); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length); const q = r.getBoundingClientRect(); return { left: q.left, right: q.right }; } }
    return null;
  }, text);

  // ---- hidden characters, everywhere a text people wrote is shown
  { const { ctx, log, p } = await open((db) => {
      Object.assign(db.companies[0], { name: `${RLO}abbeN`, website: `https://nebbia.it/${RLO}gpj.exe`, description: `Coffee${ZW}bar\n\n- one${BELL}\n- two${LS}three` });
      db.companies[1].name = ZW;
      db.companyContact.c1 = ['hiring@nebbia.it', 'owner@nebbia.it'];
      Object.assign(db.jobs[0], { title: `Bar${ZW}${ZW}${ZW}ista${RLM}`, description: `${BOM}Serve cof${SHY}fee.\n- cups\tand plates\r\n- tables`, location: `Bre${LRI}ra${PDI}`, pay: `tips${ZWNJ}` });
      db.jobContact.pj1 = [`https://nebbia.it/${RLO}sboj`, 'jobs@nebbia.it'];
      db.jobs[1].review_note = `Add${ZW} pay.`;
      Object.assign(db.reports[0], { details: `They asked${RLO} me.` });
      db.profiles.u9.full_name = `Marco${RLO}`; db.profiles.u1.full_name = `Ana${ZW}`;
      db.log.push({ id: 7, created_at: new Date().toISOString(), admin_id: 'u1', action: 'job_closed', note: `Not${RLM} open`, company_id: null, job_id: 'pj1' });
      Object.assign(db.studentAccounts[0], { full_name: `Stu${RLO}dent` }); Object.assign(db.studentAccounts[2], { other_university: `Brera${ZW}` }); db.employerAccounts[0].company_name = `Nebbia${RLO}`;
    }, { otherUniversities: [{ name: `NABA${RLO}`, students: 3 }], feedbackRows: [{ id: 1, page: `/jobs${RLO}`, message: `Hello${ZW}\nthere`, created_at: new Date().toISOString() }],
      noAreaLive: [{ id: 'n1', title: `Old${RLO} job`, created_at: new Date().toISOString(), remote: false, area_id: null, schedule: ['weekends'], frequency: 'recurring', pay_unit: 'hour', companies: { name: `Co${RLO}`, status: 'approved' } }] });
    const rest = await left(p);
    ok(rest.length === 0, 'no hidden character left in the text of the page: ' + rest.join(' | '));
    const c = await p.locator('#admin-companies .admin-item').first().innerText();
    ok(c.includes(hid('U+202E') + 'abbeN') && c.includes(`nebbia.it/${hid('U+202E')}gpj.exe`) && c.includes(`Coffee${hid('U+200B')}bar`) && c.includes(hid('U+0007')) && c.includes(`two${hid('U+2028')}three`), 'company: name, website and description');
    ok(await p.locator('#admin-companies .admin-item a').first().getAttribute('href') === `https://nebbia.it/${RLO}gpj.exe`, 'company: the link itself is the one that was saved');
    ok((await p.locator('#admin-companies .admin-item').nth(1).locator('.admin-item-title').innerText()).trim() === hid('U+200B'), 'a name made of one hidden character is written out');
    const j = p.locator('#admin-jobs .admin-item').first(), jt = await j.innerText();
    ok(jt.includes(`Bar${hid('U+200B ×3')}ista${hid('U+200F')}`), 'job: title, a repeated character once with how many');
    ok(jt.includes(`Bre${hid('U+2066')}ra${hid('U+2069')}`) && jt.includes(`tips${hid('U+200C')}`) && jt.includes(`https://nebbia.it/${hid('U+202E')}sboj · jobs@nebbia.it`), 'job: place, pay note and how to apply');
    ok(jt.includes(`${hid('U+FEFF')}Serve cof${hid('U+00AD')}fee.`) && await j.locator('.desc li').count() === 2 && !/U\+000[9AD]/.test(jt), 'job: the description keeps its lines, lists and tabs');
    const all = await p.locator('main').innerText();
    ok(['They asked[hidden character U+202E] me.', 'Marco[hidden character U+202E] (student)', '"Not[hidden character U+200F] open"', 'Ana[hidden character U+200B]', 'NABA[hidden character U+202E]', '/jobs[hidden character U+202E]', 'Hello[hidden character U+200B]\nthere', 'Old[hidden character U+202E] job',
      'Stu[hidden character U+202E]dent', 'Other: Brera[hidden character U+200B]', 'Nebbia[hidden character U+202E]', 'Earlier note: "Add[hidden character U+200B] pay."'].every((x) => all.includes(x) || !console.log('missing', x)), 'reports, decisions, feedback, jobs without an area, universities and accounts');
    ok((await p.locator('select[name=logo_company] option').allInnerTexts()).some((x) => x.includes(hid('U+202E') + 'abbeN')), 'the list of companies to set a logo for');
    let asked = ''; p.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await p.locator('#admin-companies .admin-item').first().locator('button:has-text("Reject")').click();
    ok(asked === `Reject ${hid('U+202E')}abbeN? Its jobs can't be submitted.`, 'the question before rejecting: ' + JSON.stringify(asked));
    // Decisions go out with the ids only, and an unchanged item is unchanged.
    for (const x of await j.locator('.admin-checklist input').all()) await x.check();
    await j.locator('button:has-text("Publish")').click(); await p.waitForTimeout(500);
    ok(JSON.stringify(log.rpcs.filter((x) => x[0] === 'admin_review_job').map((x) => x[1])) === JSON.stringify([{ p_job_id: 'pj1', p_status: 'published', p_note: null }]), 'a job with hidden characters is published like any other');
    await ctx.close(); }

  // ---- one line stays one line in names and titles
  { const { ctx, p } = await open((db) => { db.companies[0].name = 'Nebbia\nApproved'; });
    ok((await p.locator('#admin-companies .admin-item-title').first().innerText()).trim() === `Nebbia${hid('U+000A')}Approved`, 'a line break in a name is written out');
    await ctx.close(); }

  // ---- right-to-left names: what comes before and after keeps its place
  const HE = 'קפה נביה', AR = 'مقهى الحليب';
  { const { ctx, p } = await open((db) => { db.companies[2].name = HE; db.jobs[0].title = AR; db.jobs[0].location = HE; db.jobContact.pj1 = ['https://nebbia.it/' + HE.replace(' ', '-'), 'jobs@nebbia.it']; db.companies[0].name = AR; db.jobs[1].review_note = HE + '\n' + AR; },
      { otherUniversities: [{ name: HE, students: 37 }] });
    const others = p.locator('.admin-others li').first(), name = await box(others, HE), count = await box(others, '37');
    ok(name && count && count.left >= name.right - 1, 'a Hebrew name, then its number: ' + JSON.stringify([name, count]));
    const meta = p.locator('#admin-jobs .admin-item').first().locator('.admin-item-meta').first();
    const parts = [await box(meta, HE), await box(meta, '(company approved)'), await box(meta, 'created')];
    ok(parts.every(Boolean) && parts[0].right <= parts[1].left + 1 && parts[1].right <= parts[2].left + 1, 'a Hebrew company name, its status and the date in order: ' + JSON.stringify(parts));
    const apply = p.locator('#admin-jobs .admin-item').first().locator('.admin-job-facts .auth-email');
    const link = await box(apply, 'https://nebbia.it/'), email = await box(apply, 'jobs@nebbia.it');
    ok(link && email && email.left > link.left, 'a link with Hebrew letters, then the email');
    ok((await p.locator('#admin-companies .admin-item-title').first().innerText()).includes(AR) && !(await p.locator('main').innerText()).includes('hidden character'), 'right-to-left letters are shown as they are');
    const note = p.locator('#admin-jobs .admin-item').nth(1).locator('> .admin-item-meta', { hasText: 'Earlier note' });
    ok(await note.locator('bdi').evaluate((el) => getComputedStyle(el).unicodeBidi === 'isolate') && (await note.innerText()).startsWith('Earlier note: "' + HE), 'an earlier note in Hebrew and Arabic keeps to its place');
    let asked = ''; p.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await p.locator('#admin-companies .admin-item').first().locator('button:has-text("Reject")').click();
    ok(asked === `Reject \u2068${AR}\u2069? Its jobs can't be submitted.`, 'the question before rejecting keeps the name apart');
    await ctx.close(); }

  // ---- ordinary texts, accents and emoji are shown exactly as written
  { const names = ['Caffè Lumetto', 'Müller & Søn', '日本食堂', 'Chef 👩🏽‍🍳 wanted ❤️ 1️⃣ 🇮🇹', "L'Ordito «Labs» – 100%"];
    for (const n of names) { const { ctx, p } = await open((db) => { db.companies[0].name = n; });
      ok(await p.locator('#admin-companies .admin-item-title').first().evaluate((el) => el.textContent) === n, 'as written: ' + n);
      await ctx.close(); } }

  // ---- Italian
  { const { ctx, p } = await open((db) => { db.companies[0].name = `Nebbia${ZW}`; });
    await p.locator('.site-header button:has-text("IT"), .site-header [lang=it]').first().click(); await p.getByText('Aziende in attesa di revisione').waitFor();
    ok((await p.locator('#admin-companies .admin-item-title').first().innerText()).trim() === 'Nebbia[carattere nascosto U+200B]', 'Italian: ' + await p.locator('#admin-companies .admin-item-title').first().innerText());
    await ctx.close(); }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
