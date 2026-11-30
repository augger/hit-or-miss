/** Tiny DOM helpers. No framework, just strings and querySelector. */

/** Escape user-provided text before putting it in innerHTML. */
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** querySelector that throws if missing (keeps screen code terse). */
export function $<T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Missing element: ${sel}`);
  return el;
}

export function $$<T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll<T>(sel)];
}

let toastTimer = 0;
/** Small message at the bottom of the screen. */
export function toast(msg: string, ms = 2600) {
  const el = document.getElementById('toast')!;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
}

/** Restart a CSS animation class on an element (e.g. a "pop"). */
export function replayClass(el: HTMLElement, cls: string) {
  el.classList.remove(cls);
  void el.offsetWidth; // force reflow so the animation restarts
  el.classList.add(cls);
}

/** Floating "+245" style text that rises from an element and fades. */
export function floatText(anchor: HTMLElement, text: string, color = 'var(--green)') {
  const r = anchor.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'float-text';
  el.textContent = text;
  el.style.color = color;
  el.style.left = `${r.left + r.width / 2}px`;
  el.style.top = `${r.top + r.height * 0.25}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1600);
}
