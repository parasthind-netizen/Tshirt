import { OWN_SLOT, PHOTO_SLOT, WORDS_SLOT, designSpecSchema, type Issue } from '@/lib/design-spec';
import { composeMockup } from './art/mockup';
import { renderDesign } from './art/render';
import { keyedHash, safeEqual } from './crypto';
import { log, type Actor } from './activity';
import { wordsOf } from './answers';
import { db, type Db } from './db';
import { addRevision, freeze, renderContext } from './designs';
import { firstName } from './email';
import { AppError } from './errors';
import { notesAbout } from './notes';
import { selectionWindow } from './orders';
import { filesOf, forget, OWN_STYLES, ownSpec, photoSpec, prune, storePhoto, wordsSpec, type OwnDesign } from './photo-file';
import { rateLimit } from './rate';
import { getSetting } from './settings';

export { filesOf, forget, readPhoto } from './photo-file';

/**
 * Choices an employee adds to their own three designs, where the event team allows them: a photo of their own (design 4),
 * and the words one teammate wrote them, as written (design 99). Only the employee and admins see them, and the printer
 * gets them in the print files like any other design.
 */
type Extra = 'photo' | 'words' | 'own';
const SLOT: Record<Extra, number> = { photo: PHOTO_SLOT, words: WORDS_SLOT, own: OWN_SLOT };

/** Their released designs, if they may add or take away this kind of choice right now. */
async function openSet(client: Db, employeeId: string, extra: Extra) {
  const set = await client.designSet.findUnique({ where: { employeeId }, include: { designs: true, employee: { include: { order: true } } } });
  if (set?.status !== 'RELEASED') throw new AppError(`Your designs are not ready yet. You can add ${extra === 'photo' ? 'a photo' : extra === 'own' ? 'a design of your own' : 'a teammate’s words'} once they are.`);
  const [choice, event] = [await getSetting('shirtChoice', client), await getSetting('event', client)];
  if (extra === 'photo' && (!choice.photo || !choice.ownPhoto || !choice.designOpen)) throw new AppError('The event team has switched off uploading your own photo.');
  // Only where people read what teammates wrote to them. In a chain, the words stay with their writer.
  if (extra === 'words' && (!choice.words || !choice.designOpen || set.chainId || set.feedbackId)) throw new AppError('The event team has switched off printing a teammate’s words.');
  if (extra === 'own' && (!choice.own || !choice.designOpen)) throw new AppError('The event team has switched off making your own design.');
  const window = selectionWindow({ deadline: event.selectionDeadline, reopened: set.selectionReopened, status: set.employee.order?.status });
  if (!window.open) throw new AppError(window.reason!);
  return set;
}

type Employee = { id: string; name: string; employeeId: string };

/** Records a new version of design 4 or 99, on offer at once. Files drawn for it go again if that fails. */
async function offer(user: Employee, extra: Extra, frozen: Awaited<ReturnType<typeof freeze>>, made: { photos: string[] }, note: string, summary: string, after?: object) {
  const actor: Actor = { id: user.id, name: user.name };
  const designId = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE "employeeId" = ${user.employeeId} FOR UPDATE`;
    const set = await openSet(tx, user.employeeId, extra);
    const design = set.designs.find((d) => d.slot === SLOT[extra]) ?? (await tx.design.create({ data: { setId: set.id, slot: SLOT[extra] } }));
    const revision = await addRevision(tx, design.id, frozen, actor, note);
    // Their own choice needs nobody's approval. Admins see it with their order, and can remove it.
    await tx.design.update({ where: { id: design.id }, data: { approvedRevisionId: revision.id } });
    await log(tx, actor, { action: `design.${extra}`, summary, employeeId: user.employeeId, entity: ['DesignRevision', revision.id], after });
    return design.id;
  }).catch(async (error) => {
    // Nothing points at the new files, so they go again.
    await forget({ ...made, sheets: [frozen.frontDarkId, frozen.frontLightId, frozen.backDarkId, frozen.backLightId] }).catch(() => {});
    throw error;
  });
  await prune(designId);
}

export async function uploadPhoto(user: Employee, body: Buffer) {
  await openSet(db, user.employeeId, 'photo');
  await rateLimit(`photo:${user.employeeId}`, 20, 60, 'You have uploaded a lot of photos in a short time. Wait a little and try again.');
  const asset = await storePhoto(body);
  const frozen = await freeze(await photoSpec(asset.id));
  const issues = frozen.issues as unknown as Issue[];
  const problem = issues.find((i) => i.level === 'error');
  if (problem) throw new AppError(`This photo cannot be printed: ${problem.message}`);
  await offer(user, 'photo', frozen, { photos: [asset.id] }, 'Photo uploaded by the employee', 'Uploaded a photo for the back of their T-shirt', { width: asset.width, height: asset.height });
  return { warnings: issues.filter((i) => i.level === 'warning' && i.code === 'low-resolution').map(() => 'Your photo is quite small, so it may print a little soft. A larger photo looks sharper.') };
}

/** What a teammate wrote to them that counts, as they wrote it. Empty when they sent only a photo. */
export async function wordsFrom(employeeId: string, authorId: string) {
  const { enrolledAt } = await db.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { enrolledAt: true } });
  const note = (await notesAbout(employeeId, enrolledAt)).find((n) => n.authorId === authorId);
  return note && { text: wordsOf(note.answers).map((a) => a.value).filter(Boolean).join('\n\n'), name: note.author.deletedAt ? null : note.author.fullName };
}

/** Puts the words one teammate wrote them on the back of a design, exactly as written and signed with the teammate's first name. */
export async function chooseWords(user: Employee, authorId: string) {
  await openSet(db, user.employeeId, 'words');
  await rateLimit(`words:${user.employeeId}`, 30, 60, 'You have changed this many times in a short while. Wait a little and try again.');
  const words = await wordsFrom(user.employeeId, authorId);
  if (!words?.text || !words.name) throw new AppError('Choose a teammate whose words you have received.');
  const frozen = await freeze(await wordsSpec(words.text, authorId, firstName(words.name)));
  const problem = (frozen.issues as unknown as Issue[]).find((i) => i.level === 'error');
  if (problem) throw new AppError(`These words cannot be printed as they are: ${problem.message}`);
  await offer(user, 'words', frozen, { photos: [] }, `Words from ${words.name}`, `Chose the words ${words.name} wrote them for their T-shirt`);
}

/**
 * Takes away their own photo (design 4) or a teammate's words (design 99), unless their current order has it. One that
 * an earlier version of their order had stays on record for that order, but is no longer on offer.
 */
export async function removeExtra(actor: Actor, employeeId: string, by: 'employee' | 'admin', extra: Extra = 'photo') {
  const what = extra === 'photo' ? 'photo' : extra === 'own' ? 'design of their own' : 'teammate’s words';
  const removed = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE "employeeId" = ${employeeId} FOR UPDATE`;
    const set = by === 'employee' ? await openSet(tx, employeeId, extra) : await tx.designSet.findUnique({ where: { employeeId }, include: { designs: true } });
    const design = set?.designs.find((d) => d.slot === SLOT[extra]);
    if (!design || (!design.approvedRevisionId && by === 'employee')) return null;
    const ordered = await tx.orderRevision.findMany({ where: { designRevision: { designId: design.id } }, select: { designRevisionId: true, number: true, order: { select: { reference: true, currentRevision: true } } }, orderBy: { submittedAt: 'desc' } });
    const now = ordered.find((r) => r.number === r.order.currentRevision);
    if (now) {
      throw new AppError(by === 'employee'
        ? `Your order has this ${extra === 'own' ? 'design' : what}. Choose one of your other designs and submit it first, then remove it.`
        : `Order ${now.order.reference} has this ${what}. Reopen their selection so they can choose another design, then remove it.`);
    }
    const unused = { designId: design.id, orderRevisions: { none: {} } };
    const files = await filesOf(tx, ordered.length ? unused : { designId: design.id });
    if (ordered.length) {
      // The earlier order keeps its artwork. It stays out of their choices, also when the set is approved again.
      await tx.design.update({ where: { id: design.id }, data: { currentRevisionId: ordered[0].designRevisionId, approvedRevisionId: null } });
      await tx.designRevision.deleteMany({ where: unused });
    } else await tx.design.delete({ where: { id: design.id } });
    await log(tx, actor, { action: `design.${extra}_removed`, summary: by === 'employee' ? `Removed the ${what} from their choices` : `Removed the ${what} they had chosen`, employeeId, entity: ['DesignSet', set!.id] });
    return files;
  });
  if (removed) await forget(removed);
  return !!removed;
}

export const removePhoto = (actor: Actor, employeeId: string, by: 'employee' | 'admin') => removeExtra(actor, employeeId, by, 'photo');

// ── A design of their own ──

/** Proof that an image was uploaded by this person, so that nobody can put another's picture on their shirt. */
const imageToken = (employeeId: string, imageId: string) => keyedHash('own-image', `${employeeId}:${imageId}`);

/** What came from the browser, checked. With an image the words are up to them; without one there must be a main line. */
export function readOwn(employeeId: string, raw: { style?: unknown; headline?: unknown; support?: unknown; imageId?: unknown; token?: unknown }): OwnDesign {
  const text = (v: unknown, max: number, what: string) => {
    const t = (typeof v === 'string' ? v : '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if ([...t].length > max) throw new AppError(`Keep the ${what} under ${max} characters.`);
    return t;
  };
  const style = typeof raw.style === 'string' && raw.style in OWN_STYLES ? (raw.style as OwnDesign['style']) : 'quote';
  const headline = text(raw.headline, 60, 'main line');
  const support = text(raw.support, 140, 'smaller line');
  let imageId: string | null = null;
  if (raw.imageId) {
    if (typeof raw.imageId !== 'string' || typeof raw.token !== 'string' || !safeEqual(raw.token, imageToken(employeeId, raw.imageId))) throw new AppError('Upload your image again.');
    imageId = raw.imageId;
  }
  if (!imageId && !headline) throw new AppError('Write a main line, or add an image.');
  return { style, headline, support, imageId };
}

/** Keeps an image for their own design, and gives back the proof that it is theirs. */
export async function uploadOwnImage(user: Employee, body: Buffer) {
  await openSet(db, user.employeeId, 'own');
  await rateLimit(`own-image:${user.employeeId}`, 20, 60, 'You have uploaded a lot of images in a short time. Wait a little and try again.');
  const asset = await storePhoto(body);
  const small = (asset.width ?? 0) / 11 < 150;
  return { imageId: asset.id, token: imageToken(user.employeeId, asset.id), warning: small ? 'This image is quite small, so it may print a little soft. A larger one looks sharper.' : null };
}

/** Their design as it would print, on a shirt of the colour they look at, front and back. Nothing is kept. */
export async function previewOwn(user: Employee, raw: Parameters<typeof readOwn>[1], colourId: string) {
  await openSet(db, user.employeeId, 'own');
  await rateLimit(`own-preview:${user.employeeId}`, 400, 10, 'Too many changes in a short time. Wait a moment and try again.');
  const own = readOwn(user.employeeId, raw);
  const art = await renderDesign(designSpecSchema.parse(await ownSpec(own)), await renderContext());
  const colour = (await db.shirtColour.findFirst({ where: { id: colourId, active: true } })) ?? (await db.shirtColour.findFirstOrThrow({ where: { active: true }, orderBy: { sort: 'asc' } }));
  const shot = async (side: 'front' | 'back') => {
    const svg = colour.tone === 'DARK' ? (side === 'front' ? art.frontDark : art.backDark) : side === 'front' ? art.frontLight : art.backLight;
    return `data:image/webp;base64,${(await (await composeMockup(Buffer.from(svg), side, colour.hex, 0.75)).webp({ quality: 80 }).toBuffer()).toString('base64')}`;
  };
  const [front, back] = await Promise.all([shot('front'), shot('back')]);
  return { front, back, problems: art.issues.filter((i) => i.level === 'error').map((i) => i.message), notes: art.issues.filter((i) => i.level === 'warning' && /resolution|contrast/.test(i.code)).map((i) => i.message) };
}

/** Puts their own design next to the others, on offer at once. */
export async function saveOwn(user: Employee, raw: Parameters<typeof readOwn>[1]) {
  await openSet(db, user.employeeId, 'own');
  const own = readOwn(user.employeeId, raw);
  const frozen = await freeze(await ownSpec(own));
  const problem = (frozen.issues as unknown as Issue[]).find((i) => i.level === 'error');
  if (problem) throw new AppError(`This design cannot be printed yet: ${problem.message}`);
  await offer(user, 'own', frozen, { photos: own.imageId ? [own.imageId] : [] }, 'Designed by the employee', 'Made a design of their own for their T-shirt');
}

/** Their own design as it is now, to change it. */
export async function ownDraft(employeeId: string) {
  const design = await db.design.findFirst({ where: { slot: OWN_SLOT, set: { employeeId }, approvedRevisionId: { not: null } }, include: { approvedRevision: true } });
  if (!design?.approvedRevision) return null;
  const spec = designSpecSchema.parse(design.approvedRevision.spec);
  const imageId = spec.backArtwork?.onDarkId ?? null;
  return {
    style: (spec.layout in OWN_STYLES ? spec.layout : 'quote') as OwnDesign['style'], headline: spec.text.headline, support: spec.text.support,
    imageId, token: imageId ? imageToken(employeeId, imageId) : null,
  };
}
