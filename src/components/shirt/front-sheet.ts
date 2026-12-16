import { luminance } from '@/lib/colour';

/** The print sheet on a shirt's front: 12 × 16 inches at 100 px per inch. */
export const W = 1200;
export const H = 1600;

export type SitePrint = { widthIn: number; xIn: number; topIn: number; gapIn: number };

export const inks = (shirt: string) => (luminance(shirt) > 0.22 ? { ink: '#0b1d3a', accent: '#1f6fb5' } : { ink: '#f4f8ff', accent: '#a9dcff' });
export const family = () => getComputedStyle(document.documentElement).getPropertyValue('--font-print').trim() || 'Impact, sans-serif';

/** The shirt-printing face has to be ready before a canvas can use it. */
export const printFaceReady = () => document.fonts.load(`100px ${family()}`).then(() => undefined, () => undefined);

/** A logo drawn for a dark site would vanish on a white shirt, so print its shape in ink. Null if it has no transparency. */
export async function silhouette(url: string, ink: string) {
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

/** Logo over company name, like the printed front. Whatever the numbers, it stays on the sheet. */
export function paintFront(ctx: CanvasRenderingContext2D, mark: HTMLCanvasElement | null, ink: string, company: string, at: SitePrint) {
  ctx.clearRect(0, 0, W, H);
  const width = at.widthIn * 100;
  const [first, ...rest] = company.toUpperCase().split(' ');
  let lead = 0;
  const lines = [first, rest.join(' ')].filter(Boolean).map((text) => {
    ctx.font = `100px ${family()}`;
    const size = Math.min(lead || width * 0.45, (100 * width) / ctx.measureText(text).width);
    lead ||= size;
    return { text, size };
  });
  const shape = mark ? mark.width / mark.height : 1;
  const logoW = !mark ? 0 : shape > 2 ? width : Math.min(width * 0.46, width * 0.5 * shape);
  const logoH = mark ? logoW / shape + at.gapIn * 100 : 0;
  const height = logoH + lines.reduce((h, l, i) => h + l.size * (i < lines.length - 1 ? 1.16 : 0.86), 0);
  const x = Math.min(W - width / 2, Math.max(width / 2, W / 2 + at.xIn * 100));
  let y = Math.max(0, Math.min(at.topIn * 100, H - height));
  if (mark) ctx.drawImage(mark, x - logoW / 2, y, logoW, logoW / shape);
  y += logoH;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const { text, size } of lines) {
    ctx.font = `${size}px ${family()}`;
    ctx.fillText(text, x, y + size * 0.86);
    y += size * 1.16;
  }
}
