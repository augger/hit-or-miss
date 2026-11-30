/**
 * Every hit your character takes counts toward TOTAL HITS: correct answers,
 * tapping your character on the menu, previewing a new piece. Hits are
 * batched and sent every couple of seconds. (Party-game answers are counted
 * by the server, so they don't go through here.)
 */
let pending = 0;
let timer = 0;

function flush() {
  timer = 0;
  if (pending <= 0) return;
  const n = Math.min(pending, 20);
  pending -= n;
  try {
    void fetch('/api/hits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ n }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* never break the game over a counter */
  }
  if (pending > 0) timer = window.setTimeout(flush, 2000);
}

export function countHit(n = 1) {
  pending += n;
  if (!timer) timer = window.setTimeout(flush, 2000);
}

addEventListener('pagehide', flush);
