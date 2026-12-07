// The home and /employers heroes' picture (from 1024px, decoration only): a
// simplified piece of GigoMe's own map. A lilac area circle (like the circle
// on job pages for jobs shown by area only), a plum metro line with three
// stops running off both edges, and a purple job pin standing on it.
// Colours come from the tokens (site.css, .hero-art rules in home.css).
// The line starts and ends far outside the 480x400 box: where the picture is
// drawn narrower than its element (/employers caps its height at 280px, so
// the box is centred with room on both sides) the element's edge still cuts
// it, never a rounded end in mid-air (tests/unit/hero-art.test.mjs).
export default function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 480 400" aria-hidden="true" focusable="false">
      <circle className="hero-art-area" cx="262" cy="196" r="132" />
      <path
        className="hero-art-line"
        d="M-240 342 L-10 342 C40 342 78 330 112 306 C162 270 200 224 252 206 C304 188 344 166 392 142 C432 122 462 112 500 108 L720 85"
      />
      <circle className="hero-art-stop" cx="112" cy="306" r="11" />
      <circle className="hero-art-stop" cx="252" cy="206" r="11" />
      <circle className="hero-art-stop" cx="392" cy="142" r="11" />
      <path className="hero-art-pin" d="M252 196 C240 176 216 160 216 132 A36 36 0 1 1 288 132 C288 160 264 176 252 196 Z" />
      <circle className="hero-art-pin-hole" cx="252" cy="132" r="12" />
    </svg>
  );
}
