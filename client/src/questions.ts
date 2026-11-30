/**
 * Loads questions for solo play: asks our server (which talks to Open
 * Trivia DB). If the server is unreachable or slow, falls back to the
 * questions bundled into the client.
 */
import { TRIVIA } from '../../shared/config';
import { pickFallback, type LoadedQuestions } from '../../shared/trivia';
import type { GameSettings } from '../../shared/types';
import { store } from './storage';

export async function loadSoloQuestions(s: GameSettings): Promise<LoadedQuestions> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TRIVIA.CLIENT_FETCH_TIMEOUT_MS);
  try {
    const q = new URLSearchParams({ amount: String(s.count), category: String(s.category), difficulty: s.difficulty, seen: store.seen().join(',') });
    const res = await fetch(`/api/questions?${q}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as LoadedQuestions;
    if (!Array.isArray(data.questions) || data.questions.length === 0) throw new Error('empty');
    return data;
  } catch (err) {
    console.warn('[questions] server unavailable, using bundled questions', err);
    return { questions: pickFallback(s.count, s.category, s.difficulty, new Set(), new Set(store.seen())), source: 'fallback' };
  } finally {
    clearTimeout(timer);
  }
}
