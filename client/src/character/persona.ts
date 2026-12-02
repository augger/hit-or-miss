/**
 * Persona: gives your character a personality.
 *
 *  - Speech bubbles: quips that get sillier the higher he gets, reactions to
 *    answers, streaks, tier changes and random events, bored chatter at home.
 *  - Poke him: tap or click the character. He flinches, giggles, complains,
 *    and pokes escalate (10 in a row gets a show).
 *  - His eyes follow your mouse / finger.
 *  - Puff: a little smoke-cloud buddy who floats next to him. Puff grows and
 *    changes color with each tier, cheers on hits, droops on misses, goes
 *    queasy at Greened Out and rainbow at Astral Plane.
 */
import type { CharacterCard } from './card';
import type { CharEvent } from './Character';
import type { EventKind } from '../../../shared/events';
import { TIERS } from '../../../shared/config';
import { sfx } from '../audio';
import { esc } from '../ui';
import { XMAS_LINES, isXmas, santaHatSvg } from '../holiday';

/**
 * He's a man of few words: unprompted lines are rare and spaced out, so
 * when he does say something it lands.
 */
const QUIET_MS = 30_000;
const CHANCE = { correct: 0.14, streak: 0.3, wrong: 0.14, timeout: 0.3, event: 0.5, tierUpLow: 0.35, tierDown: 0.15, homeChat: 0.6 };

const pickOne = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

/** Avoid saying the same line twice in a row. */
function fresh(list: readonly string[], last: string) {
  if (list.length < 2) return list[0];
  let s = pickOne(list);
  while (s === last) s = pickOne(list);
  return s;
}

const LINES = {
  home: [
    'Trivia night? Say less.',
    "I'm not lazy. I'm in energy saving mode.",
    'Poke me. I dare you.',
    "Today's Daily Sesh is out. Just saying.",
    'What if the moon is just a big night light?',
    'My brain has way too many tabs open.',
    'I know stuff. Some of it is even true.',
    'Ready when you are. No rush. Seriously.',
    "I'm made of pixels and good vibes.",
    'Pick me a hat. My head is cold.',
    'Bring friends. I need an audience.',
    'One more game. Then bed. Probably.',
  ],
  correct: [
    ['Easy.', 'Knew that.', 'Big brain.', 'Called it.', 'Too easy. Next.', "That one's mine.", 'Smart AND handsome.'],
    ["I don't know how I knew that.", 'My couch knew that one.', 'Muscle memory.', "I'm kind of a genius right now.", 'Who said that? Oh, me.', 'Wait, I was right?'],
    ['Right answer. Wrong stomach.', 'Correct... I think? The room is spinning.', 'Got it. Now I need water.', 'Nailed it. Please hold me.'],
    ["I didn't read it. I felt it.", 'The universe whispered it to me.', 'I am the trivia now.', 'I knew it before you asked.'],
  ],
  streak: ["I'm on a roll. Not that kind.", 'Somebody stop me.', 'Streak mode: ON.', "Can't miss. Won't miss.", 'Hot hand. Literally.'],
  wrong: [
    'The timer was rushing me.',
    'That answer was lying.',
    'In my defense... no, nothing.',
    'Who wrote this question?',
    'I panicked and picked vibes.',
    "That's a fun fact I'll forget.",
    'Okay that one was rigged.',
    'My bad. Our bad. Your bad.',
  ],
  timeout: ['Wait, what was the question?', 'I was reading it, I swear.', 'Time moves weird right now.', 'Sorry, I was thinking about snacks.', 'Was that a question?'],
  tierUp: ['', 'Ohhh, here we go.', 'Why is everything so FUNNY?', 'My couch and I are one now.', 'I can hear colors.', 'I need a Gatorade and a hug.', 'I can see the source code.'],
  tierDown: ["Okay I'm good. I'm good.", 'Sobering up. Boo.', 'Coming back down.'],
  event: {
    munchies: ['Did somebody say snacks?', 'Food question. My time to shine.', 'I can smell this question.'],
    paranoia: ['Did the answers just MOVE?', "Don't trust them. Any of them.", "Something's off. I can feel it."],
    lightning: ["Speed round?! I'm not built for this.", 'Fast? I only do slow.', 'Lightning? I can barely do regular.'],
  } as Record<EventKind, string[]>,
  poke: [
    ['Hey!', 'That tickles.', 'Bro.', 'Boop received.', 'Hi to you too.', 'Rude.'],
    ['Personal space, man.', 'Okay, that\'s enough.', "I'm telling the mods.", 'Do I poke YOU?'],
    ['STOP. POKING.', 'I will cough on you.', 'You have a problem.', 'Last warning, buddy.'],
  ],
  show: 'Fine. You want a show?',
};

type Mood = 'chill' | 'happy' | 'sad' | 'woah' | 'sleepy' | 'dizzy' | 'cosmic' | 'mad';
const TIER_MOOD: Mood[] = ['chill', 'happy', 'happy', 'sleepy', 'sleepy', 'dizzy', 'cosmic'];

/** Puff the smoke buddy: 16x12 pixel cloud, face drawn on top. */
function puffSvg(mood: Mood) {
  const body = [
    [4, 2, 4, 2], [8, 1, 5, 3], [3, 3, 1, 1], [13, 3, 1, 1],
    [2, 4, 12, 6], [1, 5, 1, 4], [14, 4, 1, 5], [3, 10, 10, 1],
  ];
  const face: Record<Mood, number[][]> = {
    chill: [[5, 6, 1, 2], [10, 6, 1, 2], [7, 8, 2, 1]],
    happy: [[4, 7, 1, 1], [5, 6, 1, 1], [6, 7, 1, 1], [9, 7, 1, 1], [10, 6, 1, 1], [11, 7, 1, 1], [6, 8, 1, 1], [7, 9, 2, 1], [9, 8, 1, 1]],
    sad: [[5, 7, 1, 1], [10, 7, 1, 1], [4, 6, 1, 1], [11, 6, 1, 1], [6, 9, 1, 1], [7, 8, 2, 1], [9, 9, 1, 1]],
    woah: [[5, 5, 2, 2], [9, 5, 2, 2], [7, 8, 2, 2]],
    sleepy: [[4, 7, 3, 1], [9, 7, 3, 1], [7, 9, 2, 1]],
    dizzy: [[4, 6, 1, 1], [6, 6, 1, 1], [5, 7, 1, 1], [4, 8, 1, 1], [6, 8, 1, 1], [9, 6, 1, 1], [11, 6, 1, 1], [10, 7, 1, 1], [9, 8, 1, 1], [11, 8, 1, 1], [6, 9, 1, 1], [7, 10, 1, 1], [8, 9, 1, 1], [9, 10, 1, 1]],
    cosmic: [[5, 5, 1, 3], [4, 6, 3, 1], [10, 5, 1, 3], [9, 6, 3, 1], [6, 8, 1, 1], [7, 9, 2, 1], [9, 8, 1, 1]],
    mad: [[4, 6, 2, 1], [5, 7, 1, 1], [10, 6, 2, 1], [10, 7, 1, 1], [6, 9, 4, 1]],
  };
  const r = (a: number[], cls: string) => `<rect class="${cls}" x="${a[0]}" y="${a[1]}" width="${a[2]}" height="${a[3]}"/>`;
  return `<svg viewBox="0 0 16 12" shape-rendering="crispEdges" aria-hidden="true">${body.map((b) => r(b, 'pb')).join('')}${r([9, 2, 2, 1], 'ph')}${r([3, 5, 1, 2], 'ph')}${face[mood].map((f) => r(f, 'pf')).join('')}${mood === 'happy' || mood === 'cosmic' ? r([3, 8, 1, 1], 'pc') + r([12, 8, 1, 1], 'pc') : ''}</svg>`;
}

export class Persona {
  private bubble: HTMLElement;
  private puff: HTMLElement;
  private canvas: HTMLCanvasElement;
  private tier = 0;
  private last = '';
  private hideTimer = 0;
  private moodTimer = 0;
  private chatTimer = 0;
  private lastSaid = 0;
  /** Last time he spoke without being poked. */
  private lastUnprompted = -QUIET_MS;
  private lastPokeLine = 0;
  private pokes: number[] = [];
  private gazeTimer = 0;
  private listener: (e: CharEvent) => void;
  private ro: ResizeObserver;
  private onMove = (e: PointerEvent) => this.track(e.clientX, e.clientY, e.pointerType !== 'mouse');

  constructor(private card: CharacterCard, private mode: 'home' | 'game') {
    this.canvas = card.el.querySelector('canvas')!;
    card.el.classList.add('has-persona', `persona-${mode}`);
    this.bubble = document.createElement('div');
    this.bubble.className = 'say';
    this.bubble.setAttribute('aria-live', 'polite');
    this.puff = document.createElement('div');
    this.puff.className = 'puff';
    this.puff.title = 'Puff';
    card.el.append(this.bubble, this.puff);
    // Pin the bubble and Puff to wherever the canvas sits in this layout.
    const place = () => {
      const s = card.el.style;
      s.setProperty('--cv-l', `${this.canvas.offsetLeft}px`);
      s.setProperty('--cv-t', `${this.canvas.offsetTop}px`);
      s.setProperty('--cv-w', `${this.canvas.offsetWidth}px`);
      s.setProperty('--cv-h', `${this.canvas.offsetHeight}px`);
    };
    this.ro = new ResizeObserver(place);
    this.ro.observe(this.canvas);
    this.ro.observe(card.el);
    place();
    this.tier = Number(card.el.dataset.tier ?? 0);
    this.setPuff(TIER_MOOD[this.tier]);

    this.listener = (e) => {
      if (e.type !== 'meter') return;
      const prev = this.tier;
      this.tier = e.tier;
      this.setPuff(TIER_MOOD[e.tier]);
      // Big tiers always get a line (if he hasn't spoken in a bit); early ones only sometimes.
      if (e.tier > prev && LINES.tierUp[e.tier] && this.chatty(e.tier >= 4 ? 1 : CHANCE.tierUpLow, 15_000)) this.say(LINES.tierUp[e.tier], 3200, true);
      else if (e.tier < prev && this.chatty(CHANCE.tierDown)) this.say(fresh(LINES.tierDown, this.last), 2400);
    };
    card.listeners.push(this.listener);

    this.canvas.addEventListener('pointerdown', this.onPoke);
    this.puff.addEventListener('pointerdown', this.onPuff);
    document.addEventListener('pointermove', this.onMove, { passive: true });
    document.addEventListener('pointerdown', this.onMove, { passive: true });

    if (mode === 'home') this.scheduleChat(18_000 + Math.random() * 12_000);
  }

  /** Show a line in the speech bubble. Low-priority lines don't interrupt. */
  say(text: string, ms = 2600, priority = false) {
    const now = performance.now();
    if (!priority && this.bubble.classList.contains('show') && now - this.lastSaid < 1800) return;
    this.last = text;
    this.lastSaid = now;
    this.bubble.innerHTML = `<span>${esc(text)}</span>`;
    this.bubble.classList.remove('show');
    void this.bubble.offsetWidth;
    this.bubble.classList.add('show');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.bubble.classList.remove('show'), ms);
  }

  /** Answer reactions (called by the game screens). */
  react(kind: 'correct' | 'wrong' | 'timeout', opts: { streak?: boolean } = {}) {
    if (kind === 'correct') {
      const band = this.tier >= 6 ? 3 : this.tier === 5 ? 2 : this.tier >= 3 ? 1 : 0;
      this.mood('happy', 1800);
      if (opts.streak && this.chatty(CHANCE.streak)) this.say(fresh(LINES.streak, this.last), 2200);
      else if (this.chatty(CHANCE.correct)) this.say(fresh(LINES.correct[band], this.last), 2200);
    } else {
      this.mood('sad', 2000);
      if (this.chatty(kind === 'timeout' ? CHANCE.timeout : CHANCE.wrong)) this.say(fresh(kind === 'timeout' ? LINES.timeout : LINES.wrong, this.last), 2400);
    }
  }

  /** Random event announced (Munchies, Paranoia, Lightning). */
  event(kind: EventKind) {
    this.mood('woah', 2400);
    if (this.chatty(CHANCE.event, 12_000)) this.say(fresh(LINES.event[kind], this.last), 2600, true);
  }

  destroy() {
    this.ro.disconnect();
    clearTimeout(this.hideTimer);
    clearTimeout(this.moodTimer);
    clearTimeout(this.chatTimer);
    clearTimeout(this.gazeTimer);
    document.removeEventListener('pointermove', this.onMove);
    document.removeEventListener('pointerdown', this.onMove);
    this.canvas.removeEventListener('pointerdown', this.onPoke);
    this.card.listeners = this.card.listeners.filter((l) => l !== this.listener);
    this.bubble.remove();
    this.puff.remove();
  }

  // ---------- internals ----------

  /** Roll the dice for an unprompted line, respecting the quiet time between lines. */
  private chatty(chance: number, quiet = QUIET_MS) {
    const now = performance.now();
    if (now - this.lastUnprompted < quiet || Math.random() >= chance) return false;
    this.lastUnprompted = now;
    return true;
  }

  private scheduleChat(ms: number) {
    clearTimeout(this.chatTimer);
    this.chatTimer = window.setTimeout(() => {
      if (!document.hidden && this.chatty(CHANCE.homeChat)) {
        const pool = isXmas() && Math.random() < 0.5 ? XMAS_LINES : LINES.home;
        this.say(fresh(pool, this.last), 3400);
      }
      this.scheduleChat(45_000 + Math.random() * 45_000);
    }, ms);
  }

  private onPoke = (e: PointerEvent) => {
    e.preventDefault();
    sfx.unlock();
    const now = performance.now();
    this.pokes = this.pokes.filter((t) => now - t < 1400);
    this.pokes.push(now);
    const n = this.pokes.length;
    const ch = this.card.character;
    if (n >= 10) {
      this.pokes = [];
      ch.poke(9);
      this.mood('happy', 2600);
      this.say(LINES.show, 2600, true);
      sfx.play('giggle');
    } else {
      ch.poke(n);
      this.mood(n >= 6 ? 'mad' : 'woah', 1200);
      sfx.play('boop');
      // Only speaks at the escalation points, so poking stays fun without a wall of text.
      const first = n === 1 && now - this.lastPokeLine > 8000;
      if (first || n === 4 || n === 7) {
        this.lastPokeLine = now;
        this.say(fresh(LINES.poke[n >= 7 ? 2 : n >= 4 ? 1 : 0], this.last), 1800, true);
      }
    }
    if (this.mode === 'home') this.scheduleChat(45_000 + Math.random() * 30_000);
  };

  private onPuff = (e: PointerEvent) => {
    e.preventDefault();
    sfx.unlock();
    this.puff.classList.remove('spin');
    void this.puff.offsetWidth;
    this.puff.classList.add('spin');
    this.mood('happy', 1400);
    sfx.play('boop');
  };

  /** Eyes follow the pointer while it's near; touch looks for a moment then lets go. */
  private track(x: number, y: number, touch: boolean) {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height * 0.3;
    const gx = Math.max(-1, Math.min(1, (x - cx) / (r.width * 0.45)));
    const gy = Math.max(-1, Math.min(1, (y - cy) / (r.height * 0.6)));
    this.card.character.gaze = { x: Math.abs(gx) < 0.35 ? 0.0001 : gx, y: Math.abs(gy) < 0.35 ? 0.0001 : gy };
    clearTimeout(this.gazeTimer);
    this.gazeTimer = window.setTimeout(() => (this.card.character.gaze = null), touch ? 1600 : 4000);
  }

  private mood(m: Mood, ms: number) {
    this.setPuff(m);
    this.puff.dataset.react = m;
    clearTimeout(this.moodTimer);
    this.moodTimer = window.setTimeout(() => {
      delete this.puff.dataset.react;
      this.setPuff(TIER_MOOD[this.tier]);
    }, ms);
  }

  private setPuff(m: Mood) {
    this.puff.innerHTML = puffSvg(m) + (isXmas() ? santaHatSvg() : '');
    this.puff.style.setProperty('--puff-tint', TIERS[this.tier].color);
    this.puff.dataset.tier = String(this.tier);
  }
}
