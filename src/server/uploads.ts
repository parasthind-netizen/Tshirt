import sharp from 'sharp';
import type { Settings } from '@/lib/settings-schema';
import { themeFromPixels, type Theme } from '@/lib/theme';
import { log, type Actor } from './activity';
import { db } from './db';
import { AppError } from './errors';
import { getSetting, updateSetting } from './settings';
import { readAsset, saveAsset } from './storage';

const MB = 1024 * 1024;
const cleanName = (name: string) => name.replace(/[^\w.\- ]+/g, '_').slice(-100);

/**
 * Decode the upload and write our own PNG. The file type comes from its bytes, not its name,
 * and any script or metadata inside the original is left behind.
 */
async function toPng(file: File) {
  if (file.size > 20 * MB) throw new AppError('Images can be at most 20 MB.');
  const body = Buffer.from(await file.arrayBuffer());
  try {
    const info = await sharp(body, { limitInputPixels: 120_000_000 }).metadata();
    if (!['png', 'jpeg', 'webp', 'svg'].includes(info.format ?? '')) throw new Error('format');
    const source = info.format === 'svg' ? sharp(body, { density: Math.min(2400, Math.max(72, Math.round((72 * 3600) / Math.max(1, info.width ?? 1)))), limitInputPixels: 120_000_000 }) : sharp(body, { limitInputPixels: 120_000_000 });
    const { data, info: out } = await source.rotate().trim({ threshold: 0 }).toColourspace('srgb').png().toBuffer({ resolveWithObject: true });
    return { data, width: out.width, height: out.height };
  } catch {
    throw new AppError('Upload a PNG, JPEG, WebP or SVG image.');
  }
}

export async function uploadImage(file: File, kind: 'LOGO' | 'ARTWORK') {
  const { data, width, height } = await toPng(file);
  return saveAsset({ kind, body: data, mime: 'image/png', ext: 'png', filename: cleanName(file.name), width, height });
}

const logoThemes = new Map<string, Theme | null>();
/** Site colours in the main colour of a logo, worked out once per logo file. */
export async function logoTheme(assetId: string | null) {
  if (!assetId) return null;
  if (!logoThemes.has(assetId)) {
    const theme = await readAsset(assetId)
      .then(({ body }) => sharp(body).resize({ width: 96, height: 96, fit: 'inside' }).ensureAlpha().raw().toBuffer())
      .then((pixels) => themeFromPixels(pixels, 4), () => null);
    logoThemes.set(assetId, theme);
  }
  return logoThemes.get(assetId) ?? null;
}

const LOGO_SLOTS = { portalLogoId: 'portal logo', printLogoOnDarkId: 'print logo for dark shirts', printLogoOnLightId: 'print logo for light shirts' } as const;
export type LogoSlot = keyof typeof LOGO_SLOTS;

export async function setLogo(actor: Actor, slot: LogoSlot, file: File | null) {
  if (!Object.hasOwn(LOGO_SLOTS, slot)) throw new AppError('Unknown logo type.');
  const asset = file ? await uploadImage(file, 'LOGO') : null;
  await updateSetting(actor, 'branding', { [slot]: asset?.id ?? null } as Partial<Settings['branding']>);
  await log(db, actor, { action: 'branding.logo', summary: `${asset ? 'Uploaded' : 'Removed'} the ${LOGO_SLOTS[slot]}`, after: asset ? { file: asset.filename, width: asset.width, height: asset.height } : null });
}

function audioType(b: Buffer): { mime: string; ext: string } | null {
  const tag = (from: number, to: number) => b.subarray(from, to).toString('latin1');
  if (tag(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return { mime: 'audio/mpeg', ext: 'mp3' };
  if (tag(0, 4) === 'OggS') return { mime: 'audio/ogg', ext: 'ogg' };
  if (tag(0, 4) === 'RIFF' && tag(8, 12) === 'WAVE') return { mime: 'audio/wav', ext: 'wav' };
  if (tag(4, 8) === 'ftyp') return { mime: 'audio/mp4', ext: 'm4a' };
  return null;
}

export async function setMusicTrack(actor: Actor, file: File | null) {
  if (!file) return void (await updateSetting(actor, 'music', { assetId: null, enabled: false }));
  if (file.size > 25 * MB) throw new AppError('Music can be at most 25 MB. Export a smaller MP3 and try again.');
  const body = Buffer.from(await file.arrayBuffer());
  const type = audioType(body);
  if (!type) throw new AppError('Upload an MP3, M4A, OGG or WAV file.');
  const asset = await saveAsset({ kind: 'MUSIC', body, ...type, filename: cleanName(file.name) });
  const { assetId } = await getSetting('music');
  await updateSetting(actor, 'music', { assetId: asset.id, ...(assetId ? {} : { enabled: true }) });
}
