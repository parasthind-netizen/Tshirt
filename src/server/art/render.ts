import sharp from 'sharp';
import { contrast } from '@/lib/colour';
import type { DesignSpec, Issue } from '@/lib/design-spec';
import type { Settings } from '@/lib/settings-schema';
import { readAsset } from '../storage';
import { capHeight, linePath, measure, missingCharacters } from './fonts';
import { badge, quote, stack } from './layouts';

export type Tone = 'DARK' | 'LIGHT';
export type ColourOption = { name: string; hex: string; tone: Tone };
type Image = { data: string; width: number; height: number };

export type RenderContext = {
  branding: Settings['branding'];
  print: Settings['print'];
  colours: ColourOption[];
};
export type RenderedDesign = { frontDark: string; frontLight: string; backDark: string; backLight: string; issues: Issue[] };

const UNIT = 100; // drawing units per inch

async function loadImage(id: string | null | undefined): Promise<Image | null> {
  if (!id) return null;
  const { asset, body } = await readAsset(id);
  return { data: `data:${asset.mime};base64,${body.toString('base64')}`, width: asset.width ?? 1, height: asset.height ?? 1 };
}

const sheet = (widthIn: number, heightIn: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${widthIn}in" height="${heightIn}in" viewBox="0 0 ${widthIn * UNIT} ${heightIn * UNIT}">${body}</svg>`;

const picture = (img: Image, x: number, y: number, w: number, h: number) =>
  `<image x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" href="${img.data}"/>`;

function imageIssues(img: Image, placedWidthIn: number, what: string): Issue[] {
  const dpi = Math.round(img.width / placedWidthIn);
  return dpi < 150
    ? [{ level: 'warning', code: 'low-resolution', message: `The ${what} prints at about ${dpi} DPI. Upload a larger file for a crisp result.` }]
    : [];
}

/**
 * The single renderer. Its SVG output is frozen per revision, then reused byte for byte
 * by card previews, the 3D texture, the confirmation, and the vendor print files.
 */
export async function renderDesign(spec: DesignSpec, ctx: RenderContext): Promise<RenderedDesign> {
  const issues: Issue[] = [];
  const add = (found: Issue[]) => {
    for (const issue of found) if (!issues.some((i) => i.code === issue.code && i.message === issue.message)) issues.push(issue);
  };
  const { print, branding } = ctx;
  const front = async (tone: Tone) => {
    const w = print.frontWidthIn * UNIT;
    const h = print.frontHeightIn * UNIT;
    const margin = print.marginIn * UNIT;
    const pick = (pair: { onDarkId: string | null; onLightId: string | null } | null) =>
      pair && (tone === 'DARK' ? (pair.onDarkId ?? pair.onLightId) : (pair.onLightId ?? pair.onDarkId));

    const custom = await loadImage(pick(spec.frontArtwork));
    if (custom) {
      const scale = Math.min((w - margin * 2) / custom.width, (h - margin * 2) / custom.height);
      add(imageIssues(custom, (custom.width * scale) / UNIT, 'front artwork'));
      return sheet(print.frontWidthIn, print.frontHeightIn, picture(custom, (w - custom.width * scale) / 2, margin, custom.width * scale, custom.height * scale));
    }
    const place = spec.logo ?? { widthIn: branding.logoWidthIn, offsetXIn: branding.logoOffsetXIn, topIn: branding.logoTopIn };
    const logo = await loadImage(pick({ onDarkId: branding.printLogoOnDarkId, onLightId: branding.printLogoOnLightId }));
    const width = place.widthIn * UNIT;
    const x = (w - width) / 2 + place.offsetXIn * UNIT;
    const y = place.topIn * UNIT;
    let height: number;
    let body: string;
    if (logo) {
      height = (width * logo.height) / logo.width;
      body = picture(logo, x, y, width, height);
      add(imageIssues(logo, place.widthIn, 'front logo'));
      if (!branding.printLogoOnDarkId || !branding.printLogoOnLightId) {
        add([{ level: 'warning', code: 'one-logo', message: 'Only one print logo variant is uploaded. Check that it reads on both dark and light shirts.' }]);
      }
    } else {
      // Stand-in wordmark until the real print logo is uploaded.
      const size = width / measure('display', 'TECHSARA', 0.04);
      height = size * capHeight('display');
      const ink = spec.colours[tone === 'DARK' ? 'onDark' : 'onLight'].ink;
      body = `<path fill="${ink}" d="${linePath({ font: 'display', text: 'TECHSARA', size, x, y: y + height, tracking: 0.04 })}"/>`;
      add([{ level: 'warning', code: 'placeholder-logo', message: 'The front uses a placeholder wordmark. Upload the Techsara print logo in Branding & Music.' }]);
    }
    if (x < margin - 1 || x + width > w - margin + 1 || y + height > h - margin + 1) {
      add([{ level: 'error', code: 'front-bounds', message: 'The front logo sits outside the print-safe area.' }]);
    }
    return sheet(print.frontWidthIn, print.frontHeightIn, body);
  };

  const back = async (tone: Tone) => {
    const w = print.backWidthIn * UNIT;
    const h = print.backHeightIn * UNIT;
    const margin = print.marginIn * UNIT;
    const safe = { w: w - margin * 2, h: h - margin * 2 };
    const { scale } = spec.placement;
    const dx = spec.placement.xIn * UNIT;
    const dy = spec.placement.yIn * UNIT;
    let body = '';
    let contentW = safe.w;
    let contentH: number;

    if (spec.layout === 'artwork') {
      const pair = spec.backArtwork;
      const img = await loadImage(pair && (tone === 'DARK' ? (pair.onDarkId ?? pair.onLightId) : (pair.onLightId ?? pair.onDarkId)));
      if (!img) {
        add([{ level: 'error', code: 'no-artwork', message: 'Upload back artwork or choose a built-in layout.' }]);
        return sheet(print.backWidthIn, print.backHeightIn, '');
      }
      const k = Math.min(safe.w / img.width, safe.h / img.height);
      contentW = img.width * k;
      contentH = img.height * k;
      add(imageIssues(img, (contentW * scale) / UNIT, 'back artwork'));
      body = picture(img, 0, 0, contentW, contentH);
    } else {
      if (!spec.text.headline) add([{ level: 'error', code: 'empty', message: 'Add a headline.' }]);
      const colours = spec.colours[tone === 'DARK' ? 'onDark' : 'onLight'];
      const draw = { quote, stack, badge }[spec.layout](spec.text, safe, colours, spec.font);
      add(draw.issues);
      body = draw.body;
      contentH = draw.height;
      for (const shirt of ctx.colours.filter((c) => c.tone === tone)) {
        for (const [what, hex] of [['main', colours.ink], ['accent', colours.accent]] as const) {
          if (contrast(hex, shirt.hex) < 1.8) {
            add([{ level: 'warning', code: 'contrast', message: `The ${what} print colour is hard to see on ${shirt.name}.` }]);
          }
        }
      }
    }
    const x = (w - contentW * scale) / 2 + dx;
    const y = margin + dy;
    if (x < margin - 1 || x + contentW * scale > w - margin + 1 || y < margin - 1 || y + contentH * scale > h - margin + 1) {
      add([{ level: 'error', code: 'bounds', message: 'The back design extends past the print-safe area. Reduce its size or move it.' }]);
    }
    return sheet(print.backWidthIn, print.backHeightIn, `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale})">${body}</g>`);
  };

  const missing = missingCharacters(`${spec.text.headline}${spec.text.support}${spec.text.footer}`);
  if (missing.length && spec.layout !== 'artwork') {
    add([{ level: 'error', code: 'characters', message: `These characters cannot be printed with the built-in fonts: ${missing.join(' ')}. Replace them or upload artwork.` }]);
  }
  const [frontDark, frontLight, backDark, backLight] = [await front('DARK'), await front('LIGHT'), await back('DARK'), await back('LIGHT')];
  return { frontDark, frontLight, backDark, backLight, issues };
}

/** Physical size of a frozen sheet, read from its own header. */
export function sheetSize(svg: Buffer) {
  const match = /width="([\d.]+)in" height="([\d.]+)in"/.exec(svg.subarray(0, 300).toString());
  if (!match) throw new Error('Not a print sheet');
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** Rasterise a frozen sheet. Never stretches: a changed print size letterboxes the approved art instead. */
export async function rasterise(svg: Buffer | string, width: number, height?: number) {
  const source = Buffer.isBuffer(svg) ? svg : Buffer.from(svg);
  const sheet = sheetSize(source);
  const full = height ?? Math.round((width * sheet.height) / sheet.width);
  const scale = Math.min(width / sheet.width, full / sheet.height);
  // Ask for exact pixels up front. Density settings are applied twice to inch units and overshoot badly.
  const head = source.subarray(0, 300).toString().replace(/width="[\d.]+in" height="[\d.]+in"/, `width="${Math.round(sheet.width * scale)}" height="${Math.round(sheet.height * scale)}"`);
  return sharp(Buffer.concat([Buffer.from(head), source.subarray(300)]), { density: 72, unlimited: true })
    .resize({ width, height: full, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 8 })
    .toBuffer();
}
