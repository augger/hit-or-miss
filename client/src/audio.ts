/**
 * 8-bit sound effects, synthesized live with the Web Audio API.
 * No audio files. Browsers only allow audio after a user gesture, so
 * `unlock()` is called on the first tap anywhere.
 */
import { store } from './storage';
import type { CharEvent } from './character/Character';

export type SfxName =
  | 'inhale' | 'exhale' | 'bigExhale' | 'cough' | 'correct' | 'wrong'
  | 'tierUp' | 'astral' | 'tick' | 'tap' | 'join' | 'go' | 'flick' | 'bubble' | 'greenOut'
  | 'evMunchies' | 'evParanoia' | 'evLightning' | 'boop' | 'giggle';

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = store.muted();

  private silentEl: HTMLAudioElement | null = null;

  /**
   * Create / resume the audio context. Must run inside a real user gesture:
   * on phones that means touchend / click (NOT pointerdown or touchstart).
   */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      // 2 seconds of white noise, reused by every smoky sound.
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // Old iOS only fully wakes up after a sound starts inside the gesture.
      const blip = this.ctx.createBufferSource();
      blip.buffer = this.ctx.createBuffer(1, 1, 22050);
      blip.connect(this.ctx.destination);
      blip.start(0);
    }
    this.playThroughSilentSwitch();
    // iOS uses 'interrupted' after calls / locking the phone, not just 'suspended'.
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  /**
   * iPhones mute web audio when the ringer switch is on silent. Telling Safari
   * this is "playback" audio (like a video) makes it play anyway. Older iOS
   * gets the same effect from a tiny silent <audio> clip played in the gesture.
   */
  private playThroughSilentSwitch() {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        /* ignore */
      }
      return;
    }
    if (!/iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) || !('ontouchend' in document)) return;
    if (!this.silentEl) {
      this.silentEl = new Audio(silentWavUrl());
      this.silentEl.setAttribute('playsinline', '');
      this.silentEl.loop = false;
    }
    void this.silentEl.play().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    store.setMuted(m);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  play(name: SfxName) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    if (ctx.state !== 'running') {
      // Woke up suspended (tab switch, phone lock): try again, play once it's back.
      void ctx.resume().then(() => ctx.state === 'running' && this.play(name)).catch(() => {});
      return;
    }
    const t = ctx.currentTime + 0.01;
    switch (name) {
      case 'inhale': {
        // Rising filtered hiss + paper crackle
        this.noiseSweep(t, 0.85, 'bandpass', 500, 2600, 0.02, 0.35, 0.02);
        for (let i = 0; i < 14; i++) this.crackle(t + 0.1 + Math.random() * 0.7);
        break;
      }
      case 'exhale':
      case 'bigExhale': {
        const dur = name === 'bigExhale' ? 1.5 : 1.0;
        this.noiseSweep(t, dur, 'lowpass', 2200, 250, 0.4, 0.3, 0.001);
        break;
      }
      case 'cough':
        // Three hacks, timed to the animation's 0.45s bursts
        for (let i = 0; i < 3; i++) {
          const s = t + i * 0.45;
          this.noiseSweep(s, 0.16, 'bandpass', 1200, 600, 0.5, 0.0, 0.001);
          this.tone(s, 0.14, 'square', 160, 70, 0.22);
        }
        break;
      case 'correct':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.07, 0.09, 'square', f, f, 0.16));
        break;
      case 'wrong':
        this.tone(t, 0.18, 'sawtooth', 220, 180, 0.18);
        this.tone(t + 0.18, 0.3, 'sawtooth', 165, 90, 0.18);
        break;
      case 'tierUp':
        [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(t + i * 0.05, 0.12, i % 2 ? 'square' : 'triangle', f, f * 1.01, 0.14));
        this.tone(t + 0.32, 0.35, 'triangle', 1568, 1568, 0.12);
        break;
      case 'astral':
        // Shimmering chord sweeping upward
        [262, 330, 392, 494, 587].forEach((f, i) => {
          this.tone(t + i * 0.12, 2.2 - i * 0.12, 'sine', f, f * 2, 0.08);
          this.tone(t + i * 0.12, 2.2 - i * 0.12, 'triangle', f * 1.005, f * 2.01, 0.05);
        });
        for (let i = 0; i < 16; i++) this.tone(t + 0.6 + i * 0.07, 0.06, 'square', 1047 + (i % 4) * 262, 1047 + (i % 4) * 262, 0.05);
        break;
      case 'tick':
        this.tone(t, 0.04, 'square', 880, 880, 0.08);
        break;
      case 'flick': // lighter: scratch then whoosh
        this.noiseSweep(t, 0.06, 'highpass', 4000, 3000, 0.4, 0.1, 0.001);
        this.noiseSweep(t + 0.08, 0.3, 'bandpass', 900, 1400, 0.05, 0.15, 0.001);
        break;
      case 'bubble': // bong gurgle
        for (let i = 0; i < 12; i++) {
          const f = 180 + Math.random() * 260;
          this.tone(t + i * 0.08 + Math.random() * 0.03, 0.05, 'sine', f, f * 1.8, 0.12);
        }
        break;
      case 'greenOut': // woozy descending wobble
        for (let i = 0; i < 4; i++) this.tone(t + i * 0.22, 0.3, 'triangle', 330 - i * 40, 280 - i * 40, 0.1);
        break;
      case 'tap':
        this.tone(t, 0.05, 'square', 660, 990, 0.08);
        break;
      case 'join':
        this.tone(t, 0.08, 'square', 523, 523, 0.12);
        this.tone(t + 0.08, 0.12, 'square', 784, 784, 0.12);
        break;
      case 'go':
        [392, 392, 784].forEach((f, i) => this.tone(t + i * 0.12, i === 2 ? 0.3 : 0.08, 'square', f, f, 0.14));
        break;
      case 'boop': // cartoon poke
        this.tone(t, 0.09, 'sine', 520 + Math.random() * 120, 980, 0.16);
        break;
      case 'giggle': // hee-hee-hee
        for (let i = 0; i < 4; i++) this.tone(t + i * 0.11, 0.08, 'triangle', 880 - i * 40, 1180 - i * 40, 0.1);
        break;
      case 'evMunchies': // stomach growl + "ding" of a microwave
        this.tone(t, 0.5, 'sawtooth', 70, 45, 0.16);
        this.tone(t + 0.15, 0.45, 'sawtooth', 90, 55, 0.12);
        this.noiseSweep(t, 0.6, 'lowpass', 300, 120, 0.25, 0.2, 0.001);
        this.tone(t + 0.75, 0.6, 'sine', 1568, 1560, 0.16);
        this.tone(t + 0.75, 0.6, 'sine', 2093, 2090, 0.06);
        break;
      case 'evParanoia': // creepy detuned warble
        for (let i = 0; i < 6; i++) {
          const f = i % 2 ? 311 : 294;
          this.tone(t + i * 0.16, 0.2, 'triangle', f, f * 0.97, 0.1);
          this.tone(t + i * 0.16, 0.2, 'sine', f * 1.5, f * 1.47, 0.05);
        }
        this.noiseSweep(t, 1.0, 'bandpass', 400, 2400, 0.05, 0.12, 0.001);
        break;
      case 'evLightning': // zap + thunder
        for (let i = 0; i < 3; i++) this.noiseSweep(t + i * 0.06, 0.05, 'highpass', 6000, 3000, 0.5, 0.3, 0.001);
        this.tone(t, 0.25, 'square', 1760, 220, 0.12);
        this.noiseSweep(t + 0.2, 1.0, 'lowpass', 600, 80, 0.5, 0.35, 0.001);
        break;
    }
  }

  /** Raw access for the music engine (null until audio is unlocked). */
  get graph() {
    return this.ctx && this.master && this.noise ? { ctx: this.ctx, out: this.master, noise: this.noise } : null;
  }

  /** One oscillator note with a frequency glide and a quick envelope. */
  private tone(start: number, dur: number, type: OscillatorType, f0: number, f1: number, vol: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(this.master!);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  /** Filtered noise whose filter frequency and volume glide over time. */
  private noiseSweep(start: number, dur: number, type: BiquadFilterType, f0: number, f1: number, v0: number, v1: number, vEnd: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = type === 'bandpass' ? 1.2 : 0.7;
    filter.frequency.setValueAtTime(f0, start);
    filter.frequency.exponentialRampToValueAtTime(f1, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, v0), start);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, v1 || v0), start + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vEnd), start + dur);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(start, Math.random());
    src.stop(start + dur + 0.05);
  }

  /** Tiny click of burning paper. */
  private crackle(start: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 3000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.012);
    src.connect(f).connect(g).connect(this.master!);
    src.start(start, Math.random() * 1.5);
    src.stop(start + 0.02);
  }
}

export const sfx = new Sfx();

const ICON_ON = `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="#39ff14"><rect x="1" y="5" width="3" height="6"/><rect x="4" y="4" width="2" height="8"/><rect x="6" y="2" width="2" height="12"/><rect x="10" y="5" width="1" height="6"/><rect x="12" y="3" width="1" height="10"/><rect x="11" y="4" width="1" height="1"/><rect x="11" y="11" width="1" height="1"/></svg>`;
const ICON_OFF = `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="#ff4d6d"><rect x="1" y="5" width="3" height="6"/><rect x="4" y="4" width="2" height="8"/><rect x="6" y="2" width="2" height="12"/><rect x="10" y="5" width="1" height="1"/><rect x="11" y="6" width="1" height="1"/><rect x="12" y="7" width="1" height="2"/><rect x="13" y="9" width="1" height="1"/><rect x="14" y="10" width="1" height="1"/><rect x="14" y="5" width="1" height="1"/><rect x="13" y="6" width="1" height="1"/><rect x="11" y="9" width="1" height="1"/><rect x="10" y="10" width="1" height="1"/></svg>`;

/** Wire up the mute button and unlock audio on the first interaction. */
export function initAudio() {
  const btn = document.getElementById('mute')!;
  const render = () => {
    btn.innerHTML = sfx.muted ? ICON_OFF : ICON_ON;
    btn.setAttribute('aria-pressed', String(sfx.muted));
  };
  btn.addEventListener('click', () => {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    render();
    sfx.play('tap');
  });
  render();
  // Phones only count touchend / click as permission to start audio.
  const unlock = () => sfx.unlock();
  for (const ev of ['touchend', 'click', 'pointerup', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sfx.unlock();
  });
}

/** A 0.1s silent WAV, built in memory (no audio files shipped). */
let silentUrl = '';
function silentWavUrl() {
  if (silentUrl) return silentUrl;
  const rate = 8000;
  const n = rate / 10;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true); // 8-bit
  str(36, 'data');
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128); // 8-bit silence
  silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  return silentUrl;
}

/** Sounds for *your* character's animation events. */
export function charSound(e: CharEvent) {
  if (e.type === 'light') sfx.play('flick');
  else if (e.type === 'inhale') sfx.play(e.bong ? 'bubble' : 'inhale');
  else if (e.type === 'exhale') sfx.play(e.big ? 'bigExhale' : 'exhale');
  else if (e.type === 'cough') sfx.play('cough');
  else if (e.type === 'astral') sfx.play('astral');
  else if (e.type === 'meter' && e.tier > e.prevTier) sfx.play(e.tier === 5 ? 'greenOut' : 'tierUp');
}
