/** localStorage wrapper. Every access is guarded (private mode can throw). */
import { isXmas } from './holiday';
import { LOOKS } from '../../shared/config';
import type { PlayerLook } from '../../shared/types';

export interface DailyLocal {
  day: string;
  number: number;
  correct: number;
  score: number;
  peakMeter: number;
  marks: boolean[];
}

const KEYS = {
  age: 'hom.ageOk',
  best: 'hom.best',
  look: 'hom.look',
  name: 'hom.name',
  mute: 'hom.mute',
  session: 'hom.session',
  seen: 'hom.seen',
  music: 'hom.music',
  daily: 'hom.daily',
  dailyStreak: 'hom.dailyStreak',
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: settings just won't persist */
  }
}

export interface BestRecord {
  score: number;
  peakMeter: number;
  correct: number;
  total: number;
  date: string;
}

export interface Session {
  code: string;
  playerId: string;
  token: string;
}

export const store = {
  ageOk: () => read<boolean>(KEYS.age, false),
  setAgeOk: () => write(KEYS.age, true),
  music: () => read<boolean>(KEYS.music, true),
  setMusic: (on: boolean) => write(KEYS.music, on),
  /** Your Daily Sesh result for a day (if you finished it on this device). */
  daily: (day: string): DailyLocal | null => {
    const v = read<DailyLocal | null>(KEYS.daily, null);
    return v && v.day === day ? v : null;
  },
  setDaily: (r: DailyLocal) => {
    write(KEYS.daily, r);
    // Day streak: played yesterday too? keep it going.
    const s = read<{ last: string; count: number }>(KEYS.dailyStreak, { last: '', count: 0 });
    if (s.last === r.day) return;
    const y = new Date(Date.parse(r.day + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10);
    write(KEYS.dailyStreak, { last: r.day, count: s.last === y ? s.count + 1 : 1 });
  },
  dailyStreak: (today: string): number => {
    const s = read<{ last: string; count: number }>(KEYS.dailyStreak, { last: '', count: 0 });
    const y = new Date(Date.parse(today + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10);
    return s.last === today || s.last === y ? s.count : 0;
  },
  /** Ids of the last ~600 questions this browser was asked (so games skip repeats). */
  seen: (): string[] => {
    const v = read<unknown>(KEYS.seen, []);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  },
  addSeen: (id: string) => {
    const list = store.seen().filter((x) => x !== id);
    list.push(id);
    write(KEYS.seen, list.slice(-600));
  },

  best: () => read<BestRecord | null>(KEYS.best, null),
  /** Saves if it's a new high score. Returns true when it was. */
  submitScore(rec: BestRecord): boolean {
    const prev = store.best();
    if (prev && prev.score >= rec.score) {
      if (rec.peakMeter > prev.peakMeter) write(KEYS.best, { ...prev, peakMeter: rec.peakMeter });
      return false;
    }
    write(KEYS.best, { ...rec, peakMeter: Math.max(rec.peakMeter, prev?.peakMeter ?? 0) });
    return true;
  },

  look(): PlayerLook {
    const l = read<Partial<PlayerLook>>(KEYS.look, {});
    return {
      color: typeof l.color === 'number' && l.color < LOOKS.COLORS.length ? l.color : Math.floor(Math.random() * LOOKS.COLORS.length),
      skin: typeof l.skin === 'number' && l.skin < LOOKS.SKINS.length ? l.skin : 0,
      // The Santa hat is a Christmas-season item; out of season it falls back to the beanie.
      hat: LOOKS.HATS.includes(l.hat as never) && !(l.hat === 'santa' && !isXmas()) ? (l.hat as PlayerLook['hat']) : 'beanie',
      hair: typeof l.hair === 'number' && l.hair < LOOKS.HAIRS.length ? l.hair : 0,
      build: LOOKS.BUILDS.includes(l.build as never) ? (l.build as PlayerLook['build']) : 'guy',
      piece: LOOKS.PIECES.includes(l.piece as never) ? (l.piece as PlayerLook['piece']) : 'joint',
      eyes: typeof l.eyes === 'number' && l.eyes < LOOKS.EYES.length ? l.eyes : 0,
      smoke: LOOKS.SMOKES.includes(l.smoke as never) ? (l.smoke as PlayerLook['smoke']) : 'classic',
      body: LOOKS.BODIES.includes(l.body as never) ? (l.body as PlayerLook['body']) : 'regular',
    };
  },
  setLook: (l: PlayerLook) => write(KEYS.look, l),

  name: () => read<string>(KEYS.name, ''),
  setName: (n: string) => write(KEYS.name, n),

  muted: () => read<boolean>(KEYS.mute, false),
  setMuted: (m: boolean) => write(KEYS.mute, m),

  session: () => read<Session | null>(KEYS.session, null),
  setSession: (s: Session | null) => write(KEYS.session, s),
};
