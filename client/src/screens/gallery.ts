/**
 * Character gallery (open the app with ?gallery). Shows every tier and
 * hat side by side, with buttons to trigger each animation. Handy for
 * tuning the art and timings in shared/config.ts.
 */
import { LOOKS, TIERS } from '../../../shared/config';
import { CharacterCard } from '../character/card';
import { $ } from '../ui';

export function galleryScreen(app: HTMLElement) {
  app.className = 'gallery';
  app.innerHTML = `
    <h2 class="screen-title">CHARACTER GALLERY</h2>
    <div class="menu row">
      <button class="btn small hit">HIT</button>
      <button class="btn small dbl">DOUBLE</button>
      <button class="btn small cgh">COUGH</button>
      <button class="btn small up">+20 METER</button>
    </div>
    <div class="gal-grid tiers"></div>
    <div class="gal-grid pieces"></div>
    <div class="gal-grid hats"></div>`;
  const cards: CharacterCard[] = [];
  TIERS.forEach((t, i) => {
    const c = new CharacterCard({ color: i % LOOKS.COLORS.length, skin: i % LOOKS.SKINS.length, hat: LOOKS.HATS[i % LOOKS.HATS.length], hair: i % LOOKS.HAIRS.length, build: i % 2 ? 'girl' : 'guy', piece: LOOKS.PIECES[i % LOOKS.PIECES.length], eyes: i % LOOKS.EYES.length, smoke: LOOKS.SMOKES[i % LOOKS.SMOKES.length], body: LOOKS.BODIES[i % LOOKS.BODIES.length] }, { size: 'mini', meter: t.min, name: t.name });
    $('.tiers', app).appendChild(c.el);
    cards.push(c);
  });
  LOOKS.PIECES.forEach((piece, i) => {
    const c = new CharacterCard({ color: (i + 1) % LOOKS.COLORS.length, skin: i % LOOKS.SKINS.length, hat: 'none', hair: (i + 2) % LOOKS.HAIRS.length, build: i % 2 ? 'girl' : 'guy', piece, eyes: i % LOOKS.EYES.length, smoke: LOOKS.SMOKES[i % LOOKS.SMOKES.length], body: LOOKS.BODIES[i % LOOKS.BODIES.length] }, { size: 'mini', meter: 40, name: piece });
    $('.pieces', app).appendChild(c.el);
    cards.push(c);
  });
  LOOKS.HATS.forEach((hat, i) => {
    const c = new CharacterCard({ color: (i + 3) % LOOKS.COLORS.length, skin: (i + 2) % LOOKS.SKINS.length, hat, hair: i % LOOKS.HAIRS.length, build: i % 2 ? 'girl' : 'guy', piece: LOOKS.PIECES[i % LOOKS.PIECES.length], eyes: i % LOOKS.EYES.length, smoke: LOOKS.SMOKES[i % LOOKS.SMOKES.length], body: LOOKS.BODIES[i % LOOKS.BODIES.length] }, { size: 'mini', meter: 0, name: hat });
    $('.hats', app).appendChild(c.el);
    cards.push(c);
  });
  const all = (fn: (c: CharacterCard) => void) => cards.forEach(fn);
  $('.hit', app).onclick = () => all((c) => c.character.hit(c.character.meter));
  $('.dbl', app).onclick = () => all((c) => c.character.doubleHit(c.character.meter));
  $('.cgh', app).onclick = () => all((c) => c.character.cough(c.character.meter));
  $('.up', app).onclick = () => all((c) => c.character.hit(Math.min(100, c.character.meter + 20)));
  return () => all((c) => c.destroy());
}
