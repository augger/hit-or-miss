/**
 * Trivia loading: Open Trivia DB with a bundled fallback.
 * Runs in Node (server) and the browser (solo fallback), so it only
 * uses `fetch` and plain string work, with no DOM.
 */
import { CATEGORIES, TRIVIA, type Difficulty } from './config';
import type { Question } from './types';
import fallbackRaw from './fallback-questions.json';

/** Raw question shape (OpenTDB and our fallback file share it). */
interface RawQuestion {
  category: string;
  categoryId?: number;
  difficulty: string;
  question: string;
  correct_answer?: string;
  incorrect_answers?: string[];
  correct?: string;
  incorrect?: string[];
}

// ---------- HTML entity decoding ----------

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…',
  ndash: '–', mdash: '—', laquo: '«', raquo: '»', deg: '°',
  shy: '', eacute: 'é', Eacute: 'É', egrave: 'è', ecirc: 'ê', euml: 'ë', aacute: 'á', Aacute: 'Á',
  agrave: 'à', acirc: 'â', auml: 'ä', Auml: 'Ä', aring: 'å', Aring: 'Å', atilde: 'ã', aelig: 'æ',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï', oacute: 'ó', Oacute: 'Ó', ograve: 'ò',
  ocirc: 'ô', ouml: 'ö', Ouml: 'Ö', otilde: 'õ', oslash: 'ø', Oslash: 'Ø', uacute: 'ú',
  Uacute: 'Ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü', Uuml: 'Ü', ntilde: 'ñ', Ntilde: 'Ñ',
  ccedil: 'ç', Ccedil: 'Ç', szlig: 'ß', yacute: 'ý', euro: '€', pound: '£', yen: '¥',
  cent: '¢', copy: '©', reg: '®', trade: '™', times: '×', divide: '÷', pi: 'π', micro: 'µ',
  sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾', prime: '′', Prime: '″',
  iexcl: '¡', iquest: '¿', middot: '·', bull: '•', sect: '§', para: '¶', Delta: 'Δ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', omega: 'ω', Omega: 'Ω', scaron: 'š', Scaron: 'Š',
  zcaron: 'ž', Zcaron: 'Ž', oelig: 'œ', OElig: 'Œ', lrm: '', rlm: '',
};

/** Decode HTML entities like `&quot;`, `&#039;` and `&#x27;` into real characters. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body] ?? match;
  });
}

// ---------- Helpers ----------

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Turn a raw question into our 4-option, shuffled, decoded format. */
export function normalize(raw: RawQuestion): Question | null {
  const correct = raw.correct_answer ?? raw.correct;
  const wrong = raw.incorrect_answers ?? raw.incorrect;
  if (!correct || !wrong || wrong.length < 3) return null;
  const answers = shuffle([correct, ...wrong.slice(0, 3)]);
  return {
    category: decodeEntities(raw.category).replace(/^Entertainment: |^Science: /, ''),
    difficulty: raw.difficulty,
    question: decodeEntities(raw.question),
    answers: answers.map(decodeEntities),
    correctIndex: answers.indexOf(correct),
  };
}

const FALLBACK = fallbackRaw as RawQuestion[];

/**
 * Pick questions from the bundled set. Tries to honor category and
 * difficulty, relaxing each filter if there aren't enough matches.
 */
export function pickFallback(count: number, category = 0, difficulty: Difficulty = 'any', exclude: Set<string> = new Set()): Question[] {
  const fresh = FALLBACK.filter((q) => !exclude.has(decodeEntities(q.question)));
  const byCat = (q: RawQuestion) => category === 0 || q.categoryId === category;
  const byDiff = (q: RawQuestion) => difficulty === 'any' || q.difficulty === difficulty;
  // Best match first, then progressively looser pools.
  const pools = [fresh.filter((q) => byCat(q) && byDiff(q)), fresh.filter(byCat), fresh];
  const chosen: RawQuestion[] = [];
  for (const pool of pools) {
    for (const q of shuffle(pool)) {
      if (chosen.length >= count) break;
      if (!chosen.includes(q)) chosen.push(q);
    }
  }
  return chosen.map(normalize).filter((q): q is Question => q !== null);
}

// ---------- Open Trivia DB ----------

let lastRequestAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One OpenTDB call, respecting its one-request-per-5-seconds limit. */
async function callOpenTdb(params: Record<string, string>, baseUrl: string): Promise<{ code: number; results: RawQuestion[] }> {
  const wait = lastRequestAt + TRIVIA.OPENTDB_MIN_INTERVAL_MS - Date.now();
  lastRequestAt = Date.now() + Math.max(0, wait);
  if (wait > 0) await sleep(wait);

  const url = `${baseUrl}?${new URLSearchParams(params)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TRIVIA.OPENTDB_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { response_code: number; results: RawQuestion[] };
    return { code: data.response_code, results: data.results ?? [] };
  } finally {
    clearTimeout(timer);
  }
}

export interface LoadedQuestions {
  questions: Question[];
  source: 'opentdb' | 'fallback' | 'mixed';
}

/**
 * Get `count` questions. Tries OpenTDB, retries once on rate limit,
 * relaxes difficulty if OpenTDB doesn't have enough, and tops up from
 * the bundled set so a game always gets its full question count.
 */
export async function loadQuestions(
  count: number,
  category = 0,
  difficulty: Difficulty = 'any',
  baseUrl: string = TRIVIA.OPENTDB_URL,
): Promise<LoadedQuestions> {
  const params: Record<string, string> = { amount: String(count), type: 'multiple' };
  if (category) params.category = String(category);
  if (difficulty !== 'any') params.difficulty = difficulty;

  let fetched: Question[] = [];
  try {
    let r = await callOpenTdb(params, baseUrl);
    if (r.code === 5) r = await callOpenTdb(params, baseUrl); // rate limited: wait our turn, retry once
    if (r.code === 1 && params.difficulty) {
      // Not enough questions at this difficulty: try any difficulty.
      delete params.difficulty;
      r = await callOpenTdb(params, baseUrl);
    }
    if (r.code === 0) fetched = r.results.map(normalize).filter((q): q is Question => q !== null);
    else console.warn(`[trivia] OpenTDB response_code ${r.code}, using fallback`);
  } catch (err) {
    console.warn('[trivia] OpenTDB failed, using fallback:', (err as Error).message);
  }

  if (fetched.length >= count) return { questions: fetched.slice(0, count), source: 'opentdb' };
  const seen = new Set(fetched.map((q) => q.question));
  const topUp = pickFallback(count - fetched.length, category, difficulty, seen);
  return { questions: [...fetched, ...topUp], source: fetched.length ? 'mixed' : 'fallback' };
}

export const categoryName = (id: number) => CATEGORIES.find((c) => c.id === id)?.name ?? 'Anything Goes';
