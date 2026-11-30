/**
 * Hit or Miss server: Express (API + static files) and Socket.IO (rooms).
 */
import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, DIFFICULTIES, SCORING, TRIVIA, type Difficulty } from '../shared/config';
import { loadQuestions } from '../shared/trivia';
import { Server } from 'socket.io';
import { attachRooms, type IO } from './rooms';

const PORT = Number(process.env.PORT ?? 3001);
/** True in the bundled build (`npm start`), false under `npm run dev`. */
declare const __PROD__: boolean | undefined;
const isProd = process.env.NODE_ENV === 'production' || (typeof __PROD__ !== 'undefined' && __PROD__);
/** Override for testing (point at a stub); defaults to the real Open Trivia DB. */
const OPENTDB_URL = process.env.OPENTDB_URL ?? TRIVIA.OPENTDB_URL;

const app = express();
const http = createServer(app);
const io: IO = new Server(http, {
  // Same origin in production; Vite proxies in dev. Allow LAN dev testing too.
  cors: isProd ? undefined : { origin: true },
  pingInterval: 10_000,
  pingTimeout: 8_000,
});
attachRooms(io);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

/** Solo mode asks the server for questions (OpenTDB with fallback). */
app.get('/api/questions', async (req, res) => {
  const amount = Number(req.query.amount);
  const category = Number(req.query.category ?? 0);
  const difficulty = String(req.query.difficulty ?? 'chill') as Difficulty;
  const count = (SCORING.QUESTION_COUNTS as readonly number[]).includes(amount) ? amount : 10;
  const cat = CATEGORIES.some((c) => c.id === category) ? category : 0;
  const diff = DIFFICULTIES.includes(difficulty) ? difficulty : 'chill';
  const result = await loadQuestions(count, cat, diff, OPENTDB_URL);
  res.json(result);
});

// In production, serve the built client from dist/client.
if (isProd) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDir = path.resolve(here, '../client');
  app.use(express.static(clientDir, { maxAge: '1h', index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
}

http.listen(PORT, '0.0.0.0', () => {
  console.log(`[hit-or-miss] server on http://localhost:${PORT}${isProd ? '' : ' (dev: open the Vite URL, port 5173)'}`);
});
