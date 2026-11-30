/**
 * Anonymous analytics. Sends an event name plus a random id kept in this
 * browser (no names, no cookies, no IPs stored). Feeds the /stats page.
 */
const KEY = 'hom.uid';

export function uid(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'anon' + Math.random().toString(36).slice(2, 14);
  }
}

export type TrackEvent = 'visit' | 'age_ok' | 'age_no' | 'solo_start' | 'solo_finish' | 'share';

export function track(type: TrackEvent, extra: Record<string, unknown> = {}) {
  try {
    void fetch('/api/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, uid: uid(), ...extra }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* analytics must never break the game */
  }
}

export const isMobile = () => matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
