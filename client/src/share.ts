/**
 * Share your result: builds a 1080x1350 image card (your character at your
 * peak, the tier you reached, your score, the link) and opens a share sheet.
 * Phones get the native share sheet with the image attached; computers get
 * "Save image" + "Copy text".
 */
import { Character } from './character/Character';
import { tierFor } from '../../shared/scoring';
import type { PlayerLook } from '../../shared/types';
import { sfx } from './audio';
import { track } from './track';
import { $, esc } from './ui';

export interface ShareInfo {
  look: PlayerLook;
  peakMeter: number;
  score: number;
  correct: number;
  total: number;
  /** Party games: where you finished and how many played. */
  rank?: number;
  players?: number;
}

const W = 1080;
const H = 1350;
const FONT = '"Press Start 2P", ui-monospace, monospace';

export const shareUrl = () => `${location.origin}/?ref=share`;

export function shareText(i: ShareInfo) {
  const tier = tierFor(i.peakMeter).name;
  const party = i.rank ? (i.rank === 1 ? `Won a Hit or Miss party` : `Finished #${i.rank} of ${i.players} at a Hit or Miss party`) : 'Played Hit or Miss';
  return `${party} and got ${tier.toUpperCase()} 🌿 ${i.correct}/${i.total} right, ${i.score} pts. Think you can beat me?`;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Draw the share card. */
export async function renderCard(i: ShareInfo): Promise<HTMLCanvasElement> {
  try {
    await Promise.race([document.fonts.load(`40px ${FONT}`), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* fall back to monospace */
  }
  const tier = tierFor(i.peakMeter);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;

  // Background: dark with a glow in the tier's color + scanlines
  g.fillStyle = '#0d0a14';
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, 640, 50, W / 2, 640, 760);
  glow.addColorStop(0, tier.color + '55');
  glow.addColorStop(1, '#0d0a1400');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 4) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, y, W, 2);
  }

  // Header: emblem + HIT or MISS, measured so it stays centered with any font
  const shadowText = (t: string, x: number, y: number, color: string, shadow = '#000', d = 6) => {
    g.fillStyle = shadow;
    g.fillText(t, x + d, y + d);
    g.fillStyle = color;
    g.fillText(t, x, y);
  };
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  const big = `64px ${FONT}`;
  const small = `30px ${FONT}`;
  g.font = big;
  const wHit = g.measureText('HIT').width;
  const wMiss = g.measureText('MISS').width;
  g.font = small;
  const wOr = g.measureText('or').width;
  const logoSize = 104;
  const gap = 24;
  const total = logoSize + gap + wHit + gap + wOr + gap + wMiss;
  let x = (W - total) / 2;
  try {
    const logo = await loadImage('/logo.svg');
    g.drawImage(logo, x, 60, logoSize, logoSize);
  } catch {
    /* no logo, no problem */
  }
  x += logoSize + gap;
  g.font = big;
  shadowText('HIT', x, 116, '#39ff14', '#0a4d00');
  x += wHit + gap;
  g.font = small;
  shadowText('or', x, 124, '#8f87b0', '#000', 3);
  x += wOr + gap;
  g.font = big;
  shadowText('MISS', x, 116, '#b388ff', '#3d1f75');

  // Your character at your peak, in a framed box
  const sprite = document.createElement('canvas');
  sprite.width = 640;
  sprite.height = 720;
  const ch = new Character(sprite, i.look, i.peakMeter);
  for (let k = 0; k < 40; k++) ch.tick(1 / 20); // let the haze / sparkles settle in
  ch.destroy();
  const fx = (W - 640) / 2;
  const fy = 210;
  g.fillStyle = '#000';
  g.fillRect(fx + 14, fy + 14, 640, 720);
  g.drawImage(sprite, fx, fy);
  g.strokeStyle = tier.color;
  g.lineWidth = 8;
  g.strokeRect(fx - 4, fy - 4, 648, 728);

  // Headline: I GOT <TIER>
  g.textAlign = 'center';
  g.font = `40px ${FONT}`;
  shadowText(i.rank === 1 ? 'I WON AND GOT' : 'I GOT', W / 2, 1010, '#ecebff', '#000', 4);
  const name = tier.name.toUpperCase();
  g.font = `${name.length > 10 ? 56 : 72}px ${FONT}`;
  shadowText(name, W / 2, 1095, tier.color, '#000', 7);

  // Stats
  g.font = `30px ${FONT}`;
  const stats = i.rank ? `#${i.rank} OF ${i.players} · ${i.score} PTS` : `${i.correct}/${i.total} RIGHT · ${i.score} PTS`;
  shadowText(stats, W / 2, 1180, '#ffd23f', '#000', 3);

  // Footer
  g.font = `24px ${FONT}`;
  g.fillStyle = '#8f87b0';
  g.fillText('CAN YOU BEAT ME?', W / 2, 1250);
  g.font = `26px ${FONT}`;
  g.fillStyle = '#39ff14';
  g.fillText(location.host.toUpperCase(), W / 2, 1300);
  return c;
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'));

/** Open the share overlay for a result. */
export async function openShare(info: ShareInfo) {
  sfx.play('tap');
  const ov = document.createElement('div');
  ov.className = 'overlay share-overlay';
  ov.innerHTML = `<div class="panel share-panel"><p class="share-loading">ROLLING YOUR CARD…</p></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (e) => e.target === ov && close());

  const canvas = await renderCard(info);
  const blob = await toBlob(canvas);
  const file = new File([blob], 'hit-or-miss.png', { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const text = shareText(info);
  const canShareFile = !!navigator.canShare?.({ files: [file] });
  const canShare = !!navigator.share;

  $('.share-panel', ov).innerHTML = `
    <img class="share-img" src="${url}" alt="Your Hit or Miss result card" />
    <p class="share-text">${esc(text)}<br /><span>${esc(shareUrl())}</span></p>
    <div class="menu">
      ${canShare ? '<button type="button" class="btn big green share-go">SHARE</button>' : ''}
      <button type="button" class="btn big ${canShare ? '' : 'green'} share-save">SAVE IMAGE</button>
      <button type="button" class="btn share-copy">COPY TEXT + LINK</button>
      <button type="button" class="btn share-close">CLOSE</button>
    </div>`;
  const done = (method: string) => track('share', { method });

  ov.querySelector('.share-go')?.addEventListener('click', async () => {
    try {
      if (canShareFile) await navigator.share({ files: [file], text: `${text} ${shareUrl()}` });
      else await navigator.share({ text, url: shareUrl() });
      done(canShareFile ? 'native_image' : 'native_link');
    } catch {
      /* user cancelled */
    }
  });
  $('.share-save', ov).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hit-or-miss.png';
    a.click();
    done('save');
  });
  $('.share-copy', ov).addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(`${text} ${shareUrl()}`);
      btn.textContent = 'COPIED!';
      done('copy');
    } catch {
      btn.textContent = 'COPY FAILED';
    }
  });
  $('.share-close', ov).addEventListener('click', () => {
    URL.revokeObjectURL(url);
    close();
  });
}
