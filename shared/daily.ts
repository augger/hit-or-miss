/**
 * Daily Sesh: everyone gets the same 7 questions each day (US Eastern days),
 * one shot per day, then sees how they stacked up against everyone else.
 */
export const DAILY = {
  COUNT: 7,
  /** Difficulty ramp for the 7 questions. */
  PLAN: ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'] as const,
  /** Day #1. */
  EPOCH: '2026-11-30',
  TIME_ZONE: 'America/New_York',
  /** Below this many players, results blend in an estimate (and say so). */
  MIN_REAL: 25,
  /** How hard each difficulty usually is (share of players who get it right), for estimates. */
  PRIOR: { easy: 0.8, medium: 0.58, hard: 0.36 } as Record<string, number>,
  /** Weight of the estimate vs real answers (like 10 imaginary players). */
  PRIOR_WEIGHT: 10,
  /**
   * Days up to `until` pick from the bank as it was (first `size` entries),
   * so adding questions never changes a day that already started.
   * From then on, each day's 7 questions are saved in Redis the first time
   * they're picked, so later additions can't change them either.
   */
  LEGACY_POOL: { until: '2026-11-30', size: 647 },
  /** A new day's questions skip anything shown in this many previous days. */
  AVOID_DAYS: 120,
} as const;

/** YYYY-MM-DD for a moment, in US Eastern time. */
export const dailyDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: DAILY.TIME_ZONE }).format(d);

/** Daily Sesh number (#1 on the epoch day). */
export const dailyNumber = (day: string) => Math.round((Date.parse(day + 'T12:00:00Z') - Date.parse(DAILY.EPOCH + 'T12:00:00Z')) / 86_400_000) + 1;

export interface DailyQuestion {
  i: number;
  category: string;
  difficulty: string;
  question: string;
  answers: string[];
}

export interface DailyAnswerResult {
  i: number;
  correctIndex: number;
  outcome: 'correct' | 'wrong' | 'timeout';
  points: number;
  multiplier: number;
  streakHit: boolean;
  meterAfter: number;
  score: number;
  done: boolean;
}

export interface DailySummary {
  day: string;
  number: number;
  /** Real players who finished today. */
  players: number;
  /** True while there are too few players: numbers are blended with an estimate. */
  estimated: boolean;
  /** % of players at each correct count 0..7. */
  dist: number[];
  /** % who got each question right. */
  questionPct: number[];
  /** Average correct answers. */
  avgCorrect: number;
  /** Your result, if you finished. */
  me: { correct: number; score: number; peakMeter: number; marks: boolean[]; beatPct: number } | null;
  nextResetAt: number;
}
