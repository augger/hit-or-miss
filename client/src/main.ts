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
import { ageGateScreen } from './screens/ageGate';
import { galleryScreen } from './screens/gallery';
import { homeScreen } from './screens/home';
import { hooks } from './screens/hooks';
import { hostParty, joinScreen, tryRejoin } from './screens/party';

hooks.home = () => show(homeScreen);
hooks.host = () => void hostParty();
hooks.join = (code?: string) => show(joinScreen(code ?? ''));

initAudio();
if (import.meta.env.DEV) (window as unknown as { __sfx: unknown }).__sfx = sfx;

async function start() {
  const params = new URLSearchParams(location.search);
  const invite = (params.get('room') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  // Rejoin a saved room, unless the link points at a different one.
  const saved = store.session();
  if (saved && (!invite || invite === saved.code) && (await tryRejoin())) return;
  if (invite) hooks.join(invite);
  else hooks.home();
}

function boot() {
  if (new URLSearchParams(location.search).has('gallery')) return show(galleryScreen);
  if (!store.ageOk()) show(ageGateScreen(() => void start()));
  else void start();
}

boot();
