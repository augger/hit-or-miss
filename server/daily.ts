/**
 * Daily Sesh server side.
 *
 * - Picks the day's 7 questions deterministically from the bundled bank,
 *   cycling through each difficulty so questions don't repeat for months.
 * - Grades answers one at a time (no answers are sent ahead of time) and
 *   locks each one in, so you can't peek or replay.
 * - Keeps per-day aggregates in Upstash (falls back to memory):
 *     daily:<day>        hash: n, c:<correct>, s:<score bucket>, q<i>:r
 *     daily:<day>:uids   set of players who finished
 *     daily:<day>:res    hash uid -> your result JSON (so it survives restarts)
 */
import { DAILY, dailyDay, dailyNumber, type DailyAnswerResult, type DailyQuestion, type DailySummary } from '../shared/daily';
import { bundledQuestions, clashes } from '../shared/trivia';
import { scoreAnswer } from '../shared/scoring';
import { TIMING } from '../shared/config';
import type { Question } from '../shared/types';
import { pipeline, redis, upstashOn } from './upstash';
import { bump } from './stats';
import { addHits } from './hits';

// ---------- Seeded randomness ----------

function hash(str: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  const r = rng(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Today's questions ----------

/** Each difficulty's bucket in one fixed shuffled order; days walk through it. */
const bucketCache = new Map<number, Record<string, Question[]>>();
function getBuckets(limit?: number) {
  const key = limit ?? -1;
  const hit = bucketCache.get(key);
  if (hit) return hit;
  // Stable order first (by text), so adding questions later doesn't reshuffle past days much.
  // The current pool skips questions already used on legacy-pool days.
  const used = limit === undefined ? legacyUsed() : new Set<string>();
  const all = bundledQuestions(limit)
    .filter((q) => !used.has(q.question))
    .sort((a, b) => a.question.localeCompare(b.question));
  const buckets: Record<string, Question[]> = {};
  for (const d of ['easy', 'medium', 'hard']) buckets[d] = seededShuffle(all.filter((q) => q.difficulty === d), hash('hom-daily-' + d));
  bucketCache.set(key, buckets);
  return buckets;
}

/** Questions shown on days that used the legacy pool (EPOCH .. LEGACY_POOL.until). */
function legacyUsed() {
  const out = new Set<string>();
  for (let t = Date.parse(DAILY.EPOCH + 'T12:00:00Z'); ; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (day > DAILY.LEGACY_POOL.until) break;
    for (const q of pickQuestions(day)) out.add(q.question);
  }
  return out;
}

/** Pick a day's questions from the bank (pure, no storage). */
export function pickQuestions(day: string, avoid: Set<string> = new Set()): Question[] {
  const n = dailyNumber(day);
  const legacy = day <= DAILY.LEGACY_POOL.until;
  const b = getBuckets(legacy ? DAILY.LEGACY_POOL.size : undefined);
  const perDay: Record<string, number> = {};
  for (const d of DAILY.PLAN) perDay[d] = (perDay[d] ?? 0) + 1;
  const used: Record<string, number> = {};
  const chosen = new Set<string>();
  const picked: Question[] = [];
  const out = DAILY.PLAN.map((d) => {
    const k = used[d] ?? 0;
    used[d] = k + 1;
    const list = b[d];
    let at = (((n - 1) * perDay[d] + k) % list.length + list.length) % list.length;
    // Skip anything shown recently (or already picked today), unless the bucket is exhausted.
    for (let tries = 0; tries < list.length && (avoid.has(list[at].question) || chosen.has(list[at].question)); tries++) at = (at + 1) % list.length;
    // Gives away (or is given away by) another of today's questions: borrow one from about half a
    // cycle ahead instead of tomorrow's slot, so the walk doesn't repeat it the next day.
    // (Legacy days stay exactly as they were served.)
    if (!legacy && picked.some((p) => clashes(p, list[at]))) {
      const half = Math.floor(list.length / 2);
      for (let j = 0; j < list.length; j++) {
        const alt = (at + half + j) % list.length;
        const c = list[alt];
        if (!avoid.has(c.question) && !chosen.has(c.question) && !picked.some((p) => clashes(p, c))) {
          at = alt;
          break;
        }
      }
    }
    const q = list[at];
    chosen.add(q.question);
    picked.push(q);
    // Same answer order for everyone: correct + wrong answers in a seeded order.
    const correct = q.answers[q.correctIndex];
    const answers = seededShuffle([...q.answers].sort(), hash(day + q.question));
    return { ...q, answers, correctIndex: answers.indexOf(correct) };
  });
  return out;
}

/**
 * The day's questions, locked in: the first pick of a day is saved in Redis
 * and everyone (every server instance, after restarts, after new questions
 * are added) gets that same set for the rest of the day.
 */
const cache = new Map<string, Question[]>();
const loading = new Map<string, Promise<Question[]>>();
export function dailyQuestions(day: string): Promise<Question[]> {
  const hit = cache.get(day);
  if (hit) return Promise.resolve(hit);
  let p = loading.get(day);
  if (!p) {
    p = loadDay(day).finally(() => loading.delete(day));
    loading.set(day, p);
  }
  return p;
}
async function loadDay(day: string): Promise<Question[]> {
  let out = pickQuestions(day);
  if (upstashOn) {
    const key = `daily:${day}:qs`;
    try {
      const existing = await redis<string | null>(['GET', key]);
      if (!existing) {
        // First pick of the day: steer clear of everything shown in the last few months.
        const avoid = new Set<string>();
        const keys: string[] = [];
        for (let i = 1; i <= DAILY.AVOID_DAYS; i++) keys.push(`daily:${new Date(Date.parse(day + 'T12:00:00Z') - i * 86_400_000).toISOString().slice(0, 10)}:qs`);
        const past = await redis<(string | null)[]>(['MGET', ...keys]);
        for (const raw of past ?? []) if (raw) for (const q of JSON.parse(raw) as Question[]) avoid.add(q.question);
        out = pickQuestions(day, avoid);
      }
      await redis(['SET', key, JSON.stringify(out), 'NX', 'EX', 400 * 86_400]);
      const saved = await redis<string | null>(['GET', key]);
      if (saved) out = JSON.parse(saved) as Question[];
    } catch {
      return out; // Redis hiccup: use the pick, but don't cache so we retry next time
    }
  }
  cache.set(day, out);
  if (cache.size > 5) cache.delete(cache.keys().next().value!);
  return out;
}

export const publicQuestions = async (day: string): Promise<DailyQuestion[]> =>
  (await dailyQuestions(day)).map((q, i) => ({ i, category: q.category, difficulty: q.difficulty, question: q.question, answers: q.answers }));

// ---------- Runs in progress (memory) ----------

interface Run {
  day: string;
  marks: boolean[];
  score: number;
  streak: number;
  meter: number;
  peak: number;
  last: number;
}
const runs = new Map<string, Run>();
const runKey = (day: string, uid: string) => `${day}|${uid}`;
setInterval(() => {
  const keep = new Set([dailyDay(), dailyDay(new Date(Date.now() - 86_400_000))]);
  for (const [k, r] of runs) if (!keep.has(r.day)) runs.delete(k);
}, 3600_000).unref();

export const validUid = (uid: unknown): uid is string => typeof uid === 'string' && /^[a-z0-9]{8,40}$/i.test(uid);

/** Where you are in today's run (for resuming after a refresh). */
export function progress(day: string, uid: string) {
  const r = runs.get(runKey(day, uid));
  return r ? { i: r.marks.length, marks: r.marks, score: r.score, streak: r.streak, meter: r.meter, peak: r.peak } : null;
}

// ---------- Aggregates (Upstash, or memory) ----------

const mem = new Map<string, Map<string, number>>();
const memUids = new Map<string, Set<string>>();
const memRes = new Map<string, Map<string, string>>();
const bucketOf = (score: number) => Math.floor(score / 100);

async function alreadyFinished(day: string, uid: string): Promise<string | null> {
  if (upstashOn) return (await redis<string | null>(['HGET', `daily:${day}:res`, uid])) ?? null;
  return memRes.get(day)?.get(uid) ?? null;
}

async function record(day: string, uid: string, r: Run) {
  const correct = r.marks.filter(Boolean).length;
  const mine = JSON.stringify({ correct, score: r.score, peakMeter: r.peak, marks: r.marks });
  const fields: [string, number][] = [['n', 1], [`c:${correct}`, 1], [`s:${bucketOf(r.score)}`, 1]];
  r.marks.forEach((ok, i) => ok && fields.push([`q${i}:r`, 1]));
  if (upstashOn) {
    const added = await redis<number>(['SADD', `daily:${day}:uids`, uid]);
    if (!added) return; // already counted
    await pipeline([
      ...fields.map(([f, n]) => ['HINCRBY', `daily:${day}`, f, n]),
      ['HSET', `daily:${day}:res`, uid, mine],
      ['EXPIRE', `daily:${day}`, 60 * 60 * 24 * 400],
      ['EXPIRE', `daily:${day}:uids`, 60 * 60 * 24 * 400],
      ['EXPIRE', `daily:${day}:res`, 60 * 60 * 24 * 400],
    ]);
  } else {
    if (!memUids.has(day)) memUids.set(day, new Set());
    if (memUids.get(day)!.has(uid)) return;
    memUids.get(day)!.add(uid);
    if (!mem.has(day)) mem.set(day, new Map());
    const h = mem.get(day)!;
    for (const [f, n] of fields) h.set(f, (h.get(f) ?? 0) + n);
    if (!memRes.has(day)) memRes.set(day, new Map());
    memRes.get(day)!.set(uid, mine);
  }
  summaryCache.delete(day);
}

// ---------- Answering ----------

export class DailyError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

/** Lock in an answer for question i (choice -1 = ran out of time). */
export async function answer(day: string, uid: string, i: number, choice: number, msLeft: number): Promise<DailyAnswerResult> {
  const today = dailyDay();
  const yesterday = dailyDay(new Date(Date.now() - 86_400_000));
  const key = runKey(day, uid);
  let run = runs.get(key);
  // Allow finishing a run that started just before midnight; otherwise only today.
  if (day !== today && !(day === yesterday && run)) throw new DailyError(410, 'This Daily Sesh is over. A new one is up.');
  if (!run) {
    if (await alreadyFinished(day, uid)) throw new DailyError(409, 'You already did today’s Daily Sesh.');
    run = { day, marks: [], score: 0, streak: 0, meter: 0, peak: 0, last: Date.now() };
    runs.set(key, run);
    bump('daily_start');
  }
  const qs = await dailyQuestions(day);
  if (!Number.isInteger(i) || i < 0 || i >= qs.length) throw new DailyError(400, 'Bad question.');
  if (i < run.marks.length) throw new DailyError(409, 'Already answered.');
  if (i > run.marks.length) throw new DailyError(409, 'Answer the questions in order.');

  const q = qs[i];
  const outcome = choice < 0 ? 'timeout' : choice === q.correctIndex ? 'correct' : 'wrong';
  const res = scoreAnswer(outcome, Math.max(0, Math.min(TIMING.QUESTION_SECONDS * 1000, Number(msLeft) || 0)), run.streak, run.meter);
  run.marks.push(outcome === 'correct');
  run.score += res.points;
  run.streak = res.streak;
  run.meter = res.meterAfter;
  run.peak = Math.max(run.peak, run.meter);
  run.last = Date.now();
  bump('answers');
  if (outcome === 'correct') {
    bump('correct');
    addHits(res.streakHit ? 2 : 1);
  }
  const done = run.marks.length === qs.length;
  if (done) {
    await record(day, uid, run);
    bump('daily_finish');
  }
  return {
    i, correctIndex: q.correctIndex, outcome, points: res.points, multiplier: res.multiplier, streakHit: res.streakHit,
    meterAfter: res.meterAfter, score: run.score, done,
  };
}

// ---------- Results + comparison ----------

const summaryCache = new Map<string, { at: number; agg: Record<string, number> }>();

async function aggregates(day: string): Promise<Record<string, number>> {
  const c = summaryCache.get(day);
  if (c && Date.now() - c.at < 20_000) return c.agg;
  let agg: Record<string, number> = {};
  if (upstashOn) {
    const arr = await redis<string[]>(['HGETALL', `daily:${day}`]);
    for (let k = 0; k < (arr?.length ?? 0); k += 2) agg[arr[k]] = Number(arr[k + 1]);
  } else {
    agg = Object.fromEntries(mem.get(day) ?? []);
  }
  summaryCache.set(day, { at: Date.now(), agg });
  return agg;
}

/** Chance of each total (0..n) when each question has its own chance p. */
function poissonBinomial(ps: number[]): number[] {
  let dist = [1];
  for (const p of ps) {
    const next = new Array(dist.length + 1).fill(0);
    dist.forEach((v, k) => {
      next[k] += v * (1 - p);
      next[k + 1] += v * p;
    });
    dist = next;
  }
  return dist;
}

/** Midnight Eastern after `day`, as a timestamp. */
function nextReset(): number {
  const today = dailyDay();
  let t = Date.now();
  // Step forward in 15-minute hops until the Eastern date changes (handles DST without a library).
  for (let k = 0; k < 200 && dailyDay(new Date(t)) === today; k++) t += 15 * 60_000;
  // Back up to the exact minute.
  while (dailyDay(new Date(t - 60_000)) !== today) t -= 60_000;
  return t - (t % 60_000);
}

export async function summary(day: string, uid?: string): Promise<DailySummary> {
  const qs = await dailyQuestions(day);
  const agg = await aggregates(day);
  const n = agg.n ?? 0;
  const W = DAILY.PRIOR_WEIGHT;
  const estimated = n < DAILY.MIN_REAL;
  // Per question: real share right, blended with the difficulty estimate while we have few players.
  const ps = qs.map((q, i) => {
    const prior = DAILY.PRIOR[q.difficulty] ?? 0.55;
    const r = agg[`q${i}:r`] ?? 0;
    return estimated ? (r + prior * W) / (n + W) : r / n;
  });
  // Spread of scores (0..7 correct).
  let dist: number[];
  if (estimated) {
    const est = poissonBinomial(ps);
    dist = est.map((p, k) => (n > 0 ? ((agg[`c:${k}`] ?? 0) + p * W) / (n + W) : p));
  } else {
    dist = Array.from({ length: qs.length + 1 }, (_, k) => (agg[`c:${k}`] ?? 0) / n);
  }
  const avgCorrect = dist.reduce((t, p, k) => t + p * k, 0);

  let me: DailySummary['me'] = null;
  if (uid) {
    const raw = await alreadyFinished(day, uid);
    if (raw) {
      const mine = JSON.parse(raw) as { correct: number; score: number; peakMeter: number; marks: boolean[] };
      let beat: number;
      if (estimated) {
        // Compare by correct answers against the (estimated) spread.
        // Only people who did strictly worse count as beaten.
        beat = dist.slice(0, mine.correct).reduce((t, p) => t + p, 0);
      } else {
        // Compare by score against everyone else who played.
        const b = bucketOf(mine.score);
        let below = 0;
        for (const [k, v] of Object.entries(agg)) {
          if (!k.startsWith('s:')) continue;
          const kb = Number(k.slice(2));
          if (kb < b) below += v;
        }
        beat = below / Math.max(1, n - 1);
      }
      me = { ...mine, beatPct: Math.round(Math.max(0, Math.min(1, beat)) * 100) };
    }
  }
  return {
    day, number: dailyNumber(day), players: n, estimated,
    dist: dist.map((p) => Math.round(p * 1000) / 10),
    questionPct: ps.map((p) => Math.round(p * 100)),
    avgCorrect: Math.round(avgCorrect * 10) / 10,
    me, nextResetAt: nextReset(),
  };
}
