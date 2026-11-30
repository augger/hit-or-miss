/**
 * One requestAnimationFrame loop drives every character on screen
 * (your big one + all the minis), instead of one loop each.
 */
export interface Tickable {
  tick(dt: number): void;
}

const items = new Set<Tickable>();
let raf = 0;
let last = 0;

function frame(now: number) {
  // Clamp dt so a backgrounded tab doesn't fast-forward everything.
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const it of items) it.tick(dt);
  raf = items.size ? requestAnimationFrame(frame) : 0;
}

export function addTicker(t: Tickable) {
  items.add(t);
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

export function removeTicker(t: Tickable) {
  items.delete(t);
}
