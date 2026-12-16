import * as THREE from 'three';
import { H, W, family, inks, paintFront, silhouette, type SitePrint } from './front-sheet';

const MARGIN = 50;

function sheet() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { ctx: canvas.getContext('2d')!, texture };
}

function wrap(ctx: CanvasRenderingContext2D, words: string[], width: number) {
  const lines: string[] = [];
  for (const word of words) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

/** Set the words as large as they fit, like the bold-quote layout the print files use. */
function poster(ctx: CanvasRenderingContext2D, text: string, box: { x: number; y: number; w: number; h: number }, max: number, centre = false) {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  let size = max;
  let lines: string[] = [];
  for (; size > 40; size *= 0.96) {
    ctx.font = `${size}px ${family()}`;
    lines = wrap(ctx, words, box.w);
    if (lines.length * size * 1.13 <= box.h && lines.every((l) => ctx.measureText(l).width <= box.w)) break;
  }
  ctx.textAlign = centre ? 'center' : 'left';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((line, i) => ctx.fillText(line, centre ? box.x + box.w / 2 : box.x, box.y + size * 0.86 + i * size * 1.13));
  return box.y + lines.length * size * 1.13;
}

export function createPaper() {
  const front = sheet();
  const back = sheet();
  let frontKey = '';
  let backKey = '';
  return {
    front: front.texture,
    back: back.texture,
    drawFront(shirt: string, logo: string | null, company: string, at: SitePrint) {
      const { ink } = inks(shirt);
      const key = [ink, logo, company, at.widthIn, at.xIn, at.topIn, at.gapIn].join('|');
      if (key === frontKey) return;
      frontKey = key;
      const draw = (mark: HTMLCanvasElement | null) => {
        paintFront(front.ctx, mark, ink, company, at);
        front.texture.needsUpdate = true;
      };
      draw(null);
      if (logo) silhouette(logo, ink).then((mark) => mark && frontKey === key && draw(mark), () => {});
    },
    drawBack(shirt: string, line: string | undefined) {
      const { ink, accent } = inks(shirt);
      const key = `${ink}|${line ?? ''}`;
      if (key === backKey) return;
      backKey = key;
      const { ctx, texture } = back;
      ctx.clearRect(0, 0, W, H);
      const words = line?.trim();
      if (words) {
        ctx.fillStyle = accent;
        ctx.font = `420px Georgia, serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText('“', MARGIN - 14, MARGIN + 320);
        ctx.fillStyle = ink;
        const end = poster(ctx, words, { x: MARGIN, y: MARGIN + 200, w: W - MARGIN * 2, h: 900 }, 250);
        ctx.fillStyle = accent;
        ctx.fillRect(MARGIN, end + 36, 150, 12);
      } else {
        // The empty print area, waiting.
        ctx.strokeStyle = accent;
        ctx.lineWidth = 7;
        ctx.setLineDash([34, 26]);
        ctx.beginPath();
        ctx.roundRect(130, 90, W - 260, 900, 60);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = accent;
        poster(ctx, 'Your words go here', { x: 220, y: 210, w: W - 440, h: 700 }, 260, true);
      }
      texture.needsUpdate = true;
    },
    dispose() {
      front.texture.dispose();
      back.texture.dispose();
    },
  };
}
export type Paper = ReturnType<typeof createPaper>;

/** One repeat of the ribbon text. The caller repeats it around the loop. */
export function ribbonTexture(text: string, ground: string, ink: string) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const height = 192;
  const font = `${height * 0.62}px ${family()}`;
  ctx.font = font;
  const copy = text.toUpperCase();
  const gap = 150;
  canvas.width = Math.min(4096, Math.ceil(ctx.measureText(copy).width + gap));
  canvas.height = height;
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, canvas.width, height);
  ctx.font = font;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(copy, 0, height * 0.535, canvas.width - gap);
  // A stitch between repeats.
  const x = canvas.width - gap / 2;
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.moveTo(x - 20, height / 2 - 20);
  ctx.lineTo(x + 20, height / 2 + 20);
  ctx.moveTo(x + 20, height / 2 - 20);
  ctx.lineTo(x - 20, height / 2 + 20);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return { texture, aspect: canvas.width / height };
}
