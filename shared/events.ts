/**
 * Random mid-game events. Used by solo (client) and party (server) so both
 * play by the same rules. The Daily Sesh never has events (it must be the
 * same for everyone).
 *
 *  - munchies:  the question is swapped for a Munchies (food) question
 *  - paranoia:  the answers keep moving around; 1.5x points
 *  - lightning: 3 questions in a row with a short timer; 2x points
 */
import { TIMING } from './config';

export type EventKind = 'munchies' | 'paranoia' | 'lightning';

export interface GameEvent {
  kind: EventKind;
  /** Lightning only: which of the 3 questions this is (1-based). */
  step?: number;
  of?: number;
}

export const EVENTS = {
  /** Category id the Munchies event pulls from. */
  MUNCHIES_CATEGORY: 1004,
  LIGHTNING_COUNT: 3,
  LIGHTNING_SECONDS: 7,
  /** Point multiplier per event (stacks with streak multipliers). */
  BONUS: { munchies: 1, paranoia: 1.5, lightning: 2 } as Record<EventKind, number>,
  /** How often answers move during a Paranoia question. */
  PARANOIA_SHUFFLE_MS: 1500,
  /** The event's intro card stays up this long before the question. */
  INTRO_MS: 2800,
  /** Shorter reveal between lightning questions to keep the pace up. */
  LIGHTNING_REVEAL_MS: 2200,
  /** No events in the first questions so people warm up first. */
  FIRST_INDEX: 2,
} as const;

export const EVENT_INFO: Record<EventKind, { icon: string; title: string; sub: string; color: string }> = {
  munchies: { icon: '🍕', title: 'MUNCHIES HIT', sub: 'Next question is all about food.', color: '#ff9f1c' },
  paranoia: { icon: '👀', title: 'PARANOIA ROUND', sub: "The answers won't sit still. 1.5x points.", color: '#b388ff' },
  lightning: { icon: '⚡', title: 'LIGHTNING ROUND', sub: `${EVENTS.LIGHTNING_COUNT} questions, ${EVENTS.LIGHTNING_SECONDS} seconds each. Double points.`, color: '#ffd23f' },
};

/** Seconds on the clock for a question with this event. */
export function questionMs(ev: GameEvent | null | undefined): number {
  return (ev?.kind === 'lightning' ? EVENTS.LIGHTNING_SECONDS : TIMING.QUESTION_SECONDS) * 1000;
}

export const eventBonus = (ev: GameEvent | null | undefined) => (ev ? EVENTS.BONUS[ev.kind] : 1);

/** Does this question open an event (so it gets an intro card)? */
export const startsEvent = (ev: GameEvent | null | undefined) => !!ev && (ev.kind !== 'lightning' || ev.step === 1);

/**
 * Plan a game's events: 1 per ~5 questions, random kinds (no repeats),
 * random spots, never in the first two questions, never back to back.
 * Returns one entry per question (null = normal question).
 */
export function planEvents(count: number, opts: { noMunchies?: boolean } = {}, rand: () => number = Math.random): (GameEvent | null)[] {
  const out: (GameEvent | null)[] = Array(count).fill(null);
  if (count < 6) return out;
  const kinds: EventKind[] = (['munchies', 'paranoia', 'lightning'] as EventKind[]).filter((k) => !(k === 'munchies' && opts.noMunchies));
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const want = Math.min(kinds.length, Math.max(1, Math.round(count / 5)));
  // A run [at, at+len) fits if it's in range and it plus one question either side is event-free.
  const fits = (at: number, len: number) => {
    if (at < EVENTS.FIRST_INDEX || at + len > count) return false;
    for (let i = at - 1; i <= at + len; i++) if (out[i]) return false;
    return true;
  };
  for (const kind of kinds.slice(0, want)) {
    const len = kind === 'lightning' ? EVENTS.LIGHTNING_COUNT : 1;
    for (let tries = 0; tries < 60; tries++) {
      const at = EVENTS.FIRST_INDEX + Math.floor(rand() * (count - EVENTS.FIRST_INDEX - len + 1));
      if (!fits(at, len)) continue;
      for (let k = 0; k < len; k++) out[at + k] = kind === 'lightning' ? { kind, step: k + 1, of: len } : { kind };
      break;
    }
  }
  return out;
}
