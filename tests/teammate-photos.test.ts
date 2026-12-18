import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WORDS_SLOT, type DesignSpec } from '@/lib/design-spec';
import { photoOf } from '@/server/answers';
import * as chains from '@/server/chains';
import { db } from '@/server/db';
import * as designs from '@/server/designs';
import * as notes from '@/server/notes';
import * as orders from '@/server/orders';
import { sweepPhotos } from '@/server/photo-file';
import { chooseWords, removeExtra } from '@/server/photos';
import { portalState } from '@/server/portal';
import { getSetting, updateSetting } from '@/server/settings';
import { readAsset, store } from '@/server/storage';

/** A teammate can send a photo with their feedback, or instead of words. It becomes a choice for the other's T-shirt. */
const admin = { name: 'Test Admin', id: null as string | null };
const GOOD = 'Stays calm when the release breaks, finds the problem and explains the fix to all of us.';
const pick = { sizeId: 'size_m', colourId: 'colour_navy', typeId: 'type_round' };
type Person = { id: string; name: string; employeeId: string };
let teams = 0;

const photo = (r: number, g: number, b: number) => sharp({ create: { width: 2400, height: 1800, channels: 3, background: { r, g, b } } }).jpeg({ quality: 90 }).toBuffer();
async function pair(a: string, b: string) {
  const n = ++teams;
  const department = await db.department.upsert({ where: { nameKey: 'pairs' }, update: {}, create: { name: 'Pairs', nameKey: 'pairs' } });
  const team = await db.team.create({ data: { name: `Pair ${n}`, nameKey: `pair ${n}`, departmentId: department.id } });
  const people: Person[] = [];
  for (const name of [a, b]) {
    const e = await db.employee.create({ data: { fullName: `${name} Pair${n}`, email: `demo.${name.toLowerCase()}.p${n}@techsarasolutions.com`, teamId: team.id, departmentId: department.id, registeredAt: new Date(), enrolledAt: new Date(Date.now() - 120_000) } });
    const u = await db.user.create({ data: { email: e.email, name: e.fullName, role: 'EMPLOYEE', employeeId: e.id } });
    people.push({ id: u.id, name: e.fullName, employeeId: e.id });
  }
  return { teamId: team.id, people };
}
const setOf = (p: Person) => db.designSet.findUniqueOrThrow({ where: { employeeId: p.employeeId }, include: { designs: { orderBy: { slot: 'asc' }, include: { currentRevision: true } } } });
const specOf = (d: { currentRevision: { spec: unknown } | null }) => d.currentRevision!.spec as DesignSpec;
const noteFrom = (a: Person, b: Person) => db.feedback.findFirstOrThrow({ where: { authorId: a.employeeId, recipientId: b.employeeId, current: true } });
const fileExists = async (id: string) => {
  const asset = await db.asset.findUnique({ where: { id } });
  return !!asset && (await store().exists(asset.key));
};

beforeAll(async () => {
  await updateSetting(admin, 'ai', { enabled: false });
});
afterAll(() => db.$disconnect());

describe('a photo instead of words, choosing teammates', () => {
  let a: Person;
  let b: Person;
  beforeAll(async () => {
    await updateSetting(admin, 'method', { kind: 'open', minimum: 3 });
    ({ people: [a, b] } = await pair('Asha', 'Bilal'));
  });

  it('needs words or a photo, and a photo may come alone', async () => {
    await expect(notes.sendNote(a, { recipientId: b.employeeId, text: '' })).rejects.toThrow(/or add a photo/);
    await expect(notes.sendNote(a, { recipientId: b.employeeId, text: 'Too short' })).rejects.toThrow(/at least 20 characters, or add a photo/);
    await notes.sendNote(a, { recipientId: b.employeeId, text: '', photo: await photo(120, 60, 200) });
    await notes.sendNote(b, { recipientId: a.employeeId, text: GOOD });
    const note = await noteFrom(a, b);
    expect(photoOf(note.answers)).toBeTruthy();
    // In a team of two, one each way is enough.
    expect((await portalState(b.employeeId)).notes).toMatchObject({ need: 1, wrote: 1, heard: 1, readable: true, ready: true });
    expect((await portalState(b.employeeId)).notes!.about).toMatchObject([{ text: '', photo: true }]);
    expect((await portalState(a.employeeId)).notes!.sent).toMatchObject([{ text: '', photo: true, locked: null }]);
  });

  it('makes the photo a choice on their T-shirt, next to three designs with built-in words', async () => {
    while (await designs.makeNoteDesigns());
    await designs.releaseAutomatically();
    const set = await setOf(b);
    expect(set.status).toBe('RELEASED');
    expect(set.designs.map((d) => d.slot)).toEqual([1, 2, 3, 5]);
    const shot = set.designs[3];
    expect(specOf(shot)).toMatchObject({ layout: 'artwork', photoBy: a.employeeId });
    expect(shot.approvedRevisionId).toBe(shot.currentRevisionId);
    expect(shot.currentRevision!.note).toBe(`Photo from ${a.name}`);
    expect((set.words as { by: string }).by).toBe('rules');
    expect(JSON.stringify(set.designs.slice(0, 3).map(specOf))).not.toMatch(/photo:file/);
    const sheet = (await readAsset(shot.currentRevision!.backDarkId)).body.toString();
    expect(sheet).toContain('<image');
    expect((await portalState(b.employeeId)).designs!.map((d) => [d.slot, d.photoBy])).toEqual([[1, null], [2, null], [3, null], [5, a.employeeId]]);
    // The person who wrote words gets no photo design.
    expect((await setOf(a)).designs.map((d) => d.slot)).toEqual([1, 2, 3]);
  });

  it('follows a changed photo, then removed and added again, until the shirt is submitted', async () => {
    const before = (await setOf(b)).designs.find((d) => d.slot === 5)!;
    const first = specOf(before).backArtwork!.onDarkId!;
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: '', photo: await photo(30, 160, 90) });
    let shot = (await setOf(b)).designs.find((d) => d.slot === 5)!;
    expect(specOf(shot).backArtwork!.onDarkId).not.toBe(first);
    expect(shot.approvedRevisionId).toBe(shot.currentRevisionId);
    // The earlier photo stays only with the earlier version of the feedback.
    expect(await fileExists(first)).toBe(true);
    expect(await db.designRevision.count({ where: { designId: shot.id } })).toBe(1);

    // Words instead of the photo: the photo choice goes, and the words are written again.
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: 'Turns every messy week into a plan that everybody can follow.', photo: null });
    expect((await setOf(b)).designs.map((d) => d.slot)).toEqual([1, 2, 3]);
    expect((await setOf(b)).words).toBeNull();
    while (await designs.makeNoteDesigns());
    expect((await setOf(b)).words).not.toBeNull();

    // And a photo again, with the words.
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: 'Turns every messy week into a plan that everybody can follow.', photo: await photo(200, 40, 40) });
    shot = (await setOf(b)).designs.find((d) => d.slot === 5)!;
    expect(shot).toBeTruthy();
    expect((await setOf(b)).words).not.toBeNull(); // words unchanged, so not written again

    await orders.submitSelection(b, { ...pick, designRevisionId: shot.approvedRevisionId! });
    const order = await db.shirtOrder.findUniqueOrThrow({ where: { employeeId: b.employeeId }, include: { revisions: true } });
    expect(order.revisions[0].designSlot).toBe(5);
    await expect(notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: GOOD })).rejects.toThrow(/Bilal has submitted their T-shirt for printing/);
  });

  it('cannot be sent while photos are switched off', async () => {
    const { people: [c, d] } = await pair('Chitra', 'Dev');
    await updateSetting(admin, 'shirtChoice', { photo: false });
    await expect(notes.sendNote(c, { recipientId: d.employeeId, text: '', photo: await photo(10, 10, 10) })).rejects.toThrow(/switched photos off/);
    await notes.sendNote(c, { recipientId: d.employeeId, text: GOOD });
    await updateSetting(admin, 'shirtChoice', { photo: true });
  });
});

describe('a photo instead of words, in a chain', () => {
  let a: Person;
  let b: Person;
  let chainId = '';
  beforeAll(async () => {
    await updateSetting(admin, 'method', { kind: 'chain' });
    const t = await pair('Esha', 'Farhan');
    [a, b] = t.people;
    const { questions } = await getSetting('feedback');
    chainId = (await db.chain.create({ data: { teamId: t.teamId, status: 'ACTIVE', memberOrder: [a.employeeId, b.employeeId], questions, turnDurationMinutes: 60, publishedAt: new Date(Date.now() - 60_000) } })).id;
    await db.chainTurn.create({ data: { chainId, position: 0, authorId: a.employeeId, recipientId: b.employeeId, status: 'OPEN', openedAt: new Date(), deadlineAt: new Date(Date.now() + 3_600_000) } });
    await db.chainTurn.create({ data: { chainId, position: 1, authorId: b.employeeId, recipientId: a.employeeId } });
  });
  const turnOf = (x: Person) => db.chainTurn.findFirstOrThrow({ where: { chainId, authorId: x.employeeId } });

  it('takes a photo in place of the answers', async () => {
    const turn = await turnOf(a);
    await expect(chains.submitFeedback(a, { turnId: turn.id, recipientId: b.employeeId, answers: {} })).rejects.toThrow(/or add a photo/);
    await chains.submitFeedback(a, { turnId: turn.id, recipientId: b.employeeId, answers: {}, photo: await photo(250, 200, 40) });
    const other = await turnOf(b);
    await chains.submitFeedback(b, { turnId: other.id, recipientId: a.employeeId, answers: { strength: 'Calm problem solver', example: 'Stayed steady during the release and walked us through the fix.', line: 'The calm in every storm' } });
    await designs.generatePendingDesigns();
    await designs.releaseAutomatically();
    const set = await setOf(b);
    expect(set.status).toBe('RELEASED');
    expect(set.designs.map((d) => d.slot)).toEqual([1, 2, 3, 5]);
    expect(set.designs.slice(0, 3).every((d) => (d.currentRevision!.issues as { level: string }[]).every((i) => i.level !== 'error'))).toBe(true);
    expect(specOf(set.designs[3]).photoBy).toBe(a.employeeId);
    expect(JSON.stringify((await setOf(a)).designs.map(specOf))).toContain('The calm in every storm');
  });

  it('changes the photo on their T-shirt when it is changed', async () => {
    const before = specOf((await setOf(b)).designs[3]).backArtwork!.onDarkId;
    await chains.editFeedback(a, { turnId: (await turnOf(a)).id, answers: {}, photo: await photo(40, 40, 220) });
    const after = (await setOf(b)).designs[3];
    expect(specOf(after).backArtwork!.onDarkId).not.toBe(before);
    expect(after.approvedRevisionId).toBe(after.currentRevisionId);
    // Words alone take its place: the photo choice goes, and the designs use the words.
    await chains.editFeedback(a, { turnId: (await turnOf(a)).id, answers: { strength: 'Sharp eye', example: 'Spotted the rounding error that three reviews had missed.', line: 'Finds the bug first' }, photo: null });
    const set = await setOf(b);
    expect(set.designs.map((d) => d.slot)).toEqual([1, 2, 3]);
    expect(JSON.stringify(set.designs.map(specOf))).toContain('Finds the bug first');
  });
});

describe('a teammate’s words, as written', () => {
  let a: Person;
  let b: Person;
  const WORDS = 'Sabki madad karte ho, even when your own work is full.\n\nThe team is simply nicer with you in it.';
  beforeAll(async () => {
    await updateSetting(admin, 'method', { kind: 'open', minimum: 3 });
    ({ people: [a, b] } = await pair('Gauri', 'Hari'));
    await notes.sendNote(a, { recipientId: b.employeeId, text: WORDS });
    await notes.sendNote(b, { recipientId: a.employeeId, text: '', photo: await photo(90, 30, 160) });
    while (await designs.makeNoteDesigns());
    await designs.releaseAutomatically();
  });
  const wordsDesign = async (p: Person) => (await setOf(p)).designs.find((d) => d.slot === WORDS_SLOT);

  it('prints the words one teammate chose to write, signed with their first name', async () => {
    await chooseWords(b, a.employeeId);
    const d = (await wordsDesign(b))!;
    expect(specOf(d)).toMatchObject({ layout: 'letter', wordsBy: a.employeeId, text: { headline: WORDS, footer: 'Gauri' } });
    expect(d.approvedRevisionId).toBe(d.currentRevisionId);
    expect((d.currentRevision!.issues as { level: string }[]).filter((i) => i.level === 'error')).toEqual([]);
    expect(d.currentRevision!.note).toBe(`Words from ${a.name}`);
    // Someone who sent only a photo has no words to print.
    await expect(chooseWords(a, b.employeeId)).rejects.toThrow(/whose words you have received/);
    await expect(chooseWords(b, b.employeeId)).rejects.toThrow(/whose words you have received/);
  });

  it('follows the words when the teammate changes them, and goes when they are gone', async () => {
    const changed = 'You turn every messy week into a plan, and nobody ever feels left behind.';
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: changed });
    let d = (await wordsDesign(b))!;
    expect(specOf(d).text.headline).toBe(changed);
    expect(d.approvedRevisionId).toBe(d.currentRevisionId);
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: '', photo: await photo(70, 140, 70) });
    expect(await wordsDesign(b)).toBeUndefined();
    await expect(chooseWords(b, a.employeeId)).rejects.toThrow(/whose words you have received/);
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: WORDS });
    await chooseWords(b, a.employeeId);
    d = (await wordsDesign(b))!;
    expect(specOf(d).text.headline).toBe(WORDS);
  });

  it('can be ordered, and taken away while it is not', async () => {
    const d = (await wordsDesign(b))!;
    await orders.submitSelection(b, { ...pick, designRevisionId: d.approvedRevisionId! });
    const chose = await db.activity.findFirstOrThrow({ where: { employeeId: b.employeeId, action: 'order.submitted' } });
    expect(chose.summary).toMatch(/^Chose A teammate’s words, /);
    await expect(removeExtra(b, b.employeeId, 'employee', 'words')).rejects.toThrow(/Your order has this teammate’s words/);
    const one = (await setOf(b)).designs.find((x) => x.slot === 1)!;
    await orders.submitSelection(b, { ...pick, designRevisionId: one.approvedRevisionId! });
    expect(await removeExtra(b, b.employeeId, 'employee', 'words')).toBe(true);
    const kept = (await setOf(b)).designs.find((x) => x.slot === WORDS_SLOT)!;
    expect(kept.approvedRevisionId).toBeNull(); // kept only for the earlier order
    expect((await portalState(b.employeeId)).designs!.some((x) => x.slot === WORDS_SLOT)).toBe(false);
  });

  it('follows the switch, and stays out of chains', async () => {
    const { people: [c, d] } = await pair('Ira', 'Jai');
    await notes.sendNote(c, { recipientId: d.employeeId, text: WORDS });
    await notes.sendNote(d, { recipientId: c.employeeId, text: WORDS });
    while (await designs.makeNoteDesigns());
    await designs.releaseAutomatically();
    await updateSetting(admin, 'shirtChoice', { words: false });
    await expect(chooseWords(d, c.employeeId)).rejects.toThrow(/switched off printing a teammate’s words/);
    await updateSetting(admin, 'shirtChoice', { words: true });
    await chooseWords(d, c.employeeId);
    const chained = await db.designSet.findFirstOrThrow({ where: { chainId: { not: null }, status: 'RELEASED' }, include: { employee: { include: { user: true } } } });
    const person = { id: chained.employee.user!.id, name: chained.employee.fullName, employeeId: chained.employeeId };
    await expect(chooseWords(person, a.employeeId)).rejects.toThrow(/switched off printing a teammate’s words/);
  });
});

describe('photos nobody uses', () => {
  it('are cleared away after a day, and the ones in use stay', async () => {
    const used = await db.asset.findMany({ where: { kind: 'PHOTO' }, select: { id: true } });
    const { storePhoto } = await import('@/server/photo-file');
    const stray = await storePhoto(await photo(5, 120, 120));
    await db.asset.updateMany({ where: { kind: 'PHOTO' }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    expect(await sweepPhotos()).toBe(1);
    expect(await fileExists(stray.id)).toBe(false);
    for (const { id } of used) expect(await fileExists(id)).toBe(true);
  });
});
