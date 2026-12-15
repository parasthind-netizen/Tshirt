import fs from 'node:fs';
import path from 'node:path';
import * as ot from 'opentype.js';

// opentype.js ships CommonJS and ESM builds with different default handling.
const opentype = ((ot as unknown as { default?: typeof ot }).default ?? ot) as typeof ot;

const FILES = {
  display: 'anton-latin|-400-normal',
  serif: 'dm-serif-display-latin|-400-normal',
  serifItalic: 'dm-serif-display-latin|-400-italic',
  label: 'barlow-condensed-latin|-700-normal',
  text: 'barlow-condensed-latin|-600-normal',
} as const;
export type FontName = keyof typeof FILES;

const cache = new Map<string, ot.Font>();
function load(file: string) {
  let font = cache.get(file);
  if (!font) {
    const raw = fs.readFileSync(path.join(process.cwd(), 'assets', 'fonts', `${file}.woff`));
    font = opentype.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer);
    cache.set(file, font);
  }
  return font;
}

type Placed = { glyph: ot.Glyph; font: ot.Font; x: number; advance: number };

/** Lay out one line at size 1. Characters no bundled font can draw are reported, never silently dropped. */
function shape(name: FontName, text: string, tracking = 0) {
  const stack = [load(FILES[name].replace('|', '')), load(FILES[name].replace('|', '-ext'))];
  const placed: Placed[] = [];
  const missing: string[] = [];
  let x = 0;
  let previous: Placed | undefined;
  for (const char of text) {
    const font = stack.find((f) => f.charToGlyphIndex(char) > 0);
    if (!font) {
      missing.push(char);
      continue;
    }
    const glyph = font.charToGlyph(char);
    if (previous?.font === font) x += font.getKerningValue(previous.glyph, glyph) / font.unitsPerEm;
    const advance = (glyph.advanceWidth ?? 0) / font.unitsPerEm + tracking;
    const item: Placed = { glyph, font, x, advance };
    placed.push(item);
    previous = item;
    x += advance;
  }
  return { placed, width: Math.max(0, x - tracking), missing };
}

export const measure = (font: FontName, text: string, tracking = 0) => shape(font, text, tracking).width;

export const missingCharacters = (text: string) => [
  ...new Set((Object.keys(FILES) as FontName[]).flatMap((f) => shape(f, text.replace(/\s/g, ' ')).missing)),
];

/** Height of a capital H relative to font size. Used for optical vertical placement. */
export function capHeight(name: FontName) {
  const font = load(FILES[name].replace('|', ''));
  return font.charToGlyph('H').getBoundingBox().y2 / font.unitsPerEm;
}

type Line = { font: FontName; text: string; size: number; x: number; y: number; align?: 'start' | 'middle' | 'end'; tracking?: number };

export function linePath({ font, text, size, x, y, align = 'start', tracking = 0 }: Line) {
  const { placed, width } = shape(font, text, tracking);
  const left = x - (align === 'middle' ? (width * size) / 2 : align === 'end' ? width * size : 0);
  return placed.map((p) => p.glyph.getPath(left + p.x * size, y, size).toPathData(2)).join('');
}

/** Text along a circle. `top` reads clockwise over the top; otherwise it reads left to right along the bottom. */
export function arcPaths(opts: { font: FontName; text: string; size: number; cx: number; cy: number; radius: number; top: boolean; tracking?: number }) {
  const { placed, width } = shape(opts.font, opts.text, opts.tracking ?? 0);
  const total = (width * opts.size) / opts.radius;
  return placed
    .map((p) => {
      const along = ((p.x + p.advance / 2) * opts.size) / opts.radius - total / 2;
      const px = opts.cx + Math.sin(along) * opts.radius;
      const py = opts.cy + (opts.top ? -1 : 1) * Math.cos(along) * opts.radius;
      const d = p.glyph.getPath((-p.advance * opts.size) / 2, 0, opts.size).toPathData(2);
      return d ? `<path transform="translate(${px.toFixed(2)} ${py.toFixed(2)}) rotate(${((along * (opts.top ? 1 : -1) * 180) / Math.PI).toFixed(3)})" d="${d}"/>` : '';
    })
    .join('');
}
