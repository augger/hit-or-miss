/**
 * ============================================================
 *  STONEDLE: GAME TUNING
 * ============================================================
 * Every number that affects gameplay lives here so you can tune
 * the game without hunting through code. Shared by the client
 * (solo mode, animations) and the server (multiplayer rules).
 */

// ---------- Timing ----------
export const TIMING = {
  /** Seconds players get per question. */
  QUESTION_SECONDS: 20,
  /** Extra ms the server still accepts an answer after time is up (network lag). */
  ANSWER_GRACE_MS: 750,
  /** Solo: how long the correct answer is shown before the next question. */
  SOLO_REVEAL_MS: 2600,
  /** Multiplayer: "who got it right" screen. */
  MP_REVEAL_MS: 4000,
  /** Multiplayer: short leaderboard between questions. */
  MP_LEADERBOARD_MS: 4000,
  /** Multiplayer: pause after everyone has answered before revealing. */
  MP_ALL_ANSWERED_DELAY_MS: 700,
  /** Countdown shown before the first question. */
  GET_READY_MS: 3000,
  /** Timer turns red / ticks for the last N seconds. */
  WARNING_SECONDS: 5,
} as const;

// ---------- Scoring ----------
export const SCORING = {
  /** Points for any correct answer. */
  BASE_POINTS: 100,
  /** Max extra points for an instant answer (scales linearly with time left). */
  SPEED_BONUS_MAX: 100,
  /** Correct answers in a row needed to trigger a streak. */
  STREAK_THRESHOLD: 3,
  /** Multiplier at the threshold (e.g. 3rd correct in a row). */
  STREAK_MULTIPLIER_START: 1.5,
  /** Added for each further correct answer in the streak. */
  STREAK_MULTIPLIER_STEP: 0.25,
  /** Multiplier cap. */
  STREAK_MULTIPLIER_MAX: 2.5,
  /** Allowed question counts in the menus. */
  QUESTION_COUNTS: [10, 15, 20] as const,
} as const;

// ---------- High meter ----------
export const METER = {
  MIN: 0,
  MAX: 100,
  /** Meter gained for a normal correct answer (single puff). */
  GAIN_HIT: 12,
  /** Meter gained for a streak answer (double puff). */
  GAIN_STREAK_HIT: 18,
  /** Meter lost on a wrong answer or timeout (cough, sober up a bit). */
  DROP_MISS: 3,
  /**
   * "Highest of the Night" award: true = whoever reached the highest
   * peak meter during the game; false = highest meter at the very end.
   */
  AWARD_USES_PEAK: true,
} as const;

/** Tiers in ascending order. `min` is the inclusive lower bound of the meter. */
export const TIERS = [
  { id: 0, name: 'Sober', min: 0, color: '#9aa0b4' },
  { id: 1, name: 'Buzzed', min: 17, color: '#7dffb0' },
  { id: 2, name: 'Geeked', min: 34, color: '#39ff14' },
  { id: 3, name: 'Baked', min: 50, color: '#ffd23f' },
  { id: 4, name: 'Cooked', min: 67, color: '#ff6ec7' },
  { id: 5, name: 'Greened Out', min: 84, color: '#7bd36a' },
  { id: 6, name: 'Astral Plane', min: 100, color: '#b388ff' },
] as const;

export type TierId = (typeof TIERS)[number]['id'];

// ---------- Rooms / multiplayer ----------
export const ROOMS = {
  CODE_LENGTH: 4,
  /** Letters used for room codes (no I/O/0/1 lookalikes). */
  CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  MAX_PLAYERS: 12,
  NAME_MAX_LENGTH: 12,
  /** If the host disconnects, wait this long before handing host to someone else. */
  HOST_TRANSFER_GRACE_MS: 4000,
  /** Delete a room once nobody has been connected for this long. */
  EMPTY_ROOM_TTL_MS: 5 * 60 * 1000,
} as const;

// ---------- Trivia source ----------
export const TRIVIA = {
  OPENTDB_URL: 'https://opentdb.com/api.php',
  /** OpenTDB allows one request per IP every 5 seconds. */
  OPENTDB_MIN_INTERVAL_MS: 5100,
  OPENTDB_TIMEOUT_MS: 6000,
  /** Client (solo) gives up on the server and uses bundled questions after this. */
  CLIENT_FETCH_TIMEOUT_MS: 9000,
  /** Share of each game drawn from our own bundled questions (the rest from OpenTDB). */
  BUNDLED_SHARE: 0.3,
} as const;

/**
 * Categories offered in menus. `id` = OpenTDB category id (0 = any).
 * `local: true` = our own bundled questions only (OpenTDB has no such category).
 */
export const CATEGORIES = [
  { id: 0, name: 'Anything Goes' },
  { id: 1001, name: 'Brain Rot & Memes', local: true },
  { id: 1002, name: '420 Culture', local: true },
  { id: 1004, name: 'Munchies', local: true },
  { id: 1005, name: 'Stoner Movies & TV', local: true },
  { id: 1006, name: 'Hip-Hop', local: true },
  { id: 1007, name: 'Mind Blown', local: true },
  { id: 1008, name: 'Throwback', local: true },
  { id: 1003, name: 'Business & Money', local: true },
  { id: 9, name: 'General Knowledge' },
  { id: 11, name: 'Film' },
  { id: 12, name: 'Music' },
  { id: 14, name: 'Television' },
  { id: 15, name: 'Video Games' },
  { id: 17, name: 'Science & Nature' },
  { id: 21, name: 'Sports' },
  { id: 22, name: 'Geography' },
  { id: 23, name: 'History' },
  { id: 27, name: 'Animals' },
] as const;

/** OpenTDB's Sports category is mostly soccer: cap soccer questions at this share of a game. */
export const SPORTS = { ID: 21, MAX_SOCCER_SHARE: 0.15 } as const;

/**
 * Difficulty modes. `allow` = which OpenTDB difficulties can show up, best first.
 * Chill only serves easy questions; Normal is mostly easy with some medium.
 */
export const DIFFICULTIES = ['chill', 'normal', 'brainy'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_INFO: Record<Difficulty, { label: string; allow: readonly string[] }> = {
  chill: { label: 'Chill', allow: ['easy'] },
  normal: { label: 'Normal', allow: ['easy', 'medium'] },
  brainy: { label: 'Big Brain', allow: ['medium', 'hard', 'easy'] },
};

// ---------- Character customization ----------
export const LOOKS = {
  /** Hoodie colors players can pick. */
  COLORS: ['#39ff14', '#b388ff', '#ff6ec7', '#ffd23f', '#3fd0ff', '#ff7a3f', '#f4f4f4', '#ff4d6d', '#2b2540', '#7a4a2a'],
  /** Real skin tones, then the fun ones (alien green, smurf blue, grape, bubblegum, moon gray). */
  SKINS: ['#ffd9b8', '#f1c27d', '#c68642', '#8d5524', '#5c3a1e', '#8fe07a', '#7cc4ff', '#c79bff', '#ff9ecb', '#b9c1cc'],
  /** Eye (iris) colors. First is the classic dark look. */
  EYES: ['#14101c', '#6b3e1f', '#3f8cff', '#2fbf4a', '#a0782c', '#8a93a6', '#e23b3b', '#a35cff', '#ffc83f'],
  /** Smoke colors; 'rainbow' cycles neon colors. */
  SMOKES: ['classic', 'green', 'pink', 'blue', 'purple', 'gold', 'rainbow'] as const,
  BODIES: ['skinny', 'regular', 'chunky'] as const,
  HAIRS: ['#3a2516', '#141018', '#e8c36a', '#b5452a', '#ff6ec7', '#3fd0ff', '#b388ff', '#39ff14', '#e8e8f0'],
  BUILDS: ['guy', 'girl'] as const,
  HATS: [
    'beanie', 'cap', 'bucket', 'headband', 'wizard', 'flowers', 'crown', 'cowboy', 'tophat', 'propeller',
    'party', 'viking', 'halo', 'chef', 'cone', 'frog', 'headphones', 'mushroom', 'bow', 'santa', 'none',
  ] as const,
  /** What your character smokes out of. */
  PIECES: ['joint', 'blunt', 'beaker', 'tube', 'spoon', 'sherlock', 'pen', 'disposable'] as const,
} as const;

export const HAT_LABELS: Record<(typeof LOOKS.HATS)[number], string> = {
  none: 'No hat', beanie: 'Beanie', cap: 'Cap', bucket: 'Bucket', headband: 'Headband', wizard: 'Wizard',
  flowers: 'Flower crown', crown: 'Crown', cowboy: 'Cowboy', tophat: 'Top hat', propeller: 'Propeller',
  party: 'Party hat', viking: 'Viking', halo: 'Halo', chef: 'Chef', cone: 'Traffic cone', frog: 'Froggy',
  headphones: 'Headphones', mushroom: 'Shroom cap', bow: 'Bow', santa: 'Santa hat',
};

export const PIECE_LABELS: Record<(typeof LOOKS.PIECES)[number], string> = {
  joint: 'Joint', blunt: 'Blunt', beaker: 'Beaker bong', tube: 'Straight tube', spoon: 'Spoon pipe',
  sherlock: 'Sherlock pipe', pen: 'Vape pen', disposable: 'Disposable',
};
