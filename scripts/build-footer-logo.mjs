// Rebuilds public/brand/footer-wordmark.webp, the logo in the footer: the
// transparent wordmark (public/brand/logo-wordmark.png) in plain white, so it
// reads on the plum footer, at three times the size it's shown (30px high),
// like header-wordmark.webp. Run after `npm install` (sharp comes with
// wrangler):
//
//   node scripts/build-footer-logo.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(import.meta.url)('sharp');
const path = (p) => fileURLToPath(new URL('../' + p, import.meta.url));

const HEIGHT = 90;
const src = sharp(path('public/brand/logo-wordmark.png')).resize({ height: HEIGHT });
// Only the shape is kept: every pixel white, with the original transparency.
const alpha = await src.clone().ensureAlpha().extractChannel(3).toBuffer();
const { width } = await sharp(alpha).metadata();
const info = await sharp({ create: { width, height: HEIGHT, channels: 3, background: '#ffffff' } })
  .joinChannel(alpha)
  .webp({ lossless: true, effort: 6 })
  .toFile(path('public/brand/footer-wordmark.webp'));
console.log(`public/brand/footer-wordmark.webp: ${info.width}x${info.height}, ${info.size} bytes`);
