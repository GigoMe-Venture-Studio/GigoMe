import { monogramLetter, monogramTint } from '../lib/monogram.js';

// A company's monogram: the first letter of its name on a tinted circle, the
// tint picked from the name (the same company always looks the same).
// Decorative: hidden from screen readers, the name is always written next
// to it. large: in the job page's and the company page's headers.
export default function Monogram({ name, large = false, className = '' }) {
  return (
    <span className={`monogram monogram-${monogramTint(name)}${large ? ' monogram-lg' : ''}${className ? ' ' + className : ''}`} aria-hidden="true">
      {monogramLetter(name)}
    </span>
  );
}
