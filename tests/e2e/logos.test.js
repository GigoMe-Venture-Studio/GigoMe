// Company logos (migration 20261201120000): choosing one on the company setup
// and the dashboard (checked, cropped to a square, made a 128x128 WebP of at
// most 12 KB on the device, also where the browser can't make WebP, as in
// Safari), its status on the dashboard, the review on /admin, admins setting
// one, and the logos on job cards, job pages and company pages, with the
// monogram whenever there's none.
const { readFileSync } = require('fs');
const { chromium, OUT } = require('./lib/browser.js');
const { mock, login, ID, NEBBIA, FINTRA } = require('./lib/mock.js');
const { emock, employerLogin, webpLogo } = require('./lib/emock.js');
const { amock } = require('./lib/amock.js');
const { stubMap } = require('./lib/stub.js');
const E = 'http://127.0.0.1:4402';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const desk = { viewport: { width: 1280, height: 900 } };
const txt = (p, s) => p.innerText(s).catch(() => '');
// A real 2x2 WebP, as PostgREST sends binary data ("\x" and hex) and as base64.
const WEBP_HEX = '524946463600000057454250565038202a000000b001009d012a0200020001402625a00274ba0005d40000fea4d7ff3347f247e81741ff923bcf65f00000';
const WEBP_B64 = Buffer.from(WEBP_HEX, 'hex').toString('base64');
const PNG_HEX = '89504e470d0a1a0a0000000d49484452'; // not a WebP: never shown

// An image file made in the page (a canvas), as bytes: 'logo' (a purple
// circle with a graphite bar, on white), 'noise' or 'gradient'.
async function picture(p, kind, w, h, type = 'image/png') {
  const b64 = await p.evaluate(({ kind, w, h, type }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    if (kind === 'logo') {
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#a46bd6'; x.beginPath(); x.arc(w / 2, h / 2, Math.min(w, h) * 0.4, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#1d1b2e'; x.fillRect(0, 0, Math.round(w * 0.1), h);
    } else {
      const d = x.createImageData(w, h); let s = 7;
      for (let i = 0; i < d.data.length; i += 4) {
        if (kind === 'noise') { for (let k = 0; k < 3; k++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d.data[i + k] = (s >>> 16) & 255; } }
        else { const px = i / 4; d.data[i] = (px % w) * 255 / w; d.data[i + 1] = Math.floor(px / w) * 255 / h; d.data[i + 2] = ((px % w) + Math.floor(px / w)) % 256; }
        d.data[i + 3] = 255;
      }
      x.putImageData(d, 0, 0);
    }
    return c.toDataURL(type).split(',')[1];
  }, { kind, w, h, type });
  return Buffer.from(b64, 'base64');
}
// What the page shows for the sent logo: width, height and a few pixels.
const decode = (p, b64) => p.evaluate((b64) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const at = (px, py) => [...x.getImageData(px, py, 1, 1).data];
    resolve({ w: img.naturalWidth, h: img.naturalHeight, middle: at(64, 64), top: at(64, 4), left: at(2, 64) });
  };
  img.onerror = () => resolve(null);
  img.src = 'data:image/webp;base64,' + b64;
}), b64);
const chunk = (b64) => Buffer.from(b64, 'base64').toString('latin1', 12, 16); // 'VP8L' (lossless) or 'VP8 ' (lossy)
const near = (a, b, d = 12) => a.every((v, i) => Math.abs(v - b[i]) <= d);
const PURPLE = [164, 107, 214, 255], GRAPHITE = [29, 27, 46, 255];
// Safari: asked for WebP, a canvas gives PNG.
const likeSafari = (ctx) => ctx.addInitScript(() => {
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, type, q) { return toBlob.call(this, cb, type === 'image/webp' ? 'image/png' : type, q); };
});
const choose = (p, name, mimeType, buffer, sel = 'input[name=logo]') => p.setInputFiles(sel, { name, mimeType, buffer });
const preview = (p, scope = '') => p.locator(scope + ' .logo-picker-img img').getAttribute('src').catch(() => null);

(async () => {
  const b = await chromium.launch();

  // ---- The company setup: the logo is optional, sent after the company,
  // reviewed with it.
  { const ctx = await b.newContext(desk); const { log, db } = await emock(ctx, {}); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await employerLogin(p, E); await p.goto(E + '/employers/setup'); await p.waitForSelector('input[name=company_name]');
    ok((await txt(p, '.logo-field')).includes('Logo (optional)') && (await txt(p, '.logo-field')).includes('Your logo, not a photo of a person.'), 'setup: an optional logo, with "Your logo, not a photo of a person."');
    const termsLine = async (scope) => ({ text: await txt(p, scope + ' .logo-picker-terms'), href: await p.getAttribute(scope + ' .logo-picker-terms a', 'href'),
      target: await p.getAttribute(scope + ' .logo-picker-terms a', 'target'), rel: await p.getAttribute(scope + ' .logo-picker-terms a', 'rel') });
    let tl = await termsLine('.logo-field');
    ok(tl.text === 'By sending a logo you confirm that you own it or may use it, and you accept clauses 17.4 and 17.5 of the Terms.'
       && tl.href === '/terms#section-23' && tl.target === '_blank' && tl.rel === 'noopener noreferrer',
      'setup: the line under the picker, "Terms" opening clause 17 (#section-23) in a new tab: ' + JSON.stringify(tl));
    ok(await p.getAttribute('input[name=logo]', 'accept') === 'image/png,image/jpeg,image/webp', 'the file picker offers PNG, JPG and WebP only');
    // Wrong files
    await choose(p, 'logo.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>')); await p.waitForTimeout(300);
    ok((await txt(p, '.logo-field .err')) === "Choose a PNG, JPG or WebP image. Other files, SVG included, can't be used.", 'an SVG is refused: ' + await txt(p, '.logo-field .err'));
    await choose(p, 'logo.png', 'image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')); await p.waitForTimeout(300);
    ok((await txt(p, '.logo-field .err')).startsWith('Choose a PNG, JPG or WebP image.'), 'an SVG named .png is refused too (the file\'s own bytes decide)');
    await choose(p, 'anim.gif', 'image/gif', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1')); await p.waitForTimeout(300);
    ok((await txt(p, '.logo-field .err')).startsWith('Choose a PNG, JPG or WebP image.'), 'a GIF is refused');
    await choose(p, 'huge.png', 'image/png', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(10 * 1024 * 1024)])); await p.waitForTimeout(300);
    ok((await txt(p, '.logo-field .err')) === 'This file is over 10 MB. Choose a smaller image.', 'a file over 10 MB is refused: ' + await txt(p, '.logo-field .err'));
    await choose(p, 'broken.png', 'image/png', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('not really a png')])); await p.waitForTimeout(500);
    ok((await txt(p, '.logo-field .err')) === "This image can't be read. Try saving it again as PNG or JPG.", 'an unreadable file says so: ' + await txt(p, '.logo-field .err'));
    await choose(p, 'tiny.png', 'image/png', await picture(p, 'logo', 16, 16)); await p.waitForTimeout(500);
    ok((await txt(p, '.logo-field .err')) === 'This image is too small. Use one of at least 32×32 pixels.', 'a 16x16 picture is too small');
    ok(!(await preview(p)), 'no preview after an error');
    // A wide logo: cropped to the square, or shown whole
    await choose(p, 'logo.png', 'image/png', await picture(p, 'logo', 400, 200)); await p.waitForSelector('.logo-picker-img img');
    const fill = await preview(p);
    ok(fill && fill.startsWith('data:image/webp;base64,') && await p.locator('.logo-field .err').count() === 0, 'a good picture: a WebP preview, no error');
    let d = await decode(p, fill.split(',')[1]);
    ok(d && d.w === 128 && d.h === 128 && near(d.middle, PURPLE) && near(d.top, [255, 255, 255, 255]) && near(d.left, [255, 255, 255, 255]),
      'cropped to fill the square by default (128x128: the middle of the picture, the bar at its left edge cropped away): ' + JSON.stringify(d));
    await p.check('.logo-picker-modes input[value=fit]'); await p.waitForTimeout(500);
    const fit = await preview(p);
    d = await decode(p, fit.split(',')[1]);
    ok(fit !== fill && d.w === 128 && d.top[3] === 0 && near(d.middle, PURPLE) && near(d.left, GRAPHITE), '"Show the whole logo": all of it, with empty space above and below: ' + JSON.stringify(d));
    await p.check('.logo-picker-modes input[value=fill]'); await p.waitForTimeout(500);
    await p.screenshot({ path: OUT + '/logo-setup.png' });
    // Save
    await p.fill('input[name=company_name]', 'Nebbia'); await p.check('input[name=accept_terms]');
    await p.click('button:has-text("Save company")'); await p.waitForTimeout(1200);
    const created = log.req.findIndex((x) => x.path === '/rest/v1/companies' && x.method === 'POST');
    const sent = log.req.findIndex((x) => x.path === '/rest/v1/rpc/set_my_company_logo');
    ok(created >= 0 && sent > created, 'the company is created first, then its logo sent');
    const b64 = db.logoCalls[0] && db.logoCalls[0][1].p_logo;
    const bytes = webpLogo(b64);
    ok(bytes && bytes.length <= 12288 && chunk(b64) === 'VP8L' && (bytes.readUInt32LE(21) & 0x3fff) + 1 === 128 && ((bytes.readUInt32LE(21) >>> 14) & 0x3fff) + 1 === 128,
      'what is sent: a 128x128 lossless WebP of at most 12 KB (' + (bytes && bytes.length) + ' bytes)');
    ok(b64 === fill.split(',')[1], 'exactly the preview that was shown');
    ok(Object.keys(db.logoCalls[0][1]).join() === 'p_logo', 'only the pixels are sent: no file name or other details');
    ok((await txt(p, '.signup-done h1')) === 'Your company is submitted', 'the confirmation follows');
    ok(await p.locator('.signup-done .err').count() === 0, 'no "logo couldn\'t be saved" line');
    ok(errs.length === 0, 'no page errors: ' + errs.join('; '));
    await ctx.close(); }

  // A picture too detailed for 12 KB lossless: the browser's own WebP
  // (Chrome); like Safari (no WebP from a canvas): fewer colours; noise
  // there: refused with a clear message.
  { const ctx = await b.newContext(desk); const { db } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('.logo-card');
    await choose(p, 'photo.png', 'image/png', await picture(p, 'noise', 300, 300)); await p.waitForSelector('.logo-picker-img img');
    const src = await preview(p);
    ok(chunk(src.split(',')[1]) !== 'VP8L' && webpLogo(src.split(',')[1]), 'a noisy picture in Chrome: the browser\'s own (lossy) WebP, under 12 KB: ' + chunk(src.split(',')[1]) + ', ' + Buffer.from(src.split(',')[1], 'base64').length + ' bytes');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); await likeSafari(ctx); await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('.logo-card');
    ok(await p.evaluate(() => new Promise((r) => document.createElement('canvas').toBlob((bl) => r(bl.type), 'image/webp'))) === 'image/png', 'like Safari: asked for WebP, the canvas gives PNG');
    await choose(p, 'logo.png', 'image/png', await picture(p, 'logo', 300, 300)); await p.waitForSelector('.logo-picker-img img');
    let src = await preview(p);
    let d = await decode(p, src.split(',')[1]);
    ok(chunk(src.split(',')[1]) === 'VP8L' && webpLogo(src.split(',')[1]) && near(d.middle, PURPLE, 2), 'like Safari: a logo still becomes a WebP (our own lossless encoder), decoded as drawn: ' + JSON.stringify(d.middle));
    await choose(p, 'gradient.png', 'image/png', await picture(p, 'gradient', 256, 256)); await p.waitForTimeout(800);
    src = await preview(p);
    ok(src && chunk(src.split(',')[1]) === 'VP8L' && webpLogo(src.split(',')[1]), 'like Safari: a detailed picture with fewer colours, under 12 KB: ' + (src && Buffer.from(src.split(',')[1], 'base64').length) + ' bytes');
    await choose(p, 'noise.png', 'image/png', await picture(p, 'noise', 128, 128)); await p.waitForTimeout(1500);
    ok((await txt(p, '.logo-card .logo-picker .err')) === 'This picture has too much detail for a small logo. Try a simpler version of your logo.' && !(await preview(p)),
      'like Safari: pure noise is refused, clearly: ' + await txt(p, '.logo-card .logo-picker .err'));
    ok(await p.locator('.logo-buttons button:has-text("Send for review")').isDisabled(), 'nothing to send');
    await ctx.close(); }

  // ---- The dashboard: status, send, cancel, remove, the daily limit
  { const ctx = await b.newContext(desk); const { db } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' } }); const p = await ctx.newPage();
    await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('.logo-card');
    ok((await txt(p, '.logo-card')).includes('No logo yet: students see your company\'s initial.') && await p.locator('.logo-card .logo-now .monogram').count() === 1 && await p.locator('.logo-card .status-tag').count() === 0,
      'no logo: the monogram and "No logo yet", no status');
    ok(await p.locator('.logo-buttons button:has-text("Send for review")').isDisabled(), '"Send for review" waits for a picture');
    await choose(p, 'logo.png', 'image/png', await picture(p, 'logo', 300, 300)); await p.waitForSelector('.logo-picker-img img');
    await p.click('.logo-buttons button:has-text("Send for review")'); await p.waitForTimeout(800);
    ok(db.logoCalls.length === 1 && webpLogo(db.logoCalls[0][1].p_logo), 'sent with set_my_company_logo');
    ok((await txt(p, '.logo-card [role=status]')) === "Sent. We'll check it before students see it." && (await txt(p, '.logo-card .logo-tags')) === 'In review'
       && (await txt(p, '.logo-card')).includes('Your new logo: we check it before students see it.'), 'then: "In review", and says so: ' + await txt(p, '.logo-card .logo-tags'));
    ok(await p.locator('.logo-card .logo-picker-img').count() === 0, 'the picker is cleared');
    await p.click('.logo-card button:has-text("Cancel it")'); await p.waitForTimeout(700);
    ok(db.logoCalls[1][0] === 'set_my_company_logo' && db.logoCalls[1][1].p_logo === null && (await txt(p, '.logo-card [role=status]')) === 'The new logo was cancelled.' && await p.locator('.logo-card .status-tag').count() === 0,
      '"Cancel it" withdraws it (set_my_company_logo(null))');
    await ctx.close(); }
  { const ctx = await b.newContext(desk);
    const { db } = await emock(ctx, { company: { name: 'Nebbia', status: 'approved' }, logo: { logo: WEBP_B64, logo_pending: WEBP_B64, pending_since: new Date().toISOString() } });
    const p = await ctx.newPage(); await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('.logo-card .status-tag');
    ok((await p.$$eval('.logo-card .status-tag', (e) => e.map((x) => x.textContent))).join('|') === 'Live|In review', 'live and a new one: "Live" and "In review"');
    ok((await txt(p, '.logo-card')).includes('Students see this logo on your jobs and your company page.') && (await txt(p, '.logo-card')).includes('The current one stays until then.'), 'says the live one stays until the new one is approved');
    ok(await p.locator('.logo-card .logo-now .company-logo img').count() === 2, 'both shown, as rounded squares');
    await p.screenshot({ path: OUT + '/logo-dashboard.png' });
    await p.click('.logo-buttons button:has-text("Remove logo")');
    ok((await txt(p, '.logo-confirm')).includes("Remove your logo? Students will see your company's initial instead."), 'removing asks first');
    await p.click('.logo-confirm button:has-text("Remove")'); await p.waitForTimeout(700);
    ok(db.logoCalls.map((c) => c[0]).join() === 'remove_my_company_logo' && (await txt(p, '.logo-card [role=status]')) === 'Logo removed.' && await p.locator('.logo-card .logo-now .monogram').count() === 1,
      'removed at once, no review: the monogram is back');
    await ctx.close(); }
  { const ctx = await b.newContext(desk);
    await emock(ctx, { company: { name: 'Nebbia', status: 'approved' }, logo: { review_note: 'Blurry: please send a sharper one.' }, logoLimit: true });
    const p = await ctx.newPage(); await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('.logo-card .status-tag');
    ok((await txt(p, '.logo-card .status-tag')) === 'Not approved' && (await txt(p, '.logo-rejected')) === "Your last logo wasn't approved: Blurry: please send a sharper one.", 'not approved: the tag and the reviewer\'s note');
    ok((await txt(p, '.logo-card .logo-picker-terms')) === 'By sending a logo you confirm that you own it or may use it, and you accept clauses 17.4 and 17.5 of the Terms.'
       && await p.getAttribute('.logo-card .logo-picker-terms a', 'href') === '/terms#section-23' && await p.getAttribute('.logo-card .logo-picker-terms a', 'target') === '_blank',
      'dashboard: the same line under the picker');
    await choose(p, 'logo.png', 'image/png', await picture(p, 'logo', 300, 300)); await p.waitForSelector('.logo-picker-img img');
    await p.click('.logo-buttons button:has-text("Send for review")'); await p.waitForTimeout(700);
    ok((await txt(p, '.logo-card [role=alert]')) === 'Daily limit reached: you can change your company logo up to 10 times a day. Try again tomorrow.', 'the daily limit, as the database says it');
    await p.evaluate(() => localStorage.setItem('gigome-lang', 'it')); await p.reload(); await p.waitForSelector('.logo-card .status-tag');
    ok((await txt(p, '.logo-card .status-tag')) === 'Non approvato' && (await txt(p, '.logo-card')).includes('Il tuo logo, non la foto di una persona.'), 'in Italian');
    ok((await txt(p, '.logo-card .logo-picker-terms')) === 'Inviando un logo confermi che è tuo o che puoi usarlo e accetti i punti 17.4 e 17.5 dei Termini.'
       && (await txt(p, '.logo-card .logo-picker-terms a')) === 'Termini' && await p.getAttribute('.logo-card .logo-picker-terms a', 'href') === '/terms#section-23',
      'the line in Italian, "Termini" linked: ' + await txt(p, '.logo-card .logo-picker-terms'));
    await choose(p, 'logo.png', 'image/png', await picture(p, 'logo', 300, 300)); await p.waitForSelector('.logo-picker-img img');
    await p.click('.logo-buttons .btn-primary'); await p.waitForTimeout(700);
    ok((await txt(p, '.logo-card [role=alert]')) === 'Limite giornaliero raggiunto: puoi cambiare il logo della tua azienda fino a 10 volte al giorno. Riprova domani.', 'the daily limit in Italian');
    await ctx.close(); }
  { const ctx = await b.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
    await emock(ctx, { company: { name: 'Nebbia', status: 'pending' }, logo: { logo_pending: WEBP_B64, pending_since: new Date().toISOString() } });
    const p = await ctx.newPage(); await employerLogin(p, E); await p.goto(E + '/dashboard'); await p.waitForSelector('.logo-card .status-tag');
    ok((await txt(p, '.logo-card')).includes('Your logo: we review it together with your company.'), 'a pending company: reviewed together with it');
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), 'phone: no sideways scroll');
    await p.locator('.logo-card').screenshot({ path: OUT + '/logo-dashboard-phone.png' });
    await ctx.close(); }

  // ---- /admin: a pending company's logo is reviewed with it; new logos of
  // approved companies; setting a logo for any company.
  const A64 = WEBP_B64;
  { const ctx = await b.newContext(desk); const { log, db } = await amock(ctx, { admin: true, pendingLogos: [{ company_id: 'c1', logo_pending: A64 }, { company_id: 'c3', logo: A64, logo_pending: A64 }] });
    const p = await ctx.newPage(); await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('#admin-companies');
    const c1 = p.locator('#admin-companies .admin-item', { hasText: 'Nebbia Coffee Bar' });
    ok(await c1.locator('.admin-logo-review .company-logo img').count() === 1 && await p.locator('#admin-companies .admin-item', { hasText: 'Fintra' }).locator('.admin-logo-review').count() === 0, 'pending companies: the logo with the company that sent one');
    ok(await c1.locator('input[type=radio]').first().isChecked(), 'approved with the company unless the admin says otherwise');
    await c1.locator('input[type=radio]').nth(1).check(); await c1.locator('button:has-text("Approve")').click(); await p.waitForTimeout(500);
    ok((await txt(p, '#admin-companies [role=alert]')) === 'Add a note for the company to reject the logo.' && !log.rpcs.some((r) => r[0] === 'admin_review_logo'), 'not approving the logo needs a note: nothing sent');
    await c1.locator('textarea').fill('A photo of a person, not a logo.'); await c1.locator('button:has-text("Approve")').click(); await p.waitForTimeout(800);
    const calls = log.rpcs.filter((r) => /^admin_(review_logo|set_company_status)$/.test(r[0]));
    ok(JSON.stringify(calls) === JSON.stringify([['admin_review_logo', { p_company_id: 'c1', p_approve: false, p_note: 'A photo of a person, not a logo.' }], ['admin_set_company_status', { p_company_id: 'c1', p_status: 'approved' }]]),
      'the logo decision, then the company: ' + JSON.stringify(calls));
    // New logos of approved companies
    const item = p.locator('#admin-logos .admin-logo-item', { hasText: 'Approved Co' });
    ok(await item.locator('.company-logo img').count() === 2 && (await txt(p, '#admin-logos .admin-logo-item')).includes('Live now') && (await txt(p, '#admin-logos .admin-logo-item')).includes('New'), 'a new logo: shown next to the live one');
    await item.locator('button:has-text("Reject logo")').click(); await p.waitForTimeout(300);
    ok((await txt(p, '#admin-logos .admin-logo-item [role=alert]')) === 'Add a note for the company to reject the logo.', 'rejecting needs a note');
    await item.locator('button:has-text("Approve logo")').click(); await p.waitForTimeout(800);
    ok(JSON.stringify(log.rpcs.filter((r) => r[0] === 'admin_review_logo').pop()) === JSON.stringify(['admin_review_logo', { p_company_id: 'c3', p_approve: true, p_note: null }]), 'approve: admin_review_logo(true)');
    ok((await txt(p, '.admin-log')).includes('Logo approved: Approved Co') && (await txt(p, '.admin-log')).includes('Logo rejected: Nebbia Coffee Bar'), 'logged in recent decisions: ' + (await txt(p, '.admin-log')).slice(0, 200));
    await p.screenshot({ path: OUT + '/logo-admin.png', fullPage: true });
    // Set a logo for any company
    await p.selectOption('select[name=logo_company]', 'c2');
    await choose(p, 'logo.png', 'image/png', await picture(p, 'logo', 300, 300), '#admin-logos input[name=logo]'); await p.waitForSelector('#admin-logos .logo-picker-img img');
    ok(await p.locator('.logo-picker').count() > 0 && await p.locator('.logo-picker-terms').count() === 0, '/admin: no Terms line under the picker (the owner accepts the Terms, not the admin)');
    await p.click('#admin-logos button:has-text("Set logo")'); await p.waitForTimeout(800);
    const set = log.rpcs.filter((r) => r[0] === 'admin_set_company_logo');
    ok(set.length === 1 && set[0][1].p_company_id === 'c2' && webpLogo(set[0][1].p_logo) && (await txt(p, '#admin-logos [role=status]')) === 'Logo set for Fintra.', 'set a logo for a company: live at once: ' + await txt(p, '#admin-logos [role=status]'));
    p.once('dialog', (dl) => dl.accept());
    await p.click('#admin-logos button:has-text("Remove logo")'); await p.waitForTimeout(800);
    ok(JSON.stringify(log.rpcs.filter((r) => r[0] === 'admin_set_company_logo').pop()) === JSON.stringify(['admin_set_company_logo', { p_company_id: 'c2', p_logo: null }]) && (await txt(p, '.admin-log')).includes('Logo set by an admin: Fintra'),
      'and remove it; both logged');
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), 'no sideways scroll');
    await ctx.close(); }
  { const ctx = await b.newContext(desk); await amock(ctx, { admin: true, logosFail: true }); const p = await ctx.newPage();
    await p.goto(E + '/login'); await login(p); await p.goto(E + '/admin'); await p.waitForSelector('#admin-companies');
    ok((await txt(p, '#admin-logos')).includes("We couldn't load the logos waiting for review.") && await p.locator('#admin-companies .admin-item').count() === 2, 'logos that fail to load don\'t stop the rest of the queue');
    await ctx.close(); }

  // ---- Showing them: the approved logo where the monogram was, the
  // monogram otherwise (and for anything that isn't a WebP logo).
  const logos = { [NEBBIA.id]: '\\x' + WEBP_HEX, [FINTRA.id]: '\\x' + PNG_HEX };
  for (const [w, h] of [[1280, 900], [375, 700]]) {
    const phone = w < 600;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone }); const log = await mock(ctx, { logos }); await stubMap(ctx, log);
    const p = await ctx.newPage();
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-card .company-logo img'); await p.waitForTimeout(300);
    const cards = await p.$$eval('.job-list > .job-card', (els) => els.map((li) => {
      const mark = li.querySelector('.role-mono'); const img = mark.querySelector('img'); const s = getComputedStyle(mark);
      return { co: li.querySelector('.role-co').textContent, logo: Boolean(img), src: img ? img.getAttribute('src').slice(0, 23) : null, alt: img ? img.getAttribute('alt') : null,
        hidden: mark.getAttribute('aria-hidden'), radius: s.borderTopLeftRadius, border: s.borderTopStyle, bg: s.backgroundColor, size: mark.getBoundingClientRect().width };
    }));
    const neb = cards.filter((c) => c.co === NEBBIA.name), fin = cards.filter((c) => c.co === FINTRA.name);
    ok(neb.length && neb.every((c) => c.logo && c.src === 'data:image/webp;base64,' && c.alt === '' && c.hidden === 'true'), w + ': Nebbia\'s cards show its logo (a data: WebP, alt="", hidden from screen readers)');
    ok(neb.every((c) => c.radius === '8px' && c.border === 'solid' && c.bg === 'rgb(255, 255, 255)' && Math.round(c.size) === (phone ? 36 : 40)), w + ': a rounded square on white with a hairline, the monogram\'s size: ' + JSON.stringify(neb[0]));
    ok(fin.length && fin.every((c) => !c.logo), w + ': a logo that isn\'t a WebP is never shown: the monogram stays');
    ok(log.logoReads.length === 1 && [NEBBIA.id, FINTRA.id].every((id) => log.logoReads[0].includes(id)) && /select=id%2Clogo/.test(log.logoReads[0]) && /logo=not\.is\.null/.test(log.logoReads[0]),
      w + ': one small query for the cards\' logos: ' + log.logoReads.join(' | '));
    ok(log.jobs.every((s) => !/logo/.test(decodeURIComponent(s))), w + ': the job list itself carries no logos');
    let reads = log.logoReads.length;
    await p.goto(E + '/jobs/' + ID(1)); await p.waitForSelector('.detail-mono img');
    ok(Math.round((await p.locator('.detail-mono').boundingBox()).width) === (phone ? 40 : 56) && await p.getAttribute('.detail-mono img', 'alt') === '', w + ': job page: the logo, larger');
    ok(log.logoReads.length === reads + 1 && log.jobs.every((s) => !/logo/.test(decodeURIComponent(s))), w + ': job page: the logo in its own small query, not with the job');
    await p.goto(E + '/jobs/' + ID(2)); await p.waitForSelector('.detail-head'); await p.waitForTimeout(300);
    ok(await p.locator('.detail-mono.monogram').count() === 1, w + ': job page of a company without a (WebP) logo: the monogram');
    reads = log.logoReads.length;
    await p.goto(E + '/companies/' + NEBBIA.id); await p.waitForSelector('.company-ident .company-logo img'); await p.waitForTimeout(400);
    ok(await p.locator('.company-page .job-card .company-logo img').count() === 3 && log.logoReads.length === reads + 1, w + ': company page: its logo, larger, and on its cards, one query for both');
    ok(log.companyReads.every((s) => !/logo/.test(s)), w + ': the company itself is read without its logo');
    ok(await p.$eval('body', (e) => e.scrollWidth <= innerWidth), w + ': no sideways scroll');
    if (!phone) await p.screenshot({ path: OUT + '/logo-company.png' });
    await p.goto(E + '/'); await p.waitForSelector('.home-newest .job-card'); await p.waitForTimeout(400);
    ok(await p.locator('.home-newest .job-card .company-logo img').count() > 0, w + ': home page cards too');
    await ctx.close();
  }
  { const ctx = await b.newContext(desk); const log = await mock(ctx, {}); const p = await ctx.newPage();
    await p.goto(E + '/jobs'); await p.waitForSelector('.job-card'); await p.waitForTimeout(400);
    ok(await p.locator('.job-card .company-logo').count() === 0 && await p.locator('.job-card .monogram').count() === 6, 'no logos: every card keeps its monogram');
    await ctx.close(); }

  // ---- "Download my data" (a company): the logos and the reviewer's note
  { const ctx = await b.newContext(desk);
    await emock(ctx, { company: { name: 'Nebbia', status: 'approved' }, logo: { logo: WEBP_B64, review_note: 'Blurry' } });
    const p = await ctx.newPage(); await employerLogin(p, E); await p.goto(E + '/account'); await p.waitForSelector('.account-data-btn');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.account-data-btn')]);
    const data = JSON.parse(readFileSync(await dl.path(), 'utf8'));
    ok(data.company.logo_webp_base64 === WEBP_B64 && data.company.logo_waiting_for_review_webp_base64 === null && data.company.logo_review_note === 'Blurry', 'Download my data: the company\'s logo and the review note');
    await ctx.close(); }

  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
