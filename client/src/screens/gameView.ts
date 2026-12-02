/**
 * The in-game screen: HUD, your character, timer, question and answers.
 * Solo and multiplayer both drive this same view; it doesn't know the
 * rules, it just displays what it's told and reports taps.
 */
import { TIMING } from '../../../shared/config';
import type { PlayerLook, PublicQuestion } from '../../../shared/types';
import { CharacterCard } from '../character/card';
import { $, $$, replayClass } from '../ui';
import { charSound, sfx } from '../audio';
import { burstFrom } from '../bgfx';
import { store } from '../storage';
import { qid } from '../../../shared/qid';
import { EVENTS, EVENT_INFO, type GameEvent } from '../../../shared/events';
import { music } from '../music';
import { Persona } from '../character/persona';

export interface GameViewOptions {
  look: PlayerLook;
  meter: number;
  multiplayer?: boolean;
  onAnswer: (choice: number) => void;
  /** Solo: called once when the timer runs out. */
  onTimeout?: () => void;
  /** Called once per second during the warning window (for tick sounds). */
  onTick?: (secondsLeft: number) => void;
  /** Exit button confirmed: leave the game and go back to the menu. */
  onExit?: () => void;
  /** Custom line in the exit confirm. */
  exitNote?: string;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export class GameView {
  el: HTMLElement;
  card: CharacterCard;
  persona: Persona;
  private answersEl: HTMLElement;
  private timerFill: HTMLElement;
  private timerNum: HTMLElement;
  private raf = 0;
  private deadline = 0;
  private duration = 1;
  private timedOut = false;
  private lastTick = -1;
  private locked = true;
  private overlayEl: HTMLElement;
  private wakeLock: { release(): Promise<void> } | null = null;
  private shuffleTimer = 0;
  private event: GameEvent | null = null;
  private confirmEl: HTMLElement;
  private onKey: (e: KeyboardEvent) => void = () => {};

  constructor(app: HTMLElement, private opts: GameViewOptions) {
    this.el = document.createElement('section');
    this.el.className = `game ${opts.multiplayer ? 'mp' : 'solo'}`;
    this.el.innerHTML = `
      <header class="hud">
        <div class="hud-left">
          <button type="button" class="btn small exit-btn" aria-label="Exit to menu">&#x2715; EXIT</button>
          <div class="hud-q">Q<b class="q-num">1</b>/<span class="q-total">10</span></div>
        </div>
        <div class="hud-score"><b class="score">0</b><small>PTS</small></div>
        <div class="hud-streak" hidden>STREAK x<b class="streak">0</b></div>
      </header>
      <div class="stage">
        <div class="stage-char"></div>
        ${opts.multiplayer ? '<div class="minis" aria-label="Players"></div>' : ''}
        <div class="banner" aria-live="polite"></div>
      </div>
      <div class="timer"><div class="timer-fill"></div><span class="timer-num"></span></div>
      <div class="question-card">
        <div class="q-meta"></div>
        <div class="q-text"></div>
      </div>
      <div class="answers">
        ${LETTERS.map((l, i) => `<button class="answer" data-i="${i}" disabled><span class="letter">${l}</span><span class="label"></span></button>`).join('')}
      </div>
      <div class="status"></div>`;
    app.appendChild(this.el);
    // Overlay lives on <body> so the "cooked" screen wobble can't displace it.
    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'overlay';
    this.overlayEl.hidden = true;
    document.body.appendChild(this.overlayEl);

    this.card = new CharacterCard(opts.look, { size: 'big', meter: opts.meter, own: true });
    this.persona = new Persona(this.card, 'game');
    this.card.listeners.push(charSound);
    $('.stage-char', this.el).appendChild(this.card.el);
    this.answersEl = $('.answers', this.el);
    this.timerFill = $('.timer-fill', this.el);
    this.timerNum = $('.timer-num', this.el);

    this.keepAwake();
    music.start();

    // Exit: confirm first so a stray click doesn't end your game.
    this.confirmEl = document.createElement('div');
    this.confirmEl.className = 'overlay confirm';
    this.confirmEl.hidden = true;
    this.confirmEl.innerHTML = `
      <div class="panel confirm-panel" role="dialog" aria-modal="true">
        <h3>${opts.multiplayer ? 'LEAVE THE PARTY?' : 'QUIT THIS GAME?'}</h3>
        <p>${opts.exitNote ?? (opts.multiplayer ? 'You can rejoin later with the room code.' : "Your score from this game won't be saved.")}</p>
        <div class="menu">
          <button type="button" class="btn big green stay-btn">KEEP PLAYING</button>
          <button type="button" class="btn big pink quit-btn">${opts.multiplayer ? 'LEAVE' : 'QUIT TO MENU'}</button>
        </div>
      </div>`;
    document.body.appendChild(this.confirmEl);
    const closeConfirm = () => (this.confirmEl.hidden = true);
    $('.exit-btn', this.el).addEventListener('click', () => {
      sfx.play('tap');
      this.confirmEl.hidden = false;
      replayClass(this.confirmEl, 'fade-in');
      $<HTMLButtonElement>('.stay-btn', this.confirmEl).focus();
    });
    $('.stay-btn', this.confirmEl).addEventListener('click', closeConfirm);
    $('.quit-btn', this.confirmEl).addEventListener('click', () => {
      closeConfirm();
      this.opts.onExit?.();
    });
    this.confirmEl.addEventListener('click', (e) => {
      if (e.target === this.confirmEl) closeConfirm();
    });
    this.onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (this.confirmEl.hidden) $<HTMLButtonElement>('.exit-btn', this.el).click();
      else closeConfirm();
    };
    addEventListener('keydown', this.onKey);

    this.answersEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.answer');
      if (!btn || this.locked) return;
      const choice = Number(btn.dataset.i);
      this.lock(choice);
      this.opts.onAnswer(choice);
    });
  }

  setHud(h: { index: number; total: number; score: number; streak: number }) {
    $('.q-num', this.el).textContent = String(Math.min(h.index + 1, h.total));
    $('.q-total', this.el).textContent = String(h.total);
    const scoreEl = $('.score', this.el);
    if (scoreEl.textContent !== String(h.score)) {
      scoreEl.textContent = String(h.score);
      replayClass(scoreEl, 'pop');
    }
    const streakBox = $('.hud-streak', this.el);
    streakBox.hidden = h.streak < 2;
    $('.streak', this.el).textContent = String(h.streak);
  }

  /** Show a new question and start the countdown. */
  showQuestion(q: PublicQuestion, remainingMs: number, durationMs = TIMING.QUESTION_SECONDS * 1000, event: GameEvent | null = null) {
    store.addSeen(qid(q.question)); // remember it so future games skip it
    this.setEvent(event);
    const tag = event ? `${EVENT_INFO[event.kind].icon} ${event.kind === 'lightning' ? `LIGHTNING ${event.step}/${event.of}` : EVENT_INFO[event.kind].title} · ` : '';
    $('.q-meta', this.el).textContent = `${tag}${q.category} · ${q.difficulty}`;
    const text = $('.q-text', this.el);
    text.textContent = q.question;
    replayClass($('.question-card', this.el), 'slide-in');
    $$<HTMLButtonElement>('.answer', this.el).forEach((b, i) => {
      b.className = 'answer';
      b.disabled = false;
      b.style.order = '';
      b.style.translate = '';
      $('.label', b).textContent = q.answers[i] ?? '';
    });
    this.locked = false;
    this.scheduleShuffle();
    this.setStatus('');
    this.startTimer(remainingMs, durationMs);
  }

  /** Mark the player's pick and stop accepting taps. */
  lock(choice: number | null) {
    this.locked = true;
    clearTimeout(this.shuffleTimer);
    $$<HTMLButtonElement>('.answer', this.el).forEach((b, i) => {
      b.disabled = true;
      if (i === choice) b.classList.add('picked');
    });
  }

  /** Highlight the right answer (and the player's wrong pick). */
  revealAnswer(correctIndex: number, myChoice: number | null) {
    this.stopTimer();
    this.timerNum.textContent = '';
    this.el.querySelector('.timer')!.classList.remove('warn');
    this.lock(null);
    $$<HTMLButtonElement>('.answer', this.el).forEach((b, i) => {
      b.classList.remove('picked');
      if (i === correctIndex) {
        b.classList.add('correct');
        if (myChoice === correctIndex) burstFrom(b, 46);
      }
      else if (i === myChoice) b.classList.add('wrong');
      else b.classList.add('dim');
    });
  }

  /** Big popping text over the character ("DOUBLE HIT!", "*COUGH*"). */
  banner(text: string, color = 'var(--green)') {
    const b = $('.banner', this.el);
    b.textContent = text;
    b.style.color = color;
    replayClass(b, 'show');
  }

  setStatus(html: string) {
    $('.status', this.el).innerHTML = html;
  }

  get minisEl() {
    return $('.minis', this.el);
  }

  overlay(html: string | null) {
    const o = this.overlayEl;
    if (html === null) {
      o.hidden = true;
      o.innerHTML = '';
      return;
    }
    o.innerHTML = html;
    o.hidden = false;
    replayClass(o, 'fade-in');
  }

  /** Mark the screen with the current event (drives CSS + Paranoia shuffling). */
  private setEvent(ev: GameEvent | null) {
    this.event = ev;
    for (const k of ['munchies', 'paranoia', 'lightning']) this.el.classList.toggle(`ev-${k}`, ev?.kind === k);
  }

  /** Big event intro card in the question area ("⚡ LIGHTNING ROUND"). */
  eventIntro(ev: GameEvent) {
    const info = EVENT_INFO[ev.kind];
    this.clearQuestion(`
      <div class="event-intro ev-${ev.kind}" style="--ev:${info.color}">
        <span class="ev-icon">${info.icon}</span>
        <b>${info.title}</b>
        <small>${info.sub}</small>
      </div>`);
    this.setEvent(ev);
    this.setStatus('');
    replayClass($('.question-card', this.el), 'ev-pop');
    this.persona.event(ev.kind);
    sfx.play(ev.kind === 'munchies' ? 'evMunchies' : ev.kind === 'paranoia' ? 'evParanoia' : 'evLightning');
  }

  /** Clear question area (between rounds / during get-ready). */
  clearQuestion(text = '') {
    this.stopTimer();
    clearTimeout(this.shuffleTimer);
    this.setEvent(null);
    $('.q-meta', this.el).textContent = '';
    $('.q-text', this.el).innerHTML = text;
    $$<HTMLButtonElement>('.answer', this.el).forEach((b) => {
      b.className = 'answer blank';
      b.disabled = true;
      b.style.order = '';
      $('.label', b).textContent = '';
    });
    this.timerFill.style.width = '100%';
    this.timerNum.textContent = '';
    this.el.querySelector('.timer')!.classList.remove('warn');
  }

  // ---------- Timer ----------

  private startTimer(remainingMs: number, durationMs: number) {
    this.stopTimer();
    this.duration = durationMs;
    this.deadline = performance.now() + remainingMs;
    this.timedOut = false;
    this.lastTick = -1;
    const timerBox = this.el.querySelector('.timer')!;
    const frame = () => {
      const left = Math.max(0, this.deadline - performance.now());
      this.timerFill.style.width = `${(left / this.duration) * 100}%`;
      const secs = Math.ceil(left / 1000);
      this.timerNum.textContent = String(secs);
      const warn = secs <= TIMING.WARNING_SECONDS;
      timerBox.classList.toggle('warn', warn);
      if (warn && secs !== this.lastTick && secs > 0) {
        this.lastTick = secs;
        this.opts.onTick?.(secs);
      }
      if (left <= 0) {
        if (!this.timedOut) {
          this.timedOut = true;
          this.opts.onTimeout?.();
        }
        return;
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Ms left on the current question (for scoring in solo). */
  msLeft() {
    return Math.max(0, this.deadline - performance.now());
  }

  stopTimer() {
    cancelAnimationFrame(this.raf);
  }

  /** Stop phones from dimming/locking mid-game (where supported). */
  private async keepAwake() {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
      this.wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      /* not supported or denied: no big deal */
    }
  }

  // ---------- Too high to read: answers swap places ----------

  /** From Cooked up the answers trade places (more often when Greened Out, constantly at Astral). */
  private scheduleShuffle() {
    clearTimeout(this.shuffleTimer);
    const tier = Number(document.body.dataset.tier ?? 0);
    const every = this.event?.kind === 'paranoia' ? EVENTS.PARANOIA_SHUFFLE_MS : tier >= 6 ? 2600 : tier === 5 ? 3400 : tier === 4 ? 4500 : 0;
    this.shuffleTimer = window.setTimeout(() => {
      if (this.locked) return;
      if (every) this.shuffleAnswers();
      this.scheduleShuffle();
    }, every ? every * (0.75 + Math.random() * 0.5) : 1000);
  }

  private shuffleAnswers() {
    const btns = $$<HTMLButtonElement>('.answer', this.el);
    const before = btns.map((b) => b.getBoundingClientRect());
    // Random new order that actually moves at least two buttons.
    let order = [0, 1, 2, 3];
    while (order.every((v, i) => String(v) === (btns[i].style.order || String(i)))) {
      order = [...order].sort(() => Math.random() - 0.5);
    }
    btns.forEach((b, i) => (b.style.order = String(order[i])));
    // FLIP: jump back to the old spot, then glide to the new one.
    btns.forEach((b, i) => {
      const after = b.getBoundingClientRect();
      b.style.transition = 'none';
      b.style.translate = `${before[i].left - after.left}px ${before[i].top - after.top}px`;
    });
    void this.el.offsetWidth;
    btns.forEach((b) => {
      b.style.transition = 'translate 0.55s cubic-bezier(0.5, 1.5, 0.4, 1)';
      b.style.translate = '0px 0px';
    });
    sfx.play('tap');
  }

  destroy() {
    music.stop();
    this.persona.destroy();
    clearTimeout(this.shuffleTimer);
    removeEventListener('keydown', this.onKey);
    this.confirmEl.remove();
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    this.stopTimer();
    this.card.destroy();
    this.overlayEl.remove();
    this.el.remove();
  }
}

