import * as THREE from 'three';
import { luminance } from '@/lib/colour';

/** Canvas "print sheets" for shirts that have no approved artwork yet: 12 × 16 inches at 100 px per inch. */
const W = 1200;
const H = 1600;
const MARGIN = 50;

const inks = (shirt: string) => (luminance(shirt) > 0.22 ? { ink: '#0b1d3a', accent: '#1f6fb5' } : { ink: '#f4f8ff', accent: '#a9dcff' });

const family = () => getComputedStyle(document.documentElement).getPropertyValue('--font-print').trim() || 'Impact, sans-serif';

/** The shirt-printing face has to be ready before a canvas can use it. */
export const printFaceReady = () => document.fonts.load(`100px ${family()}`).then(() => undefined, () => undefined);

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

/** A logo drawn for a dark site would vanish on a white shirt, so print its shape in ink. Null if it has no transparency. */
async function silhouette(url: string, ink: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = Math.max(1, Math.round((800 * image.naturalHeight) / image.naturalWidth));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 40) clear++;
  if (clear < data.length / 4 / 10) return null;
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

export function createPaper() {
  const front = sheet();
  const back = sheet();
  let frontKey = '';
  let backKey = '';
  return {
    front: front.texture,
    back: back.texture,
    /** Logo over company name, like the printed front. */
    drawFront(shirt: string, logo: string | null, company: string) {
      const { ink } = inks(shirt);
      const key = `${ink}|${logo}|${company}`;
      if (key === frontKey) return;
      frontKey = key;
      const { ctx, texture } = front;
      const [first, ...rest] = company.split(' ');
      const draw = (mark: HTMLCanvasElement | null) => {
        ctx.clearRect(0, 0, W, H);
        const width = 500;
        let y = 150;
        if (mark) {
          const shape = mark.width / mark.height;
          const w = shape > 2 ? width : Math.min(width * 0.46, width * 0.5 * shape);
          ctx.drawImage(mark, (W - w) / 2, y, w, w / shape);
          y += w / shape + 28;
        }
        ctx.fillStyle = ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        let lead = 0;
        for (const line of [first, rest.join(' ')].filter(Boolean)) {
          ctx.font = `100px ${family()}`;
          const size = Math.min(lead || width * 0.45, (100 * width) / ctx.measureText(line.toUpperCase()).width);
          lead ||= size;
          ctx.font = `${size}px ${family()}`;
          y += size * 0.86;
          ctx.fillText(line.toUpperCase(), W / 2, y);
          y += size * 0.3;
        }
        texture.needsUpdate = true;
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
