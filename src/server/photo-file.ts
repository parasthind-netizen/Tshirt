import sharp from 'sharp';
import { frontSpec } from '@/lib/design-defaults';
import type { DesignSpec } from '@/lib/design-spec';
import { db, type Db, type Prisma } from './db';
import { PHOTO_ANSWER } from './answers';
import { AppError } from './errors';
import { getSetting } from './settings';
import { saveAsset, store } from './storage';

/** Photos for the back of a T-shirt: an employee's own, or one a teammate sent with feedback. Their files, and their clean-up. */
const MB = 1024 * 1024;
/** The long side of a stored photo. The back's print-safe area is about 11 by 15 inches, so this prints at 240 DPI or more. */
const LONGEST = 3600;
/** Below this the photo would print as a blur. */
const SHORTEST_LONG_SIDE = 640;

/** Decodes the upload and writes a fresh file. Location and camera details in the original are left behind. */
export async function readPhoto(body: Buffer) {
  if (!body.length) throw new AppError('Choose a photo to upload.');
  if (body.length > 20 * MB) throw new AppError('Photos can be at most 20 MB. Choose a smaller one.');
  // Enough for a 50-megapixel phone camera, and no more: an image is decoded in full before it is made smaller.
  const source = () => sharp(body, { limitInputPixels: 64_000_000 });
  const meta = await source().metadata().catch(() => null);
  if (!meta || !['jpeg', 'png', 'webp'].includes(meta.format ?? '')) throw new AppError('Upload a JPEG, PNG or WebP photo.');
  try {
    const image = source().rotate().resize({ width: LONGEST, height: LONGEST, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb');
    // A cut-out keeps its clear background. Everything else becomes a JPEG, which is far smaller for a photo.
    const clear = !!meta.hasAlpha && !(await image.clone().stats()).isOpaque;
    const { data, info } = await (clear ? image.png({ compressionLevel: 8 }) : image.flatten({ background: '#ffffff' }).jpeg({ quality: 90, mozjpeg: true })).toBuffer({ resolveWithObject: true });
    if (Math.max(info.width, info.height) < SHORTEST_LONG_SIDE) throw new AppError(`This photo is too small to print well. Choose one at least ${SHORTEST_LONG_SIDE} pixels wide.`);
    return { data, width: info.width, height: info.height, mime: clear ? 'image/png' : 'image/jpeg', ext: clear ? 'png' : 'jpg' };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('This photo could not be read. Try another one.');
  }
}

/** The photo fitted inside the back's print-safe area, with the same front as the other designs. */
export async function photoSpec(photoId: string, by: string | null = null): Promise<DesignSpec> {
  const { front, design1 } = await getSetting('designDefaults');
  return {
    layout: 'artwork', font: 'display', symbol: null, text: { headline: '', support: '', footer: '' }, colours: design1.colours,
    placement: { xIn: 0, yIn: 0, scale: 1 }, backArtwork: { onDarkId: photoId, onLightId: photoId }, photoBy: by, wordsBy: null, ...frontSpec(front),
  };
}

/** A teammate's words as they wrote them, signed with their first name, and the same front as the other designs. */
export async function wordsSpec(text: string, by: string, name: string): Promise<DesignSpec> {
  const { front, design1 } = await getSetting('designDefaults');
  return {
    layout: 'letter', font: 'serifItalic', symbol: null, text: { headline: text, support: '', footer: name }, colours: design1.colours,
    placement: { xIn: 0, yIn: 0, scale: 1 }, backArtwork: null, photoBy: null, wordsBy: by, ...frontSpec(front),
  };
}

/** What someone puts on a design of their own. Only these can change: the logo, colours and lettering stay as set. */
export type OwnDesign = { style: 'quote' | 'stack' | 'badge'; headline: string; support: string; imageId: string | null };
export const OWN_STYLES = { quote: 'Bold quote', stack: 'Stacked', badge: 'Badge' } as const;

/** A design of their own: their words in the chosen style, or their image with the words under it. */
export async function ownSpec(own: OwnDesign): Promise<DesignSpec> {
  const { front, design1 } = await getSetting('designDefaults');
  return {
    layout: own.imageId ? 'poster' : own.style, font: 'display', symbol: null, text: { headline: own.headline, support: own.support, footer: '' }, colours: design1.colours,
    placement: { xIn: 0, yIn: 0, scale: 1 }, backArtwork: own.imageId ? { onDarkId: own.imageId, onLightId: own.imageId } : null, photoBy: null, wordsBy: null, ...frontSpec(front),
  };
}

/** Reads, cleans and keeps a photo. The same picture uploaded twice is kept once. */
export async function storePhoto(body: Buffer) {
  const photo = await readPhoto(body);
  return saveAsset({ kind: 'PHOTO', body: photo.data, mime: photo.mime, ext: photo.ext, width: photo.width, height: photo.height });
}

type Files = { photos: string[]; sheets: string[] };

/** The photo files and the print sheets drawn from them, for the revisions that match. */
export async function filesOf(client: Db, where: Prisma.DesignRevisionWhereInput): Promise<Files> {
  const revisions = await client.designRevision.findMany({ where, select: { spec: true, frontDarkId: true, frontLightId: true, backDarkId: true, backLightId: true } });
  const photos = revisions.flatMap((r) => {
    const art = (r.spec as DesignSpec | null)?.backArtwork;
    return [art?.onDarkId, art?.onLightId].filter((id): id is string => !!id);
  });
  return { photos: [...new Set(photos)], sheets: [...new Set(revisions.flatMap((r) => [r.frontDarkId, r.frontLightId, r.backDarkId, r.backLightId]))] };
}

/** Earlier photos that nothing points to any more. Someone who changes their mind leaves no copies behind. */
export async function prune(designId: string) {
  const where = { designId, currentFor: { is: null }, approvedFor: { is: null }, orderRevisions: { none: {} } };
  const files = await filesOf(db, where);
  const { count } = await db.designRevision.deleteMany({ where });
  if (count) await forget(files);
}

/**
 * Deletes photos and print sheets that no design uses any more, with the pictures drawn from them. Sheets are shared by
 * identical artwork, so the front that a photo design has in common with the other designs is kept.
 */
export async function forget({ photos, sheets }: Files) {
  for (const id of sheets) {
    const used = await db.designRevision.count({ where: { OR: [{ frontDarkId: id }, { frontLightId: id }, { backDarkId: id }, { backLightId: id }] } });
    if (used) continue;
    const asset = await db.asset.findUnique({ where: { id } });
    if (!asset) continue;
    const colours = await db.shirtColour.findMany({ select: { hex: true } });
    const pictures = [`cache/v3/art/${asset.sha256}-1536.png`, ...colours.flatMap(({ hex }) => (['front', 'back'] as const).map((side) => `cache/v3/mockup/${asset.sha256}-${side}-${hex.toLowerCase().slice(1)}.webp`))];
    await drop(asset, pictures);
  }
  for (const id of photos) {
    const asset = await db.asset.findUnique({ where: { id } });
    if (asset?.kind === 'PHOTO' && !(await photoUsed(id))) await drop(asset, photoPictures(asset));
  }
}

/** Whether a design, or feedback that was given, still has this photo. */
async function photoUsed(id: string) {
  const designs = await db.designRevision.count({ where: { OR: [{ spec: { path: ['backArtwork', 'onDarkId'], equals: id } }, { spec: { path: ['backArtwork', 'onLightId'], equals: id } }] } });
  if (designs) return true;
  const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Feedback" WHERE answers @> ${JSON.stringify([{ id: PHOTO_ANSWER, value: id }])}::jsonb`;
  return n > 0;
}
const photoPictures = (asset: { sha256: string }) => [`cache/v3/feedback-photo/${asset.sha256}-720.webp`];

/**
 * Worker duty: photos that nothing uses any more, such as one chosen and then not sent, or one of somebody who was
 * deleted. Those uploaded in the last day are left alone, as they may be on their way into feedback or a design.
 */
export async function sweepPhotos() {
  const old = await db.asset.findMany({ where: { kind: 'PHOTO', createdAt: { lt: new Date(Date.now() - 86_400_000) } }, select: { id: true } });
  let swept = 0;
  for (const { id } of old) {
    const asset = await db.asset.findUnique({ where: { id } });
    if (asset && !(await photoUsed(id))) {
      await drop(asset, photoPictures(asset));
      swept++;
    }
  }
  return swept;
}

async function drop(asset: { id: string; key: string }, pictures: string[]) {
  // The row goes first: a file without a row is harmless, a row without its file is not.
  const { count } = await db.asset.deleteMany({ where: { id: asset.id, frontDark: { none: {} }, frontLight: { none: {} }, backDark: { none: {} }, backLight: { none: {} } } });
  if (!count) return;
  await Promise.all([asset.key, ...pictures].map((key) => store().remove(key).catch(() => {})));
}
