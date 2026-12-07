// Job cards (JobCard.jsx) and company monograms (Monogram.jsx): the company's
// monogram (first letter, a tint picked from the name, hidden from screen
// readers, larger on job and company pages), the company on its own line
// under the title, the pay as the most prominent text, one tag style with
// only "New" and "No Italian needed" highlighted. And the footer: the logo,
// the LinkedIn and Instagram links, and no empty band under the links.
const { chromium, OUT } = require('./lib/browser.js');
const { mock, login, ID, NEBBIA, FINTRA } = require('./lib/mock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const GOLD = 'rgb(255, 215, 0)', WHITE = 'rgb(255, 255, 255)', TINT = 'rgb(250, 244, 254)', LILAC = 'rgb(204, 186, 222)';
const LINKEDIN = 'https://www.linkedin.com/company/gigome/', INSTAGRAM = 'https://www.instagram.com/gigome_milan/';

// Everything a check needs from the cards on the page.
const readCards = (p) => p.$$eval('.job-list > .job-card', (cards) => {
  const box = (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width }; };
  const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map((x) => x / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  return cards.map((li) => {
    const mono = li.querySelector('.role-mono'), title = li.querySelector('.role-title'), co = li.querySelector('.role-co'), pay = li.querySelector('.pay');
    const ms = getComputedStyle(mono);
    // Every visible bit of text in the card but the pay: its size.
    const texts = [...li.querySelectorAll('.role-row *')].filter((e) => e !== pay && !e.closest('.sr-only') && !e.classList.contains('sr-only') && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .map((e) => parseFloat(getComputedStyle(e).fontSize));
    const tags = [...li.querySelectorAll('.role-tags .tag')].map((e) => { const s = getComputedStyle(e); return { cls: e.className, bg: s.backgroundColor, border: s.borderTopColor, color: s.color, size: s.fontSize, weight: s.fontWeight, height: e.getBoundingClientRect().height }; });
    return {
      title: title.textContent, company: co ? co.textContent : '',
      mono: { text: mono.textContent, hidden: mono.getAttribute('aria-hidden'), cls: [...mono.classList].find((c) => /^monogram-(?!lg)/.test(c)), width: mono.getBoundingClientRect().width, contrast: ratio(ms.color, ms.backgroundColor), round: ms.borderRadius },
      titleBox: box(title), coBox: co && box(co), payBox: box(li.querySelector('.role-pay')), tagsBox: box(li.querySelector('.role-tags')),
      pay: { text: pay.textContent, none: pay.classList.contains('pay-none'), size: parseFloat(getComputedStyle(pay).fontSize), weight: getComputedStyle(pay).fontWeight },
      biggestOther: Math.max(...texts), tags
    };
  });
});

(async () => {
  const b = await chromium.launch();

  for (const [w, h] of [[1280, 900], [800, 600], [375, 667], [320, 568]]) {
    const phone = w < 600;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone }); const log = await mock(ctx, { examples: true }); await stubMap(ctx, log);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-list .role-row'); await p.waitForTimeout(400);
    const cards = await readCards(p);
    ok(cards.length === 8, w + ': 8 cards');
    // Monogram
    ok(cards.every((c) => c.mono.text === c.company.trim()[0].toUpperCase() && c.mono.hidden === 'true'), w + ': every card has its company\'s first letter, hidden from screen readers: ' + cards.map((c) => c.mono.text).join(''));
    const tintOf = {}; let same = true;
    for (const c of cards) { if (tintOf[c.company] && tintOf[c.company] !== c.mono.cls) same = false; tintOf[c.company] = c.mono.cls; }
    ok(same && Object.values(tintOf).every(Boolean), w + ': the same company always has the same tint: ' + JSON.stringify(tintOf));
    ok(new Set(Object.values(tintOf)).size > 1, w + ': not every company the same tint: ' + JSON.stringify(tintOf));
    ok(cards.every((c) => c.mono.contrast >= 4.5 && c.mono.round === '50%'), w + ': a circle, its letter at AA contrast or more: ' + cards.map((c) => c.mono.contrast.toFixed(2)).join(' '));
    // Company on its own line under the title
    ok(cards.every((c) => c.coBox && c.coBox.top >= c.titleBox.bottom - 1 && Math.abs(c.coBox.left - c.titleBox.left) < 1), w + ': the company on its own line, under the title');
    // Pay: the most prominent text (when there is one)
    const paid = cards.filter((c) => !c.pay.none);
    ok(paid.length === 7 && paid.every((c) => c.pay.size > c.biggestOther && Number(c.pay.weight) >= 700), w + ': the pay is the biggest, boldest text on every card with pay: ' + paid.map((c) => c.pay.size + '>' + c.biggestOther).join(' '));
    const none = cards.find((c) => c.pay.none);
    ok(none && none.title === 'Finance assistant' && none.pay.text === 'Pay not listed' && none.pay.size < none.biggestOther + 1, w + ': "Pay not listed" is not shouted');
    if (phone) ok(cards.every((c) => c.payBox.top >= c.coBox.bottom - 1 && c.payBox.bottom <= c.tagsBox.top + 1), w + ': phones: the pay right under the company, before the tags');
    else ok(cards.every((c) => Math.abs(c.payBox.top - c.titleBox.top) < 6 && c.payBox.left > c.titleBox.right), w + ': desktop: the pay at the right of the title');
    // One tag style; only "New" and "No Italian needed" stand out
    const all = cards.flatMap((c) => c.tags);
    const plain = all.filter((t) => !/tag-(new|italian-none|example)/.test(t.cls));
    const look = (t) => [t.bg, t.border, t.color, t.size, t.weight, t.height].join();
    ok(plain.length > 10 && new Set(plain.map(look)).size === 1 && plain[0].bg === TINT, w + ': every other tag looks the same, on the tint: ' + [...new Set(plain.map(look))].join(' | '));
    const isNew = all.filter((t) => /tag-new/.test(t.cls)), noIt = all.filter((t) => /tag-italian-none/.test(t.cls));
    ok(isNew.length > 0 && isNew.every((t) => t.bg === GOLD && t.size === plain[0].size && t.height === plain[0].height), w + ': "New" in gold, same size');
    ok(noIt.length > 0 && noIt.every((t) => t.bg === LILAC && t.size === plain[0].size && t.height === plain[0].height), w + ': "No Italian needed" in lilac, same size');
    ok(cards.filter((c) => c.tags.some((t) => /tag-metro/.test(t.cls))).map((c) => c.title).join() === 'Weekend barista,English tutor,Evening waiter or waitress', w + ': the metro station is a tag on the 3 cards near one');
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), w + ': no sideways scroll');
    ok(errs.length === 0, w + ': no page errors: ' + errs.join('; '));
    if (w === 1280 || w === 320) await p.screenshot({ path: OUT + `/cards-${w}.png` });

    // Job page and company page: the same monogram, larger
    const cardMono = cards.find((c) => c.company === NEBBIA.name).mono;
    await p.goto(E + '/jobs/' + ID(1)); await p.waitForSelector('.detail-mono'); await p.waitForTimeout(300);
    const jm = await p.$eval('.detail-mono', (e) => ({ text: e.textContent, hidden: e.getAttribute('aria-hidden'), cls: e.className, width: e.getBoundingClientRect().width }));
    ok(jm.text === 'N' && jm.hidden === 'true' && jm.cls.includes(cardMono.cls) && jm.width > cardMono.width, w + ': job page: the same monogram, larger: ' + JSON.stringify(jm));
    const jt = await p.$$eval('.detail-head .tags .tag', (els) => els.map((e) => { const s = getComputedStyle(e); return { cls: e.className, bg: s.backgroundColor, border: s.borderTopColor }; }));
    ok(jt.filter((t) => !/tag-(new|italian-none|example)/.test(t.cls)).every((t) => t.bg === WHITE) && jt.some((t) => /tag-new/.test(t.cls) && t.bg === GOLD), w + ': job page: the same tag style');
    const head = await p.$$eval('.detail-title-row h1, .detail-co', (els) => els.map((e) => e.getBoundingClientRect().top));
    ok(head[1] > head[0], w + ': job page: the company under the title');
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), w + ': job page: no sideways scroll');
    await p.goto(E + '/companies/' + NEBBIA.id); await p.waitForSelector('.company-ident .monogram'); await p.waitForTimeout(300);
    const cm = await p.$eval('.company-ident .monogram', (e) => ({ text: e.textContent, hidden: e.getAttribute('aria-hidden'), cls: e.className, width: e.getBoundingClientRect().width }));
    ok(cm.text === 'N' && cm.hidden === 'true' && cm.cls.includes(cardMono.cls) && cm.width > cardMono.width, w + ': company page: the same monogram, larger: ' + JSON.stringify(cm));
    ok(await p.getByRole('heading', { level: 1, name: NEBBIA.name, exact: true }).count() === 1, w + ': company page: the heading is just the name (the letter is hidden)');
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), w + ': company page: no sideways scroll');
    await ctx.close();
  }

  // Another company gets its own letter, everywhere.
  { const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await mock(ctx, {}); const p = await ctx.newPage();
    await p.goto(E + '/companies/' + FINTRA.id); await p.waitForSelector('.company-ident .monogram'); await p.waitForTimeout(300);
    ok((await p.textContent('.company-ident .monogram')) === 'F' && await p.locator('.job-card .role-mono').evaluateAll((els) => els.every((e) => e.textContent === 'F')), 'Fintra: "F" on its page and its cards');
    await ctx.close(); }

  // ---- Footer: the logo; LinkedIn and Instagram, our own icons, nothing
  // loaded from them; no empty band under the links
  for (const [lang, li, ig] of [['en', 'GigoMe on LinkedIn', 'GigoMe on Instagram'], ['it', 'GigoMe su LinkedIn', 'GigoMe su Instagram']]) {
    for (const w of [1280, 768, 375, 320]) for (const who of ['out', 'student']) {
      const ctx = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: w < 600, hasTouch: w < 600 });
      await ctx.addInitScript((l) => { try { localStorage.setItem('gigome-lang', l); } catch (e) { /* private mode */ } }, lang);
      await mock(ctx, {}); const p = await ctx.newPage();
      const outside = []; p.on('request', (r) => { if (/linkedin|instagram/.test(r.url())) outside.push(r.url()); });
      if (who === 'student') { await p.goto(E + '/login'); await login(p); }
      await p.goto(E + '/'); await p.waitForSelector('.footer-social a'); await p.waitForTimeout(300);
      const links = await p.$$eval('.footer-social a', (els) => els.map((a) => { const r = a.getBoundingClientRect(); const i = a.querySelector('svg').getBoundingClientRect(); return { href: a.getAttribute('href'), target: a.target, rel: a.rel, label: a.getAttribute('aria-label'), text: a.textContent.trim(), svg: a.querySelectorAll('svg[aria-hidden="true"]').length, img: a.querySelectorAll('img').length, w: r.width, h: r.height, iw: i.width, ih: i.height }; }));
      const name = `${lang} ${w}px ${who}`;
      // The logo: the white wordmark, a link home, named "GigoMe".
      const logo = p.locator('.site-footer .footer-logo img');
      await p.locator('.site-footer').scrollIntoViewIfNeeded();
      ok(await logo.count() === 1 && await logo.isVisible() && (await logo.getAttribute('alt')) === 'GigoMe' && await logo.evaluate((i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().height === 30), name + ': the footer shows the logo (alt "GigoMe", 30px high)');
      ok(await p.locator('.site-footer a.footer-logo[href="/"]').count() === 1 &&await p.getByRole('contentinfo').getByRole('link', { name: 'GigoMe', exact: true }).count() === 1, name + ': the logo links home');
      ok(links.every((l) => l.iw === 24 && l.ih === 24), name + ': 24px icons: ' + links.map((l) => l.iw + 'x' + l.ih).join(' '));
      ok(links.length === 2 && links[0].href === LINKEDIN && links[1].href === INSTAGRAM, name + ': the two pages: ' + links.map((l) => l.href).join(' '));
      ok(links.every((l) => l.target === '_blank' && l.rel === 'noopener noreferrer'), name + ': a new tab, noopener noreferrer');
      ok(links[0].label === li && links[1].label === ig && links.every((l) => l.text === ''), name + ': named for screen readers: ' + links.map((l) => l.label).join(' / '));
      ok(await p.getByRole('link', { name: li, exact: true }).count() === 1 && await p.getByRole('link', { name: ig, exact: true }).count() === 1, name + ': found by their names');
      ok(links.every((l) => l.svg === 1 && l.img === 0), name + ': inline icons, no images');
      ok(links.every((l) => l.w >= 44 && l.h >= 44), name + ': 44px tap areas');
      ok(outside.length === 0, name + ': nothing requested from LinkedIn or Instagram: ' + outside.join(' '));
      ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), name + ': no sideways scroll');
      // At most 32px of plum under the last link or icon (it was 76 to 88px).
      const under = await p.$eval('.site-footer', (f) => f.getBoundingClientRect().bottom - Math.max(...[...f.querySelectorAll('a, button')].map((e) => e.getBoundingClientRect().bottom)));
      ok(under <= 32, `${name}: no empty band under the footer's links (${Math.round(under)}px)`);
      // At the bottom of the page the Feedback button shows and covers nothing in the footer.
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(300);
      const fab = await p.$eval('.feedback-fab', (f) => { const r = f.getBoundingClientRect();
        const hit = [...document.querySelectorAll('.site-footer a, .site-footer button')].filter((e) => { const q = e.getBoundingClientRect(); return q.left < r.right + 8 && q.right > r.left - 8 && q.top < r.bottom + 8 && q.bottom > r.top - 8; });
        return { away: f.hasAttribute('data-away'), hit: hit.map((e) => e.textContent.trim() || e.getAttribute('aria-label')) }; });
      ok(!fab.away && fab.hit.length === 0, name + ': at the bottom, the Feedback button shows and covers nothing in the footer: ' + fab.hit.join(', '));
      if (lang === 'en' && who === 'out') { await p.locator('.site-footer').scrollIntoViewIfNeeded(); await p.locator('.site-footer').screenshot({ path: OUT + `/footer-${w}.png` }); }
      await ctx.close();
    }
  }

  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
