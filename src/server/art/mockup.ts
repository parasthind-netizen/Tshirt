import path from 'node:path';
import sharp from 'sharp';
import { rgb } from '@/lib/colour';
import { BACK_TOP, FRONT_TOP, PLATE } from '@/lib/garment';
import { store } from '../storage';
import { rasterise, sheetSize } from './render';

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
    rasterise(svg, artW, artH).then((png) => sharp(png).ensureAlpha().raw().toBuffer()),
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

/** Derived images are pure functions of immutable inputs, so they can be cached for good. */
export async function cached(key: string, mime: string, make: () => Promise<Buffer>) {
  const full = `cache/v3/${key}`;
  if (await store().exists(full)) return store().get(full);
  const body = await make();
  await store().put(full, body, mime);
  return body;
}
