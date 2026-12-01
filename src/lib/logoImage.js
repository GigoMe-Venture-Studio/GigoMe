// Turns the picture a company chooses into its logo, on their device: the
// file is checked (a PNG, JPG or WebP by its first bytes, never SVG; at most
// 10 MB), drawn on a 128x128 canvas (cropped to the square or shown whole)
// and saved as WebP of at most 12 KB. Nothing but the pixels leaves the
// device: no file name, no photo metadata (EXIF, location).
//
// Encoding: lossless WebP first (src/lib/webpEncode.js: crisp, and it works
// in Safari, which can't make WebP from a canvas). A picture too detailed for
// 12 KB lossless is saved with the browser's own WebP encoder where there is
// one (Chrome, Edge, Firefox), at falling quality, else with fewer colours.
import { LOGO_MAX_FILE, LOGO_MIN_PX, LOGO_PX, bytesToBase64, imageKind, isWebpLogo, squarePlacement } from './logos.js';
import { encodeLosslessWebp } from './webpEncode.js';

// error.code: 'type', 'big', 'read', 'small', 'detail'.
export class LogoError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// Checks the file and decodes it. Returns something drawImage() takes,
// with its width and height.
export async function readLogoFile(file) {
  if (!file) throw new LogoError('read');
  if (file.size > LOGO_MAX_FILE) throw new LogoError('big');
  let head;
  try {
    head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  } catch {
    throw new LogoError('read');
  }
  if (!imageKind(head)) throw new LogoError('type');
  const image = await decode(file);
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  if (!width || !height) throw new LogoError('read');
  if (Math.min(width, height) < LOGO_MIN_PX) throw new LogoError('small');
  return { image, width, height };
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Some browsers can't make a bitmap from every file: try an <img>.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new LogoError('read'));
      img.src = url;
    });
  } catch {
    throw new LogoError('read');
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

// The 128x128 canvas with the picture on it.
export function drawLogo({ image, width, height }, mode = 'fill') {
  const canvas = document.createElement('canvas');
  canvas.width = LOGO_PX;
  canvas.height = LOGO_PX;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const p = squarePlacement(width, height, mode);
  ctx.drawImage(image, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
  return canvas;
}

function nativeWebp(canvas, quality) {
  return new Promise((resolve) => {
    if (!canvas.toBlob) return resolve(null);
    canvas.toBlob(async (blob) => {
      // Safari answers PNG when asked for WebP: check what came back.
      if (!blob || blob.type !== 'image/webp') return resolve(null);
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/webp', quality);
  });
}

const posterize = (data, step) => data.map((v, i) => (i % 4 === 3 ? v : Math.min(255, Math.round(v / step) * step)));

// The canvas as a WebP logo: { bytes, base64 }. Throws LogoError('detail')
// when it can't be made small enough.
export async function encodeLogo(canvas) {
  const pixels = canvas.getContext('2d').getImageData(0, 0, LOGO_PX, LOGO_PX).data;
  const done = (bytes) => ({ bytes, base64: bytesToBase64(bytes) });
  let bytes = encodeLosslessWebp(pixels, LOGO_PX, LOGO_PX);
  if (isWebpLogo(bytes)) return done(bytes);
  for (const quality of [0.9, 0.8, 0.7, 0.6, 0.5]) {
    const native = await nativeWebp(canvas, quality);
    if (!native) break;
    if (isWebpLogo(native)) return done(native);
  }
  for (const step of [8, 16, 32, 64]) {
    bytes = encodeLosslessWebp(posterize(pixels, step), LOGO_PX, LOGO_PX);
    if (isWebpLogo(bytes)) return done(bytes);
  }
  throw new LogoError('detail');
}

// Everything at once: the file to { bytes, base64 }.
export async function makeLogo(file, mode = 'fill') {
  const picture = await readLogoFile(file);
  return encodeLogo(drawLogo(picture, mode));
}
