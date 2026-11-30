/**
 * Procedural pixel-art stoner. Everything is drawn with rectangles on a
 * 64x72 logical canvas, so there are no image assets. `drawCharacter` is a pure
 * function of (look, pose): the animation system in Character.ts only
 * changes the pose numbers over time.
 */
import { LOOKS, type TierId } from '../../../shared/config';
import type { PlayerLook } from '../../../shared/types';
import { Painter, darken, lighten, mix } from './paint';

export const SPRITE_W = 64;
export const SPRITE_H = 72;

/** Everything that varies frame to frame. */
export interface Pose {
  /** Seconds since the character was created. */
  t: number;
  tier: TierId;
  /** Upper-body vertical offset (breathing). */
  bob: number;
  /** Upper-body horizontal offset (swaying when baked). */
  sway: number;
  /** Whole-body vertical offset (negative = floating). */
  floatY: number;
  /** Joint arm: 0 = resting at side, 1 = joint at the lips. */
  armT: number;
  mouth: 'idle' | 'inhale' | 'hold' | 'exhale' | 'cough';
  /** 0..1 how much the ember glows. */
  ember: number;
  blink: boolean;
  /** Pixel shake while coughing. */
  shake: number;
  /** 0..1 red-faced from coughing. */
  flush: number;
}

export const defaultPose = (): Pose => ({
  t: 0, tier: 0, bob: 0, sway: 0, floatY: 0, armT: 0, mouth: 'idle', ember: 0.2, blink: false, shake: 0, flush: 0,
});

/** Points other systems need (smoke comes out of the mouth, wisps from the ember). */
export interface Anchors {
  mouth: { x: number; y: number };
  ember: { x: number; y: number };
  head: { x: number; y: number };
}

// Fixed palette.
const OUT = '#1b1226';
const PANTS = '#2e3150';
const SHOE = '#f1f1f6';
const SOLE = '#8f8fa8';
const PAPER = '#f3ead8';
const CRUTCH = '#d4a65e';
const ASH = '#77737f';
const EYE_WHITE = '#f6f6f6';
const PUPIL = '#14101c';
const RED_EYE = '#ff9b9b';
const VEIN = '#e23b3b';
const MOUTH = '#3a1020';
const TONGUE = '#ff6f91';
const BLUSH = '#ff8fb0';
const LIP = '#b0306a';

/** Hats that leave the top of the head (and the hair) visible. */
const SHOWS_HAIR = new Set<PlayerLook['hat']>(['none', 'headband', 'flowers', 'halo', 'headphones', 'bow', 'party']);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Draw the character. Returns anchor points in logical canvas coordinates.
 */
export function drawCharacter(p: Painter, look: PlayerLook, pose: Pose): Anchors {
  const hoodie = LOOKS.COLORS[look.color] ?? LOOKS.COLORS[0];
  const hoodShade = darken(hoodie, 0.32);
  const hoodLight = lighten(hoodie, 0.25);
  const baseSkin = LOOKS.SKINS[look.skin] ?? LOOKS.SKINS[0];
  const skin = pose.flush > 0 ? mix(baseSkin, '#ff5a5a', pose.flush * 0.45) : baseSkin;
  const skinShade = darken(skin, 0.18);
  const hair = LOOKS.HAIRS[look.hair] ?? LOOKS.HAIRS[0];
  const girl = look.build === 'girl';

  const shakeX = pose.shake ? Math.round((Math.random() - 0.5) * 2 * pose.shake) : 0;
  const baseX = 0;
  const baseY = Math.round(pose.floatY);

  // ---- Ground shadow (stays on the floor; shrinks when floating) ----
  p.ox = 0;
  p.oy = 0;
  const lift = Math.min(1, -pose.floatY / 10);
  p.alpha(0.35 * (1 - lift * 0.7));
  const sw = Math.round(lerp(28, 14, lift));
  p.round(32 - sw / 2, 67, sw, 3, '#000000', 1);
  p.alpha(1);

  // ---- Legs + shoes (no sway, so the upper body sways over planted feet) ----
  p.ox = baseX + shakeX;
  p.oy = baseY;
  p.orect(21, 63, 9, 3, SHOE, OUT);
  p.orect(34, 63, 9, 3, SHOE, OUT);
  p.rect(21, 65, 9, 1, SOLE);
  p.rect(34, 65, 9, 1, SOLE);
  p.orect(23, 56, 7, 7, PANTS, OUT);
  p.orect(34, 56, 7, 7, PANTS, OUT);
  p.rect(28, 56, 2, 7, darken(PANTS, 0.25));
  p.rect(39, 56, 2, 7, darken(PANTS, 0.25));

  // ---- Upper body offset ----
  const ux = baseX + Math.round(pose.sway) + shakeX;
  const uy = baseY + Math.round(pose.bob);
  p.ox = ux;
  p.oy = uy;

  // Hips
  p.orect(22, 53, 20, 4, PANTS, OUT);

  // Left arm (resting, behind torso edge)
  p.orect(16, 39, 5, 13, hoodie, OUT);
  p.rect(16, 39, 1, 13, hoodLight);
  p.rect(16, 49, 5, 2, hoodShade); // cuff
  p.orect(16, 52, 5, 3, skin, OUT);

  // Torso (hoodie)
  p.oround(20, 36, 24, 19, hoodie, OUT, 2);
  p.rect(21, 38, 2, 15, hoodLight);
  p.rect(40, 38, 3, 16, hoodShade);
  p.rect(20, 52, 24, 2, hoodShade); // waistband
  // Kangaroo pocket
  p.rect(26, 45, 12, 6, hoodShade);
  p.rect(27, 46, 10, 5, darken(hoodie, 0.18));
  // Hood collar + drawstrings
  p.rect(25, 35, 14, 3, hoodShade);
  p.rect(29, 37, 1, 5, '#f1f1f6');
  p.rect(34, 37, 1, 5, '#f1f1f6');
  p.px(29, 42, '#d0d0e0');
  p.px(34, 42, '#d0d0e0');

  // ---- Head (a touch more sway when baked so it lolls) ----
  const headSway = pose.tier >= 3 ? Math.round(pose.sway * 0.5) : 0;
  p.ox = ux + headSway;
  if (girl) {
    // Long hair falling behind the head and over the shoulders
    p.oround(17, 10, 30, 33, hair, OUT, 5);
    p.rect(18, 16, 1, 22, lighten(hair, 0.18));
    p.rect(44, 16, 2, 24, darken(hair, 0.2));
    for (const x of [18, 23, 39, 44]) p.px(x, 43, hair); // uneven ends
    p.px(20, 43, OUT);
    p.px(42, 43, OUT);
  } else {
    // Ears
    p.orect(19, 21, 2, 5, skin, OUT);
    p.orect(43, 21, 2, 5, skin, OUT);
    p.px(19, 23, skinShade);
    p.px(44, 23, skinShade);
  }
  // Face
  p.oround(21, 12, 22, 22, skin, OUT, 3);
  p.rect(39, 15, 3, 17, skinShade); // side shading

  // Hair (most hats cover the top)
  drawHair(p, look.hat, hair, girl);

  // Nose
  p.rect(31, 25, 2, 1, skinShade);
  p.px(32, 26, skinShade);

  // Cheeks puffed while holding a hit in
  if (pose.mouth === 'hold') {
    p.orect(19, 27, 2, 3, skin, OUT);
    p.orect(43, 27, 2, 3, skin, OUT);
  }

  // Blush when cooked or coughing
  if (pose.tier >= 4 || pose.flush > 0.3) {
    p.alpha(0.7);
    p.rect(23, 26, 3, 1, BLUSH);
    p.rect(38, 26, 3, 1, BLUSH);
    p.alpha(1);
  }

  drawEyes(p, pose, skin, skinShade, hair, girl);
  drawMouth(p, pose, girl);
  drawHat(p, look.hat, pose.t);

  // ---- Joint arm (in front of everything) ----
  p.ox = ux;
  const a = easeInOut(pose.armT);
  const shoulder = { x: 43, y: 39 };
  const elbow = { x: lerp(46, 49, a), y: lerp(46, 35, a) };
  const hand = { x: lerp(47, 39, a), y: lerp(52, 29, a) };
  // Sleeve: outline pass then color pass
  p.line(shoulder.x, shoulder.y, elbow.x, elbow.y, OUT, 6);
  p.line(elbow.x, elbow.y, hand.x, hand.y, OUT, 5);
  p.line(shoulder.x, shoulder.y, elbow.x, elbow.y, hoodie, 4);
  p.line(elbow.x, elbow.y, hand.x, hand.y, hoodie, 3);
  p.line(elbow.x + 1, elbow.y, elbow.x + 1, elbow.y + 1, hoodShade, 1);

  // Joint: filter end near the fingers, lit end pointing away
  const jA = { x: hand.x + lerp(-1, -4, a), y: hand.y };
  const jB = { x: hand.x + lerp(7, 5, a), y: hand.y + lerp(-3, 0, a) };
  p.line(jA.x, jA.y, jB.x, jB.y, OUT, 2);
  p.line(jA.x, jA.y - 0.5, jB.x, jB.y - 0.5, PAPER, 1);
  p.px(jA.x, jA.y - 0.5, CRUTCH);
  p.px(jB.x - 1, jB.y - 0.5, ASH);

  // Hand pinching it
  p.disc(hand.x, hand.y + 1, 2.4, OUT);
  p.disc(hand.x, hand.y + 1, 1.6, skin);
  p.px(hand.x + 1, hand.y + 2, darken(skin, 0.12));

  // Ember + glow
  const e = Math.max(0, Math.min(1, pose.ember));
  const ember = { x: Math.round(jB.x), y: Math.round(jB.y - 0.5) };
  if (e > 0.05) {
    p.alpha(0.18 + e * 0.35);
    p.disc(ember.x, ember.y, 1 + e * 2.6, '#ff9d2e');
    p.alpha(1);
  }
  p.px(ember.x, ember.y, e > 0.55 ? '#fff3a0' : '#ff5a00');
  p.px(ember.x + 1, ember.y, e > 0.3 ? '#ffb347' : '#c43d00');

  return {
    mouth: { x: 32 + ux + headSway, y: 29 + uy },
    ember: { x: ember.x + ux + 1, y: ember.y + uy - 1 },
    head: { x: 32 + ux + headSway, y: 12 + uy },
  };
}

// ---------- Face ----------

function drawEyes(p: Painter, pose: Pose, skin: string, skinShade: string, hair: string, girl: boolean) {
  const lid = darken(skin, 0.1);
  const eyes = [25, 35];

  // Coughing: squeezed shut > <
  if (pose.mouth === 'cough') {
    for (const [i, x] of eyes.entries()) {
      const dir = i === 0 ? 1 : -1;
      const x0 = i === 0 ? x : x + 3;
      p.px(x0, 20, OUT);
      p.px(x0 + dir, 21, OUT);
      p.px(x0 + dir * 2, 22, OUT);
      p.px(x0 + dir, 23, OUT);
      p.px(x0, 24, OUT);
    }
    return;
  }

  for (const x of eyes) {
    // Eyebrows (raised a little when sober, droopy when cooked)
    const browY = pose.tier >= 3 ? 19 : 18;
    p.rect(x, browY, 4, 1, darken(hair, 0.15));
    if (girl) {
      // Lashes flick out at the outer corners
      const lashY = [20, 21, 21, 22, 23, 20][pose.tier];
      const ox = x === eyes[0] ? x - 1 : x + 4;
      p.px(ox, lashY, OUT);
      p.px(ox + (x === eyes[0] ? -1 : 1), lashY - 1, OUT);
    }

    if (pose.blink && pose.tier < 5) {
      p.rect(x, 22, 4, 1, OUT);
      continue;
    }

    switch (pose.tier) {
      case 0: // Sober: wide open
        p.rect(x, 20, 4, 4, EYE_WHITE);
        p.rect(x + 1, 21, 2, 2, PUPIL);
        p.px(x + 1, 21, '#ffffff');
        break;
      case 1: // Buzzed: half-lidded
        p.rect(x, 20, 4, 1, lid);
        p.rect(x, 21, 4, 1, OUT);
        p.rect(x, 22, 4, 2, EYE_WHITE);
        p.rect(x + 1, 22, 2, 2, PUPIL);
        break;
      case 2: // Lifted: red, half-lidded, bags
        p.rect(x, 20, 4, 1, lid);
        p.rect(x, 21, 4, 1, OUT);
        p.rect(x, 22, 4, 2, RED_EYE);
        p.px(x, 23, VEIN);
        p.px(x + 3, 22, VEIN);
        p.rect(x + 1, 22, 2, 2, PUPIL);
        p.rect(x, 24, 4, 1, skinShade);
        break;
      case 3: // Baked: heavy squint
        p.rect(x, 20, 4, 2, lid);
        p.rect(x, 22, 4, 1, OUT);
        p.rect(x, 23, 4, 1, RED_EYE);
        p.rect(x + 1, 23, 2, 1, PUPIL);
        p.rect(x, 24, 4, 1, skinShade);
        break;
      case 4: // Cooked: barely open slits, droopy, one lower than the other
        {
          const droop = x === 25 ? 0 : 1;
          p.rect(x, 20, 4, 3 + droop, lid);
          p.rect(x, 23 + droop, 4, 1, OUT);
          p.px(x + 1, 24 + droop, VEIN);
          p.px(x + 2, 24 + droop, RED_EYE);
          p.rect(x, 25, 4, 1, skinShade);
        }
        break;
      case 5: // Astral: glowing third-dimension eyes
        {
          const hue = (pose.t * 120 + x * 8) % 360;
          p.ctx.save();
          p.alpha(0.45);
          p.disc(x + 1.5, 21.5, 3.2, `hsl(${hue} 100% 70%)`);
          p.alpha(1);
          p.ctx.restore();
          p.rect(x, 20, 4, 4, `hsl(${hue} 100% 80%)`);
          p.rect(x + 1, 21, 2, 2, '#ffffff');
        }
        break;
    }
  }
}

function drawMouth(p: Painter, pose: Pose, girl: boolean) {
  const line = girl ? LIP : OUT;
  switch (pose.mouth) {
    case 'inhale': // puckered on the joint
      p.rect(30, 28, 4, 3, OUT);
      p.rect(31, 29, 2, 1, MOUTH);
      return;
    case 'hold': // lips pressed, cheeks puffed (drawn earlier)
      p.rect(30, 29, 4, 1, OUT);
      return;
    case 'exhale': // "O" blowing smoke
      p.rect(29, 28, 6, 4, OUT);
      p.rect(30, 29, 4, 2, MOUTH);
      return;
    case 'cough':
      p.rect(28, 27, 8, 5, OUT);
      p.rect(29, 28, 6, 3, MOUTH);
      p.rect(30, 30, 4, 1, TONGUE);
      return;
  }

  switch (pose.tier) {
    case 0: // neutral
      p.rect(29, 29, 6, 1, line);
      break;
    case 1: // slight smile
      p.rect(30, 30, 4, 1, line);
      p.px(29, 29, line);
      p.px(34, 29, line);
      break;
    case 2: // easy smile
      p.rect(29, 30, 6, 1, line);
      p.px(28, 29, line);
      p.px(35, 29, line);
      break;
    case 3: // lazy lopsided grin
      p.px(28, 29, line);
      p.rect(29, 30, 6, 1, line);
      p.px(35, 29, line);
      p.px(36, 28, line);
      break;
    case 4: // big dopey grin with teeth and tongue
    case 5:
      p.rect(26, 27, 12, 1, OUT);
      p.rect(27, 28, 10, 4, OUT);
      p.rect(28, 28, 8, 1, '#ffffff');
      p.rect(28, 29, 8, 2, MOUTH);
      p.rect(31, 30, 3, 1, TONGUE);
      p.px(25, 26, OUT);
      p.px(38, 26, OUT);
      break;
  }
}

// ---------- Hair + hats ----------

function drawHair(p: Painter, hat: PlayerLook['hat'], hair: string, girl: boolean) {
  if (SHOWS_HAIR.has(hat)) {
    if (girl) {
      // Full top with a side-swept fringe
      p.round(20, 8, 24, 8, hair, 3);
      p.rect(22, 15, 17, 1, hair);
      p.rect(22, 16, 12, 1, hair);
      p.rect(22, 17, 7, 1, hair);
      p.rect(22, 18, 3, 1, hair);
      p.rect(27, 9, 8, 1, lighten(hair, 0.2));
    } else {
      // Messy top
      p.round(20, 9, 24, 7, hair, 2);
      for (const [x, h] of [[21, 3], [24, 4], [27, 2], [30, 3], [33, 2], [36, 4], [40, 3]] as const) p.rect(x, 15, 2, h - 1, hair);
      p.rect(22, 8, 3, 1, hair);
      p.rect(30, 7, 2, 2, hair);
      p.rect(37, 8, 3, 1, hair);
    }
  } else {
    // Bangs peeking under the hat
    for (const x of girl ? [22, 24, 26, 37, 39] : [22, 25, 36, 39]) p.rect(x, 16, 2, girl ? 3 : 2, hair);
  }
  if (girl) {
    // Locks framing the face
    p.rect(21, 16, 2, 15, hair);
    p.rect(41, 16, 2, 15, hair);
    p.px(23, 17, hair);
    p.px(40, 17, hair);
  } else {
    // Sideburns
    p.rect(21, 16, 1, 6, hair);
    p.rect(42, 16, 1, 6, hair);
  }
}

/** Pixel triangle pointing up, centered on cx (used for crown points, cones, party hats). */
function spike(p: Painter, cx: number, top: number, h: number, c: string, slope = 0.5) {
  for (let r = 0; r < h; r++) {
    const half = Math.floor(r * slope);
    p.rect(cx - half - 1, top + r, half * 2 + 3, 1, OUT);
    if (r > 0) p.rect(cx - half, top + r, half * 2 + 1, 1, c);
  }
}

function drawHat(p: Painter, hat: PlayerLook['hat'], t: number) {
  switch (hat) {
    case 'beanie': {
      const c = '#ff4d6d';
      p.oround(20, 6, 24, 10, c, OUT, 3);
      p.rect(19, 13, 26, 4, OUT);
      p.rect(20, 14, 24, 2, darken(c, 0.25));
      for (let x = 21; x < 44; x += 2) p.px(x, 14, darken(c, 0.4));
      p.rect(23, 7, 3, 2, lighten(c, 0.25));
      p.disc(32, 4, 2.6, OUT);
      p.disc(32, 4, 1.8, '#f1f1f6');
      break;
    }
    case 'cap': {
      const c = '#3f6bff';
      p.oround(21, 7, 22, 9, c, OUT, 3);
      p.rect(23, 8, 3, 3, lighten(c, 0.3));
      p.rect(17, 15, 30, 3, OUT);
      p.rect(18, 16, 28, 1, darken(c, 0.35));
      p.rect(30, 9, 4, 3, '#ffd23f'); // logo
      p.px(31, 10, OUT);
      break;
    }
    case 'bucket': {
      const c = '#c2a36b';
      p.oround(23, 6, 18, 8, c, OUT, 2);
      p.round(16, 13, 32, 5, OUT, 2);
      p.round(17, 14, 30, 3, darken(c, 0.18), 1);
      p.rect(23, 11, 18, 2, '#5c8a3a'); // band
      break;
    }
    case 'headband': {
      const c = '#ff3b3b';
      p.rect(20, 14, 24, 3, OUT);
      p.rect(21, 15, 22, 1, c);
      p.rect(44, 15, 3, 1, c);
      p.px(46, 16, c);
      p.px(47, 17, c);
      p.px(45, 17, c);
      p.px(46, 18, c);
      break;
    }
    case 'wizard': {
      const c = '#6a3dbd';
      for (let row = 0; row <= 13; row++) {
        const half = Math.round(row * 0.95);
        const tipLean = Math.round((13 - row) * 0.35);
        p.rect(32 - half - 1 + tipLean, row, half * 2 + 2, 1, OUT);
        if (row > 0) p.rect(32 - half + tipLean, row, half * 2, 1, c);
      }
      p.rect(16, 13, 32, 4, OUT);
      p.rect(17, 14, 30, 2, darken(c, 0.25));
      // twinkling stars
      const tw = Math.sin(t * 3) > 0;
      p.px(30, 8, tw ? '#ffd23f' : '#fff6b0');
      p.px(35, 11, '#ffd23f');
      p.px(27, 11, tw ? '#fff6b0' : '#ffd23f');
      p.px(33, 5, '#ffd23f');
      break;
    }
    case 'flowers': {
      p.rect(20, 14, 24, 2, '#3c8d2f');
      const flowers: [number, string][] = [[21, '#ff6ec7'], [26, '#ffd23f'], [31, '#ffffff'], [36, '#b388ff'], [41, '#ff7a3f']];
      for (const [x, c] of flowers) {
        p.rect(x, 12, 3, 3, OUT);
        p.px(x + 1, 12, c);
        p.px(x, 13, c);
        p.px(x + 2, 13, c);
        p.px(x + 1, 14, c);
        p.px(x + 1, 13, '#ffd23f');
      }
      break;
    }
    case 'crown': {
      const g = '#ffd23f';
      for (const x of [23, 32, 41]) spike(p, x, 5, 8, g, 0.45);
      p.orect(21, 12, 22, 4, g, OUT);
      p.rect(21, 12, 22, 1, lighten(g, 0.35));
      p.px(23, 13, '#ff4d6d');
      p.px(32, 13, '#3fd0ff');
      p.px(41, 13, '#39ff14');
      p.px(32, 6, Math.sin(t * 4) > 0.6 ? '#ffffff' : g); // glint
      break;
    }
    case 'cowboy': {
      const c = '#8b5a2b';
      p.oround(23, 4, 18, 10, c, OUT, 3);
      p.rect(31, 4, 2, 3, darken(c, 0.3)); // pinch dent
      p.rect(23, 11, 18, 2, '#2b1a10');
      p.round(12, 13, 40, 4, OUT, 2);
      p.round(13, 14, 38, 2, darken(c, 0.12), 1);
      p.rect(11, 11, 2, 3, OUT); // curled brim edges
      p.rect(51, 11, 2, 3, OUT);
      p.px(12, 12, c);
      p.px(51, 12, c);
      p.rect(25, 6, 2, 4, lighten(c, 0.2));
      break;
    }
    case 'tophat': {
      const c = '#2b2540';
      p.orect(24, 0, 16, 13, c, OUT);
      p.rect(26, 1, 1, 9, lighten(c, 0.3));
      p.rect(24, 9, 16, 3, '#ff4d6d');
      p.rect(17, 13, 30, 3, OUT);
      p.rect(18, 14, 28, 1, lighten(c, 0.15));
      break;
    }
    case 'propeller': {
      p.oround(21, 8, 22, 8, '#ff4d6d', OUT, 3);
      p.rect(32, 8, 11, 8, '#ffd23f');
      p.rect(42, 10, 1, 6, OUT);
      p.rect(30, 8, 4, 8, '#3fd0ff');
      p.rect(19, 15, 26, 2, OUT);
      p.rect(31, 4, 2, 4, OUT);
      const w = Math.max(1, Math.round(Math.abs(Math.cos(t * 22)) * 8));
      p.rect(32 - w, 3, w, 2, '#3fd0ff');
      p.rect(32, 3, w, 2, '#39ff14');
      p.px(32, 3, OUT);
      break;
    }
    case 'party': {
      const c = '#b388ff';
      // Tilted cone sitting on the messy hair
      for (let r = 0; r < 12; r++) {
        const half = Math.floor(r * 0.42);
        const cx = 37 - Math.floor(r * 0.25);
        p.rect(cx - half - 1, 1 + r, half * 2 + 3, 1, OUT);
        if (r > 0) p.rect(cx - half, 1 + r, half * 2 + 1, 1, r % 4 === 2 ? '#ffd23f' : c);
      }
      p.disc(37, 1, 1.6, '#ff6ec7');
      p.px(37, 0, '#ffffff');
      break;
    }
    case 'viking': {
      const m = '#9aa0b4';
      // Horns first so the helmet overlaps their roots
      p.line(21, 11, 16, 7, OUT, 4);
      p.line(16, 7, 15, 1, OUT, 3);
      p.line(43, 11, 48, 7, OUT, 4);
      p.line(48, 7, 49, 1, OUT, 3);
      p.line(21, 11, 16, 7, '#f3ead8', 2);
      p.line(16, 7, 15, 2, '#f3ead8', 1);
      p.line(43, 11, 48, 7, '#f3ead8', 2);
      p.line(48, 7, 49, 2, '#f3ead8', 1);
      p.oround(21, 6, 22, 10, m, OUT, 4);
      p.rect(24, 7, 3, 3, lighten(m, 0.35));
      p.rect(20, 13, 24, 3, OUT);
      p.rect(21, 14, 22, 1, '#c68642');
      for (const x of [23, 28, 33, 38]) p.px(x, 14, '#ffd23f');
      p.rect(31, 13, 2, 7, OUT); // nose guard
      p.rect(31, 14, 2, 5, m);
      break;
    }
    case 'halo': {
      const y = 3 + Math.round(Math.sin(t * 2) * 0.8);
      p.alpha(0.3);
      p.round(22, y - 1, 20, 6, '#fff6b0', 3);
      p.alpha(1);
      p.rect(26, y, 12, 1, '#ffd23f');
      p.rect(26, y + 3, 12, 1, '#ffd23f');
      p.rect(24, y + 1, 2, 2, '#ffd23f');
      p.rect(38, y + 1, 2, 2, '#ffd23f');
      p.px(28, y, '#ffffff');
      break;
    }
    case 'chef': {
      const w = '#f4f4f4';
      p.disc(25, 5, 4.5, OUT);
      p.disc(32, 3, 5.5, OUT);
      p.disc(39, 5, 4.5, OUT);
      p.disc(25, 5, 3.5, w);
      p.disc(32, 3, 4.5, w);
      p.disc(39, 5, 3.5, w);
      p.orect(23, 7, 18, 9, w, OUT);
      p.rect(23, 12, 18, 4, '#e4e2ee');
      p.rect(29, 7, 1, 5, '#d6d1e6');
      p.rect(35, 7, 1, 5, '#d6d1e6');
      break;
    }
    case 'cone': {
      const o = '#ff7a3f';
      spike(p, 32, 0, 14, o, 0.62);
      p.rect(28, 5, 9, 2, '#ffffff');
      p.rect(26, 9, 13, 2, '#ffffff');
      p.rect(17, 13, 30, 4, OUT);
      p.rect(18, 14, 28, 2, darken(o, 0.15));
      break;
    }
    case 'frog': {
      const g = '#5cc94a';
      p.oround(20, 6, 24, 10, g, OUT, 4);
      p.rect(22, 7, 3, 3, lighten(g, 0.3));
      for (const x of [25, 39]) {
        p.disc(x, 5, 3.4, OUT);
        p.disc(x, 5, 2.6, '#ffffff');
        p.rect(x - 1, 4, 2, 2, OUT);
      }
      p.rect(27, 12, 10, 1, OUT); // little smile
      p.px(26, 11, OUT);
      p.px(37, 11, OUT);
      p.rect(19, 14, 26, 3, OUT);
      p.rect(20, 15, 24, 1, darken(g, 0.25));
      break;
    }
    case 'headphones': {
      const c = '#ff4d6d';
      p.rect(20, 6, 24, 3, OUT);
      p.rect(21, 7, 22, 1, '#2b2540');
      p.rect(18, 7, 3, 12, OUT);
      p.rect(43, 7, 3, 12, OUT);
      p.orect(15, 18, 6, 10, c, OUT);
      p.orect(43, 18, 6, 10, c, OUT);
      p.rect(15, 18, 1, 10, lighten(c, 0.3));
      p.rect(48, 18, 1, 10, darken(c, 0.3));
      // music notes drifting off
      const n = (t * 0.8) % 1;
      p.alpha(1 - n);
      p.rect(50, Math.round(15 - n * 10), 1, 3, '#ffd23f');
      p.px(49, Math.round(17 - n * 10), '#ffd23f');
      p.alpha(1);
      break;
    }
    case 'mushroom': {
      const r = '#ff4d6d';
      p.oround(14, 3, 36, 11, r, OUT, 5);
      p.rect(18, 4, 4, 2, lighten(r, 0.3));
      p.disc(22, 8, 1.6, '#ffffff');
      p.disc(32, 6, 2.2, '#ffffff');
      p.disc(42, 9, 1.6, '#ffffff');
      p.disc(28, 11, 1, '#ffffff');
      p.disc(37, 11, 1, '#ffffff');
      p.rect(16, 14, 32, 3, OUT);
      p.rect(17, 14, 30, 2, '#f3ead8');
      break;
    }
    case 'bow': {
      const c = '#ff6ec7';
      p.orect(33, 6, 5, 6, c, OUT);
      p.orect(42, 6, 5, 6, c, OUT);
      p.orect(38, 7, 4, 4, darken(c, 0.25), OUT);
      p.px(34, 7, lighten(c, 0.4));
      p.px(43, 7, lighten(c, 0.4));
      break;
    }
    case 'none':
      break;
  }
}

function easeInOut(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
