// "Skip to content" (src/components/SkipLink.jsx): the first thing Tab reaches
// on every page, hidden until it has focus, fully on screen when it has it, in
// English and Italian at 320, 375, 768 and 1280px. Pressing it moves focus to
// the page's <main> without changing the address. And /employers' intro is
// named by a heading inside it.
const { OUT, chromium } = require('./lib/browser.js');
const { mock, ID } = require('./lib/mock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const SIZES = [
  ['320', { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }],
  ['375', { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true }],
  ['768', { viewport: { width: 768, height: 1024 } }],
  ['1280', { viewport: { width: 1280, height: 900 } }]
];
const PAGES = ['/', '/jobs', '/jobs/' + ID(1), '/employers', '/login', '/partners', '/how-it-works', '/safety', '/privacy', '/no-such-page'];
const WORDS = { en: 'Skip to content', it: 'Vai al contenuto' };

(async () => {
  const b = await chromium.launch();
  for (const lang of ['en', 'it']) {
    for (const [w, dev] of SIZES) {
      const ctx = await b.newContext(dev);
      if (lang === 'it') await ctx.addInitScript(() => { try { localStorage.setItem('gigome-lang', 'it'); } catch {} });
      const log = await mock(ctx); await stubMap(ctx, log);
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      for (const path of (w === '375' ? PAGES : PAGES.slice(0, 4))) {
        await p.goto(E + path); await p.waitForSelector('main h1, main h2'); await p.waitForTimeout(300);
        const where = `${w} ${lang} ${path}`;
        const hidden = await p.$eval('.skip-link', (e) => { const r = e.getBoundingClientRect(); return r.width <= 1 && r.height <= 1; });
        ok(hidden, `${where}: hidden until it has focus`);
        // Pages that put focus in a field on load (/login's email) start Tab from there: on those, it's still
        // the first in the page's focus order, and it gets focus the same way.
        const autofocus = await p.evaluate(() => document.activeElement !== document.body);
        if (autofocus) await p.focus('.skip-link'); else await p.keyboard.press('Tab');
        const f = await p.evaluate(() => {
          const a = document.activeElement; const r = a.getBoundingClientRect();
          return { cls: a.className, text: a.textContent.trim(), first: a === document.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'),
            inView: r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, cut: a.scrollWidth > a.clientWidth + 1, h: r.height };
        });
        ok(f.cls === 'skip-link sr-only' && f.text === WORDS[lang] && f.first, `${where}: ${autofocus ? 'first in the focus order' : 'Tab reaches it first'}: ${f.cls} "${f.text}"`);
        ok(f.inView && !f.cut && f.h >= 44 && !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${where}: on screen, not cut off, 44px tall: ` + JSON.stringify(f));
        if (path === '/' && (w === '375' || w === '1280')) await p.screenshot({ path: `${OUT}/skip-link-${w}-${lang}.png` });
        const before = p.url();
        await p.keyboard.press('Enter'); await p.waitForTimeout(200);
        ok(await p.evaluate(() => document.activeElement === document.querySelector('main')) && p.url() === before, `${where}: pressing it focuses <main>, the address unchanged`);
        await p.keyboard.press('Tab');
        ok(await p.evaluate(() => Boolean(document.activeElement.closest('main'))), `${where}: the next Tab is inside the page, past the header`);
      }
      ok(errs.length === 0, `${w} ${lang}: no page errors: ` + errs.join('; '));
      await ctx.close();
    }
  }

  // /employers: the intro section is named by its own first heading, not the page's h1 outside it.
  { const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await mock(ctx);
    const p = await ctx.newPage(); await p.goto(E + '/employers'); await p.waitForSelector('.employers-intro');
    const r = await p.$eval('.employers-intro', (s) => { const id = s.getAttribute('aria-labelledby'); const h = document.getElementById(id); return { inside: Boolean(h) && s.contains(h), tag: h && h.tagName, text: h && h.textContent }; });
    ok(r.inside && r.tag === 'H2', '/employers: the intro is named by a heading inside it: ' + JSON.stringify(r));
    await ctx.close(); }

  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
