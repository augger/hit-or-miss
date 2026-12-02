/**
 * Generative lo-fi soundtrack, synthesized live with Web Audio (no files,
 * nothing licensed). Plays during games and reacts to how high you are:
 *
 *   Sober        crisp, 84 BPM
 *   Buzzed..     slower, warmer, tape wobble creeping in
 *   Cooked       muffled, echoey, wobbling volume
 *   Greened Out  underwater: dark filter, heavy wobble, pitch sagging flat
 *   Astral Plane opens back up into a huge spacey reverb with a shimmer
 *
 * The beat reads the current tier from <body data-tier> once per bar and
 * glides every setting toward that tier, so changes feel smooth.
 */
import { sfx } from './audio';
import { store } from './storage';
import { isXmas } from './holiday';

const XMAS = isXmas();

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** ii-V-I-vi in C with jazzy extensions (Dm9, G13, Cmaj9, Am9). */
const PROG = [
  { bass: 38, pad: [53, 57, 60, 64] },
  { bass: 43, pad: [53, 59, 62, 64] },
  { bass: 36, pad: [52, 55, 59, 62] },
  { bass: 45, pad: [55, 60, 64, 71] },
];
/** Notes the little keys melody wanders over (C major pentatonic, mid-high). */
const MELODY = [67, 69, 72, 74, 76, 79, 81];

interface Feel {
  bpm: number;
  cutoff: number;
  /** Tape wobble depth in cents. */
  wow: number;
  delay: number;
  reverb: number;
  /** Volume wobble depth 0..1. */
  trem: number;
  /** Everything drifts this many cents flat. */
  sag: number;
  shimmer: boolean;
  drums: number;
}
const FEEL: Feel[] = [
  { bpm: 84, cutoff: 2600, wow: 0, delay: 0.05, reverb: 0.12, trem: 0, sag: 0, shimmer: false, drums: 1 },
  { bpm: 80, cutoff: 2100, wow: 7, delay: 0.1, reverb: 0.16, trem: 0, sag: 0, shimmer: false, drums: 1 },
  { bpm: 76, cutoff: 1700, wow: 14, delay: 0.16, reverb: 0.22, trem: 0.05, sag: -5, shimmer: false, drums: 0.95 },
  { bpm: 72, cutoff: 1350, wow: 22, delay: 0.22, reverb: 0.3, trem: 0.15, sag: -10, shimmer: false, drums: 0.9 },
  { bpm: 68, cutoff: 1050, wow: 32, delay: 0.3, reverb: 0.38, trem: 0.3, sag: -18, shimmer: false, drums: 0.85 },
  { bpm: 63, cutoff: 800, wow: 45, delay: 0.38, reverb: 0.45, trem: 0.45, sag: -35, shimmer: false, drums: 0.75 },
  { bpm: 60, cutoff: 1800, wow: 28, delay: 0.45, reverb: 0.8, trem: 0.2, sag: 0, shimmer: true, drums: 0.55 },
];

const VOLUME = 0.34;
const LOOKAHEAD = 0.25;

interface Graph {
  ctx: AudioContext;
  noise: AudioBuffer;
  bus: GainNode;
  lp: BiquadFilterNode;
  trem: GainNode;
  tremDepth: GainNode;
  wowDepth: GainNode;
  delaySend: GainNode;
  reverbSend: GainNode;
  out: GainNode;
  sources: AudioScheduledSourceNode[];
}

class Music {
  /** User setting: music on/off (separate from the sound-effects mute). */
  enabled = store.music();
  private wanted = false;
  private g: Graph | null = null;
  private timer = 0;
  private stopTimer = 0;
  private nextTime = 0;
  private step = 0;
  private feel = FEEL[0];

  /** Called when a game screen opens. */
  start() {
    this.wanted = true;
    clearTimeout(this.stopTimer);
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 60);
    this.tick();
  }

  /** Called when a game screen closes: fade out, then tear down. */
  stop() {
    this.wanted = false;
    const g = this.g;
    if (g) g.out.gain.setTargetAtTime(0, g.ctx.currentTime, 0.25);
    clearTimeout(this.stopTimer);
    this.stopTimer = window.setTimeout(() => {
      if (this.wanted) return;
      clearInterval(this.timer);
      this.timer = 0;
      this.teardown();
    }, 1500);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    store.setMusic(on);
    const g = this.g;
    if (g) g.out.gain.setTargetAtTime(on ? VOLUME : 0, g.ctx.currentTime, on ? 0.6 : 0.15);
  }

  private tick() {
    if (!this.wanted) return;
    if (!this.g) {
      const a = sfx.graph;
      if (!a || a.ctx.state !== 'running') return; // audio not unlocked yet: try again next tick
      this.build(a.ctx, a.out, a.noise);
    }
    const g = this.g!;
    const now = g.ctx.currentTime;
    // Tab was hidden or the phone slept: jump back in instead of machine-gunning old notes.
    if (this.nextTime < now - 0.3) this.nextTime = now + 0.05;
    while (this.nextTime < now + LOOKAHEAD) {
      this.playStep(this.nextTime);
      const eighth = 30 / this.feel.bpm;
      this.nextTime += eighth;
      this.step++;
    }
  }

  // ---------- Audio graph ----------

  private build(ctx: AudioContext, master: AudioNode, noise: AudioBuffer) {
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.value = FEEL[0].cutoff;
    const trem = ctx.createGain();
    const tremLfo = ctx.createOscillator();
    tremLfo.frequency.value = 3.2;
    const tremDepth = ctx.createGain();
    tremDepth.gain.value = 0;
    tremLfo.connect(tremDepth).connect(trem.gain);
    const wowLfo = ctx.createOscillator();
    wowLfo.frequency.value = 0.45;
    const wowDepth = ctx.createGain();
    wowDepth.gain.value = 0;
    wowLfo.connect(wowDepth);

    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(master);

    // Dry
    bus.connect(lp).connect(trem).connect(out);
    // Tape echo
    const delaySend = ctx.createGain();
    delaySend.gain.value = 0;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.36;
    const fb = ctx.createGain();
    fb.gain.value = 0.42;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = 'lowpass';
    delayTone.frequency.value = 1800;
    trem.connect(delaySend).connect(delay).connect(delayTone).connect(fb).connect(delay);
    delayTone.connect(out);
    // Reverb (generated impulse: decaying noise)
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0;
    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx, 3.2);
    trem.connect(reverbSend).connect(conv).connect(out);
    // Vinyl hiss
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const hissHp = ctx.createBiquadFilter();
    hissHp.type = 'bandpass';
    hissHp.frequency.value = 3500;
    hissHp.Q.value = 0.6;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.018;
    hiss.connect(hissHp).connect(hissGain).connect(out);

    tremLfo.start();
    wowLfo.start();
    hiss.start();
    this.g = { ctx, noise, bus, lp, trem, tremDepth, wowDepth, delaySend, reverbSend, out, sources: [tremLfo, wowLfo, hiss] };
    this.nextTime = ctx.currentTime + 0.1;
    this.step = 0;
    this.applyFeel(true);
    out.gain.setTargetAtTime(this.enabled ? VOLUME : 0, ctx.currentTime, 0.8);
  }

  private teardown() {
    const g = this.g;
    if (!g) return;
    this.g = null;
    for (const s of g.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    g.out.disconnect();
  }

  /** Glide every knob toward the current tier's feel. */
  private applyFeel(instant = false) {
    const g = this.g!;
    const tier = Math.max(0, Math.min(FEEL.length - 1, Number(document.body.dataset.tier ?? 0) || 0));
    this.feel = FEEL[tier];
    const f = this.feel;
    const t = g.ctx.currentTime;
    const tc = instant ? 0.01 : 1.2;
    g.lp.frequency.setTargetAtTime(f.cutoff, t, tc);
    g.wowDepth.gain.setTargetAtTime(f.wow, t, tc);
    g.tremDepth.gain.setTargetAtTime(f.trem * 0.5, t, tc);
    g.trem.gain.setTargetAtTime(1 - f.trem * 0.25, t, tc);
    g.delaySend.gain.setTargetAtTime(f.delay, t, tc);
    g.reverbSend.gain.setTargetAtTime(f.reverb, t, tc);
  }

  // ---------- Sequencer ----------

  private playStep(t: number) {
    // Skip the work while muted or switched off (time keeps moving).
    const silent = sfx.muted || !this.enabled;
    const s = this.step % 8; // eighth notes in a bar
    const bar = Math.floor(this.step / 8);
    if (s === 0) this.applyFeel();
    if (silent) return;
    const f = this.feel;
    const beat = 60 / f.bpm;
    const swing = s % 2 === 1 ? beat * 0.5 * 0.18 : 0; // lazy swung off-beats
    const at = t + swing;
    const chord = PROG[bar % PROG.length];
    const breakdown = bar % 8 === 7 && s >= 4; // little drop at the end of each phrase

    if (s === 0) {
      for (const m of chord.pad) this.pad(t, beat * 4, m, f);
      this.bass(t, beat * 1.6, chord.bass, f);
    }
    if (s === 5) this.bass(at, beat * 0.9, chord.bass + (bar % 2 ? 7 : 12), f);

    if (!breakdown) {
      const d = f.drums;
      if (s === 0 || s === 5 || (s === 3 && Math.random() < 0.25)) this.kick(at, 0.55 * d);
      if (s === 2 || s === 6) this.snare(at, 0.2 * d);
      if (Math.random() > 0.08) this.hat(at, (s % 2 ? 0.035 : 0.055) * d);
    }
    // Christmas: sleigh bells shaking on the off-beats
    if (XMAS && !breakdown && s % 2 === 1) this.bells(at, f.drums);
    if (s !== 0 && Math.random() < 0.2) {
      const m = MELODY[Math.floor(Math.random() * MELODY.length)];
      this.keys(at, beat * 1.4, m, f);
    }
    // Occasional vinyl pop
    if (Math.random() < 0.06) this.pop(t + Math.random() * beat * 0.5);
  }

  private voice(type: OscillatorType, freq: number, f: Feel) {
    const g = this.g!;
    const o = g.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = f.sag;
    const wow = g.wowDepth;
    wow.connect(o.detune);
    o.onended = () => {
      try {
        wow.disconnect(o.detune);
      } catch {
        /* graph already torn down */
      }
    };
    return o;
  }

  private env(start: number, attack: number, hold: number, release: number, peak: number) {
    const g = this.g!;
    const e = g.ctx.createGain();
    e.gain.setValueAtTime(0.0001, start);
    e.gain.exponentialRampToValueAtTime(peak, start + attack);
    e.gain.setValueAtTime(peak, start + attack + hold);
    e.gain.exponentialRampToValueAtTime(0.0001, start + attack + hold + release);
    return e;
  }

  private pad(t: number, dur: number, midi: number, f: Feel) {
    const g = this.g!;
    const e = this.env(t, 0.35, Math.max(0.1, dur - 0.6), 0.7, 0.045);
    e.connect(g.bus);
    const parts: [OscillatorType, number, number][] = [
      ['triangle', mtof(midi), 0],
      ['sine', mtof(midi), 8],
    ];
    if (f.shimmer) parts.push(['sine', mtof(midi + 12), -6]);
    for (const [type, freq, cents] of parts) {
      const o = this.voice(type, freq, f);
      o.detune.value = f.sag + cents;
      o.connect(e);
      o.start(t);
      o.stop(t + dur + 0.9);
    }
  }

  private bass(t: number, dur: number, midi: number, f: Feel) {
    const g = this.g!;
    const e = this.env(t, 0.02, dur * 0.6, dur * 0.5, 0.2);
    e.connect(g.bus);
    const o = this.voice('sine', mtof(midi), f);
    o.connect(e);
    o.start(t);
    o.stop(t + dur * 1.2);
  }

  private keys(t: number, dur: number, midi: number, f: Feel) {
    const g = this.g!;
    const e = this.env(t, 0.008, 0.05, dur, 0.06);
    e.connect(g.bus);
    for (const [mult, vol] of [[1, 1], [2, 0.25]] as const) {
      const o = this.voice('sine', mtof(midi) * mult, f);
      const v = g.ctx.createGain();
      v.gain.value = vol;
      o.connect(v).connect(e);
      o.start(t);
      o.stop(t + dur + 0.1);
    }
  }

  private kick(t: number, vol: number) {
    const g = this.g!;
    const o = g.ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const e = this.env(t, 0.004, 0.02, 0.25, vol);
    o.connect(e).connect(g.bus);
    o.start(t);
    o.stop(t + 0.35);
  }

  private noiseHit(t: number, type: BiquadFilterType, freq: number, decay: number, vol: number) {
    const g = this.g!;
    const src = g.ctx.createBufferSource();
    src.buffer = g.noise;
    const flt = g.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = freq;
    const e = this.env(t, 0.003, 0.005, decay, vol);
    src.connect(flt).connect(e).connect(g.bus);
    src.start(t, Math.random() * 1.5);
    src.stop(t + decay + 0.05);
  }

  private snare(t: number, vol: number) {
    this.noiseHit(t, 'bandpass', 1700, 0.18, vol);
    const g = this.g!;
    const o = g.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    const e = this.env(t, 0.003, 0.01, 0.09, vol * 0.5);
    o.connect(e).connect(g.bus);
    o.start(t);
    o.stop(t + 0.15);
  }

  private bells(t: number, vol: number) {
    const g = this.g!;
    for (const [freq, v] of [[2637, 0.03], [3520, 0.02], [4186, 0.012]] as const) {
      const o = g.ctx.createOscillator();
      o.frequency.value = freq * (1 + (Math.random() - 0.5) * 0.01);
      const e = this.env(t, 0.002, 0.01, 0.22, v * vol);
      o.connect(e).connect(g.bus);
      o.start(t);
      o.stop(t + 0.3);
    }
    this.noiseHit(t, 'highpass', 8000, 0.06, 0.04 * vol);
  }

  private hat(t: number, vol: number) {
    this.noiseHit(t, 'highpass', 7000, 0.04, vol);
  }

  private pop(t: number) {
    const g = this.g!;
    const src = g.ctx.createBufferSource();
    src.buffer = g.noise;
    const e = this.env(t, 0.001, 0.001, 0.01, 0.06);
    src.connect(e).connect(g.out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + 0.03);
  }
}

/** A cheap reverb impulse: stereo noise with an exponential tail. */
function impulse(ctx: AudioContext, seconds: number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
  }
  return buf;
}

export const music = new Music();

const NOTE_ON = `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="#39ff14"><rect x="5" y="2" width="9" height="2"/><rect x="5" y="4" width="2" height="7"/><rect x="12" y="4" width="2" height="5"/><rect x="2" y="10" width="5" height="4"/><rect x="9" y="8" width="5" height="4"/></svg>`;
const NOTE_OFF = `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="#ff4d6d"><rect x="5" y="2" width="9" height="2"/><rect x="5" y="4" width="2" height="7"/><rect x="12" y="4" width="2" height="5"/><rect x="2" y="10" width="5" height="4"/><rect x="9" y="8" width="5" height="4"/><rect x="1" y="1" width="2" height="2"/><rect x="3" y="3" width="2" height="2"/><rect x="5" y="5" width="2" height="2"/><rect x="7" y="7" width="2" height="2"/><rect x="9" y="9" width="2" height="2"/><rect x="11" y="11" width="2" height="2"/><rect x="13" y="13" width="2" height="2"/></svg>`;

/** Wire up the music on/off button (next to the sound button). */
export function initMusic() {
  const btn = document.getElementById('music');
  if (!btn) return;
  const render = () => {
    btn.innerHTML = music.enabled ? NOTE_ON : NOTE_OFF;
    btn.setAttribute('aria-pressed', String(!music.enabled));
    btn.title = music.enabled ? 'Music on' : 'Music off';
  };
  btn.addEventListener('click', () => {
    sfx.unlock();
    music.setEnabled(!music.enabled);
    render();
    sfx.play('tap');
  });
  render();
}
