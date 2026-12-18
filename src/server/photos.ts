import sharp from 'sharp';
import { frontSpec } from '@/lib/design-defaults';
import { PHOTO_SLOT, type DesignSpec, type Issue } from '@/lib/design-spec';
import { log, type Actor } from './activity';
import { rateLimit } from './auth';
import { db, type Db, type Prisma } from './db';
import { addRevision, freeze } from './designs';
import { AppError } from './errors';
import { selectionWindow } from './orders';
import { getSetting } from './settings';
import { saveAsset, store } from './storage';

/**
 * A photo of their own on the back of the T-shirt, as a fourth design next to the three made from feedback. Only the
 * employee and admins can see it, and the printer gets it in the print files like any other design.
 */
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
export async function photoSpec(photoId: string): Promise<DesignSpec> {
  const { front, design1 } = await getSetting('designDefaults');
  return {
    layout: 'artwork', font: 'display', symbol: null, text: { headline: '', support: '', footer: '' }, colours: design1.colours,
    placement: { xIn: 0, yIn: 0, scale: 1 }, backArtwork: { onDarkId: photoId, onLightId: photoId }, ...frontSpec(front),
  };
}

/** Their released designs, if they may add or remove a photo right now. */
async function openSet(client: Db, employeeId: string) {
  const set = await client.designSet.findUnique({ where: { employeeId }, include: { designs: true, employee: { include: { order: true } } } });
  if (set?.status !== 'RELEASED') throw new AppError('Your designs are not ready yet. You can add a photo once they are.');
  const [choice, event] = [await getSetting('shirtChoice', client), await getSetting('event', client)];
  if (!choice.photo || !choice.designOpen) throw new AppError('The event team has switched off photo T-shirts.');
  const window = selectionWindow({ deadline: event.selectionDeadline, reopened: set.selectionReopened, status: set.employee.order?.status });
  if (!window.open) throw new AppError(window.reason!);
  return set;
}

type Employee = { id: string; name: string; employeeId: string };

export async function uploadPhoto(user: Employee, body: Buffer) {
  const actor: Actor = { id: user.id, name: user.name };
  await openSet(db, user.employeeId);
  await rateLimit(`photo:${user.employeeId}`, 20, 60, 'You have uploaded a lot of photos in a short time. Wait a little and try again.');
  const photo = await readPhoto(body);
  const asset = await saveAsset({ kind: 'PHOTO', body: photo.data, mime: photo.mime, ext: photo.ext, width: photo.width, height: photo.height });
  const frozen = await freeze(await photoSpec(asset.id));
  const issues = frozen.issues as unknown as Issue[];
  const problem = issues.find((i) => i.level === 'error');
  if (problem) throw new AppError(`This photo cannot be printed: ${problem.message}`);
  const made = { photos: [asset.id], sheets: [frozen.frontDarkId, frozen.frontLightId, frozen.backDarkId, frozen.backLightId] };
  const designId = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE "employeeId" = ${user.employeeId} FOR UPDATE`;
    const set = await openSet(tx, user.employeeId);
    const design = set.designs.find((d) => d.slot === PHOTO_SLOT) ?? (await tx.design.create({ data: { setId: set.id, slot: PHOTO_SLOT } }));
    const revision = await addRevision(tx, design.id, frozen, actor, 'Photo uploaded by the employee');
    // Their own picture needs nobody's approval. Admins see it with their order, and can remove it.
    await tx.design.update({ where: { id: design.id }, data: { approvedRevisionId: revision.id } });
    await log(tx, actor, { action: 'design.photo', summary: 'Uploaded a photo for the back of their T-shirt', employeeId: user.employeeId, entity: ['DesignRevision', revision.id], after: { width: photo.width, height: photo.height } });
    return design.id;
  }).catch(async (error) => {
    // Nothing points at the new files, so they go again.
    await forget(made).catch(() => {});
    throw error;
  });
  await prune(designId);
  return { warnings: issues.filter((i) => i.level === 'warning' && i.code === 'low-resolution').map(() => 'Your photo is quite small, so it may print a little soft. A larger photo looks sharper.') };
}

/**
 * Takes the photo away, unless their current order has it. A photo that an earlier version of their order had stays on
 * record for that order, but is no longer on offer.
 */
export async function removePhoto(actor: Actor, employeeId: string, by: 'employee' | 'admin') {
  const removed = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE "employeeId" = ${employeeId} FOR UPDATE`;
    const set = by === 'employee' ? await openSet(tx, employeeId) : await tx.designSet.findUnique({ where: { employeeId }, include: { designs: true } });
    const design = set?.designs.find((d) => d.slot === PHOTO_SLOT);
    if (!design || (!design.approvedRevisionId && by === 'employee')) return null;
    const ordered = await tx.orderRevision.findMany({ where: { designRevision: { designId: design.id } }, select: { designRevisionId: true, number: true, order: { select: { reference: true, currentRevision: true } } }, orderBy: { submittedAt: 'desc' } });
    const now = ordered.find((r) => r.number === r.order.currentRevision);
    if (now) {
      throw new AppError(by === 'employee'
        ? 'Your order has this photo. Choose one of your designs and submit it first, then remove the photo.'
        : `Order ${now.order.reference} has this photo. Reopen their selection so they can choose another design, then remove it.`);
    }
    const unused = { designId: design.id, orderRevisions: { none: {} } };
    const files = await filesOf(tx, ordered.length ? unused : { designId: design.id });
    if (ordered.length) {
      // The earlier order keeps its picture. It stays out of their choices, also when the set is approved again.
      await tx.design.update({ where: { id: design.id }, data: { currentRevisionId: ordered[0].designRevisionId, approvedRevisionId: null } });
      await tx.designRevision.deleteMany({ where: unused });
    } else await tx.design.delete({ where: { id: design.id } });
    await log(tx, actor, { action: 'design.photo_removed', summary: by === 'employee' ? 'Removed their own photo' : 'Removed the photo they uploaded', employeeId, entity: ['DesignSet', set!.id] });
    return files;
  });
  if (removed) await forget(removed);
  return !!removed;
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
async function prune(designId: string) {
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
    if (!asset || asset.kind !== 'PHOTO') continue;
    const used = await db.designRevision.count({ where: { OR: [{ spec: { path: ['backArtwork', 'onDarkId'], equals: id } }, { spec: { path: ['backArtwork', 'onLightId'], equals: id } }] } });
    if (!used) await drop(asset, []);
  }
}

async function drop(asset: { id: string; key: string }, pictures: string[]) {
  // The row goes first: a file without a row is harmless, a row without its file is not.
  const { count } = await db.asset.deleteMany({ where: { id: asset.id, frontDark: { none: {} }, frontLight: { none: {} }, backDark: { none: {} }, backLight: { none: {} } } });
  if (!count) return;
  await Promise.all([asset.key, ...pictures].map((key) => store().remove(key).catch(() => {})));
}
