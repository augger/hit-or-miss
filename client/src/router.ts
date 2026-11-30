/**
 * Minimal screen router. A screen is a function that renders into #app
 * and optionally returns a cleanup function (stop timers, sockets...).
 */
export type Cleanup = () => void;
export type Screen = (app: HTMLElement) => Cleanup | void;

let cleanup: Cleanup | null = null;

export function show(screen: Screen) {
  const app = document.getElementById('app')!;
  cleanup?.();
  cleanup = null;
  app.innerHTML = '';
  app.className = '';
  window.scrollTo(0, 0);
  cleanup = screen(app) ?? null;
}
