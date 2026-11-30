/**
 * Full-screen pixel effects.
 *
 * Back layer (behind the UI): ambient stuff that gets trippier as YOUR
 * character gets higher (reads body[data-tier]):
 *   0-1  twinkling stars, a few smoke puffs
 *   2    + smoke rings
 *   3    + lava-lamp color blobs
 *   4    + floating eyes that watch your cursor, bobbing mushrooms
 *   5    Greened Out: sickly green spiral, swaying fog, pulsing vignette
 *   6    Astral: hyperspace warp, rainbow shockwaves, orbiting planets,
 *          spinning kaleidoscope rays and a giant third eye
 *
 * Front layer (over the UI, never blocks clicks): confetti bursts and
 * rings for correct answers and tier-ups.
 *
 * Both are drawn at 1/4 resolution and scaled up with no smoothing so
 * everything stays chunky and pixel-y (and cheap).
 */

const PX = 4;
const NEON = ['#39ff14', '#b388ff', '#ff6ec7', '#ffd23f', '#3fd0ff', '#ff7a3f'];
const SMOKE = ['#ece9f5', '#d6d1e6', '#bdb6d1'];
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}
interface Star { x: number; y: number; z: number; phase: number }
interface Puff { x: number; y: number; vx: number; vy: number; r: number; age: number; life: number; color: string; ring: boolean }
interface Blob { x: number; y: number; vx: number; vy: number; r: number; hue: number }
interface Floater { kind: 'eye' | 'shroom'; x: number; y: number; vx: number; phase: number; size: number; blinkAt: number; hue: number }
interface Bit { x: number; y: number; vx: number; vy: number; age: number; life: number; color: string; size: number; spin: number }
interface Ring { x: number; y: number; r: number; vr: number; age: number; life: number; color: string; width: number }

let back: Layer;
let front: Layer;
let W = 0;
let H = 0;
let t = 0;
let last = 0;
let running = false;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = { x: 0.5, y: 0.5 };

let stars: Star[] = [];
const puffs: Puff[] = [];
const blobs: Blob[] = [];
let floaters: Floater[] = [];
const bits: Bit[] = [];
const rings: Ring[] = [];
const astralRings: Ring[] = [];
let puffTimer = 0;
let astralRingTimer = 0;
let eyeCycle = 0;

const tier = () => Number(document.body.dataset.tier ?? 0) || 0;

function makeLayer(cls: string): Layer {
  const canvas = document.createElement('canvas');
  canvas.className = `fx-layer ${cls}`;
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  return { canvas, ctx: canvas.getContext('2d')! };
}

function resize() {
  W = Math.ceil(innerWidth / PX);
  H = Math.ceil(innerHeight / PX);
  for (const l of [back, front]) {
    l.canvas.width = W;
    l.canvas.height = H;
    l.ctx.imageSmoothingEnabled = false;
  }
  stars = Array.from({ length: Math.round((W * H) / 260) }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), phase: rand(0, 6.28) }));
  floaters = [];
}

/** Start the effect loop (call once). */
export function startFx() {
  if (running) return;
  running = true;
  back = makeLayer('fx-back');
  front = makeLayer('fx-front');
  resize();
  addEventListener('resize', resize);
  addEventListener('pointermove', (e) => {
    mouse.x = e.clientX / innerWidth;
    mouse.y = e.clientY / innerHeight;
  });
  last = performance.now();
  requestAnimationFrame(frame);
}

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!document.hidden) {
    t += dt;
    drawBack(dt, tier());
    drawFront(dt);
  }
  requestAnimationFrame(frame);
}

// ============================================================
// Back layer
// ============================================================

function drawBack(dt: number, tr: number) {
  const c = back.ctx;
  c.clearRect(0, 0, W, H);
  const cx = W / 2;
  const cy = H / 2;

  // ---- Astral: kaleidoscope rays + shockwave rings behind everything ----
  // ---- Greened out: slow nauseous spiral + green fog ----
  if (tr === 5) {
    const arms = 5;
    const rot = t * 0.35;
    for (let i = 0; i < arms; i++) {
      c.globalAlpha = 0.1;
      c.strokeStyle = i % 2 ? '#7bd36a' : '#3f8a35';
      c.lineWidth = 6;
      c.beginPath();
      for (let k = 0; k < 60; k++) {
        const r = k * Math.max(W, H) * 0.012;
        const a = rot + (i / arms) * Math.PI * 2 + k * 0.12;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r * 0.8;
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
    const v = c.createRadialGradient(cx, cy, Math.min(W, H) * 0.25, cx, cy, Math.max(W, H) * 0.7);
    v.addColorStop(0, 'rgba(40, 90, 30, 0)');
    v.addColorStop(1, `rgba(40, 110, 30, ${0.35 + Math.sin(t * 1.8) * 0.12})`);
    c.globalAlpha = 1;
    c.fillStyle = v;
    c.fillRect(0, 0, W, H);
  }

  if (tr >= 6 && !reduced) {
    const rays = 12;
    const rot = t * 0.25;
    const len = Math.hypot(W, H);
    for (let i = 0; i < rays; i++) {
      const a0 = rot + (i / rays) * Math.PI * 2;
      const a1 = a0 + (Math.PI / rays) * 0.55;
      c.globalAlpha = 0.09;
      c.fillStyle = `hsl(${(i * 30 + t * 60) % 360} 100% 60%)`;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a0) * len, cy + Math.sin(a0) * len);
      c.lineTo(cx + Math.cos(a1) * len, cy + Math.sin(a1) * len);
      c.closePath();
      c.fill();
    }
    astralRingTimer -= dt;
    if (astralRingTimer <= 0) {
      astralRingTimer = 0.55;
      astralRings.push({ x: cx, y: cy, r: 2, vr: 26, age: 0, life: 4, color: '', width: 3 });
    }
    for (const r of astralRings) {
      r.age += dt;
      r.vr *= 1 + dt * 0.6;
      r.r += r.vr * dt;
      c.globalAlpha = 0.35 * (1 - r.age / r.life);
      c.strokeStyle = `hsl(${(r.age * 90 + t * 40) % 360} 100% 65%)`;
      c.lineWidth = r.width;
      c.beginPath();
      c.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      c.stroke();
    }
    prune(astralRings);
  } else {
    astralRings.length = 0;
  }

  // ---- Lava-lamp blobs (baked+) ----
  const wantBlobs = tr >= 3 ? (tr === 3 ? 4 : 6) : 0;
  while (blobs.length < wantBlobs) blobs.push({ x: rand(0, W), y: rand(0, H), vx: rand(-4, 4), vy: rand(-3, 3), r: rand(14, 30), hue: rand(0, 360) });
  if (blobs.length > wantBlobs) blobs.length = wantBlobs;
  for (const b of blobs) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < -b.r || b.x > W + b.r) b.vx *= -1;
    if (b.y < -b.r || b.y > H + b.r) b.vy *= -1;
    const r = b.r * (1 + Math.sin(t * 0.7 + b.hue) * 0.15);
    c.globalAlpha = tr >= 5 ? 0.2 : 0.13;
    c.fillStyle = tr === 5 ? `hsl(${100 + (b.hue % 40)} 60% 40%)` : `hsl(${(b.hue + t * (tr >= 4 ? 30 : 12)) % 360} 90% 55%)`;
    c.beginPath();
    c.arc(b.x, b.y, r, 0, Math.PI * 2);
    c.fill();
  }

  // ---- Stars (warp speed at astral) ----
  const warp = tr >= 6 && !reduced;
  for (const s of stars) {
    if (warp) {
      // Fly outward from the center, leaving streaks
      const dx = s.x - 0.5;
      const dy = s.y - 0.5;
      const speed = 0.12 + s.z * 0.5;
      s.x += dx * speed * dt * 3;
      s.y += dy * speed * dt * 3;
      if (s.x < 0 || s.x > 1 || s.y < 0 || s.y > 1) {
        s.x = 0.5 + rand(-0.04, 0.04);
        s.y = 0.5 + rand(-0.04, 0.04);
      }
      const x = s.x * W;
      const y = s.y * H;
      const tail = 2 + s.z * 10 * Math.hypot(dx, dy) * 4;
      c.globalAlpha = 0.5 + s.z * 0.5;
      c.strokeStyle = s.z > 0.7 ? pick(NEON) : '#ffffff';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x - dx * tail, y - dy * tail);
      c.stroke();
    } else {
      const tw = Math.sin(t * (1 + s.z * 2) + s.phase);
      if (tw < -0.3) continue;
      c.globalAlpha = (0.15 + s.z * 0.5) * (0.5 + tw * 0.5);
      c.fillStyle = tr >= 3 && s.z > 0.75 ? `hsl(${(s.phase * 60 + t * 50) % 360} 100% 75%)` : '#ffffff';
      // slow drift down, wraps
      s.y += dt * 0.004 * (1 + s.z);
      if (s.y > 1) s.y = 0;
      const size = s.z > 0.9 ? 2 : 1;
      c.fillRect(Math.floor(s.x * W), Math.floor(s.y * H), size, size);
    }
  }

  // ---- Smoke puffs and rings rising from the bottom ----
  const rate = [0.4, 0.9, 1.6, 2.2, 2.8, 3.2, 3.5][tr] ?? 0.4;
  puffTimer -= dt * (reduced ? 0.3 : 1);
  if (puffTimer <= 0) {
    puffTimer = 1 / rate;
    const ring = tr >= 2 && Math.random() < 0.35;
    puffs.push({
      x: rand(0, W), y: H + 8, vx: rand(-2, 2), vy: rand(-9, -4), r: ring ? rand(4, 7) : rand(3, 8),
      age: 0, life: rand(6, 11), color: tr >= 6 ? pick(NEON) : tr === 5 ? pick(['#bde0ae', '#7bd36a', '#d4eccb']) : pick(SMOKE), ring,
    });
  }
  for (const p of puffs) {
    p.age += dt;
    p.x += (p.vx + Math.sin(p.age * 1.3 + p.r) * 2) * dt;
    p.y += p.vy * dt;
    const k = p.age / p.life;
    const r = p.r * (1 + k * 1.6);
    c.globalAlpha = Math.sin(Math.PI * k) * (p.ring ? 0.35 : 0.13);
    if (p.ring) {
      c.strokeStyle = p.color;
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(p.x, p.y, r, r * 0.45, 0, 0, Math.PI * 2);
      c.stroke();
    } else {
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fill();
    }
  }
  prune(puffs);

  // ---- Floating eyes + mushrooms (cooked+) ----
  const wantFloat = tr >= 4 ? (tr === 6 ? 8 : 4) : 0;
  while (floaters.length < wantFloat) {
    const left = Math.random() < 0.5;
    floaters.push({
      kind: Math.random() < 0.5 ? 'eye' : 'shroom', x: left ? -12 : W + 12, y: rand(H * 0.18, H - 8), vx: (left ? 1 : -1) * rand(3, 8),
      phase: rand(0, 6.28), size: Math.random() < 0.3 ? 2 : 1, blinkAt: t + rand(1, 4), hue: rand(0, 360),
    });
  }
  if (floaters.length > wantFloat) floaters.length = wantFloat;
  for (const f of floaters) {
    f.x += f.vx * dt;
    if (f.x < -20) f.x = W + 18;
    if (f.x > W + 20) f.x = -18;
    const y = f.y + Math.sin(t * 1.2 + f.phase) * 4;
    c.globalAlpha = 0.85;
    if (f.kind === 'eye') {
      if (t > f.blinkAt + 0.15) f.blinkAt = t + rand(2, 5);
      drawEye(c, f.x, y, f.size * 3, t > f.blinkAt, f.hue);
    } else {
      drawShroom(c, f.x, y, f.size, f.hue + t * 20);
    }
  }

  // ---- Astral: orbiting planets + giant third eye ----
  if (tr >= 6) {
    const R = Math.min(W, H) * 0.42;
    for (let i = 0; i < 3; i++) {
      const a = t * (0.25 + i * 0.12) + (i * Math.PI * 2) / 3;
      const px = cx + Math.cos(a) * R * (1 + i * 0.12);
      const py = cy + Math.sin(a) * R * 0.55 * (1 + i * 0.12);
      drawPlanet(c, px, py, 4 + i * 2, (i * 120 + t * 25) % 360);
    }
    eyeCycle = (t % 11) / 11; // opens for a few seconds every 11s
    const open = eyeCycle < 0.35 ? Math.sin((eyeCycle / 0.35) * Math.PI) : 0;
    if (open > 0.02 && !reduced) {
      c.globalAlpha = 0.28 * open;
      drawEye(c, cx, cy - H * 0.05, Math.min(W, H) * 0.16, false, t * 50, open);
    }
  }
  c.globalAlpha = 1;
}

function drawEye(c: CanvasRenderingContext2D, x: number, y: number, s: number, shut: boolean, hue: number, open = 1) {
  const w = s * 2.2;
  const h = s * 1.2 * open;
  if (shut || h < 1) {
    c.fillStyle = '#1b1226';
    c.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w), Math.max(1, Math.round(s / 4)));
    return;
  }
  c.fillStyle = '#1b1226';
  c.beginPath();
  c.ellipse(x, y, w / 2 + 1, h / 2 + 1, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#f6f6f6';
  c.beginPath();
  c.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  c.fill();
  // Iris + pupil look toward the cursor
  const lx = (mouse.x * W - x) / W;
  const ly = (mouse.y * H - y) / H;
  const ix = x + Math.max(-1, Math.min(1, lx * 3)) * w * 0.2;
  const iy = y + Math.max(-1, Math.min(1, ly * 3)) * h * 0.18;
  c.fillStyle = `hsl(${hue % 360} 90% 55%)`;
  c.beginPath();
  c.arc(ix, iy, Math.max(1, s * 0.45), 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#14101c';
  c.beginPath();
  c.arc(ix, iy, Math.max(0.6, s * 0.22), 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#ffffff';
  c.fillRect(Math.round(ix - s * 0.2), Math.round(iy - s * 0.25), Math.max(1, Math.round(s * 0.12)), Math.max(1, Math.round(s * 0.12)));
}

const SHROOM = ['..RRR..', '.RWRRR.', 'RRRRRWR', 'RWRRRRR', '..SSS..', '..SSS..', '.SSSSS.'];
function drawShroom(c: CanvasRenderingContext2D, x: number, y: number, scale: number, hue: number) {
  const colors: Record<string, string> = { R: `hsl(${hue % 360} 85% 55%)`, W: '#ffffff', S: '#f3ead8' };
  const s = scale * 2;
  const ox = Math.round(x - (7 * s) / 2);
  const oy = Math.round(y - (7 * s) / 2);
  SHROOM.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const k = row[rx];
      if (k === '.') continue;
      c.fillStyle = colors[k];
      c.fillRect(ox + rx * s, oy + ry * s, s, s);
    }
  });
}

function drawPlanet(c: CanvasRenderingContext2D, x: number, y: number, r: number, hue: number) {
  c.globalAlpha = 0.9;
  c.fillStyle = `hsl(${hue} 80% 55%)`;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = `hsl(${hue} 80% 75%)`;
  c.beginPath();
  c.arc(x - r * 0.35, y - r * 0.35, r * 0.35, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = `hsl(${(hue + 150) % 360} 90% 70%)`;
  c.lineWidth = 1;
  c.beginPath();
  c.ellipse(x, y, r * 1.9, r * 0.5, -0.35, 0, Math.PI * 2);
  c.stroke();
}

// ============================================================
// Front layer: bursts + rings
// ============================================================

function drawFront(dt: number) {
  const c = front.ctx;
  c.clearRect(0, 0, W, H);
  for (const b of bits) {
    b.age += dt;
    b.vy += 60 * dt; // gravity
    b.vx *= 1 - dt * 0.8;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    c.globalAlpha = Math.max(0, 1 - (b.age / b.life) ** 2);
    c.fillStyle = b.color;
    const flip = Math.abs(Math.sin(b.age * b.spin)) > 0.5 ? b.size : 1;
    c.fillRect(Math.round(b.x), Math.round(b.y), b.size, flip);
  }
  prune(bits);
  for (const r of rings) {
    r.age += dt;
    r.r += r.vr * dt;
    c.globalAlpha = 0.8 * (1 - r.age / r.life);
    c.strokeStyle = r.color;
    c.lineWidth = r.width;
    c.beginPath();
    c.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    c.stroke();
  }
  prune(rings);
  c.globalAlpha = 1;
}

function prune<T extends { age: number; life: number }>(arr: T[]) {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i].age >= arr[i].life) arr.splice(i, 1);
}

/** Pixel confetti exploding from a screen point (CSS px). */
export function burst(xCss: number, yCss: number, n = 40, colors: readonly string[] = NEON) {
  if (!running) return;
  const x = xCss / PX;
  const y = yCss / PX;
  for (let i = 0; i < (reduced ? n / 3 : n); i++) {
    const a = rand(0, Math.PI * 2);
    const sp = rand(20, 70);
    bits.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, age: 0, life: rand(0.9, 1.7),
      color: pick(colors), size: Math.random() < 0.3 ? 2 : 1, spin: rand(4, 14),
    });
  }
}

/** Expanding ring from a screen point (CSS px). */
export function ring(xCss: number, yCss: number, color: string, big = false) {
  if (!running) return;
  rings.push({ x: xCss / PX, y: yCss / PX, r: 2, vr: big ? 90 : 55, age: 0, life: big ? 1.4 : 0.9, color, width: big ? 3 : 2 });
}

/** Burst + ring from the middle of an element. */
export function burstFrom(el: Element, n = 40, colors?: readonly string[]) {
  const r = el.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, n, colors);
}
