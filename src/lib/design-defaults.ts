import { z } from 'zod';
import { DEFAULT_COLOURS, designSpecSchema, type DesignSpec } from './design-spec';
import type { SymbolName } from './symbols';

/** Where a line of shirt text comes from: an answer from the feedback form, or wording set by an admin. */
export const TEXT_SOURCES = { headline: 'Main line from feedback', strength: 'Strength from feedback', example: 'Example from feedback', fixed: 'Same text for everyone', none: 'Leave empty' } as const;
const DEFAULT_PAIR = designSpecSchema.shape.colours.shape.onDark.shape.ink;
const source = z.enum(['headline', 'strength', 'example', 'fixed', 'none']);

export const designTemplateSchema = z
  .object({
    layout: designSpecSchema.shape.layout,
    font: designSpecSchema.shape.font,
    // Whether the symbol that goes with someone's words is printed. Words from a feedback chain have none.
    symbol: z.boolean().default(true),
    headlineFrom: source.exclude(['none']),
    headlineText: z.string().trim().max(160),
    supportFrom: source,
    supportText: z.string().trim().max(160),
    footer: z.string().trim().max(60),
    colours: designSpecSchema.shape.colours,
    placement: designSpecSchema.shape.placement,
    backArtwork: designSpecSchema.shape.backArtwork,
  })
  .refine((t) => t.layout === 'artwork' || t.headlineFrom !== 'fixed' || t.headlineText, 'Type the headline that everyone gets, or take it from feedback.')
  .refine((t) => t.layout !== 'artwork' || t.backArtwork?.onDarkId || t.backArtwork?.onLightId, 'Upload the back artwork first, or choose a built-in layout.');
export type DesignTemplate = z.infer<typeof designTemplateSchema>;

/** The one front design everybody's shirt starts with. */
export const frontTemplateSchema = z
  .object({
    kind: z.enum(['logoText', 'logo', 'text', 'artwork']),
    text: z.string().max(80),
    font: designSpecSchema.shape.font,
    onDark: DEFAULT_PAIR,
    onLight: DEFAULT_PAIR,
    // Null follows the logo placement under Branding & Music. Uploaded artwork without a placement fills the print area.
    placement: designSpecSchema.shape.logo,
    artwork: designSpecSchema.shape.frontArtwork,
  })
  .refine((f) => (f.kind !== 'text' && f.kind !== 'logoText') || f.text.trim(), 'Type the text for the front.')
  .refine((f) => f.kind !== 'artwork' || f.artwork?.onDarkId || f.artwork?.onLightId, 'Upload the front artwork first, or choose another front design.');
export type FrontTemplate = z.infer<typeof frontTemplateSchema>;
export const FRONT_KINDS = { logoText: 'Logo and company name', logo: 'Company logo', text: 'Text', artwork: 'Uploaded artwork' } as const;
export const ORIGINAL_FRONT: FrontTemplate = { kind: 'logoText', text: 'Techsara\nConsulting Pvt Ltd', font: 'display', onDark: DEFAULT_COLOURS.onDark.ink, onLight: DEFAULT_COLOURS.onLight.ink, placement: null, artwork: null };

/** The front part of a design. The back is left to the caller. */
export const frontSpec = (f: FrontTemplate): Pick<DesignSpec, 'logo' | 'frontText' | 'frontArtwork'> => ({
  logo: f.placement,
  frontText: f.kind === 'text' || f.kind === 'logoText' ? { logo: f.kind === 'logoText', text: f.text.trim(), font: f.font, onDark: f.onDark, onLight: f.onLight } : null,
  frontArtwork: f.kind === 'artwork' ? f.artwork : null,
});

const base = {
  font: 'display', symbol: true, headlineText: '', supportText: '', footer: '{{first_name}} · {{team_name}}', colours: DEFAULT_COLOURS, placement: { xIn: 0, yIn: 0, scale: 1 }, backArtwork: null,
} as const;
export const ORIGINAL_TEMPLATES: Record<'design1' | 'design2' | 'design3', DesignTemplate> = {
  design1: { ...base, layout: 'quote', headlineFrom: 'headline', supportFrom: 'example' },
  design2: { ...base, layout: 'stack', headlineFrom: 'strength', supportFrom: 'headline' },
  design3: { ...base, layout: 'badge', headlineFrom: 'headline', supportFrom: 'strength' },
};

/** Trim feedback to a printable length at a sentence or word boundary. */
export function excerpt(text: string, max: number) {
  const flat = text.replace(/\s+/g, ' ').trim();
  if ([...flat].length <= max) return flat;
  const sentence = /^.+?[.!?](?=\s)/.exec(flat)?.[0];
  if (sentence && [...sentence].length <= max) return sentence;
  const cut = [...flat].slice(0, max - 1).join('');
  return `${(cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/[\s,;:–-]+$/, '')}…`;
}

const ROOM = { quote: [90, 110], stack: [60, 70], badge: [80, 40], artwork: [90, 110], letter: [600, 0], poster: [60, 140] } as const;

/** Turn an admin's default design into one person's design, using only the feedback that person received. */
export function specFromTemplate(t: DesignTemplate, answers: { role: string; value: string }[], person: { firstName: string; team: string }, front: FrontTemplate, symbol: SymbolName | null = null): DesignSpec {
  const usable = answers.filter((a) => a.role !== 'none' && a.value);
  const by = (role: string) => usable.find((a) => a.role === role)?.value;
  const headline = by('headline') ?? by('strength') ?? usable[0]?.value ?? '';
  const strength = by('strength') ?? headline;
  const words = { headline, strength, example: by('example') ?? strength, none: '' };
  const [headRoom, supportRoom] = ROOM[t.layout];
  const pick = (from: DesignTemplate['supportFrom'], fixed: string, room: number) => (from === 'fixed' ? fixed : excerpt(words[from], room));
  const main = pick(t.headlineFrom, t.headlineText, headRoom);
  const support = pick(t.supportFrom, t.supportText, supportRoom);
  const footer = t.footer.replace(/\{\{\s*first_name\s*\}\}/g, person.firstName).replace(/\{\{\s*team_name\s*\}\}/g, person.team);
  return {
    layout: t.layout, font: t.font, symbol: t.symbol ? symbol : null, colours: t.colours, placement: t.placement, backArtwork: t.backArtwork, photoBy: null, wordsBy: null, ...frontSpec(front),
    // A question set without every role can yield the same words twice; print them once.
    text: { headline: main, support: support === main ? '' : support, footer: [...footer].slice(0, 60).join('') },
  };
}
