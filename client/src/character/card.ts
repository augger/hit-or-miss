/**
 * CharacterCard: canvas + tier name + high meter bar. 'big' is your own
 * character, 'mini' is used for the row of other players.
 */
import type { PlayerLook } from '../../../shared/types';
import { tierFor } from '../../../shared/scoring';
import { SPRITE_H, SPRITE_W } from './draw';
import { Character, type CharEvent } from './Character';
import { esc, replayClass } from '../ui';

export interface CardOptions {
  size: 'big' | 'mini';
  meter?: number;
  name?: string;
  /** This is *your* character: tier also drives full-screen effects. */
  own?: boolean;
}

const SCALE = { big: 5, mini: 2 };

/** Full-screen tier effects (color shift, wobble, psychedelia) live on <body>. */
export function setScreenTier(tier: number | null) {
  if (tier === null) delete document.body.dataset.tier;
  else document.body.dataset.tier = String(tier);
}

export class CharacterCard {
  el: HTMLElement;
  character: Character;
  /** Extra listeners (sound effects etc.). */
  listeners: ((e: CharEvent) => void)[] = [];
  private tierEl: HTMLElement;
  private fillEl: HTMLElement;
  private own: boolean;

  constructor(look: PlayerLook, opts: CardOptions) {
    const meter = opts.meter ?? 0;
    this.own = !!opts.own;
    this.el = document.createElement('div');
    this.el.className = `char-card ${opts.size}`;
    this.el.innerHTML = `
      ${opts.name !== undefined ? `<div class="char-name">${esc(opts.name)}</div>` : ''}
      <canvas class="char-canvas" width="${SPRITE_W * SCALE[opts.size]}" height="${SPRITE_H * SCALE[opts.size]}"></canvas>
      <div class="tier-name"></div>
      <div class="meter"><div class="meter-fill"></div><div class="meter-ticks"></div></div>`;
    this.tierEl = this.el.querySelector('.tier-name')!;
    this.fillEl = this.el.querySelector('.meter-fill')!;
    this.character = new Character(this.el.querySelector('canvas')!, look, meter);
    this.character.onEvent = (e) => this.handle(e);
    this.showMeter(meter);
  }

  private handle(e: CharEvent) {
    if (e.type === 'meter') {
      this.showMeter(e.meter);
      if (e.tier > e.prevTier) replayClass(this.tierEl, 'pop');
      else if (e.tier < e.prevTier) replayClass(this.tierEl, 'drop');
    }
    if (e.type === 'astral' && this.own) astralSplash();
    for (const l of this.listeners) l(e);
  }

  /** Update the label and bar. */
  showMeter(meter: number) {
    const tier = tierFor(meter);
    this.tierEl.textContent = tier.name;
    this.tierEl.style.color = tier.color;
    this.fillEl.style.width = `${meter}%`;
    this.fillEl.style.background = tier.color;
    this.el.dataset.tier = String(tier.id);
    if (this.own) setScreenTier(tier.id);
  }

  setName(name: string) {
    const n = this.el.querySelector('.char-name');
    if (n) n.textContent = name;
  }

  destroy() {
    this.character.destroy();
    if (this.own) setScreenTier(null);
    this.el.remove();
  }
}

/** One-time full-screen "ASTRAL PLANE" moment. */
function astralSplash() {
  const el = document.createElement('div');
  el.className = 'astral-splash';
  el.innerHTML = '<span>ASTRAL</span><span>PLANE</span>';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}
