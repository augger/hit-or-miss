/**
 * TOTAL HITS: every correct-answer hit by every player, ever.
 *
 * Stored in a free Upstash Redis database through its REST API (no extra
 * packages). Set these two env vars on the server (Render > Environment):
 *   UPSTASH_REDIS_REST_URL    e.g. https://xxxx.upstash.io
 *   UPSTASH_REDIS_REST_TOKEN  the REST token from the Upstash console
 * Without them the count lives in memory and resets when the server naps.
 *
 * Hits are batched and flushed every few seconds so a busy party only costs
 * a handful of database calls (well inside Upstash's free tier).
 */
const URL_ = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = 'hit-or-miss:total-hits';
const FLUSH_MS = 5000;
const REFRESH_MS = 15000;

let stored = 0; // last value read from / written to the database
let pending = 0; // hits not flushed yet
let lastRead = 0;
let flushing = false;

export const hitsPersistent = Boolean(URL_ && TOKEN);

async function redis(cmd: (string | number)[]): Promise<number | null> {
  if (!URL_ || !TOKEN) return null;
  const res = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
  const data = (await res.json()) as { result: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result === null ? 0 : Number(data.result);
}

/** Count some hits (1 per hit, 2 for a double). */
export function addHits(n: number) {
  if (!Number.isFinite(n) || n <= 0) return;
  pending += Math.min(n, 10);
}

/** Current total (stored + not yet flushed). Re-reads the database now and then. */
export async function totalHits(): Promise<number> {
  if (hitsPersistent && Date.now() - lastRead > REFRESH_MS) {
    lastRead = Date.now();
    try {
      stored = (await redis(['GET', KEY])) ?? stored;
    } catch (err) {
      console.warn('[hits] read failed:', (err as Error).message);
    }
  }
  return stored + pending;
}

async function flush() {
  if (flushing || pending === 0) return;
  if (!hitsPersistent) {
    stored += pending;
    pending = 0;
    return;
  }
  flushing = true;
  const n = pending;
  pending = 0;
  try {
    stored = (await redis(['INCRBY', KEY, n])) ?? stored + n;
    lastRead = Date.now();
  } catch (err) {
    pending += n; // try again next time
    console.warn('[hits] write failed:', (err as Error).message);
  } finally {
    flushing = false;
  }
}

setInterval(() => void flush(), FLUSH_MS).unref();
// Write out anything left when Render stops the server.
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    void flush().finally(() => process.exit(0));
  });
}
if (!hitsPersistent) console.warn('[hits] UPSTASH_REDIS_REST_URL / TOKEN not set: total hits will reset when the server restarts');
