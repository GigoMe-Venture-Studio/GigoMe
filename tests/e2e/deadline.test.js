// Deadlines: when a job stops being listed (jobs.expires_at), as a day in
// Milan. "Apply by Sun 20 Dec" next to "Posted ..." on cards, under the
// company and in "How to apply" on job pages; "Apply by tomorrow" and "Last
// day to apply" as a plain tag; nothing for a job without an expiry; the
// dashboard's "Listed until ...". English and Italian, and devices far east
// and west of Milan (the day never shifts).
const { chromium } = require('./lib/browser.js');
const { mock, JOBS, ID } = require('./lib/mock.js');
const { emock, employerLogin } = require('./lib/emock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const desk = { viewport: { width: 1280, height: 900 } };
const phone = { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true };
const italian = (ctx) => ctx.addInitScript(() => { try { localStorage.setItem('gigome-lang', 'it'); } catch (e) { /* private mode */ } });
const card = (p, title) => p.locator('.job-card', { hasText: title });
const text = (loc) => loc.innerText().then((s) => s.trim()).catch(() => '');

// Sunday 13 December 2026, 22:00 in Milan: the clock of every page below.
const NOW = '2026-12-13T21:00:00Z';
const ends = {
  'Weekend barista': '2026-12-20T22:30:00Z', // 23:30 in Milan on Sun 20 Dec (07:30 on the 21st in Tokyo)
  'Event host': '2026-12-13T22:30:00Z', // 23:30 in Milan tonight: last day
  'English tutor': '2026-12-14T20:00:00Z', // tomorrow evening
  'Social media helper': '2026-12-21T23:30:00Z', // 00:30 in Milan on Tue 22 Dec (still the 21st in UTC and Los Angeles)
  'Remote researcher': '2027-01-10T12:00:00Z'
  // 'Finance assistant': no expiry (shows nothing)
};
const jobs = JOBS.map((j) => (ends[j.title] ? { ...j, expires_at: ends[j.title] } : { ...j, expires_at: null }));
const WORDS = {
  en: { barista: 'Apply by Sun 20 Dec', host: 'Last day to apply', tutor: 'Apply by tomorrow', social: 'Apply by Tue 22 Dec' },
  it: { barista: 'Candidati entro dom 20 dic', host: 'Ultimo giorno per candidarsi', tutor: 'Candidati entro domani', social: 'Candidati entro mar 22 dic' }
};

async function page(b, { lang = 'en', tz = 'Europe/Rome', dev = desk } = {}) {
  const ctx = await b.newContext({ ...dev, timezoneId: tz });
  await ctx.clock.setFixedTime(new Date(NOW));
  if (lang === 'it') await italian(ctx);
  const log = await mock(ctx, { jobs }); await stubMap(ctx, log);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  return { ctx, p, errs };
}

(async () => {
  const b = await chromium.launch();

  // ---- Job cards: next to "Posted ...", in its style; a tag on the last two days
  for (const [lang, tz] of [['en', 'Europe/Rome'], ['it', 'Europe/Rome'], ['en', 'Asia/Tokyo'], ['en', 'America/Los_Angeles'], ['it', 'Asia/Tokyo']]) {
    const w = WORDS[lang]; const what = `${lang}, device in ${tz}`;
    const { ctx, p, errs } = await page(b, { lang, tz });
    await p.goto(E + '/jobs?sort=newest'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(300);
    ok(await text(card(p, 'Weekend barista').locator('.deadline')) === w.barista, `${what}: card "${w.barista}" (23:30 in Milan): ` + await text(card(p, 'Weekend barista').locator('.deadline')));
    ok(await text(card(p, 'Social media helper').locator('.deadline')) === w.social, `${what}: card "${w.social}" (00:30 in Milan): ` + await text(card(p, 'Social media helper').locator('.deadline')));
    ok(await text(card(p, 'Event host').locator('.deadline')) === w.host, `${what}: card "${w.host}"`);
    ok(await text(card(p, 'English tutor').locator('.deadline')) === w.tutor, `${what}: card "${w.tutor}"`);
    ok(await card(p, 'Finance assistant').locator('.deadline').count() === 0, `${what}: no expiry, nothing`);
    if (tz === 'Europe/Rome') {
      // Right after "Posted ...", in the pay column, in the same style.
      const look = await card(p, 'Weekend barista').locator('.role-pay').evaluate((el) => {
        const posted = el.querySelector('.posted:not(.deadline)'), d = el.querySelector('.deadline');
        const s = (e) => { const c = getComputedStyle(e); return [c.fontSize, c.color, c.fontWeight, c.fontFamily].join(' '); };
        return { after: posted.nextElementSibling === d, same: s(posted) === s(d), cls: d.className };
      });
      ok(look.after && look.same && look.cls === 'deadline posted tnum', `${what}: right after "Posted ...", in its style: ` + JSON.stringify(look));
      // Today and tomorrow: the plain tag, no gold, nothing that moves.
      const tags = await p.$$eval('.deadline-soon', (els) => els.map((e) => {
        const c = getComputedStyle(e), plain = getComputedStyle(document.querySelector('.role-tags .tag-when'));
        return { cls: e.className, bg: c.backgroundColor === plain.backgroundColor, ink: c.color === plain.color, anim: e.getAnimations().length, tr: c.transitionDuration };
      }));
      ok(tags.length === 2 && tags.every((x) => x.cls === 'tag deadline deadline-soon' && x.bg && x.ink && x.anim === 0), `${what}: "${w.host}" and "${w.tutor}": the plain tag's colours, no animation: ` + JSON.stringify(tags));
      const gold = await p.$eval('.tag-new', (e) => getComputedStyle(e).backgroundColor).catch(() => null);
      ok(!(await p.$$eval('.deadline', (els) => els.map((e) => getComputedStyle(e).backgroundColor))).includes(gold), `${what}: never gold`);
      // No countdown: the same words a while later.
      const before = await p.$$eval('.deadline', (els) => els.map((e) => e.textContent).join('|'));
      await p.waitForTimeout(1500);
      ok(before === await p.$$eval('.deadline', (els) => els.map((e) => e.textContent).join('|')), `${what}: the text doesn't change`);
    }
    // Job pages: under the company and in "How to apply".
    for (const [title, words] of [['Weekend barista', w.barista], ['Event host', w.host], ['Social media helper', w.social]]) {
      const job = jobs.find((j) => j.title === title);
      await p.goto(E + '/jobs/' + job.id); await p.waitForSelector('.detail .apply');
      const head = await text(p.locator('.detail-head .detail-deadline')), box = await text(p.locator('.detail-apply .apply .apply-deadline'));
      ok(head === words && box === words, `${what}: job page "${title}": "${words}" near the title and in How to apply: ${head} / ${box}`);
    }
    await p.goto(E + '/jobs/' + jobs.find((j) => j.title === 'Event host').id); await p.waitForSelector('.detail .apply');
    ok(await p.locator('.detail-deadline .tag.deadline-soon').count() === 1 && await p.locator('.apply-deadline .tag.deadline-soon').count() === 1, `${what}: job page: the last day as a tag, twice`);
    await p.goto(E + '/jobs/' + ID(2)); await p.waitForSelector('.detail .apply');
    ok(await p.locator('.detail-deadline, .apply-deadline, .deadline').count() === 0, `${what}: job page without an expiry: nothing`);
    ok(errs.length === 0, `${what}: no page errors: ` + errs.join('; '));
    await ctx.close();
  }

  // ---- Phone: on the job page the line sits under the company, above the tags;
  // in the box, above Apply. The first card on /jobs still shows it.
  for (const lang of ['en', 'it']) {
    const { ctx, p } = await page(b, { lang, dev: phone });
    await p.goto(E + '/jobs/' + ID(1)); await p.waitForSelector('.detail .apply');
    const y = await p.evaluate(() => ['.detail-co', '.detail-deadline', '.detail .tags', '.apply-deadline', '.apply-body'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    ok(y[0] < y[1] && y[1] < y[2] && y[3] < y[4], `${lang} phone: company, deadline, tags; in the box the deadline above the rest: ` + y.join(','));
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} phone: no sideways scroll`);
    if (lang === 'en') await p.screenshot({ path: require('./lib/browser.js').OUT + '/deadline-job-phone.png' });
    await ctx.close();
  }

  // ---- Dashboard: each live job says when it stops being listed (a day in Milan)
  for (const lang of ['en', 'it']) {
    const ctx = await b.newContext({ ...desk, timezoneId: 'Asia/Tokyo' });
    const day = 864e5;
    // 23:30 in Milan, ten days from now (the clock changes in between don't matter: a day in Milan).
    const parts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    const target = parts(Date.now() + 10 * day);
    const at2330 = [1, 2].map((off) => Date.UTC(+target.year, +target.month - 1, +target.day, 23 - off, 30)).find((t) => parts(t).hour === '23' && parts(t).day === target.day);
    const long = new Date(Date.UTC(+target.year, +target.month - 1, +target.day, 12)).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const listed = (lang === 'it' ? 'Visibile fino al ' : 'Listed until ') + long;
    await emock(ctx, { company: { name: 'Nebbia', status: 'approved', website: 'https://nebbia.it' },
      jobs: [{ title: 'Barista', job_type: 'part_time', hours_per_week: 10, status: 'published', expires_at: new Date(at2330).toISOString() },
             { title: 'Draft one', job_type: 'gig', hours_per_week: 5, status: 'draft' },
             { title: 'Old one', job_type: 'gig', hours_per_week: 5, status: 'published', expires_at: new Date(Date.now() - 30 * day).toISOString() }] });
    const p = await ctx.newPage(); await employerLogin(p, E);
    if (lang === 'it') await p.evaluate(() => localStorage.setItem('gigome-lang', 'it'));
    await p.goto(E + '/dashboard'); await p.waitForSelector('.dash-job');
    const row = (t) => p.locator('.dash-job', { hasText: t });
    const got = await text(row('Barista').locator('.dash-listed'));
    // Italian elides "al 8 / al 11" by itself ("all'8"): compare the date part.
    ok(lang === 'en' ? got === listed : got.startsWith('Visibile fino ') && got.endsWith(long.replace(/^\d+ /, '')), `${lang} dashboard: live job "${got}" (expected the day in Milan: ${listed})`);
    ok(await row('Draft one').locator('.dash-listed').count() === 0 && await row('Old one').locator('.dash-listed').count() === 0, `${lang} dashboard: only live jobs say it`);
    ok(!(await text(row('Barista').locator('.dash-job-meta'))).includes(lang === 'en' ? 'until' : 'fino al'), `${lang} dashboard: said once, not again in the line above`);
    if (lang === 'en') await row('Barista').screenshot({ path: require('./lib/browser.js').OUT + '/deadline-dashboard.png' });
    await ctx.close();
  }

  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
