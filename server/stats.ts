/**
 * Anonymous analytics: counts only, no IPs, no names, no cookies.
 *
 * Each browser gets a random id (kept in localStorage) so we can count
 * unique players with Redis HyperLogLogs. Everything else is a counter.
 * Writes are batched and flushed once a minute to stay far inside
 * Upstash's free tier. Days are counted in US Eastern time.
 *
 * Redis keys:
 *   stats:day:<YYYY-MM-DD>   hash of counters for that day
 *   stats:all                hash of all-time counters
 *   stats:uv:<YYYY-MM-DD>    unique players that day (HyperLogLog)
 *   stats:uv:m:<YYYY-MM>     unique players that month
 *   stats:uv:all             unique players ever
 */
import { CATEGORIES } from '../shared/config';
import { pipeline, upstashOn } from './upstash';

const FLUSH_MS = 60_000;
const CACHE_MS = 60_000;

/** Every counter the game records (anything else is ignored). */
export const EVENTS = [
  'visit', 'age_ok', 'age_no', 'mobile', 'desktop',
  'solo_start', 'solo_finish', 'party_host', 'party_join', 'party_start', 'party_players', 'party_finish',
  'hits', 'answers', 'correct', 'share', 'from_share', 'daily_start', 'daily_finish',
] as const;
export type StatEvent = (typeof EVENTS)[number];

const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);

// ---------- Buffered writes ----------

let counts = new Map<string, number>(); // "YYYY-MM-DD|field" -> n
let uids = new Map<string, Set<string>>(); // day -> ids

/** Count something (also accepts dynamic fields like "cat:1001" / "diff:chill"). */
export function bump(field: string, n = 1) {
  if (!Number.isFinite(n) || n <= 0) return;
  const k = `${dayKey()}|${field}`;
  counts.set(k, (counts.get(k) ?? 0) + n);
  if (!upstashOn) memAdd(k, n);
}

/** Record a game's settings (which categories + modes people pick). */
export function bumpGame(category: number, difficulty: string) {
  bump(`cat:${category}`);
  bump(`diff:${difficulty}`);
}

/** Note a unique player (random anonymous id from the browser). */
export function seen(uid: string) {
  if (!/^[a-z0-9]{8,40}$/i.test(uid)) return;
  const day = dayKey();
  if (!uids.has(day)) uids.set(day, new Set());
  uids.get(day)!.add(uid);
  if (!upstashOn) memSeen(day, uid);
}

async function flush() {
  if (!upstashOn || (counts.size === 0 && uids.size === 0)) return;
  const c = counts;
  const u = uids;
  counts = new Map();
  uids = new Map();
  const cmds: (string | number)[][] = [];
  for (const [k, n] of c) {
    const [day, field] = k.split('|');
    cmds.push(['HINCRBY', `stats:day:${day}`, field, n], ['HINCRBY', 'stats:all', field, n]);
  }
  for (const [day, set] of u) {
    const ids = [...set];
    cmds.push(['PFADD', `stats:uv:${day}`, ...ids], ['PFADD', `stats:uv:m:${day.slice(0, 7)}`, ...ids], ['PFADD', 'stats:uv:all', ...ids]);
  }
  try {
    await pipeline(cmds);
    cache = null;
  } catch (err) {
    // Put them back so nothing is lost; try again next minute.
    for (const [k, n] of c) counts.set(k, (counts.get(k) ?? 0) + n);
    for (const [d, s] of u) for (const id of s) (uids.get(d) ?? uids.set(d, new Set()).get(d)!).add(id);
    console.warn('[stats] flush failed:', (err as Error).message);
  }
}
setInterval(() => void flush(), FLUSH_MS).unref();
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => void flush());

// ---------- In-memory fallback (no Upstash configured) ----------

const mem = { day: new Map<string, Map<string, number>>(), all: new Map<string, number>(), uv: new Map<string, Set<string>>() };
function memAdd(k: string, n: number) {
  const [day, field] = k.split('|');
  if (!mem.day.has(day)) mem.day.set(day, new Map());
  const d = mem.day.get(day)!;
  d.set(field, (d.get(field) ?? 0) + n);
  mem.all.set(field, (mem.all.get(field) ?? 0) + n);
  counts.delete(k);
}
function memSeen(day: string, uid: string) {
  for (const key of [day, `m:${day.slice(0, 7)}`, 'all']) {
    if (!mem.uv.has(key)) mem.uv.set(key, new Set());
    mem.uv.get(key)!.add(uid);
  }
  uids.delete(day);
}

// ---------- Reading ----------

export interface DayStats {
  date: string;
  players: number;
  [field: string]: number | string;
}
export interface StatsReport {
  persistent: boolean;
  generatedAt: string;
  days: DayStats[];
  players: { today: number; last7: number; last30: number; thisMonth: number; allTime: number };
  allTime: Record<string, number>;
  categories: { id: number; name: string; games: number }[];
}

let cache: { at: number; report: StatsReport } | null = null;

const hashToObj = (arr: unknown): Record<string, number> => {
  const o: Record<string, number> = {};
  if (Array.isArray(arr)) for (let i = 0; i < arr.length; i += 2) o[String(arr[i])] = Number(arr[i + 1]);
  return o;
};

/** Last `n` days, newest last. */
function lastDays(n: number) {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(Date.now() - i * 86_400_000)));
  return [...new Set(out)];
}

export async function report(): Promise<StatsReport> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.report;
  await flush(); // include anything still buffered
  const days = lastDays(30);
  const month = days[days.length - 1].slice(0, 7);
  let perDay: Record<string, number>[] = [];
  let uvDay: number[] = [];
  let uv7 = 0;
  let uv30 = 0;
  let uvMonth = 0;
  let uvAll = 0;
  let all: Record<string, number> = {};

  if (upstashOn) {
    const r = await pipeline([
      ...days.map((d) => ['HGETALL', `stats:day:${d}`]),
      ...days.map((d) => ['PFCOUNT', `stats:uv:${d}`]),
      ['PFCOUNT', ...days.slice(-7).map((d) => `stats:uv:${d}`)],
      ['PFCOUNT', ...days.map((d) => `stats:uv:${d}`)],
      ['PFCOUNT', `stats:uv:m:${month}`],
      ['PFCOUNT', 'stats:uv:all'],
      ['HGETALL', 'stats:all'],
    ]);
    perDay = r.slice(0, days.length).map(hashToObj);
    uvDay = r.slice(days.length, days.length * 2).map(Number);
    [uv7, uv30, uvMonth, uvAll] = r.slice(days.length * 2, days.length * 2 + 4).map(Number);
    all = hashToObj(r[r.length - 1]);
  } else {
    perDay = days.map((d) => Object.fromEntries(mem.day.get(d) ?? []));
    uvDay = days.map((d) => mem.uv.get(d)?.size ?? 0);
    const union = (ds: string[]) => new Set(ds.flatMap((d) => [...(mem.uv.get(d) ?? [])])).size;
    uv7 = union(days.slice(-7));
    uv30 = union(days);
    uvMonth = mem.uv.get(`m:${month}`)?.size ?? 0;
    uvAll = mem.uv.get('all')?.size ?? 0;
    all = Object.fromEntries(mem.all);
  }

  const categories = CATEGORIES.map((c) => ({ id: c.id as number, name: c.name as string, games: all[`cat:${c.id}`] ?? 0 }))
    .filter((c) => c.games > 0)
    .sort((a, b) => b.games - a.games);

  const rep: StatsReport = {
    persistent: upstashOn,
    generatedAt: new Date().toISOString(),
    days: days.map((date, i) => ({ date, players: uvDay[i] ?? 0, ...perDay[i] })),
    players: { today: uvDay[uvDay.length - 1] ?? 0, last7: uv7, last30: uv30, thisMonth: uvMonth, allTime: uvAll },
    allTime: all,
    categories,
  };
  cache = { at: Date.now(), report: rep };
  return rep;
}
