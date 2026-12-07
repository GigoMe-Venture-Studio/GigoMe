// node --test tests/unit
// The hero illustration (src/components/HeroArt.jsx): its metro line runs off
// both edges of the picture. The SVG's viewBox is 480x400 and the element
// clips at its own edges. On /employers its height is capped at 280px
// (employer.css), so at 480px wide the box is drawn 336px wide and centred:
// 72px of the element, about 103 viewBox units, show on each side of it. The
// line has to reach past that (plus its round cap), or it ends in mid-air.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const jsx = readFileSync(new URL('src/components/HeroArt.jsx', root), 'utf8');
const css = readFileSync(new URL('src/styles/employer.css', root), 'utf8');
const homeCss = readFileSync(new URL('src/styles/home.css', root), 'utf8');

// The x of every point the path names (absolute commands only: M, L, C).
function pathXs(d) {
  assert.match(d, /^[MLC0-9\s.\-]+$/, 'only absolute M, L and C commands: ' + d);
  const nums = d.replace(/[MLC]/g, ' ').trim().split(/\s+/).map(Number);
  assert.equal(nums.length % 2, 0, 'pairs of numbers');
  return nums.filter((_, i) => i % 2 === 0);
}

test('the metro line starts and ends beyond the edges wherever the picture is shown', () => {
  const view = jsx.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(view, 'a viewBox');
  const [vw, vh] = [Number(view[1]), Number(view[2])];
  const maxWidth = Number(homeCss.match(/\.hero-art \{[^}]*max-width: (\d+)px/)[1]);
  const maxHeight = Number(css.match(/\.employers-hero \.hero-art \{ max-height: (\d+)px/)[1]);
  // Widest empty strip on each side, in viewBox units.
  const scale = maxHeight / vh;
  const side = (maxWidth - vw * scale) / 2 / scale;
  const cap = 3; // half the stroke (6) in home.css: the round end
  const d = jsx.match(/className="hero-art-line"\s+d="([^"]+)"/)[1];
  const xs = pathXs(d);
  assert.ok(xs[0] < -side - cap, `starts at x ${xs[0]}, beyond ${-Math.ceil(side + cap)}`);
  assert.ok(xs[xs.length - 1] > vw + side + cap, `ends at x ${xs[xs.length - 1]}, beyond ${Math.ceil(vw + side + cap)}`);
});

test('the three stops and the pin stay where they were', () => {
  const stops = [...jsx.matchAll(/className="hero-art-stop" cx="(\d+)" cy="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(stops, [[112, 306], [252, 206], [392, 142]]);
  assert.match(jsx, /className="hero-art-pin" d="M252 196 /);
  assert.match(jsx, /className="hero-art-pin-hole" cx="252" cy="132"/);
});
