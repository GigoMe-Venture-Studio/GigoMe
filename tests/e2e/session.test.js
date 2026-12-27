// The session a browser has saved is the one the site uses: it survives a
// reload, a new version of the site and links with anything after the #.
const { chromium } = require('./lib/browser.js');
const { mock, login, ID } = require('./lib/mock.js');
const E = 'http://127.0.0.1:4402';
const KEY = 'sb-testproj-auth-token';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
const token = (sub) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub, exp: inAnHour() }) + '.s';
const saved = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const header = (page) => page.locator('.site-header').innerText().then((t) => t.replace(/\s+/g, ' '));

(async () => {
  const b = await chromium.launch();
  const desk = { viewport: { width: 1280, height: 900 } };

  // ---- a session saved earlier, in the form the site has always saved it
  { const ctx = await b.newContext(desk); const log = await mock(ctx, { fullName: 'Ana Rossi' }); const auth = [];
    ctx.on('request', (r) => { if (r.url().includes('/auth/v1/')) auth.push(r.method() + ' ' + new URL(r.url()).pathname); });
    const session = JSON.stringify({ access_token: token('u1'), token_type: 'bearer', expires_in: 3600, expires_at: inAnHour(), refresh_token: 'r',
      user: { id: 'u1', aud: 'authenticated', email: 'ana@studbocconi.it', app_metadata: {}, user_metadata: { language: 'en' } } });
    const p = await ctx.newPage(); await p.goto(E + '/how-it-works'); await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, session]);
    await p.goto(E + '/account'); await p.waitForTimeout(800);
    ok(new URL(p.url()).pathname === '/account' && (await header(p)).includes('Log out'), 'a saved session: logged in at once');
    ok(await saved(p) === session, 'a saved session: left as it was saved');
    ok(!auth.some((x) => /token|logout|otp|verify/.test(x)) && !log.logout, 'a saved session: no login, refresh or logout request: ' + auth.join(', '));
    await ctx.close(); }

  // ---- a link with something after the #
  const hash = (sub) => '#' + new URLSearchParams({ access_token: token(sub), refresh_token: 'other', expires_in: '3600', expires_at: String(inAnHour()), token_type: 'bearer', type: 'magiclink' });
  { const ctx = await b.newContext(desk); await mock(ctx, {}); const auth = [];
    ctx.on('request', (r) => { if (r.url().includes('/auth/v1/')) auth.push(new URL(r.url()).pathname); });
    const p = await ctx.newPage();
    for (const path of ['/', '/jobs', '/jobs/' + ID(1), '/login']) {
      await p.goto(E + path + hash('u2')); await p.waitForTimeout(500);
      ok((await header(p)).includes('Student login') && await saved(p) === null, `logged out, ${path} with # parameters: still logged out`);
    }
    ok(auth.length === 0, 'logged out: no request to the login service: ' + auth.join(', '));
    await ctx.close(); }

  { const ctx = await b.newContext(desk); await mock(ctx, { fullName: 'Ana Rossi' }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.waitForTimeout(500);
    const before = await saved(p);
    await p.goto(E + '/jobs' + hash('u2')); await p.waitForTimeout(500);
    ok(before && await saved(p) === before && (await header(p)).includes('Log out'), 'logged in: the same session after a link with # parameters');
    await p.reload(); await p.waitForTimeout(500);
    ok(await saved(p) === before && (await header(p)).includes('Log out'), 'logged in: the same session after a reload');
    // The page's own anchors still work.
    await p.goto(E + '/safety#for-parents'); await p.waitForTimeout(600);
    ok(await p.locator('#for-parents').evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }), 'an anchor in the address still scrolls to its section');
    await ctx.close(); }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
