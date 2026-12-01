// A company's monogram (Monogram.jsx): the first letter of its name on a
// circle, in one of a few tints of our palette, always the same tint for the
// same name. The tints' colours are in src/styles/monogram.css
// (.monogram-<name>); tests/unit/monogram.test.mjs checks each keeps its
// letter at WCAG AA (4.5:1 or more). No imports.

// Tints of the logo's purple and of slate (mixed with white), all with
// graphite letters. Gold stays for "New" and "pending" only (site.css).
export const MONOGRAM_TINTS = ['purple-20', 'purple-40', 'purple-60', 'mist', 'slate-40'];

// Spaces tidied, case and accents' composition ignored: "  Caffè " and
// "caffè" are the same name.
const key = (name) => String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

// The first letter or digit of the name, in capitals ("caffè Nebbia" -> "C",
// "3D Print Lab" -> "3", "«Élan»" -> "É"); without one, its first character;
// an empty name gives ''.
export function monogramLetter(name) {
  const s = String(name || '').normalize('NFC').trim();
  const m = s.match(/[\p{L}\p{N}]/u);
  const ch = m ? m[0] : Array.from(s)[0] || '';
  const up = ch.toUpperCase();
  return Array.from(up).length === 1 ? up : ch; // "ß" stays "ß", not "SS"
}

// FNV-1a over the tidied name: the same name always gets the same tint.
export function monogramTint(name) {
  let h = 0x811c9dc5;
  for (const c of key(name)) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return MONOGRAM_TINTS[h % MONOGRAM_TINTS.length];
}
