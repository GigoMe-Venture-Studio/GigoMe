// "Apply" past the daily limit on opening jobs (reveal_job_contact answers
// with errcode 54000): its own message in both languages, nothing opened.
const { chromium } = require('./lib/browser.js');
const { mock, login } = require('./lib/mock.js');

const E = 'http://127.0.0.1:4402';
const RPC = 'https://testproj.supabase.co/rest/v1/rpc/reveal_job_contact';
const JOB = '/jobs/00000000-0000-4000-8000-000000000001';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

(async () => {
  const b = await chromium.launch();
  for (const [lang, words] of [
    ['en', "You've opened a lot of jobs today. Try again tomorrow."],
    ['it', 'Oggi hai aperto molte offerte. Riprova domani.']
  ]) {
    for (const width of [375, 1280]) {
      const at = `${lang} ${width}px`;
      const ctx = await b.newContext({ viewport: { width, height: 900 } });
      await mock(ctx);
      let calls = 0;
      await ctx.route(RPC, (r) => {
        calls++;
        return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '54000', message: 'Daily limit reached: 30 jobs.' }) });
      });
      const p = await ctx.newPage();
      await p.goto(`${E}/login?next=${JOB}`);
      await login(p);
      await p.goto(`${E}${JOB}?hl=${lang}`);
      await p.waitForSelector('.apply .btn-primary');
      await p.waitForTimeout(300);
      await p.click('.apply .btn-primary');
      await p.waitForTimeout(500);
      const text = await p.innerText('.apply').catch(() => '');
      ok(text.includes(words), `${at}: the message: ${text.slice(0, 200)}`);
      ok(calls === 1, `${at}: one request, got ${calls}`);
      ok(ctx.pages().filter((x) => x.url() !== 'about:blank').length === 1, `${at}: nothing else opened`);
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${at}: no sideways scrolling`);
      await ctx.close();
    }
  }
  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
