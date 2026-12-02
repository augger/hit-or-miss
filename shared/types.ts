/** Types shared between client and server. */
import type { Difficulty, LOOKS } from './config';
import type { GameEvent } from './events';

export type HatId = (typeof LOOKS.HATS)[number];

/** How a player's character looks. Indexes into the LOOKS arrays. */
export interface PlayerLook {
  color: number;
  skin: number;
  hat: HatId;
  /** Index into LOOKS.HAIRS. */
  hair: number;
  build: (typeof LOOKS.BUILDS)[number];
  piece: (typeof LOOKS.PIECES)[number];
  /** Index into LOOKS.EYES. */
  eyes: number;
  smoke: (typeof LOOKS.SMOKES)[number];
  body: (typeof LOOKS.BODIES)[number];
}

/** A normalized trivia question (always 4 options). */
export interface Question {
  category: string;
  difficulty: string;
  question: string;
  answers: string[];
  correctIndex: number;
}

/** A question as sent to players while it's live (no answer!). */
export type PublicQuestion = Omit<Question, 'correctIndex'>;

export interface GameSettings {
  category: number;
  difficulty: Difficulty;
  count: number;
}

export type AnswerOutcome = 'correct' | 'wrong' | 'timeout';

/** Result of one player's answer to one question. */
export interface AnswerResult {
  outcome: AnswerOutcome;
  points: number;
  speedBonus: number;
  multiplier: number;
  streak: number;
  /** True when this was a streak hit (double puff). */
  streakHit: boolean;
  meterBefore: number;
  meterAfter: number;
}

// ---------- Multiplayer snapshots ----------

export type RoomPhase = 'lobby' | 'loading' | 'getready' | 'event' | 'question' | 'reveal' | 'leaderboard' | 'final';

export interface PublicPlayer {
  id: string;
  name: string;
  look: PlayerLook;
  connected: boolean;
  score: number;
  meter: number;
  peakMeter: number;
  streak: number;
  correctCount: number;
  /** Answered the current question yet? (choice stays secret until reveal) */
  answered: boolean;
}

export interface RevealInfo {
  index: number;
  correctIndex: number;
  /** playerId -> result + their choice (-1 = no answer). */
  results: Record<string, AnswerResult & { choice: number }>;
}

/** Full room state; the server sends one of these whenever anything changes. */
export interface RoomSnapshot {
  code: string;
  hostId: string;
  phase: RoomPhase;
  settings: GameSettings;
  players: PublicPlayer[];
  questionIndex: number;
  totalQuestions: number;
  question: PublicQuestion | null;
  reveal: RevealInfo | null;
  /** Ms left in the current timed phase at the moment of sending. */
  phaseRemainingMs: number;
  phaseDurationMs: number;
  /** 'opentdb' or 'fallback' once questions are loaded. */
  questionSource: string;
  /** Random event on the current question (Munchies, Paranoia, Lightning), if any. */
  event: GameEvent | null;
}

export interface JoinAck {
  ok: boolean;
  error?: string;
  code?: string;
  playerId?: string;
  token?: string;
  snapshot?: RoomSnapshot;
}

/** Socket.IO event maps (typed on both ends). */
export interface ClientToServer {
  'room:create': (p: { name: string; look: PlayerLook; seen?: string[] }, ack: (a: JoinAck) => void) => void;
  'room:join': (p: { code: string; name: string; look: PlayerLook; seen?: string[] }, ack: (a: JoinAck) => void) => void;
  'room:rejoin': (p: { code: string; playerId: string; token: string }, ack: (a: JoinAck) => void) => void;
  'room:leave': () => void;
  'room:settings': (s: Partial<GameSettings>) => void;
  'game:start': () => void;
  'game:answer': (p: { index: number; choice: number }) => void;
  'game:playAgain': () => void;
}

export interface ServerToClient {
  'room:state': (s: RoomSnapshot) => void;
  'room:kicked': (reason: string) => void;
}
