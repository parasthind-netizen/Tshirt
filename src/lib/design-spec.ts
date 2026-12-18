import { z } from 'zod';
import { HEX } from './colour';
import { SYMBOL_NAMES } from './symbols';

const hex = z.string().regex(HEX, 'Use a 6-digit hex colour');
const pair = z.object({ ink: hex, accent: hex });
const assetPair = z.object({ onDarkId: z.string().nullable(), onLightId: z.string().nullable() });

export const LAYOUTS = { quote: 'Bold quote', stack: 'Typography stack', badge: 'Badge', artwork: 'Uploaded artwork' } as const;
export type Layout = keyof typeof LAYOUTS;
export const FONTS = { display: 'Bold poster', label: 'Condensed', serif: 'Classic serif', serifItalic: 'Italic serif' } as const;

export const designSpecSchema = z.object({
  layout: z.enum(['quote', 'stack', 'badge', 'artwork']),
  font: z.enum(['display', 'label', 'serif', 'serifItalic']).default('display'),
  // Printed together with the words of the built-in layouts.
  symbol: z.enum(SYMBOL_NAMES).nullable().default(null),
  text: z.object({
    headline: z.string().trim().max(160),
    support: z.string().trim().max(160),
    footer: z.string().trim().max(60),
  }),
  colours: z.object({ onDark: pair, onLight: pair }),
  placement: z.object({
    xIn: z.number().min(-6).max(6),
    yIn: z.number().min(-8).max(8),
    scale: z.number().min(0.3).max(1.3),
  }),
  // Front logo position for this design only; null follows Branding & Music.
  logo: z.object({ widthIn: z.number().min(1).max(14), offsetXIn: z.number().min(-7).max(7), topIn: z.number().min(0).max(18) }).nullable(),
  // Words printed on the front, under the logo or instead of it. Up to three lines.
  frontText: z.object({ text: z.string().trim().min(1, 'Type the front text').max(80), font: z.enum(['display', 'label', 'serif', 'serifItalic']), onDark: hex, onLight: hex, logo: z.boolean().default(false) }).nullable().default(null),
  backArtwork: assetPair.nullable(),
  frontArtwork: assetPair.nullable(),
});
export type DesignSpec = z.infer<typeof designSpecSchema>;

export type Issue = { level: 'error' | 'warning'; code: string; message: string };

/** Designs 1 to 3 are made from feedback. This one holds a photo the employee uploaded for the back. */
export const PHOTO_SLOT = 4;
export const designName = (slot: number) => (slot === PHOTO_SLOT ? 'Own photo' : `Design ${slot}`);

export const DEFAULT_COLOURS: DesignSpec['colours'] = {
  onDark: { ink: '#f4f8ff', accent: '#a9dcff' },
  onLight: { ink: '#0b1d3a', accent: '#1f6fb5' },
};
