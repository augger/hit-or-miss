/**
 * Low-level pixel painter for a tiny offscreen canvas. Coordinates are
 * "logical pixels" (the sprite is 64x72); the canvas is later scaled up
 * with smoothing disabled so every logical pixel stays a crisp square.
 */
export class Painter {
  /** Offset applied to all drawing (used for bob/sway/float). */
  ox = 0;
  oy = 0;
  constructor(public ctx: CanvasRenderingContext2D) {}

  px(x: number, y: number, c: string) {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x + this.ox), Math.round(y + this.oy), 1, 1);
  }

  rect(x: number, y: number, w: number, h: number, c: string) {
    if (w <= 0 || h <= 0) return;
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x + this.ox), Math.round(y + this.oy), Math.round(w), Math.round(h));
  }

  /** Rect with a 1px dark outline around it. */
  orect(x: number, y: number, w: number, h: number, c: string, outline: string) {
    this.rect(x - 1, y - 1, w + 2, h + 2, outline);
    this.rect(x, y, w, h, c);
  }

  /** Filled rectangle with pixel-rounded corners (`r` = corner inset). */
  round(x: number, y: number, w: number, h: number, c: string, r = 2) {
    for (let row = 0; row < h; row++) {
      const fromEdge = Math.min(row, h - 1 - row);
      const inset = fromEdge < r ? r - fromEdge : 0;
      this.rect(x + inset, y + row, w - inset * 2, 1, c);
    }
  }

  /** Rounded rect with outline. */
  oround(x: number, y: number, w: number, h: number, c: string, outline: string, r = 2) {
    this.round(x - 1, y - 1, w + 2, h + 2, outline, r + 1);
    this.round(x, y, w, h, c, r);
  }

  /** Pixel disc (filled circle) drawn row by row. */
  disc(cx: number, cy: number, r: number, c: string) {
    if (r < 0.5) return this.px(cx, cy, c);
    const rr = r * r;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      const span = Math.sqrt(Math.max(0, rr - dy * dy));
      if (span < 0.35) continue;
      const x0 = Math.round(cx - span);
      const x1 = Math.round(cx + span);
      this.rect(x0, Math.round(cy + dy), x1 - x0 + 1, 1, c);
    }
  }

  /** Thick line made of square stamps (Bresenham-ish, fine at this scale). */
  line(x0: number, y0: number, x1: number, y1: number, c: string, thick = 1) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    const off = (thick - 1) / 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.rect(Math.round(x0 + (x1 - x0) * t - off), Math.round(y0 + (y1 - y0) * t - off), thick, thick, c);
    }
  }

  alpha(a: number) {
    this.ctx.globalAlpha = Math.max(0, Math.min(1, a));
  }
}

// ---------- Color helpers ----------

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Mix two hex colors. t=0 → a, t=1 → b. */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export const darken = (c: string, t: number) => mix(c, '#000000', t);
export const lighten = (c: string, t: number) => mix(c, '#ffffff', t);
