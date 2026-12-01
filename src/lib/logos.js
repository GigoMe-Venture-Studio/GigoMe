// Company logos: the rules and conversions the upload, the dashboard, /admin
// and the pages that show logos share. No imports; unit-tested
// (tests/unit/logos.test.mjs).
//
// A logo is a 128x128 WebP file of at most 12 KB, kept in the database
// (companies.logo, approved; companies.logo_pending, waiting for review),
// and shown as a data: URI (the Content-Security-Policy's img-src allows
// data:). The database checks the same header and size.

export const LOGO_PX = 128; // the logo is always this square
export const LOGO_MAX_BYTES = 12288; // 12 KB, as the database's check
export const LOGO_MAX_FILE = 10 * 1024 * 1024; // the picture someone chooses: up to 10 MB
export const LOGO_MIN_PX = 32; // smaller pictures look blurry at 128
export const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp'; // i18n-ignore: file types, not text

const startsWith = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];
const VP8 = [0x56, 0x50, 0x38];

// What a file really is, from its first bytes (never its name or the type
// the browser guesses): 'png', 'jpeg', 'webp', or null for anything else
// (SVG, GIF, HEIC, PDF...).
export function imageKind(bytes) {
  const b = bytes || [];
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(b, RIFF) && startsWith(b, WEBP, 8)) return 'webp';
  return null;
}

// A WebP logo as the database accepts it: the RIFF header with the file's
// size, WEBP, a VP8/VP8L/VP8X chunk, at most 12 KB.
export function isWebpLogo(bytes) {
  const b = bytes || [];
  if (b.length < 16 || b.length > LOGO_MAX_BYTES) return false;
  const size = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
  return startsWith(b, RIFF) && startsWith(b, WEBP, 8) && startsWith(b, VP8, 12) && size === b.length - 8;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

export function base64ToBytes(text) {
  const s = String(text || '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4) return null;
  const out = [];
  for (let i = 0; i < s.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (s[i + k] === '=' ? 0 : B64.indexOf(s[i + k])));
    const v = (n[0] << 18) | (n[1] << 12) | (n[2] << 6) | n[3];
    out.push((v >> 16) & 255);
    if (s[i + 2] !== '=') out.push((v >> 8) & 255);
    if (s[i + 3] !== '=') out.push(v & 255);
  }
  return Uint8Array.from(out);
}

// A logo as the API gives it: the companies.logo column comes as "\x5249..."
// (hex, how PostgREST shows binary data); the functions return base64.
export function logoBytes(value) {
  if (typeof value !== 'string' || !value) return null;
  if (value.startsWith('\\x')) {
    const hex = value.slice(2);
    if (!/^(?:[0-9a-fA-F]{2})*$/.test(hex)) return null;
    return Uint8Array.from(hex.match(/../g) || [], (h) => parseInt(h, 16));
  }
  return base64ToBytes(value);
}

// The <img src> for a logo, or null when there is none or it isn't a WebP
// logo (then the monogram shows). Only ever a data:image/webp URI.
export function logoSrc(value) {
  const bytes = logoBytes(value);
  return bytes && isWebpLogo(bytes) ? 'data:image/webp;base64,' + bytesToBase64(bytes) : null; // i18n-ignore: data URI prefix
}

// Where the picture goes on the 128x128 square. 'fill': the middle of the
// picture, cropped to fill the square; 'fit': the whole picture, centred,
// with empty (transparent) space around it.
export function squarePlacement(width, height, mode = 'fill', size = LOGO_PX) {
  if (mode === 'fit') {
    const scale = size / Math.max(width, height);
    const dw = Math.round(width * scale);
    const dh = Math.round(height * scale);
    return { sx: 0, sy: 0, sw: width, sh: height, dx: Math.round((size - dw) / 2), dy: Math.round((size - dh) / 2), dw, dh };
  }
  const side = Math.min(width, height);
  return { sx: Math.round((width - side) / 2), sy: Math.round((height - side) / 2), sw: side, sh: side, dx: 0, dy: 0, dw: size, dh: size };
}

// The dashboard's logo statuses, from my_company_logo(): any of 'live' (an
// approved logo is shown), 'review' (a new one waits for review) and
// 'rejected' (the last one sent wasn't approved; note says why).
export function logoStatuses(state) {
  if (!state) return [];
  const out = [];
  if (state.logo) out.push('live');
  if (state.logo_pending) out.push('review');
  else if (state.review_note) out.push('rejected');
  return out;
}
