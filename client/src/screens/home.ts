/** Title screen: customize your character, pick solo or party. */
import { countHit } from '../hits';
import { dailyButtonInfo, dailyScreen } from './daily';
import { HAT_LABELS, LOOKS, PIECE_LABELS, ROOMS } from '../../../shared/config';
import { tierFor } from '../../../shared/scoring';
import type { PlayerLook } from '../../../shared/types';
import { CharacterCard } from '../character/card';
import { Persona } from '../character/persona';
import { isXmas, santaHatSvg } from '../holiday';

/** Swatch colors for the smoke picker. */
const SMOKE_SWATCH: Record<PlayerLook['smoke'], string> = {
  classic: '#ece9f5', green: '#a8ff8a', pink: '#ffa6d8', blue: '#9bdcff', purple: '#cdb0ff', gold: '#ffdc78',
  rainbow: 'linear-gradient(135deg, #ff4d6d, #ffd23f, #39ff14, #3fd0ff, #b388ff)',
};
const BODY_LABEL: Record<PlayerLook['body'], string> = { skinny: 'Skinny', regular: 'Regular', chunky: 'Chunky' };
import { show } from '../router';
import { store } from '../storage';
import { $, $$, esc, replayClass } from '../ui';
import { soloSetupScreen } from './solo';
import { hooks } from './hooks';
import { charSound, sfx } from '../audio';

export function homeScreen(app: HTMLElement) {
  const look = store.look();
  const daily = dailyButtonInfo();
  const best = store.best();
  app.className = 'home';
  app.innerHTML = `
    <h1 class="logo"><span class="emblem-wrap"><img class="emblem" src="/logo.svg" alt="" />${isXmas() ? santaHatSvg() : ''}</span><span class="word"><span class="l1">STONED</span><span class="l3">LE</span></span></h1>
    <p class="tagline">trivia that hits different${isXmas() ? ' · <span class="holidaze">happy holidaze</span>' : ''}</p>
    <p class="credit">cooked up by oscar</p>
    <p class="total-hits" aria-live="polite">TOTAL HITS: <b class="hits-num">&middot;&middot;&middot;</b></p>
    <div class="home-grid">
      <div class="preview"></div>
      <div class="customize panel">
        <label class="field f-name"><span>Nickname</span>
          <input class="name-input" maxlength="${ROOMS.NAME_MAX_LENGTH}" placeholder="Your name" autocomplete="off" value="${esc(store.name())}" />
        </label>
        <div class="field f-build"><span>Character</span>
          <div class="seg seg-build">${LOOKS.BUILDS.map((b) => `<button type="button" data-v="${b}">${b === 'guy' ? 'Guy' : 'Girl'}</button>`).join('')}</div>
        </div>
        <div class="field dd f-hoodie"><span>Hoodie</span>
          <button type="button" class="dd-head" aria-haspopup="true" aria-expanded="false" aria-label="Hoodie"><i class="dd-chip"></i><em class="dd-val"></em><b class="dd-caret">&#9662;</b></button>
          <div class="dd-pop">          <div class="swatches colors">${LOOKS.COLORS.map((c, i) => `<button type="button" class="swatch" data-i="${i}" style="--c:${c}" aria-label="Hoodie color ${i + 1}"></button>`).join('')}</div></div>
        </div>
        <div class="field dd f-skin dd-r"><span>Skin</span>
          <button type="button" class="dd-head" aria-haspopup="true" aria-expanded="false" aria-label="Skin"><i class="dd-chip"></i><em class="dd-val"></em><b class="dd-caret">&#9662;</b></button>
          <div class="dd-pop">          <div class="swatches skins">${LOOKS.SKINS.map((c, i) => `<button type="button" class="swatch" data-i="${i}" style="--c:${c}" aria-label="Skin tone ${i + 1}"></button>`).join('')}</div></div>
        </div>
        <div class="field dd f-eyes dd-r"><span>Eyes</span>
          <button type="button" class="dd-head" aria-haspopup="true" aria-expanded="false" aria-label="Eyes"><i class="dd-chip"></i><em class="dd-val"></em><b class="dd-caret">&#9662;</b></button>
          <div class="dd-pop">          <div class="swatches eyes">${LOOKS.EYES.map((c, i) => `<button type="button" class="swatch" data-i="${i}" style="--c:${c}" aria-label="Eye color ${i + 1}"></button>`).join('')}</div></div>
        </div>
        <div class="field dd f-smoke"><span>Smoke</span>
          <button type="button" class="dd-head" aria-haspopup="true" aria-expanded="false" aria-label="Smoke"><i class="dd-chip"></i><em class="dd-val"></em><b class="dd-caret">&#9662;</b></button>
          <div class="dd-pop">          <div class="swatches smokes">${LOOKS.SMOKES.map((k) => `<button type="button" class="swatch" data-v="${k}" style="--c:${SMOKE_SWATCH[k]}" aria-label="${k} smoke"></button>`).join('')}</div></div>
        </div>
        <div class="field dd f-body dd-r"><span>Body</span>
          <button type="button" class="dd-head" aria-haspopup="true" aria-expanded="false" aria-label="Body"><i class="dd-chip"></i><em class="dd-val"></em><b class="dd-caret">&#9662;</b></button>
          <div class="dd-pop">          <div class="seg seg-body">${LOOKS.BODIES.map((b) => `<button type="button" data-v="${b}">${BODY_LABEL[b]}</button>`).join('')}</div></div>
        </div>
        <div class="field dd f-hair"><span>Hair</span>
          <button type="button" class="dd-head" aria-haspopup="true" aria-expanded="false" aria-label="Hair"><i class="dd-chip"></i><em class="dd-val"></em><b class="dd-caret">&#9662;</b></button>
          <div class="dd-pop">          <div class="swatches hairs">${LOOKS.HAIRS.map((c, i) => `<button type="button" class="swatch" data-i="${i}" style="--c:${c}" aria-label="Hair color ${i + 1}"></button>`).join('')}</div></div>
        </div>
        <div class="field f-hat"><span>Hat</span>
          <div class="cycler">
            <button type="button" class="btn small hprev" aria-label="Previous hat">&lt;</button>
            <span class="hat-name"></span>
            <button type="button" class="btn small hnext" aria-label="Next hat">&gt;</button>
          </div>
        </div>
        <div class="field f-piece"><span>Piece</span>
          <div class="cycler">
            <button type="button" class="btn small pprev" aria-label="Previous piece">&lt;</button>
            <span class="hat-name piece-name"></span>
            <button type="button" class="btn small pnext" aria-label="Next piece">&gt;</button>
          </div>
        </div>
      </div>
    </div>
    <div class="menu">
      <button class="btn big daily-btn ${daily.done ? 'done' : ''}"><span class="daily-label">${daily.done ? '✓ ' : ''}${daily.label}</span><small>${esc(daily.sub)}</small></button>
      <button class="btn big green solo-btn">SOLO</button>
      <button class="btn big purple host-btn">HOST PARTY</button>
      <button class="btn big pink join-btn">JOIN PARTY</button>
    </div>
    <p class="best">${best ? `HIGH SCORE <b>${best.score}</b> · PEAK <b style="color:${tierFor(best.peakMeter).color}">${tierFor(best.peakMeter).name}</b>` : 'No high score yet. Go get geeked.'}</p>
    <p class="fineprint">Fictional cartoon. Not an endorsement. Play responsibly.</p>`;

  const card = new CharacterCard(look, { size: 'big', meter: 0 });
  const persona = new Persona(card, 'home');
  card.listeners.push(charSound);
  $('.preview', app).appendChild(card.el);

  const sync = () => {
    sfx.play('tap');
    $$('.colors .swatch', app).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === look.color));
    $$('.skins .swatch', app).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === look.skin));
    $$('.hairs .swatch', app).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === look.hair));
    $$('.seg-build button', app).forEach((b) => b.classList.toggle('on', b.dataset.v === look.build));
    $$('.eyes .swatch', app).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === look.eyes));
    $$('.smokes .swatch', app).forEach((b) => b.classList.toggle('on', b.dataset.v === look.smoke));
    $$('.seg-body button', app).forEach((b) => b.classList.toggle('on', b.dataset.v === look.body));
    $('.hat-name', app).textContent = HAT_LABELS[look.hat];
    $('.piece-name', app).textContent = PIECE_LABELS[look.piece];
    const chip = (k: string, bg: string, txt = '') => {
      $<HTMLElement>(`.f-${k} .dd-chip`, app).style.background = bg;
      $(`.f-${k} .dd-val`, app).textContent = txt;
    };
    chip('hoodie', LOOKS.COLORS[look.color]);
    chip('skin', LOOKS.SKINS[look.skin]);
    chip('hair', LOOKS.HAIRS[look.hair]);
    chip('eyes', LOOKS.EYES[look.eyes]);
    chip('smoke', SMOKE_SWATCH[look.smoke], look.smoke === 'classic' ? 'Classic' : look.smoke[0].toUpperCase() + look.smoke.slice(1));
    chip('body', '', BODY_LABEL[look.body]);
    card.character.setLook(look);
    store.setLook(look);
  };
  $('.colors', app).addEventListener('click', (e) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>('.swatch')?.dataset.i;
    if (i !== undefined) { look.color = Number(i); sync(); }
  });
  $('.skins', app).addEventListener('click', (e) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>('.swatch')?.dataset.i;
    if (i !== undefined) { look.skin = Number(i); sync(); }
  });
  $('.hairs', app).addEventListener('click', (e) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>('.swatch')?.dataset.i;
    if (i !== undefined) { look.hair = Number(i); sync(); }
  });
  $('.eyes', app).addEventListener('click', (e) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>('.swatch')?.dataset.i;
    if (i !== undefined) { look.eyes = Number(i); sync(); }
  });
  $('.smokes', app).addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest<HTMLElement>('.swatch')?.dataset.v;
    if (v) {
      look.smoke = v as PlayerLook['smoke'];
      sync();
      if (!card.character.busy) card.character.hit(card.character.meter); // show off the new color
    }
  });
  $('.seg-body', app).addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.v;
    if (v) { look.body = v as PlayerLook['body']; sync(); }
  });
  $('.seg-build', app).addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.v;
    if (v) { look.build = v as PlayerLook['build']; sync(); }
  });
  // The Santa hat only shows up during the Christmas season.
  const hats = LOOKS.HATS.filter((h) => h !== 'santa' || isXmas());
  const cycleHat = (dir: number) => {
    const i = Math.max(0, hats.indexOf(look.hat));
    look.hat = hats[(i + dir + hats.length) % hats.length];
    sync();
  };
  const cyclePiece = (dir: number) => {
    const i = LOOKS.PIECES.indexOf(look.piece);
    look.piece = LOOKS.PIECES[(i + dir + LOOKS.PIECES.length) % LOOKS.PIECES.length];
    sync();
    if (!card.character.busy) {
      card.character.hit(card.character.meter); // show it off
      countHit();
      localHit();
    }
  };
  $('.pprev', app).addEventListener('click', () => cyclePiece(-1));
  $('.pnext', app).addEventListener('click', () => cyclePiece(1));
  $('.hprev', app).addEventListener('click', () => cycleHat(-1));
  $('.hnext', app).addEventListener('click', () => cycleHat(1));
  sync();

  // Dropdowns: one open at a time; picking an option, tapping outside or Escape closes it.
  const dds = $$<HTMLElement>('.dd', app);
  const closeAll = (except?: HTMLElement) => dds.forEach((d) => {
    if (d === except) return;
    d.classList.remove('open');
    $('.dd-head', d).setAttribute('aria-expanded', 'false');
  });
  dds.forEach((d) => {
    $('.dd-head', d).addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !d.classList.contains('open');
      closeAll(d);
      d.classList.toggle('open', open);
      $('.dd-head', d).setAttribute('aria-expanded', String(open));
      if (open) sfx.play('tap');
    });
    $('.dd-pop', d).addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) window.setTimeout(() => closeAll(), 120);
    });
  });
  const outside = (e: Event) => { if (!(e.target as HTMLElement).closest('.dd')) closeAll(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAll(); };
  document.addEventListener('click', outside);
  document.addEventListener('keydown', onKey);

  const nameInput = $<HTMLInputElement>('.name-input', app);
  nameInput.addEventListener('input', () => store.setName(nameInput.value.trim()));

  // Tapping your character on the home screen makes him take a hit (because why not).
  card.el.addEventListener('click', () => {
    if (!card.character.busy) {
      card.character.hit(card.character.meter);
      countHit();
      localHit();
    }
  });

  $('.solo-btn', app).addEventListener('click', () => show(soloSetupScreen));
  $('.daily-btn', app).addEventListener('click', () => show(dailyScreen));
  $('.host-btn', app).addEventListener('click', () => hooks.host());
  $('.join-btn', app).addEventListener('click', () => hooks.join());

  // TOTAL HITS: everyone's hits, ever. Refreshes while you sit on the menu.
  const hitsEl = $('.hits-num', app);
  let shown = -1;
  const loadHits = async () => {
    try {
      const r = await fetch('/api/hits', { cache: 'no-store' });
      const { total } = (await r.json()) as { total: number };
      if (shown >= 0 && total <= shown) return; // our own taps are already on screen; server will catch up
      countUp(hitsEl, shown < 0 ? Math.max(0, total - 40) : shown, total);
      if (shown >= 0) replayClass(hitsEl, 'pop');
      shown = total;
    } catch {
      /* offline: leave whatever is shown */
    }
  };
  /** Your tap shows up on the counter right away. */
  function localHit() {
    if (shown < 0) return;
    shown++;
    hitsEl.textContent = shown.toLocaleString();
    replayClass(hitsEl, 'pop');
  }
  void loadHits();
  const hitsTimer = window.setInterval(loadHits, 10000);

  return () => {
    document.removeEventListener('click', outside);
    document.removeEventListener('keydown', onKey);
    persona.destroy();
    clearInterval(hitsTimer);
    card.destroy();
  };
}

/** Tick a number up from `from` to `to`. */
function countUp(el: HTMLElement, from: number, to: number) {
  const start = performance.now();
  const dur = 900;
  const step = (now: number) => {
    const k = Math.min(1, (now - start) / dur);
    el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3)).toLocaleString();
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
