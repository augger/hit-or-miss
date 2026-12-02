/**
 * Christmas theme: on from Dec 1 through Dec 25 (player's local date), then
 * it switches itself off. Add ?xmas=1 / ?xmas=0 to the URL to force it.
 *
 *  - Pixel snowfall and blinking string lights along the top of the screen
 *  - Santa hat on the logo, on Puff, and as a character hat option
 *  - "happy holidaze" tagline, a few holiday quips, sleigh bells in the beat
 */

/** Is the Christmas theme on right now? */
export function isXmas(now = new Date()): boolean {
  try {
    const force = new URLSearchParams(location.search).get('xmas');
    if (force === '1') return true;
    if (force === '0') return false;
  } catch {
    /* no location (tests) */
  }
  return now.getMonth() === 11 && now.getDate() <= 25;
}

const SANTA_HAT = `<svg class="santa-hat" viewBox="0 0 16 12" shape-rendering="crispEdges" aria-hidden="true">
  <rect x="3" y="2" width="7" height="2" fill="#000"/><rect x="2" y="4" width="10" height="4" fill="#000"/>
  <rect x="10" y="3" width="4" height="2" fill="#000"/><rect x="13" y="4" width="3" height="4" fill="#000"/>
  <rect x="4" y="3" width="5" height="1" fill="#e8293b"/><rect x="3" y="4" width="8" height="3" fill="#e8293b"/>
  <rect x="9" y="4" width="4" height="1" fill="#e8293b"/><rect x="11" y="5" width="1" height="1" fill="#b81d2c"/>
  <rect x="4" y="4" width="2" height="1" fill="#ff6b78"/>
  <rect x="14" y="5" width="1" height="2" fill="#fff"/>
  <rect x="0" y="8" width="13" height="3" fill="#000"/><rect x="1" y="8" width="11" height="2" fill="#f4f4f8"/>
</svg>`;

/** Small pixel Santa hat (used on the logo and on Puff). */
export const santaHatSvg = () => SANTA_HAT;

/** Rare holiday lines the character can say. */
export const XMAS_LINES = [
  "I'm not on the naughty list. I'm on the chill list.",
  'Leaving cookies out for Santa. And for me.',
  'Ho ho... hold up.',
  'Dashing through the snow... slowly.',
  "All I want for Christmas is snacks.",
  'Chestnuts roasting on an open... never mind.',
];

let started = false;

/** Turn on the theme (call once at startup). */
export function initHoliday() {
  if (started || !isXmas()) return;
  started = true;
  document.body.classList.add('xmas');

  // Snowfall: a few dozen pixel flakes, pure CSS, no clicks blocked.
  const snow = document.createElement('div');
  snow.className = 'snow';
  snow.setAttribute('aria-hidden', 'true');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const flakes = reduce ? 0 : innerWidth < 600 ? 28 : 48;
  for (let i = 0; i < flakes; i++) {
    const f = document.createElement('i');
    const size = Math.random() < 0.25 ? 3 : 2;
    f.style.cssText = `left:${Math.random() * 100}%;--sz:${size};--dur:${(9 + Math.random() * 10).toFixed(1)}s;--delay:-${(Math.random() * 18).toFixed(1)}s;--drift:${Math.round(Math.random() * 60 - 30)}px;opacity:${(0.5 + Math.random() * 0.5).toFixed(2)}`;
    snow.appendChild(f);
  }
  document.body.prepend(snow);

  // String lights along the top
  const lights = document.createElement('div');
  lights.className = 'xmas-lights';
  lights.setAttribute('aria-hidden', 'true');
  const bulbs = Math.ceil(innerWidth / 28);
  lights.innerHTML = Array.from({ length: bulbs }, (_, i) => `<i class="b${i % 4}"></i>`).join('');
  document.body.prepend(lights);
}
