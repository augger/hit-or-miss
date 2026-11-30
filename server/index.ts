/**
 * Stonedle server: Express (API + static files) and Socket.IO (rooms).
 */
import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, DIFFICULTIES, SCORING, TRIVIA, type Difficulty } from '../shared/config';
import { loadQuestions } from '../shared/trivia';
import { cleanSeen } from '../shared/qid';
import { Server } from 'socket.io';
import { attachRooms, type IO } from './rooms';
import { addHits, totalHits } from './hits';
import { DailyError, answer as dailyAnswer, progress as dailyProgress, publicQuestions, summary as dailySummary, validUid } from './daily';
import { dailyDay, dailyNumber } from '../shared/daily';
import { EVENTS, bump, bumpGame, report, seen, type StatEvent } from './stats';

const PORT = Number(process.env.PORT ?? 3001);
/** True in the bundled build (`npm start`), false under `npm run dev`. */
declare const __PROD__: boolean | undefined;
const isProd = process.env.NODE_ENV === 'production' || (typeof __PROD__ !== 'undefined' && __PROD__);
/** Override for testing (point at a stub); defaults to the real Open Trivia DB. */
const OPENTDB_URL = process.env.OPENTDB_URL ?? TRIVIA.OPENTDB_URL;

const app = express();
app.set('trust proxy', true); // Render sits behind a proxy: use the real client IP
const http = createServer(app);
const io: IO = new Server(http, {
  // Same origin in production; Vite proxies in dev. Allow LAN dev testing too.
  cors: isProd ? undefined : { origin: true },
  pingInterval: 10_000,
  pingTimeout: 8_000,
});
attachRooms(io);

/**
 * One address for Google: when CANONICAL_HOST is set (e.g. stonedle.com),
 * page visits on any other host (the old onrender.com link, www.) get a
 * permanent redirect there. API calls and live sockets are left alone so
 * games already in progress don't break.
 */
const CANONICAL_HOST = (process.env.CANONICAL_HOST ?? '').trim().toLowerCase();
app.use((req, res, next) => {
  if (!CANONICAL_HOST || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
  const host = req.hostname.toLowerCase();
  if (host === CANONICAL_HOST || host === 'localhost' || host === '127.0.0.1') return next();
  if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) return next();
  res.redirect(301, `https://${CANONICAL_HOST}${req.originalUrl}`);
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

/** TOTAL HITS on the menu. */
app.get('/api/hits', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ total: await totalHits() });
});
/**
 * Analytics events from the browser (anonymous id + event name).
 * Party events are recorded by the server itself in rooms.ts.
 */
const CLIENT_EVENTS = new Set<StatEvent>(['visit', 'age_ok', 'age_no', 'solo_start', 'solo_finish', 'share']);
const eventBudget = new Map<string, { n: number; reset: number }>();
app.post('/api/event', express.json({ limit: '2kb' }), (req, res) => {
  const ip = req.ip ?? 'x';
  const now = Date.now();
  const b = eventBudget.get(ip);
  if (!b || now > b.reset) eventBudget.set(ip, { n: 1, reset: now + 60_000 });
  else if (++b.n > 40) return res.status(429).end();
  if (eventBudget.size > 10000) eventBudget.clear();
  const body = (req.body ?? {}) as { type?: string; uid?: string; device?: string; ref?: string; method?: string; category?: number; difficulty?: string; answers?: number; correct?: number };
  const type = body.type as StatEvent;
  if (!CLIENT_EVENTS.has(type) || !EVENTS.includes(type)) return res.status(400).end();
  bump(type);
  if (typeof body.uid === 'string') seen(body.uid);
  if (type === 'visit') bump(body.device === 'mobile' ? 'mobile' : 'desktop');
  if (type === 'visit' && body.ref === 'share') bump('from_share');
  if (type === 'share' && ['native_image', 'native_link', 'save', 'copy'].includes(String(body.method))) bump(`share:${body.method}`);
  if (type === 'solo_start' && CATEGORIES.some((c) => c.id === body.category) && DIFFICULTIES.includes(body.difficulty as Difficulty)) {
    bumpGame(body.category!, body.difficulty!);
  }
  if (type === 'solo_finish') {
    const answers = Math.max(0, Math.min(20, Number(body.answers) || 0));
    bump('answers', answers);
    bump('correct', Math.max(0, Math.min(answers, Number(body.correct) || 0)));
  }
  res.status(204).end();
});

/** Daily Sesh: today's questions (no answers), plus your progress or result. */
app.get('/api/daily', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const day = dailyDay();
  const uid = validUid(req.query.uid) ? req.query.uid : undefined;
  try {
    const sum = await dailySummary(day, uid);
    res.json({ day, number: dailyNumber(day), questions: await publicQuestions(day), progress: uid ? dailyProgress(day, uid) : null, summary: sum });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});
/** Lock in one Daily Sesh answer; returns the right answer + your running score. */
const dailyBudget = new Map<string, { n: number; reset: number }>();
app.post('/api/daily/answer', express.json({ limit: '1kb' }), async (req, res) => {
  const ip = req.ip ?? 'x';
  const now = Date.now();
  const b = dailyBudget.get(ip);
  if (!b || now > b.reset) dailyBudget.set(ip, { n: 1, reset: now + 60_000 });
  else if (++b.n > 60) return res.status(429).json({ error: 'Slow down.' });
  if (dailyBudget.size > 10000) dailyBudget.clear();
  const body = (req.body ?? {}) as { uid?: unknown; day?: unknown; i?: unknown; choice?: unknown; msLeft?: unknown };
  if (!validUid(body.uid) || typeof body.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.day)) return res.status(400).json({ error: 'Bad request.' });
  try {
    const r = await dailyAnswer(body.day, body.uid, Number(body.i), Number(body.choice ?? -1), Number(body.msLeft));
    res.json(r.done ? { ...r, summary: await dailySummary(body.day, body.uid) } : r);
  } catch (err) {
    if (err instanceof DailyError) return res.status(err.status).json({ error: err.message });
    res.status(502).json({ error: (err as Error).message });
  }
});
/** Fresh comparison numbers for a day you played. */
app.get('/api/daily/summary', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const day = typeof req.query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.day) ? req.query.day : dailyDay();
  try {
    res.json(await dailySummary(day, validUid(req.query.uid) ? req.query.uid : undefined));
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

/** Numbers for the /stats page. Set STATS_KEY on the server to password-protect it. */
app.get('/api/stats', async (req, res) => {
  const key = process.env.STATS_KEY;
  if (key && req.query.key !== key) return res.status(401).json({ error: 'locked' });
  res.set('Cache-Control', 'no-store');
  try {
    res.json(await report());
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

/** Browsers report batches of hits (answers, menu taps). At most 20 per request, ~1 request/sec per IP. */
const lastPost = new Map<string, number>();
app.post('/api/hits', express.json({ limit: '1kb' }), (req, res) => {
  const ip = req.ip ?? 'x';
  const now = Date.now();
  if (now - (lastPost.get(ip) ?? 0) < 1200) return res.status(429).json({ ok: false });
  lastPost.set(ip, now);
  if (lastPost.size > 5000) lastPost.clear();
  const n = Math.floor(Number((req.body as { n?: unknown })?.n));
  addHits(Number.isFinite(n) ? Math.max(1, Math.min(20, n)) : 1);
  res.json({ ok: true });
});

/** Solo mode asks the server for questions (OpenTDB with fallback). */
app.get('/api/questions', async (req, res) => {
  const amount = Number(req.query.amount);
  const category = Number(req.query.category ?? 0);
  const difficulty = String(req.query.difficulty ?? 'chill') as Difficulty;
  const count = (SCORING.QUESTION_COUNTS as readonly number[]).includes(amount) ? amount : 10;
  const cat = CATEGORIES.some((c) => c.id === category) ? category : 0;
  const diff = DIFFICULTIES.includes(difficulty) ? difficulty : 'chill';
  const seen = new Set(cleanSeen(req.query.seen));
  const result = await loadQuestions(count, cat, diff, OPENTDB_URL, seen);
  res.json(result);
});

// In production, serve the built client from dist/client.
if (isProd) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDir = path.resolve(here, '../client');
  app.use(express.static(clientDir, { maxAge: '1h', index: false }));
  app.get('/stats', (_req, res) => res.sendFile(path.join(clientDir, 'stats.html')));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
}

http.listen(PORT, '0.0.0.0', () => {
  console.log(`[stonedle] server on http://localhost:${PORT}${isProd ? '' : ' (dev: open the Vite URL, port 5173)'}`);
});
