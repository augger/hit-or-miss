/**
 * Entry point: styles, audio, age gate, then either:
 *  - straight back into a multiplayer room (if we were in one), or
 *  - the join screen (opened from a ?room=CODE invite link), or
 *  - the home screen.
 */
import './style.css';
import { show } from './router';
import { store } from './storage';
import { initAudio, sfx } from './audio';
import { initMusic, music } from './music';
import { initHoliday } from './holiday';
import { startFx } from './bgfx';
import { isMobile, track } from './track';
import { ageGateScreen } from './screens/ageGate';
import { galleryScreen } from './screens/gallery';
import { homeScreen } from './screens/home';
import { hooks } from './screens/hooks';
import { hostParty, joinScreen, tryRejoin } from './screens/party';
import { dailyScreen } from './screens/daily';
import { soloSetupScreen } from './screens/solo';

hooks.home = () => show(homeScreen);
hooks.solo = () => show(soloSetupScreen);
hooks.host = () => void hostParty();
hooks.join = (code?: string) => show(joinScreen(code ?? ''));

initAudio();
initMusic();
initHoliday();
startFx();

/**
 * Scale the whole UI to the screen. Everything in style.css is sized as
 * calc(var(--s) * Npx), so one number grows the game on big screens.
 * "wide" switches to the side-by-side layout on laptops / monitors / TVs.
 */
function fitScreen() {
  const w = innerWidth;
  const h = innerHeight;
  const wide = w >= 900 && w / h >= 1.2;
  document.body.classList.toggle('wide', wide);
  const s = wide ? Math.min(w / 1100, h / 690) : Math.min(w / 600, h / 900);
  document.documentElement.style.setProperty('--s', Math.max(1, Math.min(2.4, s)).toFixed(3));
}
fitScreen();
addEventListener('resize', fitScreen);
(window as unknown as { __sfx: unknown }).__sfx = sfx;
(window as unknown as { __music: unknown }).__music = music; // handy for checking audio state from devtools

async function start() {
  const params = new URLSearchParams(location.search);
  const invite = (params.get('room') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  // Rejoin a saved room, unless the link points at a different one.
  const saved = store.session();
  if (saved && (!invite || invite === saved.code) && (await tryRejoin())) return;
  if (invite) hooks.join(invite);
  else if (params.get('ref') === 'daily' || params.has('daily')) show(dailyScreen); // shared Daily Sesh links open it directly
  else hooks.home();
}

function boot() {
  track('visit', { device: isMobile() ? 'mobile' : 'desktop', ref: new URLSearchParams(location.search).get('ref') ?? '' });
  if (new URLSearchParams(location.search).has('gallery')) return show(galleryScreen);
  if (!store.ageOk()) show(ageGateScreen(() => void start()));
  else void start();
}

boot();
