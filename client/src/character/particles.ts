/**
 * Pixel particles: smoke clouds, ember wisps, haze, sparkles, stars.
 * Units are logical sprite pixels and seconds.
 */
import type { Painter } from './paint';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  /** Start / end radius (0 = single pixel). */
  r0: number;
  r1: number;
  color: string;
  alpha: number;
  /** Horizontal sine wobble amplitude (px/s) and phase. */
  wob: number;
  phase: number;
  /** out = fade out over life, inout = fade in then out, twinkle = blink */
  fade: 'out' | 'inout' | 'twinkle';
  layer: 'back' | 'front';
  /** Velocity damping per second (0 = none). */
  drag: number;
}

export class Particles {
  list: Particle[] = [];

  add(p: Partial<Particle> & Pick<Particle, 'x' | 'y' | 'life'>) {
    this.list.push({
      vx: 0, vy: 0, age: 0, r0: 0, r1: 0, color: '#ffffff', alpha: 1, wob: 0,
      phase: Math.random() * 6.28, fade: 'out', layer: 'front', drag: 0, ...p,
    });
  }

  count(pred: (p: Particle) => boolean) {
    let n = 0;
    for (const p of this.list) if (pred(p)) n++;
    return n;
  }

  update(dt: number) {
    for (const p of this.list) {
      p.age += dt;
      if (p.drag) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.x += (p.vx + Math.sin(p.age * 3 + p.phase) * p.wob) * dt;
      p.y += p.vy * dt;
    }
    this.list = this.list.filter((p) => p.age < p.life);
  }

  draw(painter: Painter, layer: 'back' | 'front') {
    for (const p of this.list) {
      if (p.layer !== layer) continue;
      const t = p.age / p.life;
      let a = p.alpha;
      if (p.fade === 'out') a *= 1 - t;
      else if (p.fade === 'inout') a *= Math.sin(Math.PI * t);
      else if (p.fade === 'twinkle') a *= Math.sin(p.age * 9 + p.phase) > -0.2 ? 1 - t * 0.5 : 0.15;
      if (a <= 0.01) continue;
      // Quantize alpha a little for a chunkier, more "pixel" fade.
      painter.alpha(Math.round(a * 8) / 8);
      const r = p.r0 + (p.r1 - p.r0) * t;
      if (r < 0.75) painter.px(p.x, p.y, p.color);
      else painter.disc(p.x, p.y, r, p.color);
    }
    painter.alpha(1);
  }
}

export const SMOKE = ['#ece9f5', '#d6d1e6', '#bdb6d1'];
export const NEON = ['#39ff14', '#b388ff', '#ff6ec7', '#ffd23f', '#3fd0ff', '#ff7a3f'];
export const pick = <T>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)];
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
