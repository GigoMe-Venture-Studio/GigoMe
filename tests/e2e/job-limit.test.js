// The job form when the company already has 100 jobs that were never
// published (errcode 54000): the message in both languages, nothing typed lost.
const { chromium } = require('./lib/browser.js');
const { emock, employerLogin } = require('./lib/emock.js');
const E = 'http://127.0.0.1:4402';
const SAYS = { en: 'You have 100 jobs that were never published. Delete some drafts first.', it: 'Hai 100 offerte mai pubblicate. Elimina prima qualche bozza.' };
const SAVE = { en: 'Save as draft', it: 'Salva come bozza' };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

(async () => {
  const b = await chromium.launch();
  await Promise.all(['en', 'it'].flatMap((lang) => [1280, 375].map(async (width) => {
    const ctx = await b.newContext({ viewport: { width, height: 900 } });
    const { db } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } });
    await ctx.route('https://testproj.supabase.co/rest/v1/jobs*', (r) => (r.request().method() === 'POST'
      ? r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '54000', message: SAYS.en }) }) : r.fallback()));
    const p = await ctx.newPage(); await employerLogin(p, E); await p.goto(`${E}/dashboard/jobs/new?hl=${lang}`);
    await p.fill('input[name=title]', 'Barista'); await p.selectOption('select[name=job_type]', 'gig');
    await p.fill('input[name=hours_per_week]', '4'); await p.click(`button:has-text("${SAVE[lang]}")`);
    const alert = p.locator('[role=alert]', { hasText: '100' }); await alert.waitFor({ timeout: 5000 }).catch(() => {});
    const said = await alert.count() ? (await alert.innerText()).trim() : (await p.locator('[role=alert]').allInnerTexts()).join(' | ');
    ok(said === SAYS[lang], `${lang} ${width}: the message: ${said}`);
    ok(new URL(p.url()).pathname === '/dashboard/jobs/new' && await p.inputValue('input[name=title]') === 'Barista' && db.jobs.length === 0, `${lang} ${width}: still on the form, with what was typed`);
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), `${lang} ${width}: no sideways scroll`);
    await ctx.close();
  })));
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
