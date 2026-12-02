/**
 * Character: the animated stoner.
 *
 * Owns a tiny 64x72 offscreen buffer that's redrawn every frame and then
 * scaled up (no smoothing) onto the visible canvas. Actions (hit, double
 * hit, cough, astral ascension) are queued and played as a series of
 * timed segments; each segment shapes the pose (arm, mouth, ember...).
 */
import { METER, type TierId } from '../../../shared/config';
import { tierIdFor } from '../../../shared/scoring';
import type { PlayerLook } from '../../../shared/types';
import { SPRITE_H, SPRITE_W, defaultPose, drawCharacter, type Anchors, type Pose } from './draw';
import { addTicker, removeTicker } from './loop';
import { Painter } from './paint';
import { NEON, Particles, SMOKE, pick, rand } from './particles';

/** Things the outside world may want to react to (sounds, UI pops). */
export type CharEvent =
  | { type: 'inhale'; bong: boolean }
  | { type: 'light' }
  | { type: 'exhale'; big: boolean }
  | { type: 'cough' }
  | { type: 'meter'; meter: number; tier: TierId; prevTier: TierId }
  | { type: 'astral' };

type SegName =
  | 'raise' | 'light' | 'inhale' | 'pause' | 'lower' | 'hold' | 'exhale' | 'cough' | 'ascend'
  // idle animations
  | 'glance' | 'giggle' | 'nod' | 'yawn' | 'munchies' | 'dance' | 'zoneout' | 'queasy';
interface Segment {
  name: SegName;
  dur: number;
  /** Apply the action's new meter value when this segment starts. */
  apply?: boolean;
}
interface Action {
  segs: Segment[];
  meter: number;
  big: boolean;
  seg: number;
  t: number;
  started: boolean;
  /** Idle fidget: gets cancelled the moment a real action arrives. */
  idle?: boolean;
}

type Piece = PlayerLook['piece'];
const isBong = (p: Piece) => p === 'beaker' || p === 'tube';
const needsLighter = (p: Piece) => isBong(p) || p === 'spoon' || p === 'sherlock';
const isVape = (p: Piece) => p === 'pen' || p === 'disposable';

const ACTIONS = {
  hit: (piece: Piece): Segment[] => [
    { name: 'raise', dur: 0.35 },
    ...(needsLighter(piece) ? [{ name: 'light' as const, dur: 0.4 }] : []),
    { name: 'inhale', dur: isBong(piece) ? 1.2 : isVape(piece) ? 0.8 : 0.9 },
    { name: 'lower', dur: 0.3, apply: true },
    { name: 'hold', dur: 0.25 },
    { name: 'exhale', dur: isBong(piece) ? 1.5 : 1.1 },
  ],
  double: (piece: Piece): Segment[] => [
    { name: 'raise', dur: 0.3 },
    ...(needsLighter(piece) ? [{ name: 'light' as const, dur: 0.35 }] : []),
    { name: 'inhale', dur: 0.6 },
    { name: 'pause', dur: 0.18 },
    { name: 'inhale', dur: isBong(piece) ? 0.9 : 0.6 },
    { name: 'lower', dur: 0.3, apply: true },
    { name: 'hold', dur: 0.35 },
    { name: 'exhale', dur: 1.6 },
  ],
  cough: (): Segment[] => [{ name: 'cough', dur: 1.4, apply: true }],
  astral: (): Segment[] => [{ name: 'ascend', dur: 3.2 }],
};

/** Idle fidgets each tier can pick from (the character gets sillier as he gets higher). */
const IDLES: Record<number, [SegName, number][]> = {
  0: [['glance', 2], ['nod', 2.4], ['yawn', 1.8]],
  1: [['glance', 2], ['giggle', 1.6], ['nod', 2.4], ['yawn', 1.8]],
  2: [['glance', 2], ['giggle', 1.6], ['nod', 2.4], ['munchies', 2.8]],
  3: [['giggle', 1.8], ['munchies', 2.8], ['dance', 2.4], ['zoneout', 3]],
  4: [['giggle', 1.8], ['munchies', 2.8], ['dance', 2.4], ['zoneout', 3]],
  5: [['queasy', 2.2], ['zoneout', 3], ['queasy', 2.2]],
  6: [['giggle', 1.8], ['dance', 2.4], ['zoneout', 3]],
};
const SNACKS = ['pizza', 'donut', 'taco', 'chips'] as const;

/** Haze puffs kept around the character per tier. */
const HAZE_BY_TIER = [0, 0, 4, 7, 10, 13, 7];
const SICK_SMOKE = ['#d4eccb', '#bde0ae', '#a6d495'];
/** Smoke color choices (LOOKS.SMOKES). */
const SMOKE_COLORS: Record<PlayerLook['smoke'], readonly string[]> = {
  classic: SMOKE,
  green: ['#d4ffc6', '#a8ff8a', '#7fe861'],
  pink: ['#ffd6ec', '#ffa6d8', '#ff7fc4'],
  blue: ['#d9f2ff', '#9bdcff', '#64c2ff'],
  purple: ['#ecdfff', '#cdb0ff', '#a983ff'],
  gold: ['#fff3c8', '#ffdc78', '#ffc24a'],
  rainbow: NEON,
};

export class Character {
  /** Current (applied) meter value. */
  meter: number;
  onEvent: ((e: CharEvent) => void) | null = null;

  private buf = document.createElement('canvas');
  private bctx: CanvasRenderingContext2D;
  private painter: Painter;
  private img: ImageData;
  private fx = new Particles();
  private pose: Pose = defaultPose();
  private queue: Action[] = [];
  private current: Action | null = null;
  private anchors: Anchors | null = null;
  private nextBlink = rand(2, 4);
  private blinkUntil = 0;
  private wispTimer = 0;
  private sparkTimer = 0;
  private floatY = 0;
  private astralDone = false;
  private astralBoost = 0;
  private coughFx = { flush: 0, shake: 0 };
  private nextIdle = rand(3, 6);
  private hop = 0;
  private snack: (typeof SNACKS)[number] = 'pizza';
  /** Where the eyes should look when nothing else is going on (-1..1 each way). */
  gaze: { x: number; y: number } | null = null;

  constructor(public canvas: HTMLCanvasElement, private look: PlayerLook, meter = 0) {
    this.buf.width = SPRITE_W;
    this.buf.height = SPRITE_H;
    this.bctx = this.buf.getContext('2d')!;
    this.painter = new Painter(this.bctx);
    this.img = this.bctx.createImageData(SPRITE_W, SPRITE_H);
    this.meter = meter;
    // Already at max on creation (e.g. rejoining): don't replay the special.
    this.astralDone = meter >= METER.MAX;
    this.pose.t = Math.random() * 10; // desync idle animations between players
    addTicker(this);
    this.tick(0);
  }

  setLook(look: PlayerLook) {
    this.look = look;
  }

  /** Jump straight to a meter value (no animation). */
  setMeter(m: number) {
    const prev = tierIdFor(this.meter);
    this.meter = m;
    if (m >= METER.MAX) this.astralDone = true;
    this.onEvent?.({ type: 'meter', meter: m, tier: tierIdFor(m), prevTier: prev });
  }

  /** Correct answer: single puff. */
  hit(newMeter: number) {
    this.enqueue(ACTIONS.hit(this.look.piece), newMeter, isBong(this.look.piece));
  }

  /** Streak answer: two pulls and a huge cloud. */
  doubleHit(newMeter: number) {
    this.enqueue(ACTIONS.double(this.look.piece), newMeter, true);
  }

  /** Wrong answer or timeout: coughing fit, sober up a bit. */
  cough(newMeter: number) {
    this.enqueue(ACTIONS.cough(), newMeter, false);
  }

  /**
   * Somebody poked the character. Plays a quick giggle/flinch fidget unless a
   * real action (hit, cough) is playing. `level` escalates with rapid pokes.
   */
  poke(level: number) {
    if (this.busy) return;
    const name: SegName = level >= 6 ? 'dance' : level >= 3 ? 'giggle' : pick(['giggle', 'glance', 'nod'] as SegName[]);
    this.current = { segs: [{ name, dur: name === 'dance' ? 2.4 : 1.1 }], meter: this.meter, big: false, seg: 0, t: 0, started: false, idle: true };
    this.nextIdle = this.pose.t + rand(5, 9);
    this.coughFx.flush = Math.min(1, this.coughFx.flush + 0.25 * Math.min(level, 3)); // blushes
    // Little "!" sparkle pops off his head
    if (this.anchors) {
      for (let i = 0; i < 4; i++) {
        this.fx.add({ x: this.anchors.head.x + rand(-6, 6), y: this.anchors.head.y - 8, vx: rand(-14, 14), vy: rand(-26, -12), life: rand(0.35, 0.6), color: pick(NEON), fade: 'twinkle' });
      }
    }
  }

  /** A color from the player's smoke palette (sick green when greened out, unless they picked a color). */
  private smoke(tier?: TierId) {
    const kind = this.look.smoke ?? 'classic';
    if (kind === 'classic') return pick(tier === 5 ? SICK_SMOKE : SMOKE);
    return pick(SMOKE_COLORS[kind] ?? SMOKE);
  }

  /** True while an action is playing or waiting. */
  get busy() {
    return (!!this.current && !this.current.idle) || this.queue.length > 0;
  }

  destroy() {
    removeTicker(this);
  }

  private enqueue(segs: Segment[], meter: number, big: boolean) {
    if (this.current?.idle) this.current = null; // drop the fidget, real action now
    this.queue.push({ segs, meter, big, seg: 0, t: 0, started: false });
  }

  /** Pick a random fidget for the current tier. */
  private startIdle(tier: TierId) {
    const [name, dur] = pick(IDLES[tier] ?? IDLES[0]);
    if (name === 'munchies') this.snack = pick(SNACKS);
    this.current = { segs: [{ name, dur }], meter: this.meter, big: false, seg: 0, t: 0, started: false, idle: true };
  }

  // ---------- Per-frame ----------

  tick(dt: number) {
    // Play faster if actions are piling up (rapid answers).
    const speed = this.queue.length > 0 ? 1.6 : 1;
    const pose = this.pose;
    pose.t += dt;
    const tier = tierIdFor(this.meter);
    pose.tier = tier;

    // ---- Idle baseline ----
    const breathPeriod = tier >= 2 ? 3.8 : 2.6;
    pose.bob = Math.sin((pose.t * Math.PI * 2) / breathPeriod) > 0 ? 1 : 0;
    const swayAmp = [0, 0, 0.4, 1.6, 2.2, 2.6, 1.2][tier];
    const swaySpeed = [1, 1, 0.8, 1.1, 0.9, 0.45, 0.7][tier];
    pose.sway = Math.sin(pose.t * swaySpeed) * swayAmp;
    pose.armT = 0;
    pose.mouth = 'idle';
    pose.lookX = 0;
    pose.lookY = 0;
    pose.headY = 0;
    pose.flame = false;
    pose.bubble = null;
    pose.bubbleK = 0;
    this.hop = 0;
    pose.ember = 0.22 + 0.1 * Math.sin(pose.t * 3.1) + (Math.random() < 0.05 ? 0.15 : 0);

    // Floating: drifts toward its target so it doesn't snap.
    let floatTarget = tier === 6 ? -6 + Math.sin(pose.t * 1.6) * 2 : 0;
    floatTarget -= this.astralBoost;
    this.floatY += (floatTarget - this.floatY) * Math.min(1, dt * 3);
    pose.floatY = this.floatY;

    // Blinking (eyes stay as they are at astral)
    if (pose.t > this.nextBlink) {
      this.blinkUntil = pose.t + 0.13;
      this.nextBlink = pose.t + rand(2.2, 5);
    }
    pose.blink = pose.t < this.blinkUntil;

    // Cough aftermath fades out
    this.coughFx.flush = Math.max(0, this.coughFx.flush - dt * 0.8);
    this.coughFx.shake = 0;

    // ---- Actions ----
    if (!this.current && this.queue.length) this.current = this.queue.shift()!;
    if (!this.current && pose.t > this.nextIdle) {
      this.startIdle(tier);
      this.nextIdle = pose.t + rand(4, 8);
    }
    if (this.current) this.runAction(this.current, dt * speed);
    pose.floatY = this.floatY - this.hop;
    // Nothing else steering the eyes: follow the pointer.
    if (this.gaze && pose.lookX === 0 && pose.lookY === 0 && tier < 5) {
      pose.lookX = this.gaze.x;
      pose.lookY = this.gaze.y;
    }

    pose.flush = this.coughFx.flush;
    pose.shake = this.coughFx.shake;

    // ---- Ambient effects ----
    this.ambient(dt, tier);
    this.fx.update(dt);

    this.render(tier);
  }

  private runAction(a: Action, dt: number) {
    const pose = this.pose;
    let seg = a.segs[a.seg];
    if (!a.started) {
      a.started = true;
      this.segStart(a, seg);
    }
    a.t += dt;
    while (a.t >= seg.dur) {
      a.t -= seg.dur;
      a.seg++;
      if (a.seg >= a.segs.length) {
        this.current = null;
        return;
      }
      seg = a.segs[a.seg];
      this.segStart(a, seg);
    }
    const p = a.t / seg.dur;
    const anchors = this.anchors;

    switch (seg.name) {
      case 'raise':
        pose.armT = p;
        break;
      case 'light': // flick the lighter, bowl starts to catch
        pose.armT = 1;
        pose.mouth = 'inhale';
        pose.flame = Math.sin(a.t * 30) > -0.6;
        pose.ember = 0.2 + p * 0.3;
        break;
      case 'inhale':
        pose.armT = 1;
        pose.mouth = 'inhale';
        pose.ember = 0.4 + p * 0.6 + Math.random() * 0.15; // ember flares as he pulls
        pose.blink = p > 0.3; // eyes close while pulling
        if (needsLighter(this.look.piece)) pose.flame = p < 0.85;
        // Bong water bubbling
        if (anchors?.chamber && Math.random() < dt * 40) {
          this.fx.add({
            x: anchors.chamber.x + rand(-2, 2), y: anchors.chamber.y + rand(0, 2), vx: rand(-2, 2), vy: rand(-14, -8),
            life: rand(0.2, 0.45), color: pick(['#ffffff', '#bfe9ff']), alpha: 1, fade: 'out',
          });
        }
        break;
      case 'pause':
        pose.armT = 1;
        pose.mouth = 'hold';
        pose.ember = 0.8;
        break;
      case 'lower':
        pose.armT = 1 - p;
        pose.mouth = 'hold';
        pose.ember = 0.9 - p * 0.5;
        break;
      case 'hold':
        pose.mouth = 'hold';
        pose.ember = 0.4;
        break;
      case 'exhale':
        pose.mouth = p < 0.75 ? 'exhale' : 'idle';
        if (anchors && p < 0.7) {
          // Pour out a cloud: more puffs for a double hit or a bong rip.
          const rate = a.big ? 2.2 : 1.2;
          if (Math.random() < rate * dt * 30) this.puff(anchors.mouth.x, anchors.mouth.y, a.big);
        }
        break;
      // ---------- Idle fidgets ----------
      case 'glance': // eyes dart left, then right
        pose.lookX = p < 0.4 ? -1 : p < 0.8 ? 1 : 0;
        break;
      case 'giggle': // shoulders bounce, can't stop laughing
        pose.mouth = 'laugh';
        pose.headY = Math.floor(a.t * 12) % 2 ? -1 : 0;
        pose.blink = true;
        break;
      case 'nod': // vibing to music in his head
        pose.headY = Math.floor(a.t * 5) % 2;
        if (anchors && Math.random() < dt * 2.5) {
          this.fx.add({
            x: anchors.head.x + rand(10, 16), y: anchors.head.y + 4, vx: rand(2, 6), vy: rand(-10, -6), life: 1.2,
            color: pick(NEON), alpha: 1, r0: 0.5, r1: 0.8, wob: 4,
          });
        }
        break;
      case 'yawn':
        pose.mouth = p > 0.15 && p < 0.85 ? 'yawn' : 'idle';
        pose.blink = p > 0.2 && p < 0.8;
        pose.headY = p > 0.2 && p < 0.8 ? -1 : 0;
        break;
      case 'munchies': // daydreaming about snacks
        pose.bubble = this.snack;
        pose.bubbleK = p < 0.2 ? p / 0.2 : p > 0.85 ? (1 - p) / 0.15 : 1;
        pose.lookX = 1;
        pose.lookY = -1;
        break;
      case 'dance': // little hop-sway dance
        pose.sway += Math.sin(a.t * 9) * 2;
        this.hop = Math.abs(Math.sin(a.t * 9)) * 2;
        pose.mouth = 'laugh';
        break;
      case 'zoneout': // stares into space, mouth hanging open, sparkles
        pose.lookY = -1;
        pose.mouth = p > 0.2 ? 'yawn' : 'idle';
        if (anchors && Math.random() < dt * 4) {
          this.fx.add({
            x: anchors.head.x + rand(-14, 14), y: anchors.head.y + rand(-2, 6), life: rand(0.6, 1.2), color: pick(NEON), fade: 'twinkle',
          });
        }
        break;
      case 'queasy': // greened out: cheeks puff like he's gonna hurl
        pose.mouth = Math.sin(a.t * 6) > 0 ? 'hold' : 'idle';
        this.coughFx.shake = Math.random() < 0.3 ? 1 : 0;
        if (anchors && Math.random() < dt * 6) {
          this.fx.add({
            x: anchors.head.x + rand(-10, 10), y: anchors.head.y + rand(4, 10), vy: rand(4, 10), life: 0.7, color: '#9fe3ff', alpha: 1,
          });
        }
        break;
      case 'cough': {
        // Three coughs: mouth pops open in bursts, body shakes, face reddens.
        const burst = (a.t % 0.45) / 0.45;
        const inBurst = burst < 0.45 && a.t < 1.3;
        pose.mouth = inBurst ? 'cough' : 'idle';
        this.coughFx.shake = inBurst ? 1 : 0;
        this.coughFx.flush = Math.min(1, this.coughFx.flush + dt * 2.5);
        if (inBurst && anchors && Math.random() < dt * 25) {
          this.fx.add({
            x: anchors.mouth.x + rand(-1, 3), y: anchors.mouth.y, vx: rand(4, 14), vy: rand(-6, 2),
            life: rand(0.5, 0.9), r0: 0.8, r1: 2.2, color: this.smoke(), alpha: 0.7, drag: 2,
          });
        }
        break;
      }
      case 'ascend': {
        // Special one-time astral animation: rise up, rainbow rings burst out.
        this.astralBoost = Math.sin(Math.min(1, p * 1.4) * Math.PI) * 10;
        pose.ember = 1;
        if (anchors && Math.random() < dt * 40) {
          const ang = rand(0, Math.PI * 2);
          const sp = rand(14, 30);
          this.fx.add({
            x: anchors.head.x, y: anchors.head.y + 16, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
            life: rand(0.8, 1.4), color: pick(NEON), alpha: 1, fade: 'out', r0: 0.5, r1: 1,
          });
        }
        if (p > 0.98) this.astralBoost = 0;
        break;
      }
    }
  }

  /** Fired once when a segment begins: sounds + meter changes. */
  private segStart(a: Action, seg: Segment) {
    if (seg.name === 'inhale') this.onEvent?.({ type: 'inhale', bong: isBong(this.look.piece) });
    if (seg.name === 'light') this.onEvent?.({ type: 'light' });
    if (seg.name === 'exhale') this.onEvent?.({ type: 'exhale', big: a.big });
    if (seg.name === 'cough') this.onEvent?.({ type: 'cough' });
    if (seg.name === 'ascend') this.onEvent?.({ type: 'astral' });
    if (seg.apply) {
      const prevTier = tierIdFor(this.meter);
      this.meter = a.meter;
      const tier = tierIdFor(this.meter);
      this.onEvent?.({ type: 'meter', meter: this.meter, tier, prevTier });
      // First time hitting 100: queue the one-time astral ascension next.
      if (this.meter >= METER.MAX && !this.astralDone) {
        this.astralDone = true;
        this.queue.unshift({ segs: ACTIONS.astral(), meter: this.meter, big: false, seg: 0, t: 0, started: false });
      }
    }
  }

  /** One exhaled smoke puff. */
  private puff(x: number, y: number, big: boolean) {
    this.fx.add({
      x: x + rand(-1, 2), y: y + rand(-1, 1),
      vx: rand(2, big ? 14 : 9), vy: rand(-16, -8),
      life: rand(1.8, big ? 3.6 : 2.8),
      r0: rand(1, 2), r1: rand(big ? 5 : 3.5, big ? 8 : 6),
      color: isVape(this.look.piece) && (this.look.smoke ?? 'classic') === 'classic' ? pick(['#ffffff', '#f4f2ff']) : this.smoke(tierIdFor(this.meter)),
      alpha: rand(0.55, 0.85), wob: rand(2, 5), drag: 0.35,
    });
  }

  /** Always-on effects: ember wisp, tier haze, sparkles, stars. */
  private ambient(dt: number, tier: TierId) {
    const a = this.anchors;
    if (!a) return;
    // Thin smoke wisp curling off the ember
    this.wispTimer -= dt;
    if (this.wispTimer <= 0 && a.wisp) {
      this.wispTimer = 0.16;
      this.fx.add({
        x: a.ember.x, y: a.ember.y, vx: rand(-1, 1), vy: rand(-9, -6), life: rand(1.2, 1.9),
        color: this.smoke(), alpha: 0.55, wob: 4,
      });
    }
    // Haze hanging around once you're lifted
    const want = HAZE_BY_TIER[tier];
    const have = this.fx.count((p) => p.fade === 'inout' && p.r0 > 2);
    if (have < want && Math.random() < dt * 3) {
      this.fx.add({
        x: rand(6, SPRITE_W - 6), y: rand(10, SPRITE_H - 14), vx: rand(-2, 2), vy: rand(-2.5, -0.5),
        life: rand(4, 7), r0: rand(3, 5), r1: rand(6, 9), color: this.smoke(tier),
        alpha: tier >= 4 ? 0.22 : 0.16, fade: 'inout', wob: 1.5,
      });
    }
    // Floating sparkles when cooked+
    if (tier === 4 || tier === 6) {
      this.sparkTimer -= dt;
      if (this.sparkTimer <= 0) {
        this.sparkTimer = tier === 6 ? 0.08 : 0.16;
        this.fx.add({
          x: rand(2, SPRITE_W - 2), y: rand(20, SPRITE_H), vx: rand(-3, 3), vy: rand(-10, -4),
          life: rand(1.5, 3), color: pick(NEON), alpha: 1, fade: 'twinkle', wob: 3,
        });
      }
    }
    // Astral: background stars
    if (tier === 6 && Math.random() < dt * 6) {
      this.fx.add({
        x: rand(0, SPRITE_W), y: rand(0, SPRITE_H - 10), life: rand(1, 2.5), color: '#ffffff',
        fade: 'twinkle', layer: 'back',
      });
    }
  }

  // ---------- Rendering ----------

  private render(tier: TierId) {
    const ctx = this.bctx;
    ctx.globalAlpha = 1;
    this.drawBackdrop(tier);
    this.painter.ox = 0;
    this.painter.oy = 0;
    this.fx.draw(this.painter, 'back');
    this.anchors = drawCharacter(this.painter, this.look, this.pose);
    this.painter.ox = 0;
    this.painter.oy = 0;
    this.fx.draw(this.painter, 'front');

    const out = this.canvas.getContext('2d')!;
    out.imageSmoothingEnabled = false;
    out.drawImage(this.buf, 0, 0, this.canvas.width, this.canvas.height);
  }

  /** Background changes with the tier: dark → color shifting → psychedelic. */
  private drawBackdrop(tier: TierId) {
    const ctx = this.bctx;
    const t = this.pose.t;
    if (tier <= 2) {
      ctx.fillStyle = ['#151022', '#161226', '#18142c'][tier];
      ctx.fillRect(0, 0, SPRITE_W, SPRITE_H);
    } else if (tier === 3) {
      // Baked: slow color shift
      ctx.fillStyle = `hsl(${(t * 14) % 360} 38% 14%)`;
      ctx.fillRect(0, 0, SPRITE_W, SPRITE_H);
    } else if (tier === 4) {
      // Cooked: banded color wash drifting down
      for (let y = 0; y < SPRITE_H; y += 4) {
        ctx.fillStyle = `hsl(${(t * 30 + y * 2.5) % 360} 45% 16%)`;
        ctx.fillRect(0, y, SPRITE_W, 4);
      }
    } else if (tier === 5) {
      // Greened out: sickly green, the whole room slowly spinning
      const d = this.img.data;
      const cx = SPRITE_W / 2;
      const cy = SPRITE_H / 2 - 4;
      for (let y = 0; y < SPRITE_H; y++) {
        for (let x = 0; x < SPRITE_W; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const ang = Math.atan2(dy, dx);
          const spiral = Math.sin(ang * 2 + dist * 0.25 - t * 1.6) > 0.35 ? 1 : 0;
          const [r, g, b] = hsl(105 + Math.sin(t * 0.7) * 15, 0.45, 0.13 + spiral * 0.05);
          const i = (y * SPRITE_W + x) * 4;
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = 255;
        }
      }
      ctx.putImageData(this.img, 0, 0);
    } else {
      // Astral: swirling psychedelic rings, written straight into pixels
      const d = this.img.data;
      const cx = SPRITE_W / 2;
      const cy = SPRITE_H / 2 - 6;
      for (let y = 0; y < SPRITE_H; y++) {
        for (let x = 0; x < SPRITE_W; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const ang = Math.atan2(dy, dx);
          // ang * 6/PI wraps cleanly at ±PI (no seam): exactly 12 bands per turn.
          const band = Math.floor((((dist * 0.55 - t * 3 + (ang * 6) / Math.PI) % 12) + 12) % 12);
          const hue = ((band * 30 + t * 40) % 360 + 360) % 360;
          const [r, g, b] = hsl(hue, 0.75, 0.3 - Math.min(0.12, dist / 400));
          const i = (y * SPRITE_W + x) * 4;
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = 255;
        }
      }
      ctx.putImageData(this.img, 0, 0);
    }
  }
}

/** HSL (h in degrees, s/l 0..1) → RGB 0..255. */
function hsl(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
