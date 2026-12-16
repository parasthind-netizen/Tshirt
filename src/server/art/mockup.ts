import path from 'node:path';
import sharp from 'sharp';
import { rgb } from '@/lib/colour';
import { BACK_TOP, FRONT_TOP, PLATE } from '@/lib/garment';
import { store } from '../storage';
import { raster, rasterise, sheetSize } from './render';

type Side = 'front' | 'back';
const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const toSrgb = Uint8Array.from({ length: 4097 }, (_, i) => {
  const c = i / 4096;
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
});

const plate = async (side: Side, tone: 'white' | 'black', scale: number) =>
  sharp(path.join(process.cwd(), 'assets', 'mockup', `${side}-${tone}.png`))
    .resize(PLATE.width * scale, PLATE.height * scale, { kernel: 'cubic' })
    .ensureAlpha().raw().toBuffer();

/**
 * Light a garment colour plus a frozen print sheet using the white and black studio plates:
 * result = black + albedo × (white − black), in linear light. Matches the 3D scene.
 */
export async function composeMockup(svg: Buffer, side: Side, colourHex: string, scale = 1) {
  const width = PLATE.width * scale;
  const height = PLATE.height * scale;
  const ppi = width / PLATE.widthIn;
  const sheet = sheetSize(svg);
  const artW = Math.round(sheet.width * ppi);
  const artH = Math.round(sheet.height * ppi);
  const left = Math.round((width - artW) / 2);
  const top = Math.round((PLATE.topIn - (side === 'front' ? FRONT_TOP : BACK_TOP)) * ppi);
  const [white, black, art] = await Promise.all([
    plate(side, 'white', scale), plate(side, 'black', scale),
    raster(svg, artW, artH).ensureAlpha().raw().toBuffer(),
  ]);
  const base = rgb(colourHex).map((c) => toLinear[c]);
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = white[i + 3];
      if (!alpha) continue;
      const ax = x - left;
      const ay = y - top;
      const j = ax >= 0 && ax < artW && ay >= 0 && ay < artH ? (ay * artW + ax) * 4 : -1;
      const a = j < 0 ? 0 : art[j + 3] / 255;
      for (let c = 0; c < 3; c++) {
        const albedo = a ? base[c] * (1 - a) + toLinear[art[j + c]] * a : base[c];
        const k = toLinear[black[i + c]];
        const value = k + albedo * Math.max(0, toLinear[white[i + c]] - k);
        out[i + c] = toSrgb[Math.min(4096, Math.round(value * 4096))];
      }
      out[i + 3] = alpha;
    }
  }
  return sharp(out, { raw: { width, height, channels: 4 } });
}

/** Drawing one picture takes about 25 MB and most of a processor, so a crowd waits in line instead of exhausting the server. */
const AT_ONCE = 3;
let busy = 0;
const line: (() => void)[] = [];
async function inTurn<T>(work: () => Promise<T>) {
  if (busy >= AT_ONCE) await new Promise<void>((go) => line.push(go));
  else busy++;
  try {
    return await work();
  } finally {
    const next = line.shift();
    if (next) next();
    else busy--;
  }
}

type Sheet = { key: string; sha256: string };
type Picture = { key: string; mime: string; draw: () => Promise<Buffer> };
const underway = new Map<string, Promise<Buffer>>();

/** The shirt in one colour, lit like a studio photo. */
export const shirtPicture = (sheet: Sheet, side: Side, hex: string): Picture => ({
  key: `cache/v3/mockup/${sheet.sha256}-${side}-${hex.toLowerCase().slice(1)}.webp`, mime: 'image/webp',
  draw: async () => (await composeMockup(await store().get(sheet.key), side, hex)).webp({ quality: 90, effort: 2 }).toBuffer(),
});
/** The print sheet alone, transparent, for the 3D shirt. */
export const sheetPicture = (sheet: Sheet): Picture => ({
  key: `cache/v3/art/${sheet.sha256}-1536.png`, mime: 'image/png', draw: async () => rasterise(await store().get(sheet.key), 1536),
});

/** Pictures are pure functions of immutable inputs, so each is drawn once and kept for good. */
export async function picture({ key, mime, draw }: Picture) {
  if (await store().exists(key)) return store().get(key);
  let job = underway.get(key);
  if (!job) {
    job = inTurn(async () => {
      const body = await draw();
      await store().put(key, body, mime);
      return body;
    }).finally(() => underway.delete(key));
    underway.set(key, job);
  }
  return job;
}

/** Makes sure a picture exists without reading it. */
export async function drawn(wanted: Picture) {
  if (!(await store().exists(wanted.key))) await picture(wanted);
}
