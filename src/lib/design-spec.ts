import { z } from 'zod';
import { HEX } from './colour';
import { SYMBOL_NAMES } from './symbols';

const hex = z.string().regex(HEX, 'Use a 6-digit hex colour');
const pair = z.object({ ink: hex, accent: hex });
const assetPair = z.object({ onDarkId: z.string().nullable(), onLightId: z.string().nullable() });

export const LAYOUTS = { quote: 'Bold quote', stack: 'Typography stack', badge: 'Badge', artwork: 'Uploaded artwork', letter: 'A teammate’s words', poster: 'Image with text' } as const;
export type Layout = keyof typeof LAYOUTS;
export const FONTS = { display: 'Bold poster', label: 'Condensed', serif: 'Classic serif', serifItalic: 'Italic serif' } as const;

export const designSpecSchema = z.object({
  layout: z.enum(['quote', 'stack', 'badge', 'artwork', 'letter', 'poster']),
  font: z.enum(['display', 'label', 'serif', 'serifItalic']).default('display'),
  // Printed together with the words of the built-in layouts.
  symbol: z.enum(SYMBOL_NAMES).nullable().default(null),
  text: z.object({
    // Up to a whole note, for a teammate's words as they wrote them. The other layouts flag text that does not fit.
    headline: z.string().trim().max(600),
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
  // For a photo a teammate sent with their feedback: who sent it. Null for every other design.
  photoBy: z.string().nullable().default(null),
  // For a teammate's words as they wrote them: who wrote them.
  wordsBy: z.string().nullable().default(null),
});
export type DesignSpec = z.infer<typeof designSpecSchema>;

export type Issue = { level: 'error' | 'warning'; code: string; message: string };

/**
 * Designs 1 to 3 are made from feedback. Design 4 holds a photo the employee uploaded for the back, designs 5 to 97 each
 * hold a photo that a teammate sent with their feedback, design 98 one the employee made themselves with their own text
 * and image, and design 99 a teammate's words as they wrote them.
 */
export const PHOTO_SLOT = 4;
export const OWN_SLOT = 98;
export const WORDS_SLOT = 99;
/** Anything beyond the three designs made from feedback. */
export const isExtra = (slot: number) => slot > 3;
export const isPhoto = (slot: number) => slot >= PHOTO_SLOT && slot < OWN_SLOT;
export const isTeammatePhoto = (slot: number) => slot > PHOTO_SLOT && slot < OWN_SLOT;
/** What the employee added themselves: their own photo, their own design, or the teammate whose words they print. */
export const isChosen = (slot: number) => slot === PHOTO_SLOT || slot === OWN_SLOT || slot === WORDS_SLOT;
export const designName = (slot: number) => (slot === PHOTO_SLOT ? 'Own photo' : slot === OWN_SLOT ? 'Own design' : slot === WORDS_SLOT ? 'A teammate’s words' : slot > PHOTO_SLOT ? 'Photo from a teammate' : `Design ${slot}`);
/** The same, as the employee reads it about their own shirt. */
export const shirtName = (slot: number) => (slot === PHOTO_SLOT ? 'Your photo' : slot === OWN_SLOT ? 'Your design' : slot === WORDS_SLOT ? 'A teammate’s words' : slot > PHOTO_SLOT ? 'Photo from a teammate' : `Design ${slot}`);

export const DEFAULT_COLOURS: DesignSpec['colours'] = {
  onDark: { ink: '#f4f8ff', accent: '#a9dcff' },
  onLight: { ink: '#0b1d3a', accent: '#1f6fb5' },
};
