/**
 * Trivia loading: Open Trivia DB with a bundled fallback.
 * Runs in Node (server) and the browser (solo fallback), so it only
 * uses `fetch` and plain string work, with no DOM.
 */
import { CATEGORIES, DIFFICULTY_INFO, SPORTS, TRIVIA, type Difficulty } from './config';
import type { Question } from './types';
import fallbackRaw from './fallback-questions.json';
import customRaw from './custom-questions.json';
import { qid } from './qid';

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

const FALLBACK = [...(fallbackRaw as RawQuestion[]), ...(customRaw as RawQuestion[])];

/**
 * Every bundled question, tagged with its category (used by the Daily Sesh picker).
 * `limit` = only the first N raw entries (the bank is append-only, so this
 * reproduces the bank as it was when it had N questions).
 */
export function bundledQuestions(limit?: number): (Question & { categoryId?: number })[] {
  return FALLBACK.slice(0, limit).map(normalizeTagged).filter((q): q is TaggedQuestion => q !== null);
}

const EASIEST_FIRST = ['easy', 'medium', 'hard'];

/** Soccer detector for OpenTDB's soccer-heavy Sports category. */
const SOCCER = new RegExp(
  [
    'soccer', 'fifa', 'uefa', 'premier league', 'la liga', 'bundesliga', 'serie a', 'ligue 1', 'eredivisie',
    'champions league', 'europa league', 'world cup', 'euro (19|20)\\d\\d', 'f\\.c\\.', '\\bfc\\b',
    'football club', 'ballon d', 'goalkeeper', 'striker', 'midfielder', 'manchester', 'liverpool', 'arsenal',
    'chelsea', 'tottenham', 'barcelona', 'real madrid', 'atl[eé]tico', 'juventus', 'bayern', 'borussia',
    'ajax', 'celtic', 'inter milan', 'ac milan', 'psg', 'paris saint', 'messi', 'ronaldo', 'neymar',
    'pel[eé]', 'maradona', 'zidane', 'beckham', 'mbapp', 'copa ', 'mls\\b',
    // "football" without an American-football hint is almost always soccer on OpenTDB.
    '^(?!.*(nfl|american football|super bowl|touchdown|quarterback)).*\\bfootball\\b',
  ].join('|'),
  'i',
);
export const isSoccer = (q: Pick<Question, 'question' | 'answers'>) => SOCCER.test(`${q.question} ${q.answers.join(' ')}`);

// ---------- Giveaways ----------

/** A question's right answer, simplified for comparing ("The Beatles" -> "beatles"). */
const answerKey = (q: Question) =>
  decodeEntities(q.answers[q.correctIndex] ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/^\s*(the|a|an)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
const textKey = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ')} `;

/**
 * Two questions clash when one gives the other away (its answer is named in the
 * other's question) or they share the same answer. Numbers are left alone:
 * "1969" answering two different questions gives nothing away.
 */
export function clashes(a: Question, b: Question): boolean {
  const ka = answerKey(a);
  const kb = answerKey(b);
  const words = (k: string) => k.length >= 3 && /[a-z]/.test(k);
  if (words(ka) && ka === kb) return true;
  if (words(ka) && ka.length >= 4 && textKey(b.question).includes(` ${ka} `)) return true;
  if (words(kb) && kb.length >= 4 && textKey(a.question).includes(` ${kb} `)) return true;
  return false;
}
const clashesAny = (q: Question, list: Question[]) => list.some((c) => c !== q && clashes(q, c));

const isLocalCategory = (id: number) => CATEGORIES.some((c) => c.id === id && 'local' in c && c.local);

/**
 * Choose `count` questions from a pool, honoring the difficulty mode
 * (Chill = easy only, Normal = mostly easy with up to 40% medium) and the
 * Sports soccer cap. May return fewer than `count` if the pool is thin.
 */
export function selectQuestions<T extends Question>(
  pool: T[],
  count: number,
  category: number,
  difficulty: Difficulty,
  avoid: Question[] = [],
  fillWithClashes = true,
): T[] {
  const allow = DIFFICULTY_INFO[difficulty]?.allow ?? DIFFICULTY_INFO.chill.allow;
  const soccerCap = category === SPORTS.ID ? Math.max(1, Math.floor(count * SPORTS.MAX_SOCCER_SHARE)) : Infinity;
  const buckets = new Map(allow.map((d) => [d, shuffle(pool.filter((q) => q.difficulty === d))]));
  // How many of each difficulty to aim for.
  const quota = new Map<string, number>();
  if (difficulty === 'normal') {
    const mediumAvail = buckets.get('medium')?.length ?? 0;
    const medium = Math.min(Math.ceil(count * 0.4), mediumAvail);
    quota.set('medium', medium).set('easy', count - medium);
  } else if (difficulty === 'brainy') {
    // Free mix, but lean hard: at least ~40% hard when there are enough.
    const hard = Math.min(Math.ceil(count * 0.4), buckets.get('hard')?.length ?? 0);
    const medium = Math.min(Math.ceil(count * 0.4), buckets.get('medium')?.length ?? 0);
    quota.set('hard', hard).set('medium', medium).set('easy', count - hard - medium);
  } else {
    quota.set('easy', count);
  }
  const chosen: T[] = [];
  let soccer = 0;
  let strict = true;
  const take = (q: T) => {
    if (chosen.length >= count || chosen.includes(q)) return false;
    if (strict && clashesAny(q, [...avoid, ...chosen])) return false;
    if (isSoccer(q)) {
      if (soccer >= soccerCap) return false;
      soccer++;
    }
    chosen.push(q);
    return true;
  };
  // Pass 1: fill quotas. Pass 2: any allowed difficulty, easiest first.
  for (const [d, n] of quota) {
    let got = 0;
    for (const q of buckets.get(d) ?? []) if (got < n && take(q)) got++;
  }
  const easiest = [...allow].sort((a, b) => EASIEST_FIRST.indexOf(a) - EASIEST_FIRST.indexOf(b));
  for (const d of easiest) for (const q of buckets.get(d) ?? []) take(q);
  // Pool too small to avoid every giveaway: fill up anyway rather than come up short.
  if (fillWithClashes) {
    strict = false;
    for (const d of easiest) for (const q of buckets.get(d) ?? []) take(q);
  }
  return shuffle(chosen);
}

/**
 * Pick questions from the bundled set. Honors category + difficulty mode,
 * then relaxes: other difficulties in the category (easiest first), then
 * other categories, so a game always gets its full count.
 */
export function pickFallback(
  count: number,
  category = 0,
  difficulty: Difficulty = 'chill',
  exclude: Set<string> = new Set(),
  seen: Set<string> = new Set(),
  avoid: Question[] = [],
): Question[] {
  const everything = FALLBACK.map(normalizeTagged).filter((q): q is TaggedQuestion => q !== null && !exclude.has(q.question));
  // Questions this player/room hasn't seen yet come first; seen ones only if we run out.
  const all = everything.filter((q) => !seen.has(qid(q.question)));
  const inCat = all.filter((q) => category === 0 || q.categoryId === category);
  // Giveaway-free first, even if that means a harder (or off-category) question; clashes only as a last resort.
  const chosen = selectQuestions(inCat, count, category, difficulty, avoid, false);
  const fits = (q: TaggedQuestion, strict: boolean) =>
    !chosen.some((c) => c.question === q.question) && (!strict || !clashesAny(q, [...avoid, ...chosen]));
  const relax = (pool: TaggedQuestion[], strict = true) => {
    const sorted = shuffle(pool).sort((a, b) => EASIEST_FIRST.indexOf(a.difficulty) - EASIEST_FIRST.indexOf(b.difficulty));
    for (const q of sorted) {
      if (chosen.length >= count) break;
      if (fits(q, strict)) chosen.push(q);
    }
  };
  relax(inCat.filter((q) => category !== SPORTS.ID || !isSoccer(q)));
  relax(inCat);
  relax(inCat, false);
  // Ran out of new ones in this category: repeat the ones seen longest ago (stay on topic).
  const order = new Map([...seen].map((id, i) => [id, i]));
  const oldestFirst = (pool: TaggedQuestion[]) => {
    const sorted = [...pool].sort((a, b) => (order.get(qid(a.question)) ?? -1) - (order.get(qid(b.question)) ?? -1));
    for (const strict of [true, false])
      for (const q of sorted) {
        if (chosen.length >= count) break;
        if (fits(q, strict)) chosen.push(q);
      }
  };
  if (category !== 0) oldestFirst(everything.filter((q) => q.categoryId === category));
  relax(all.filter((q) => !isLocalCategory(q.categoryId ?? 0)));
  oldestFirst(everything);
  return chosen.slice(0, count).map(({ categoryId: _c, ...q }) => q as Question);
}

type TaggedQuestion = Question & { categoryId?: number };
function normalizeTagged(raw: RawQuestion): TaggedQuestion | null {
  const q = normalize(raw);
  return q ? { ...q, categoryId: raw.categoryId } : null;
}

// ---------- Open Trivia DB ----------

let lastRequestAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * OpenTDB session token: OpenTDB never serves the same question twice to one
 * token until that category runs dry (then we reset it). Tokens die after
 * 6 hours idle, so we refresh after 5.
 */
let token = '';
let tokenUsedAt = 0;
const tokenUrl = (base: string) => (/api\.php$/.test(base) ? base.replace(/api\.php$/, 'api_token.php') : '');

async function throttle() {
  const wait = lastRequestAt + TRIVIA.OPENTDB_MIN_INTERVAL_MS - Date.now();
  lastRequestAt = Date.now() + Math.max(0, wait);
  if (wait > 0) await sleep(wait);
}

async function getToken(base: string, reset = false): Promise<string> {
  const url = tokenUrl(base);
  if (!url) return '';
  if (!reset && token && Date.now() - tokenUsedAt < 5 * 3600_000) return token;
  try {
    await throttle();
    const q = reset && token ? `?command=reset&token=${token}` : '?command=request';
    const res = await fetch(url + q, { signal: AbortSignal.timeout(TRIVIA.OPENTDB_TIMEOUT_MS) });
    const data = (await res.json()) as { response_code: number; token?: string };
    if (data.response_code === 0) token = data.token ?? token;
    else token = '';
  } catch {
    token = '';
  }
  tokenUsedAt = Date.now();
  return token;
}

/** One OpenTDB call, respecting its one-request-per-5-seconds limit. */
async function callOpenTdb(params: Record<string, string>, baseUrl: string): Promise<{ code: number; results: RawQuestion[] }> {
  const tok = await getToken(baseUrl);
  await throttle();
  const url = `${baseUrl}?${new URLSearchParams(tok ? { ...params, token: tok } : params)}`;
  tokenUsedAt = Date.now();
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
 * Get `count` questions. Brain Rot (local) only uses the bundled set.
 * Otherwise asks OpenTDB (Chill asks for easy questions directly; other
 * modes grab a big mixed batch and filter), retries once on rate limit,
 * then tops up from the bundled set so a game always gets its full count.
 */
export async function loadQuestions(
  count: number,
  category = 0,
  difficulty: Difficulty = 'chill',
  baseUrl: string = TRIVIA.OPENTDB_URL,
  seen: Set<string> = new Set(),
): Promise<LoadedQuestions> {
  if (isLocalCategory(category)) return { questions: pickFallback(count, category, difficulty, new Set(), seen), source: 'fallback' };

  const sports = category === SPORTS.ID;
  const params: Record<string, string> = { type: 'multiple' };
  if (category) params.category = String(category);
  if (difficulty === 'chill') {
    params.difficulty = 'easy';
    params.amount = String(Math.min(50, sports ? count * 3 : count + 5));
  } else {
    params.amount = '50';
  }

  let pool: Question[] = [];
  try {
    let r = await callOpenTdb(params, baseUrl);
    if (r.code === 5) r = await callOpenTdb(params, baseUrl); // rate limited: wait our turn, retry once
    if (r.code === 3) {
      token = ''; // token expired: get a fresh one
      r = await callOpenTdb(params, baseUrl);
    }
    if (r.code === 4) {
      await getToken(baseUrl, true); // we've seen every question for this request: start over
      r = await callOpenTdb(params, baseUrl);
    }
    if (r.code === 1) {
      // Not enough questions for that request: ask for a big mixed batch and filter ourselves.
      delete params.difficulty;
      params.amount = '50';
      r = await callOpenTdb(params, baseUrl);
      if (r.code === 1) {
        params.amount = String(count);
        r = await callOpenTdb(params, baseUrl);
      }
    }
    if (r.code === 0) pool = r.results.map(normalize).filter((q): q is Question => q !== null && !seen.has(qid(q.question)));
    else console.warn(`[trivia] OpenTDB response_code ${r.code}, using fallback`);
  } catch (err) {
    console.warn('[trivia] OpenTDB failed, using fallback:', (err as Error).message);
  }

  // Mix in our own bundled questions (about 30% of the game) so they show up even when OpenTDB works.
  const ours = selectQuestions(
    bundledIn(category).filter((q) => !seen.has(qid(q.question))),
    Math.round(count * TRIVIA.BUNDLED_SHARE),
    category,
    difficulty,
  );
  const used = new Set(ours.map((q) => q.question));
  const fetched = selectQuestions(pool.filter((q) => !used.has(q.question)), count - ours.length, category, difficulty, ours);
  const mixed = [...ours, ...fetched];
  if (mixed.length >= count) return { questions: shuffle(mixed).slice(0, count), source: fetched.length ? 'mixed' : 'fallback' };
  const topUp = pickFallback(count - mixed.length, category, difficulty, new Set([...mixed.map((q) => q.question)]), seen, mixed);
  return { questions: shuffle([...mixed, ...topUp]), source: fetched.length ? 'mixed' : 'fallback' };
}

/** Bundled questions for one category (0 = every category, including Brain Rot + 420). */
function bundledIn(category: number): Question[] {
  return FALLBACK.map(normalizeTagged)
    .filter((q): q is TaggedQuestion => q !== null && (category === 0 || q.categoryId === category))
    .map(({ categoryId: _c, ...q }) => q as Question);
}

export const categoryName = (id: number) => CATEGORIES.find((c) => c.id === id)?.name ?? 'Anything Goes';

/**
 * Swap the questions at `slots` for questions from `pool` (Munchies events), skipping any
 * that repeat or give away another question in the game. Returns the slots that got a swap.
 */
export function swapIn(questions: Question[], slots: number[], pool: Question[], accept: (q: Question) => boolean = () => true): Set<number> {
  const done = new Set<number>();
  const left = pool.filter(accept);
  for (const i of slots) {
    const others = questions.filter((_, k) => k !== i);
    const at = left.findIndex((q) => !others.some((o) => o.question === q.question || clashes(o, q)));
    if (at < 0) continue;
    questions[i] = left.splice(at, 1)[0];
    done.add(i);
  }
  return done;
}
