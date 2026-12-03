/**
 * In-memory multiplayer rooms. The server is the referee: it owns the
 * questions, the clock and the scoring, and broadcasts a full
 * RoomSnapshot to everyone whenever something changes. Clients just
 * render snapshots, which also makes reconnecting trivial.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { CATEGORIES, DIFFICULTIES, LOOKS, ROOMS, SCORING, TIMING } from '../shared/config';
import { scoreAnswer } from '../shared/scoring';
import { addHits } from './hits';
import { bump, bumpGame } from './stats';
import { cleanSeen, qid } from '../shared/qid';
import { loadQuestions, swapIn } from '../shared/trivia';
import { EVENTS, eventBonus, planEvents, questionMs, startsEvent, type GameEvent } from '../shared/events';
import type {
  AnswerResult, ClientToServer, GameSettings, JoinAck, PlayerLook, Question, RevealInfo, RoomPhase, RoomSnapshot, ServerToClient,
} from '../shared/types';

export type IO = Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>;
type Sock = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;
export interface SocketData {
  code?: string;
  playerId?: string;
}

interface Player {
  id: string;
  token: string;
  name: string;
  look: PlayerLook;
  socketId: string | null;
  score: number;
  meter: number;
  peakMeter: number;
  streak: number;
  correctCount: number;
  /** Answer to the current question (null = not answered yet). */
  answer: { choice: number; msLeft: number } | null;
}


// ---------- Validation helpers ----------

function cleanName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, ROOMS.NAME_MAX_LENGTH);
}

function cleanLook(raw: unknown): PlayerLook {
  const l = (raw ?? {}) as Partial<PlayerLook>;
  const idx = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < max ? (v as number) : 0);
  return {
    color: idx(l.color, LOOKS.COLORS.length),
    skin: idx(l.skin, LOOKS.SKINS.length),
    hat: LOOKS.HATS.includes(l.hat as never) ? (l.hat as PlayerLook['hat']) : 'none',
    hair: idx(l.hair, LOOKS.HAIRS.length),
    build: LOOKS.BUILDS.includes(l.build as never) ? (l.build as PlayerLook['build']) : 'guy',
    piece: LOOKS.PIECES.includes(l.piece as never) ? (l.piece as PlayerLook['piece']) : 'joint',
    eyes: idx(l.eyes, LOOKS.EYES.length),
    smoke: LOOKS.SMOKES.includes(l.smoke as never) ? (l.smoke as PlayerLook['smoke']) : 'classic',
    body: LOOKS.BODIES.includes(l.body as never) ? (l.body as PlayerLook['body']) : 'regular',
  };
}

function cleanSettings(raw: Partial<GameSettings>, prev: GameSettings): GameSettings {
  const s = { ...prev };
  if (CATEGORIES.some((c) => c.id === raw.category)) s.category = raw.category!;
  if (DIFFICULTIES.includes(raw.difficulty as never)) s.difficulty = raw.difficulty!;
  if ((SCORING.QUESTION_COUNTS as readonly number[]).includes(raw.count as number)) s.count = raw.count!;
  return s;
}

// ---------- Room ----------

export class Room {
  hostId = '';
  phase: RoomPhase = 'lobby';
  settings: GameSettings = { category: 0, difficulty: 'chill', count: 10 };
  players = new Map<string, Player>();
  questions: Question[] = [];
  events: (GameEvent | null)[] = [];
  /** Questions whose event intro has already been shown. */
  private introduced = new Set<number>();
  /** Length of the current question's timer (Lightning is shorter). */
  private qDuration = 0;
  /** Question ids anyone in this room has seen (from their browsers + earlier games here). */
  seen = new Set<string>();

  addSeen(ids: string[]) {
    for (const id of ids) this.seen.add(id);
    if (this.seen.size > 3000) this.seen = new Set([...this.seen].slice(-2000));
  }
  questionSource = '';
  qIndex = 0;
  reveal: RevealInfo | null = null;
  private phaseEndsAt = 0;
  private phaseDuration = 0;
  private timer: NodeJS.Timeout | null = null;
  private hostTimer: NodeJS.Timeout | null = null;
  /** Increments every game so stale async work (question loading) is ignored. */
  private gameId = 0;
  emptySince: number | null = null;

  constructor(public code: string, private io: IO) {}

  get connected() {
    return [...this.players.values()].filter((p) => p.socketId);
  }

  addPlayer(name: string, look: PlayerLook): Player {
    const p: Player = {
      id: randomUUID(), token: randomBytes(16).toString('hex'), name, look, socketId: null,
      score: 0, meter: 0, peakMeter: 0, streak: 0, correctCount: 0, answer: null,
    };
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    return p;
  }

  snapshot(): RoomSnapshot {
    const q = this.phase === 'question' || this.phase === 'reveal' || this.phase === 'leaderboard' ? this.questions[this.qIndex] : null;
    return {
      code: this.code,
      hostId: this.hostId,
      phase: this.phase,
      settings: this.settings,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, look: p.look, connected: !!p.socketId, score: p.score, meter: p.meter,
        peakMeter: p.peakMeter, streak: p.streak, correctCount: p.correctCount, answered: !!p.answer,
      })),
      questionIndex: this.qIndex,
      totalQuestions: this.questions.length || this.settings.count,
      // Never leak the correct answer while the question is live.
      question: q ? { category: q.category, difficulty: q.difficulty, question: q.question, answers: q.answers } : null,
      reveal: this.reveal,
      phaseRemainingMs: Math.max(0, this.phaseEndsAt - Date.now()),
      phaseDurationMs: this.phaseDuration,
      questionSource: this.questionSource,
      event: this.phase === 'lobby' || this.phase === 'final' || this.phase === 'loading' || this.phase === 'getready' ? null : (this.events[this.qIndex] ?? null),
    };
  }

  broadcast() {
    this.io.to(this.code).emit('room:state', this.snapshot());
  }

  // ---------- Phase machine ----------

  private setPhase(phase: RoomPhase, durationMs = 0, next?: () => void, timerMs = durationMs) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = phase;
    this.phaseDuration = durationMs;
    this.phaseEndsAt = Date.now() + durationMs;
    if (next) this.timer = setTimeout(next, timerMs);
    this.broadcast();
  }

  async start() {
    if (this.phase !== 'lobby') return;
    const gameId = this.gameId + 1;
    try {
      await this.load();
    } catch (err) {
      console.error(`[rooms] ${this.code} failed to start`, err);
      if (gameId === this.gameId && (this.phase as RoomPhase) === 'loading') this.setPhase('lobby'); // never leave a room stuck on loading
    }
  }

  private async load() {
    const gameId = ++this.gameId;
    this.resetScores();
    this.reveal = null;
    this.qIndex = 0;
    this.setPhase('loading');
    const { questions, source } = await loadQuestions(this.settings.count, this.settings.category, this.settings.difficulty, undefined, this.seen);
    this.addSeen(questions.map((q) => qid(q.question)));
    if (gameId !== this.gameId || (this.phase as RoomPhase) !== 'loading') return; // room changed meanwhile
    this.questions = questions;
    this.questionSource = source;
    this.events = planEvents(questions.length, { noMunchies: this.settings.category === EVENTS.MUNCHIES_CATEGORY });
    this.introduced.clear();
    const munch = this.events.flatMap((e, i) => (e?.kind === 'munchies' ? [i] : []));
    if (munch.length) {
      const food = await loadQuestions(Math.min(20, munch.length + 4), EVENTS.MUNCHIES_CATEGORY, this.settings.difficulty, undefined, this.seen).catch(() => null);
      if (gameId !== this.gameId || (this.phase as RoomPhase) !== 'loading') return;
      const swapped = swapIn(this.questions, munch, food?.questions ?? [], (q) => q.category === 'Munchies');
      for (const i of munch) if (!swapped.has(i)) this.events[i] = null; // no food question fit: play it normally
      this.addSeen(this.questions.map((q) => qid(q.question)));
    }
    bump('party_start');
    bump('party_players', [...this.players.values()].filter((p) => p.socketId).length);
    bumpGame(this.settings.category, this.settings.difficulty);
    this.setPhase('getready', TIMING.GET_READY_MS, () => this.askQuestion());
  }

  private askQuestion() {
    for (const p of this.players.values()) p.answer = null;
    this.reveal = null;
    const ev = this.events[this.qIndex] ?? null;
    // New event: everyone sees its intro card first.
    if (startsEvent(ev) && !this.introduced.has(this.qIndex)) {
      this.introduced.add(this.qIndex);
      this.setPhase('event', EVENTS.INTRO_MS, () => this.askQuestion());
      return;
    }
    this.qDuration = questionMs(ev);
    // The server waits a little past the visible timer to accept laggy answers.
    this.setPhase('question', this.qDuration, () => this.revealAnswer(), this.qDuration + TIMING.ANSWER_GRACE_MS);
  }

  answer(playerId: string, index: number, choice: number) {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'question' || index !== this.qIndex || p.answer) return;
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
    const msLeft = Math.max(0, this.phaseEndsAt - Date.now());
    p.answer = { choice, msLeft };
    this.broadcast();
    this.checkAllAnswered();
  }

  /** End the question early once every connected player has answered. */
  private checkAllAnswered() {
    if (this.phase !== 'question') return;
    const live = this.connected;
    if (live.length > 0 && live.every((p) => p.answer)) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.revealAnswer(), TIMING.MP_ALL_ANSWERED_DELAY_MS);
    }
  }

  private revealAnswer() {
    const q = this.questions[this.qIndex];
    const ev = this.events[this.qIndex] ?? null;
    const results: RevealInfo['results'] = {};
    for (const p of this.players.values()) {
      const outcome = !p.answer ? 'timeout' : p.answer.choice === q.correctIndex ? 'correct' : 'wrong';
      const res: AnswerResult = scoreAnswer(outcome, p.answer?.msLeft ?? 0, p.streak, p.meter, { totalMs: this.qDuration || questionMs(ev), bonus: eventBonus(ev) });
      p.score += res.points;
      p.streak = res.streak;
      p.meter = res.meterAfter;
      p.peakMeter = Math.max(p.peakMeter, p.meter);
      if (outcome === 'correct') p.correctCount++;
      results[p.id] = { ...res, choice: p.answer?.choice ?? -1 };
      if (res.outcome === 'correct') addHits(res.streakHit ? 2 : 1);
      if (p.socketId) bump('answers');
      if (res.outcome === 'correct') bump('correct');
    }
    this.reveal = { index: this.qIndex, correctIndex: q.correctIndex, results };
    const last = this.qIndex >= this.questions.length - 1;
    // Mid-Lightning: short reveal, skip the leaderboard, straight to the next one.
    if (!last && ev?.kind === 'lightning' && this.events[this.qIndex + 1]?.kind === 'lightning') {
      this.setPhase('reveal', EVENTS.LIGHTNING_REVEAL_MS, () => {
        this.qIndex++;
        this.askQuestion();
      });
      return;
    }
    this.setPhase('reveal', TIMING.MP_REVEAL_MS, () => (last ? this.finish() : this.showLeaderboard()));
  }

  private showLeaderboard() {
    this.setPhase('leaderboard', TIMING.MP_LEADERBOARD_MS, () => {
      this.qIndex++;
      this.askQuestion();
    });
  }

  private finish() {
    bump('party_finish');
    this.setPhase('final');
  }

  /** Host: back to the lobby with everyone's scores reset. */
  playAgain() {
    if (this.phase !== 'final') return;
    this.gameId++;
    // Drop players who are gone (closed the tab); they can rejoin with the code.
    for (const [id, p] of this.players) if (!p.socketId) this.players.delete(id);
    this.resetScores();
    this.questions = [];
    this.events = [];
    this.introduced.clear();
    this.reveal = null;
    this.qIndex = 0;
    this.setPhase('lobby');
  }

  private resetScores() {
    for (const p of this.players.values()) {
      Object.assign(p, { score: 0, meter: 0, peakMeter: 0, streak: 0, correctCount: 0, answer: null });
    }
  }

  // ---------- Connections ----------

  attach(p: Player, socket: Sock) {
    // Same player opened a second tab: the old one is bumped.
    if (p.socketId && p.socketId !== socket.id) {
      const old = this.io.sockets.sockets.get(p.socketId);
      if (old) {
        old.data = {};
        old.leave(this.code);
        old.emit('room:kicked', 'You joined from another tab.');
      }
    }
    p.socketId = socket.id;
    socket.data = { code: this.code, playerId: p.id };
    void socket.join(this.code);
    this.emptySince = null;
    // Host came back before the grace period ran out: keep the crown.
    if (p.id === this.hostId && this.hostTimer) {
      clearTimeout(this.hostTimer);
      this.hostTimer = null;
    }
    // Host is gone and no grace timer is pending: hand the crown over now.
    if (!this.players.get(this.hostId)?.socketId && !this.hostTimer) this.passHost();
  }

  detach(playerId: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.socketId = null;
    if (playerId === this.hostId && !this.hostTimer) {
      this.hostTimer = setTimeout(() => {
        this.hostTimer = null;
        if (!this.players.get(this.hostId)?.socketId) this.passHost();
        this.broadcast();
      }, ROOMS.HOST_TRANSFER_GRACE_MS);
    }
    if (this.connected.length === 0) this.emptySince = Date.now();
    this.broadcast();
    this.checkAllAnswered();
  }

  /** Remove a player for good (they pressed Leave). */
  remove(playerId: string) {
    this.players.delete(playerId);
    if (playerId === this.hostId) this.passHost();
    if (this.connected.length === 0) this.emptySince = Date.now();
    this.broadcast();
    this.checkAllAnswered();
  }

  /** Give host to the next connected player (in join order). */
  private passHost() {
    const next = this.connected.find((p) => p.id !== this.hostId) ?? this.connected[0];
    if (next) this.hostId = next.id;
    else if (!this.players.has(this.hostId)) this.hostId = this.players.keys().next().value ?? '';
  }

  destroy() {
    if (this.timer) clearTimeout(this.timer);
    if (this.hostTimer) clearTimeout(this.hostTimer);
    this.gameId++;
  }
}

// ---------- Room manager + socket wiring ----------

export function attachRooms(io: IO) {
  const rooms = new Map<string, Room>();

  const newCode = () => {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOMS.CODE_LENGTH; i++) code += ROOMS.CODE_ALPHABET[Math.floor(Math.random() * ROOMS.CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
  };

  // Sweep rooms that have been empty too long.
  setInterval(() => {
    for (const [code, room] of rooms) {
      if (room.players.size === 0 || (room.emptySince && Date.now() - room.emptySince > ROOMS.EMPTY_ROOM_TTL_MS)) {
        room.destroy();
        rooms.delete(code);
        console.log(`[rooms] closed ${code} (${rooms.size} open)`);
      }
    }
  }, 30_000).unref();

  const roomOf = (s: Sock) => (s.data.code ? rooms.get(s.data.code) : undefined);
  const isHost = (s: Sock, r: Room) => r.hostId === s.data.playerId;

  /** A socket may only be in one room at a time. */
  const leaveCurrent = (s: Sock, forever: boolean) => {
    const r = roomOf(s);
    if (!r || !s.data.playerId) return;
    void s.leave(r.code);
    if (forever) r.remove(s.data.playerId);
    else r.detach(s.data.playerId);
    s.data = {};
  };

  io.on('connection', (socket: Sock) => {
    // Wrap handlers so a bad payload can never crash the server.
    const safe = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
      try {
        fn(...a);
      } catch (err) {
        console.error('[rooms] handler error', err);
      }
    };
    const reply = (ack: unknown, a: JoinAck) => typeof ack === 'function' && ack(a);

    socket.on('room:create', safe((p, ack) => {
      const name = cleanName(p?.name);
      if (!name) return reply(ack, { ok: false, error: 'Pick a nickname first.' });
      leaveCurrent(socket, true);
      const room = new Room(newCode(), io);
      rooms.set(room.code, room);
      const player = room.addPlayer(name, cleanLook(p?.look));
      room.attach(player, socket);
      room.addSeen(cleanSeen(p?.seen));
      console.log(`[rooms] ${room.code} created by ${name} (${rooms.size} open)`);
      bump('party_host');
      reply(ack, { ok: true, code: room.code, playerId: player.id, token: player.token, snapshot: room.snapshot() });
      room.broadcast();
    }));

    socket.on('room:join', safe((p, ack) => {
      const code = String(p?.code ?? '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return reply(ack, { ok: false, error: `No room called ${code || '????'}.` });
      const name = cleanName(p?.name);
      if (!name) return reply(ack, { ok: false, error: 'Pick a nickname first.' });
      if (room.players.size >= ROOMS.MAX_PLAYERS) return reply(ack, { ok: false, error: 'That room is full.' });
      if ([...room.players.values()].some((x) => x.name.toLowerCase() === name.toLowerCase())) {
        return reply(ack, { ok: false, error: 'Someone in there already has that name.' });
      }
      leaveCurrent(socket, true);
      const player = room.addPlayer(name, cleanLook(p?.look));
      room.attach(player, socket);
      room.addSeen(cleanSeen(p?.seen));
      bump('party_join');
      reply(ack, { ok: true, code: room.code, playerId: player.id, token: player.token, snapshot: room.snapshot() });
      room.broadcast();
    }));

    socket.on('room:rejoin', safe((p, ack) => {
      const room = rooms.get(String(p?.code ?? '').toUpperCase());
      const player = room?.players.get(String(p?.playerId ?? ''));
      if (!room || !player || player.token !== p?.token) return reply(ack, { ok: false, error: 'That game is over.' });
      if (socket.data.code && socket.data.code !== room.code) leaveCurrent(socket, false);
      room.attach(player, socket);
      reply(ack, { ok: true, code: room.code, playerId: player.id, token: player.token, snapshot: room.snapshot() });
      room.broadcast();
    }));

    socket.on('room:leave', safe(() => leaveCurrent(socket, true)));

    socket.on('room:settings', safe((s) => {
      const r = roomOf(socket);
      if (!r || !isHost(socket, r) || r.phase !== 'lobby') return;
      r.settings = cleanSettings(s ?? {}, r.settings);
      r.broadcast();
    }));

    socket.on('game:start', safe(() => {
      const r = roomOf(socket);
      if (r && isHost(socket, r)) void r.start();
    }));

    socket.on('game:answer', safe((p) => {
      const r = roomOf(socket);
      if (r && socket.data.playerId) r.answer(socket.data.playerId, Number(p?.index), Number(p?.choice));
    }));

    socket.on('game:playAgain', safe(() => {
      const r = roomOf(socket);
      if (r && isHost(socket, r)) r.playAgain();
    }));

    socket.on('disconnect', safe(() => leaveCurrent(socket, false)));
  });

  return rooms;
}
