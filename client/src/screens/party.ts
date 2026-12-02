/**
 * Multiplayer screens: join form, lobby, the synced game and the final
 * awards. Everything is rendered from the server's RoomSnapshot, so a
 * player who reconnects mid-game lands exactly where everyone else is.
 */
import { ROOMS } from '../../../shared/config';
import { highestOfTheNight, tierFor } from '../../../shared/scoring';
import type { JoinAck, PublicPlayer, RoomSnapshot } from '../../../shared/types';
import { openShare } from '../share';
import { sfx } from '../audio';
import { CharacterCard } from '../character/card';
import { getSocket, rejoinSaved, request } from '../net';
import { show, type Screen } from '../router';
import { store } from '../storage';
import { $, esc, floatText, toast } from '../ui';
import { GameView } from './gameView';
import { eventBonus, questionMs } from '../../../shared/events';
import { hooks } from './hooks';
import { settingsForm } from './settingsForm';

// ---------- Entry points ----------

/** Host button on the home screen. */
export async function hostParty() {
  const name = store.name();
  if (!name) {
    toast('Type a nickname first ☝');
    document.querySelector<HTMLInputElement>('.name-input')?.focus();
    return;
  }
  toast('Rolling a room…', 1500);
  const ack = await request('room:create', { name, look: store.look(), seen: store.seen() });
  if (!ack.ok) return toast(ack.error ?? 'Could not create a room.');
  sfx.play('join');
  show(partyScreen(ack));
}

/** Join form. `prefill` comes from a ?room=CODE share link. */
export function joinScreen(prefill = ''): Screen {
  return (app) => {
    app.className = 'join';
    app.innerHTML = `
      <h2 class="screen-title">JOIN PARTY</h2>
      <p class="sub">Get the 4-letter code from the host's screen.</p>
      <form class="panel join-form" autocomplete="off">
        <label class="field"><span>Room code</span>
          <input class="code-input" maxlength="${ROOMS.CODE_LENGTH}" autocapitalize="characters" spellcheck="false" placeholder="ABCD" value="${esc(prefill)}" />
        </label>
        <label class="field"><span>Nickname</span>
          <input class="name-input" maxlength="${ROOMS.NAME_MAX_LENGTH}" placeholder="Your name" value="${esc(store.name())}" />
        </label>
        <div class="join-preview"></div>
        <p class="hint">Change your look on the home screen.</p>
        <button class="btn big pink join-go" type="submit">JOIN</button>
      </form>
      <div class="menu"><button class="btn back-btn">BACK</button></div>`;
    const card = new CharacterCard(store.look(), { size: 'mini' });
    $('.join-preview', app).appendChild(card.el);
    const codeIn = $<HTMLInputElement>('.code-input', app);
    const nameIn = $<HTMLInputElement>('.name-input', app);
    codeIn.addEventListener('input', () => {
      codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z]/g, '');
    });
    (prefill ? nameIn : codeIn).focus();

    const form = $<HTMLFormElement>('.join-form', app);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = codeIn.value.trim();
      const name = nameIn.value.trim();
      if (code.length !== ROOMS.CODE_LENGTH) return toast('Room codes are 4 letters.');
      if (!name) return toast('Pick a nickname.');
      store.setName(name);
      const btn = $<HTMLButtonElement>('.join-go', app);
      btn.disabled = true;
      const ack = await request('room:join', { code, name, look: store.look(), seen: store.seen() });
      btn.disabled = false;
      if (!ack.ok) return toast(ack.error ?? 'Could not join.');
      sfx.play('join');
      history.replaceState(null, '', location.pathname); // drop ?room= from the URL
      show(partyScreen(ack));
    });
    $('.back-btn', app).addEventListener('click', () => {
      history.replaceState(null, '', location.pathname);
      hooks.home();
    });
    return () => card.destroy();
  };
}

/** On page load: if we were in a room, go straight back into it. */
export async function tryRejoin(): Promise<boolean> {
  if (!store.session()) return false;
  const ack = await rejoinSaved();
  if (!ack.ok) return false;
  toast(`Back in room ${ack.code}`);
  show(partyScreen(ack));
  return true;
}

// ---------- The party controller ----------

function partyScreen(init: JoinAck): Screen {
  return (app) => {
    const socket = getSocket();
    const me = init.playerId!;
    let snap = init.snapshot!;
    let mode: 'lobby' | 'game' | 'final' | null = null;
    let cleanupMode: (() => void) | null = null;

    // Game-mode state
    let game: GameView | null = null;
    const minis = new Map<string, CharacterCard>();
    let shownQ = -1;
    let introShown = -1;
    let animatedReveal = -1;
    let myChoice: number | null = null;
    let countdown = 0;
    let lastCount = -1;

    const meP = () => snap.players.find((p) => p.id === me);
    const isHost = () => snap.hostId === me;

    // ----- socket events -----
    const onState = (s: RoomSnapshot) => {
      snap = s;
      if (!meP()) {
        // We were removed (left from another tab, room reset...)
        store.setSession(null);
        toast('You left the room.');
        return hooks.home();
      }
      render();
    };
    const onKicked = (reason: string) => {
      store.setSession(null);
      toast(reason);
      hooks.home();
    };
    const onDisconnect = () => toast('Connection lost. Reconnecting…', 4000);
    const onReconnect = async () => {
      const ack = await rejoinSaved();
      if (ack.ok && ack.snapshot) {
        toast('Reconnected ✌');
        onState(ack.snapshot);
      } else {
        toast('That room is gone.');
        hooks.home();
      }
    };
    socket.on('room:state', onState);
    socket.on('room:kicked', onKicked);
    socket.on('disconnect', onDisconnect);
    socket.io.on('reconnect', onReconnect);

    const leave = () => {
      socket.emit('room:leave');
      store.setSession(null);
      hooks.home();
    };

    // ----- render dispatcher -----
    function render() {
      const want = snap.phase === 'lobby' ? 'lobby' : snap.phase === 'final' ? 'final' : 'game';
      if (want !== mode) {
        cleanupMode?.();
        app.innerHTML = '';
        mode = want;
        cleanupMode = want === 'lobby' ? mountLobby() : want === 'final' ? mountFinal() : mountGame();
      }
      if (mode === 'lobby') updateLobby();
      if (mode === 'game') updateGame();
    }

    // =====================================================================
    // LOBBY
    // =====================================================================
    let lobbyCards = new Map<string, CharacterCard>();
    let lobbyForm: ReturnType<typeof settingsForm> | null = null;

    function mountLobby() {
      app.className = 'lobby';
      const link = `${location.origin}/?room=${snap.code}`;
      app.innerHTML = `
        <h2 class="screen-title">PARTY LOBBY</h2>
        <div class="panel room-code">
          <span>ROOM CODE</span>
          <b class="code">${esc(snap.code)}</b>
          <button class="btn small share-btn">SHARE INVITE LINK</button>
          <small class="link">${esc(link)}</small>
        </div>
        <div class="panel">
          <div class="panel-head">PLAYERS <span class="count"></span></div>
          <div class="lobby-players"></div>
        </div>
        <div class="panel">
          <div class="panel-head">GAME SETTINGS <span class="host-note"></span></div>
          <div class="settings-slot"></div>
        </div>
        <div class="menu">
          <button class="btn big green start-btn">START GAME</button>
          <p class="waiting">Waiting for the host to start…</p>
          <button class="btn leave-btn">LEAVE</button>
        </div>`;
      lobbyCards = new Map();
      lobbyForm = settingsForm(snap.settings, (s) => socket.emit('room:settings', s), isHost());
      $('.settings-slot', app).appendChild(lobbyForm.el);
      $('.share-btn', app).addEventListener('click', async () => {
        const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
        try {
          if (nav.share) await nav.share({ title: 'Stonedle', text: `Join my Stonedle party! Code ${snap.code}`, url: link });
          else {
            await navigator.clipboard.writeText(link);
            toast('Invite link copied!');
          }
        } catch {
          /* share sheet closed */
        }
      });
      $('.start-btn', app).addEventListener('click', () => {
        sfx.play('go');
        socket.emit('game:start');
      });
      $('.leave-btn', app).addEventListener('click', leave);
      return () => {
        lobbyCards.forEach((c) => c.destroy());
        lobbyCards.clear();
        lobbyForm = null;
      };
    }

    function updateLobby() {
      const host = isHost();
      $('.count', app).textContent = `${snap.players.length}/${ROOMS.MAX_PLAYERS}`;
      $('.host-note', app).textContent = host ? '(you pick)' : '(host picks)';
      $('.start-btn', app).hidden = !host;
      $('.waiting', app).hidden = host;
      if (lobbyForm) {
        // Rebuild the form if host status changed (controls enable/disable).
        const editable = !lobbyForm.el.querySelector('select')!.disabled;
        if (editable !== host) {
          lobbyForm = settingsForm(snap.settings, (s) => socket.emit('room:settings', s), host);
          $('.settings-slot', app).replaceChildren(lobbyForm.el);
        } else lobbyForm.set(snap.settings);
      }
      syncCards(lobbyCards, $('.lobby-players', app), snap.players, false);
    }

    // =====================================================================
    // GAME
    // =====================================================================
    function mountGame() {
      app.className = 'party-game';
      const mine = meP()!;
      game = new GameView(app, {
        look: mine.look,
        meter: mine.meter,
        multiplayer: true,
        onAnswer: (choice) => {
          myChoice = choice;
          sfx.play('tap');
          socket.emit('game:answer', { index: snap.questionIndex, choice });
          game?.setStatus('Locked in. Waiting for the others…');
        },
        onTick: () => sfx.play('tick'),
        onExit: () => leave(),
      });
      shownQ = -1;
      introShown = -1;
      animatedReveal = -1;
      return () => {
        clearInterval(countdown);
        minis.forEach((c) => c.destroy());
        minis.clear();
        game?.destroy();
        game = null;
      };
    }

    function updateGame() {
      if (!game) return;
      const mine = meP()!;
      const g = game;
      g.setHud({ index: snap.questionIndex, total: snap.totalQuestions, score: mine.score, streak: mine.streak });
      syncCards(minis, g.minisEl, [...snap.players].sort((a, b) => b.meter - a.meter), true);

      // Keep your character in sync (e.g. after reconnecting), unless it's mid-animation.
      const ch = g.card.character;
      if (snap.phase !== 'reveal' && !ch.busy && ch.meter !== mine.meter) ch.setMeter(mine.meter);

      if (snap.phase !== 'leaderboard') g.overlay(null);
      clearInterval(countdown);

      switch (snap.phase) {
        case 'loading':
          g.clearQuestion('<span class="loading">Rolling up questions…</span>');
          break;

        case 'getready': {
          const ends = performance.now() + snap.phaseRemainingMs;
          const tick = () => {
            const n = Math.max(1, Math.ceil((ends - performance.now()) / 1000));
            if (n !== lastCount) {
              lastCount = n;
              g.clearQuestion(`<span class="countdown">${n}</span>`);
            }
          };
          lastCount = -1;
          tick();
          countdown = window.setInterval(tick, 100);
          break;
        }

        case 'event':
          if (introShown !== snap.questionIndex && snap.event) {
            introShown = snap.questionIndex;
            g.eventIntro(snap.event);
          }
          break;

        case 'question': {
          if (shownQ !== snap.questionIndex && snap.question) {
            shownQ = snap.questionIndex;
            myChoice = null;
            if (snap.questionIndex === 0) sfx.play('go');
            g.showQuestion(snap.question, snap.phaseRemainingMs, snap.phaseDurationMs, snap.event);
            for (const c of minis.values()) c.el.classList.remove('right', 'missed');
          }
          // Rejoined after answering: lock the buttons.
          if (mine.answered && myChoice === null) {
            g.lock(null);
          }
          const live = snap.players.filter((p) => p.connected);
          const done = live.filter((p) => p.answered).length;
          g.setStatus(mine.answered ? `Locked in · ${done}/${live.length} answered` : `${done}/${live.length} answered`);
          for (const p of snap.players) minis.get(p.id)?.el.classList.toggle('answered', p.answered);
          break;
        }

        case 'reveal':
          if (snap.reveal && animatedReveal !== snap.reveal.index) {
            animatedReveal = snap.reveal.index;
            playReveal(g);
          }
          break;

        case 'leaderboard':
          showLeaderboard(g);
          break;
      }
    }

    /** Everyone's characters react at once: hits, double hits and coughs. */
    function playReveal(g: GameView) {
      const rv = snap.reveal!;
      // Joined/rejoined during the reveal: show the question first.
      if (shownQ !== rv.index && snap.question) {
        shownQ = rv.index;
        g.showQuestion(snap.question, 0, questionMs(snap.event), snap.event);
      }
      const mine = rv.results[me];
      const bonus = eventBonus(snap.event);
      const pick = myChoice ?? (mine && mine.choice >= 0 ? mine.choice : null);
      g.revealAnswer(rv.correctIndex, pick);

      // Your own big character + feedback
      if (mine) {
        const ch = g.card.character;
        const stage = $('.stage', g.el);
        if (mine.outcome === 'correct') {
          sfx.play('correct');
          if (mine.streakHit) {
            ch.doubleHit(mine.meterAfter);
            g.banner(`DOUBLE HIT! x${mine.multiplier}${bonus > 1 ? ` · ${bonus}X` : ''}`, 'var(--yellow)');
          } else {
            ch.hit(mine.meterAfter);
            g.banner(bonus > 1 ? `NICE HIT! ${bonus}X` : 'NICE HIT!', 'var(--green)');
          }
          floatText(stage, `+${mine.points}`);
          g.persona.react('correct', { streak: mine.streakHit });
        } else {
          sfx.play('wrong');
          g.persona.react(mine.outcome === 'timeout' ? 'timeout' : 'wrong');
          ch.cough(mine.meterAfter);
          g.banner(mine.outcome === 'timeout' ? "TIME'S UP *COUGH*" : '*COUGH COUGH*', 'var(--red)');
        }
      }

      // Everyone's mini character
      for (const [id, res] of Object.entries(rv.results)) {
        const card = minis.get(id);
        if (!card) continue;
        card.el.classList.remove('answered');
        card.el.classList.toggle('right', res.outcome === 'correct');
        card.el.classList.toggle('missed', res.outcome !== 'correct');
        const c = card.character;
        if (res.outcome === 'correct') (res.streakHit ? c.doubleHit : c.hit).call(c, res.meterAfter);
        else c.cough(res.meterAfter);
      }

      // Who got it right
      const rows = snap.players
        .map((p) => ({ p, r: rv.results[p.id] }))
        .filter((x) => x.r)
        .sort((a, b) => b.r.points - a.r.points);
      const right = rows.filter((x) => x.r.outcome === 'correct');
      g.setStatus(`
        <div class="who-right">
          <div class="wr-head">${right.length ? `${right.length}/${rows.length} GOT IT` : 'NOBODY GOT IT 💨'}</div>
          ${rows.map(({ p, r }) => `<span class="wr ${r.outcome === 'correct' ? 'ok' : 'bad'}">${r.outcome === 'correct' ? '✔' : '✘'} ${esc(p.name)}${r.outcome === 'correct' ? ` +${r.points}` : ''}</span>`).join('')}
        </div>`);
    }

    function showLeaderboard(g: GameView) {
      const ranked = [...snap.players].sort((a, b) => b.score - a.score);
      const left = snap.totalQuestions - snap.questionIndex - 1;
      g.overlay(`
        <div class="panel leaderboard">
          <h3>LEADERBOARD</h3>
          <ol>${ranked.map((p) => rankRow(p, me)).join('')}</ol>
          <p class="sub">${left} question${left === 1 ? '' : 's'} left · next one coming up…</p>
        </div>`);
    }

    // =====================================================================
    // FINAL
    // =====================================================================
    function mountFinal() {
      app.className = 'final party-final';
      const ranked = [...snap.players].sort((a, b) => b.score - a.score || b.correctCount - a.correctCount);
      const winner = ranked[0];
      const highest = highestOfTheNight(snap.players)!;
      const peak = tierFor(highest.peakMeter);
      const mine = meP()!;
      const myRank = ranked.findIndex((p) => p.id === me) + 1;
      app.innerHTML = `
        <h2 class="screen-title">LAST CALL</h2>
        <div class="panel award champ">
          <div class="award-title">🏆 TRIVIA CHAMP</div>
          <div class="award-name">${esc(winner.name)}</div>
          <div class="award-sub">${winner.score} pts · ${winner.correctCount}/${snap.totalQuestions} correct</div>
        </div>
        <div class="panel award highest">
          <div class="award-title">🌿 HIGHEST OF THE NIGHT</div>
          <div class="award-char"></div>
          <div class="award-name">${esc(highest.name)}</div>
          <div class="award-sub">peaked at <b style="color:${peak.color}">${peak.name}</b> (${highest.peakMeter}%)</div>
        </div>
        <div class="panel leaderboard">
          <h3>FINAL STANDINGS</h3>
          <ol>${ranked.map((p) => rankRow(p, me)).join('')}</ol>
          <p class="sub">You finished #${myRank} with ${mine.score} pts</p>
        </div>
        <div class="menu">
          <button class="btn big pink share-btn">SHARE MY RESULT</button>
          <button class="btn big green again-btn">PLAY AGAIN</button>
          <p class="waiting">Waiting for the host to start another round…</p>
          <button class="btn leave-btn">LEAVE</button>
        </div>`;
      const card = new CharacterCard(highest.look, { size: 'big', meter: highest.peakMeter });
      $('.award-char', app).appendChild(card.el);
      setTimeout(() => card.character.doubleHit(highest.peakMeter), 600);
      sfx.play('tierUp');
      const again = $('.again-btn', app);
      const sync = () => {
        again.hidden = !isHost();
        $('.waiting', app).hidden = isHost();
      };
      sync();
      const iv = window.setInterval(sync, 500); // host may change while on this screen
      again.addEventListener('click', () => socket.emit('game:playAgain'));
      $('.leave-btn', app).addEventListener('click', leave);
      $('.share-btn', app).addEventListener('click', () =>
        void openShare({
          look: mine.look, peakMeter: mine.peakMeter, score: mine.score, correct: mine.correctCount,
          total: snap.totalQuestions, rank: myRank, players: ranked.length,
        }),
      );
      return () => {
        clearInterval(iv);
        card.destroy();
      };
    }

    // =====================================================================
    // Shared helpers
    // =====================================================================

    /** Keep a container of mini character cards in sync with the player list. */
    function syncCards(map: Map<string, CharacterCard>, container: HTMLElement, players: PublicPlayer[], withScore: boolean) {
      const initial = map.size === 0; // don't play join blips for people already here
      const ids = new Set(players.map((p) => p.id));
      for (const [id, c] of map) {
        if (!ids.has(id)) {
          c.destroy();
          map.delete(id);
        }
      }
      players.forEach((p, i) => {
        let c = map.get(p.id);
        const label = p.name;
        if (!c) {
          c = new CharacterCard(p.look, { size: 'mini', meter: p.meter, name: label });
          if (withScore) c.el.insertAdjacentHTML('beforeend', '<div class="mini-score"></div>');
          map.set(p.id, c);
          if (!initial && mode === 'lobby' && p.id !== me) sfx.play('join');
        }
        c.setName(label);
        c.el.classList.toggle('you', p.id === me);
        c.el.classList.toggle('host', p.id === snap.hostId);
        c.el.classList.toggle('offline', !p.connected);
        c.el.title = p.connected ? p.name : `${p.name} (reconnecting…)`;
        const sc = c.el.querySelector('.mini-score');
        if (sc) sc.textContent = `${p.score}`;
        if (!c.character.busy && c.character.meter !== p.meter && snap.phase !== 'reveal') c.character.setMeter(p.meter);
        // Keep DOM order matching the list order.
        if (container.children[i] !== c.el) container.insertBefore(c.el, container.children[i] ?? null);
      });
    }

    render();

    return () => {
      socket.off('room:state', onState);
      socket.off('room:kicked', onKicked);
      socket.off('disconnect', onDisconnect);
      socket.io.off('reconnect', onReconnect);
      cleanupMode?.();
    };
  };
}

function rankRow(p: PublicPlayer, me: string) {
  const tier = tierFor(p.meter);
  return `<li class="${p.id === me ? 'you' : ''} ${p.connected ? '' : 'offline'}">
    <span class="rk-name">${esc(p.name)}</span>
    <span class="rk-tier" style="color:${tier.color}">${tier.name}</span>
    <b class="rk-score">${p.score}</b>
  </li>`;
}
