import sharp from 'sharp';
import { contrast, rgb } from '@/lib/colour';
import type { DesignSpec, Issue } from '@/lib/design-spec';
import type { Settings } from '@/lib/settings-schema';
import { readAsset } from '../storage';
import { capHeight, linePath, measure, missingCharacters } from './fonts';
import { badge, caption, letter, quote, stack } from './layouts';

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

/** The shape of a logo in one ink, for shirts it would otherwise vanish on. Null when it has no transparent background. */
async function silhouette(id: string, ink: string): Promise<Image | null> {
  const { body } = await readAsset(id);
  const { data, info } = await sharp(body).resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [red, green, blue] = rgb(ink);
  let clear = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 40) clear++;
    data[i] = red;
    data[i + 1] = green;
    data[i + 2] = blue;
  }
  if (clear < (info.width * info.height) / 10) return null;
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  return { data: `data:image/png;base64,${png.toString('base64')}`, width: info.width, height: info.height };
}

const sheet = (widthIn: number, heightIn: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${widthIn}in" height="${heightIn}in" viewBox="0 0 ${widthIn * UNIT} ${heightIn * UNIT}">${body}</svg>`;

const picture = (img: Image, x: number, y: number, w: number, h: number) =>
  `<image x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" href="${img.data}"/>`;

function imageIssues(img: Image, placedWidthIn: number, what: string, code = 'low-resolution'): Issue[] {
  const dpi = Math.round(img.width / placedWidthIn);
  return dpi < 150
    ? [{ level: 'warning', code, message: `The ${what} prints at about ${dpi} DPI. Upload a larger file for a crisp result.` }]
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
    if (custom && !spec.logo) {
      const scale = Math.min((w - margin * 2) / custom.width, (h - margin * 2) / custom.height);
      add(imageIssues(custom, (custom.width * scale) / UNIT, 'front artwork', 'front-resolution'));
      return sheet(print.frontWidthIn, print.frontHeightIn, picture(custom, (w - custom.width * scale) / 2, margin, custom.width * scale, custom.height * scale));
    }
    const place = spec.logo ?? { widthIn: branding.logoWidthIn, offsetXIn: branding.logoOffsetXIn, topIn: branding.logoTopIn };
    // The print logo for this kind of shirt, else the website logo, else the shape of whichever logo exists in a colour that shows.
    const dark = branding.printLogoOnDarkId ?? branding.portalLogoId;
    const light = branding.printLogoOnLightId;
    const wanted = tone === 'DARK' ? dark : light;
    const spare = tone === 'DARK' ? light : dark;
    const logo = (await loadImage(wanted)) ?? (spare ? ((await silhouette(spare, spec.colours[tone === 'DARK' ? 'onDark' : 'onLight'].ink)) ?? (await loadImage(spare))) : null);
    const usesLogo = !custom && (!spec.frontText || spec.frontText.logo);
    if (logo && usesLogo) {
      if (!wanted) add([{ level: 'warning', code: 'one-logo', message: `No logo for ${tone === 'DARK' ? 'dark' : 'light'} shirts is uploaded, so the shape of your logo is printed in one colour there.` }]);
      if (!branding.printLogoOnDarkId && !light) add([{ level: 'warning', code: 'site-logo', message: 'The website logo is used for printing. Upload a logo at least 2,000 px wide for a sharp result.' }]);
    }
    const width = place.widthIn * UNIT;
    const x = (w - width) / 2 + place.offsetXIn * UNIT;
    const y = place.topIn * UNIT;
    let height: number;
    let body: string;
    if (custom) {
      height = (width * custom.height) / custom.width;
      body = picture(custom, x, y, width, height);
      add(imageIssues(custom, place.widthIn, 'front artwork', 'front-resolution'));
    } else if (spec.frontText) {
      const { font, onDark, onLight } = spec.frontText;
      const ink = tone === 'DARK' ? onDark : onLight;
      const lines = spec.frontText.text.toUpperCase().split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
      // A lockup: the first line sets the width, and longer lines below shrink to match it.
      const lead = Math.min(width * 0.45, width / measure(font, lines[0] ?? ''));
      const sizes = lines.map((l) => Math.min(lead, width / measure(font, l)));
      const cap = capHeight(font);
      body = '';
      let at = y;
      if (spec.frontText.logo && logo) {
        // A wide logo takes the full width; a symbol sits centred above the name.
        const shape = logo.width / logo.height;
        const logoW = shape > 2 ? width : Math.min(width * 0.46, width * 0.5 * shape);
        body += picture(logo, x + (width - logoW) / 2, at, logoW, logoW / shape);
        add(imageIssues(logo, logoW / UNIT, 'front logo', 'front-resolution'));
        at += logoW / shape + width * 0.07;
      } else if (spec.frontText.logo) add([{ level: 'warning', code: 'placeholder-logo', message: 'No company logo is uploaded yet, so only the name is printed.' }]);
      lines.forEach((l, i) => {
        at += sizes[i] * cap;
        body += `<path fill="${ink}" d="${linePath({ font, text: l, size: sizes[i], x: x + width / 2, y: at, align: 'middle' })}"/>`;
        if (i < lines.length - 1) at += Math.min(sizes[i], sizes[i + 1]) * 0.34;
      });
      height = at - y;
      if (Math.min(...sizes) < 14) add([{ level: 'error', code: 'front-small', message: 'Some of the front text is too small to print clearly. Make it wider, shorten it, or split it over more lines.' }]);
      for (const shirt of ctx.colours.filter((c) => c.tone === tone)) {
        if (contrast(ink, shirt.hex) < 1.8) add([{ level: 'warning', code: 'front-contrast', message: `The front text colour is hard to see on ${shirt.name}.` }]);
      }
    } else if (logo) {
      height = (width * logo.height) / logo.width;
      body = picture(logo, x, y, width, height);
      add(imageIssues(logo, place.widthIn, 'front logo', 'front-resolution'));
    } else {
      // Stand-in wordmark until the real print logo is uploaded.
      const size = width / measure('display', 'TECHSARA', 0.04);
      height = size * capHeight('display');
      const ink = spec.colours[tone === 'DARK' ? 'onDark' : 'onLight'].ink;
      body = `<path fill="${ink}" d="${linePath({ font: 'display', text: 'TECHSARA', size, x, y: y + height, tracking: 0.04 })}"/>`;
      add([{ level: 'warning', code: 'placeholder-logo', message: 'The front uses a placeholder wordmark. Upload the Techsara print logo in Branding & Music.' }]);
    }
    if (x < margin - 1 || x + width > w - margin + 1 || y + height > h - margin + 1) {
      add([{ level: 'error', code: 'front-bounds', message: 'The front design sits outside the print-safe area. Make it smaller or move it.' }]);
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
    } else if (spec.layout === 'poster') {
      // A picture with the words under it, both centred. Without words the picture may fill the whole area.
      const pair = spec.backArtwork;
      const img = await loadImage(pair && (tone === 'DARK' ? (pair.onDarkId ?? pair.onLightId) : (pair.onLightId ?? pair.onDarkId)));
      if (!img) {
        add([{ level: 'error', code: 'no-artwork', message: 'Add an image, or choose a design with text only.' }]);
        return sheet(print.backWidthIn, print.backHeightIn, '');
      }
      const colours = spec.colours[tone === 'DARK' ? 'onDark' : 'onLight'];
      const words = !!(spec.text.headline || spec.text.support);
      const k = Math.min(safe.w / img.width, (safe.h * (words ? 0.6 : 1)) / img.height);
      const [iw, ih] = [img.width * k, img.height * k];
      add(imageIssues(img, iw / UNIT, 'image'));
      body = picture(img, (safe.w - iw) / 2, 0, iw, ih);
      contentH = ih;
      if (words) {
        const text = caption(spec.text, { w: safe.w, h: safe.h - ih - 70 }, colours, spec.font);
        add(text.issues);
        body += `<g transform="translate(0 ${(ih + 70).toFixed(1)})">${text.body}</g>`;
        contentH = ih + 70 + text.height;
        for (const shirt of ctx.colours.filter((c) => c.tone === tone)) {
          if (contrast(colours.ink, shirt.hex) < 1.8) add([{ level: 'warning', code: 'contrast', message: `The main print colour is hard to see on ${shirt.name}.` }]);
        }
      }
    } else {
      if (!spec.text.headline) add([{ level: 'error', code: 'empty', message: 'Add a headline.' }]);
      const colours = spec.colours[tone === 'DARK' ? 'onDark' : 'onLight'];
      const draw = spec.layout === 'letter' ? letter(spec.text, safe, colours, spec.font) : { quote, stack, badge }[spec.layout](spec.text, safe, colours, spec.font, spec.symbol);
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

  const missing = missingCharacters(`${spec.layout === 'artwork' ? '' : `${spec.text.headline}${spec.text.support}${spec.text.footer}`}${spec.frontText?.text ?? ''}`);
  if (missing.length) {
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
/** A print sheet drawn at exact pixels, not yet encoded. */
export function raster(svg: Buffer | string, width: number, height?: number) {
  const source = Buffer.isBuffer(svg) ? svg : Buffer.from(svg);
  const sheet = sheetSize(source);
  const full = height ?? Math.round((width * sheet.height) / sheet.width);
  const scale = Math.min(width / sheet.width, full / sheet.height);
  // Ask for exact pixels up front. Density settings are applied twice to inch units and overshoot badly.
  const head = source.subarray(0, 300).toString().replace(/width="[\d.]+in" height="[\d.]+in"/, `width="${Math.round(sheet.width * scale)}" height="${Math.round(sheet.height * scale)}"`);
  return sharp(Buffer.concat([Buffer.from(head), source.subarray(300)]), { density: 72, unlimited: true })
    .resize({ width, height: full, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
}
export const rasterise = (svg: Buffer | string, width: number, height?: number) => raster(svg, width, height).png({ compressionLevel: 8 }).toBuffer();
