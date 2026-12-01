/**
 * Pure scoring + high-meter rules. Used by solo mode (client) and
 * multiplayer (server) so both play by exactly the same rules.
 */
import { METER, SCORING, TIERS, TIMING, type TierId } from './config';
import type { AnswerOutcome, AnswerResult } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Which tier a meter value falls into. */
export function tierFor(meter: number): (typeof TIERS)[number] {
  let tier: (typeof TIERS)[number] = TIERS[0];
  for (const t of TIERS) if (meter >= t.min) tier = t;
  return tier;
}

export function tierIdFor(meter: number): TierId {
  return tierFor(meter).id;
}

/** Streak multiplier for the given streak length (after counting this answer). */
export function streakMultiplier(streak: number): number {
  if (streak < SCORING.STREAK_THRESHOLD) return 1;
  const extra = streak - SCORING.STREAK_THRESHOLD;
  return Math.min(SCORING.STREAK_MULTIPLIER_MAX, SCORING.STREAK_MULTIPLIER_START + extra * SCORING.STREAK_MULTIPLIER_STEP);
}

/**
 * Score one answer.
 * @param outcome     correct / wrong / timeout
 * @param msLeft      time remaining when answered (0..question duration)
 * @param prevStreak  correct answers in a row before this one
 * @param meter       high meter before this answer
 * @param opts.totalMs question length (Lightning questions are shorter)
 * @param opts.bonus   event point multiplier (Paranoia 1.5x, Lightning 2x)
 */
export function scoreAnswer(
  outcome: AnswerOutcome,
  msLeft: number,
  prevStreak: number,
  meter: number,
  opts: { totalMs?: number; bonus?: number } = {},
): AnswerResult {
  const totalMs = opts.totalMs ?? TIMING.QUESTION_SECONDS * 1000;
  if (outcome !== 'correct') {
    return {
      outcome,
      points: 0,
      speedBonus: 0,
      multiplier: 1,
      streak: 0,
      streakHit: false,
      meterBefore: meter,
      meterAfter: clamp(meter - METER.DROP_MISS, METER.MIN, METER.MAX),
    };
  }
  const streak = prevStreak + 1;
  const speedBonus = Math.round(SCORING.SPEED_BONUS_MAX * clamp(msLeft / totalMs, 0, 1));
  const multiplier = streakMultiplier(streak);
  const streakHit = streak >= SCORING.STREAK_THRESHOLD;
  const gain = streakHit ? METER.GAIN_STREAK_HIT : METER.GAIN_HIT;
  return {
    outcome,
    points: Math.round((SCORING.BASE_POINTS + speedBonus) * multiplier * (opts.bonus ?? 1)),
    speedBonus,
    multiplier,
    streak,
    streakHit,
    meterBefore: meter,
    meterAfter: clamp(meter + gain, METER.MIN, METER.MAX),
  };
}

/** Pick the "Highest of the Night" winner from a list of players. */
export function highestOfTheNight<T extends { meter: number; peakMeter: number; score: number }>(players: T[]): T | null {
  if (players.length === 0) return null;
  const key = (p: T) => (METER.AWARD_USES_PEAK ? [p.peakMeter, p.meter, p.score] : [p.meter, p.peakMeter, p.score]);
  return [...players].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (kb[i] !== ka[i]) return kb[i] - ka[i];
    return 0;
  })[0];
}
