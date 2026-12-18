import { contrast, rgb } from './colour';

/**
 * Site colours. An admin picks a background and an accent, or one of these pairs. Text colours are tinted to match, so
 * a purple site has lavender text where a blue one has pale blue.
 */
export type Theme = { background: string; accent: string };
export const THEMES: (Theme & { id: string; name: string })[] = [
  { id: 'night', name: 'Night blue', background: '#071426', accent: '#a9dcff' },
  { id: 'purple', name: 'Royal purple', background: '#13082a', accent: '#c6a8ff' },
  { id: 'orchid', name: 'Orchid', background: '#1c0a2b', accent: '#efa8ff' },
  { id: 'gold', name: 'Purple and gold', background: '#1a0b2e', accent: '#ffcf6e' },
  { id: 'emerald', name: 'Emerald', background: '#04201b', accent: '#8ee6c4' },
  { id: 'rose', name: 'Berry', background: '#230a1a', accent: '#ffadd0' },
];

const hex = (c: number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
/** `amount` of `b` in `a`. */
export const mix = (a: string, b: string, amount: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return hex(x.map((v, i) => v + (y[i] - v) * amount));
};

export function toHsl(colour: string): [number, number, number] {
  const [r, g, b] = rgb(colour).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function fromHsl(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  return hex([0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
}

/** The text colours that go with a background and accent. Muted text is lightened until it reads easily. */
export function themeColours({ background, accent }: Theme) {
  const ink = mix('#ffffff', accent, 0.26);
  let muted = mix('#9aa0ad', accent, 0.4);
  for (let step = 0; contrast(muted, background) < 5.5 && step < 10; step++) muted = mix(muted, ink, 0.25);
  return { ink, muted };
}

/** CSS variables for the whole site. */
export function themeVars(theme: Theme) {
  const { ink, muted } = themeColours(theme);
  return { '--bg': theme.background, '--accent': theme.accent, '--ink': ink, '--muted': muted };
}

/** Buttons print the background colour on the accent, so the two must stand apart. */
export const accentReadable = ({ background, accent }: Theme) => contrast(accent, background) >= 4.5;

/** Light tints of the accent for emails, which are white rather than dark. */
export function emailColours({ accent }: Theme) {
  const [h, s] = toHsl(accent);
  let link = '';
  for (let l = 0.38; l > 0.1 && !(link && contrast(link, '#ffffff') >= 4.5); l -= 0.03) link = fromHsl(h, Math.max(0.55, Math.min(s, 0.75)), l);
  return { page: mix('#e4e8ed', accent, 0.3), panel: mix('#f4f6f8', accent, 0.15), link };
}

/**
 * A theme in the main colour of a logo: its strongest hue, light for the accent and nearly black for the background.
 * Null when the logo has no clear colour, such as a white or black one.
 */
export function themeFromPixels(pixels: Uint8Array | Buffer, channels: number): Theme | null {
  const bins = new Float64Array(36);
  const sums = Array.from({ length: 36 }, () => [0, 0]);
  for (let i = 0; i + channels - 1 < pixels.length; i += channels) {
    if (channels === 4 && pixels[i + 3] < 128) continue;
    const [h, s, l] = toHsl(hex([pixels[i], pixels[i + 1], pixels[i + 2]]));
    if (s < 0.25 || l < 0.12 || l > 0.92) continue;
    const bin = Math.floor(h / 10) % 36;
    const weight = s * (1 - Math.abs(l - 0.5));
    bins[bin] += weight;
    sums[bin][0] += Math.cos((h * Math.PI) / 180) * weight;
    sums[bin][1] += Math.sin((h * Math.PI) / 180) * weight;
  }
  let best = 0;
  for (let i = 1; i < 36; i++) if (bins[i] > bins[best]) best = i;
  // Too little colour to go on: a few anti-aliased edges in an otherwise grey logo.
  const total = bins.reduce((a, b) => a + b, 0);
  if (!bins[best] || bins[best] < total * 0.2 || bins[best] < 20) return null;
  const hue = ((Math.atan2(sums[best][1], sums[best][0]) * 180) / Math.PI + 360) % 360;
  let accent = fromHsl(hue, 0.9, 0.8);
  const background = fromHsl(hue, 0.62, 0.075);
  for (let l = 0.82; contrast(accent, background) < 8 && l < 0.95; l += 0.03) accent = fromHsl(hue, 0.9, l);
  return { background, accent };
}
