import { strFromU8, unzipSync } from 'fflate';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OWN_SLOT, PHOTO_SLOT, type DesignSpec } from '@/lib/design-spec';
import { contrast } from '@/lib/colour';
import { accentReadable, emailColours, THEMES, themeColours, themeFromPixels } from '@/lib/theme';
import { db } from '@/server/db';
import * as designs from '@/server/designs';
import * as exportsService from '@/server/exports';
import * as notes from '@/server/notes';
import * as orders from '@/server/orders';
import { resetPeople } from '@/server/people';
import { filesOf, ownDraft, previewOwn, readOwn, readPhoto, removeExtra, removePhoto, saveOwn, uploadOwnImage, uploadPhoto } from '@/server/photos';
import { portalState } from '@/server/portal';
import { getSetting, updateSetting } from '@/server/settings';
import { readAsset, store } from '@/server/storage';

const admin = { name: 'Test Admin', id: null as string | null };
const GOOD = 'Stays calm when the release breaks, finds the problem and explains the fix to all of us.';
const pick = { sizeId: 'size_m', colourId: 'colour_navy', typeId: 'type_round' };
let people: { id: string; name: string; employeeId: string }[] = [];

/** A photo straight from a phone: held sideways, with the orientation and camera details in its metadata. */
const phonePhoto = (width: number, height: number, colour = { r: 120, g: 60, b: 200 }) =>
  sharp({ create: { width, height, channels: 3, background: colour } })
    .composite([{ input: { create: { width: Math.round(width / 3), height: Math.round(height / 3), channels: 3, background: { r: 250, g: 210, b: 60 } } }, top: 10, left: 10 }])
    .withMetadata({ orientation: 6, exif: { IFD0: { Make: 'PhoneMaker', Model: 'Secret Phone' } } })
    .jpeg({ quality: 90 }).toBuffer();
const photoDesign = (employeeId: string) => db.design.findFirst({ where: { slot: PHOTO_SLOT, set: { employeeId } }, include: { currentRevision: true, approvedRevision: true, revisions: true } });
const exists = (id: string) => db.asset.findUnique({ where: { id } }).then(async (a) => !!a && (await store().exists(a.key)));

beforeAll(async () => {
  await updateSetting(admin, 'ai', { enabled: false });
  await updateSetting(admin, 'method', { kind: 'open', minimum: 2 });
  await updateSetting(admin, 'shirtChoice', { ownPhoto: true });
  const department = await db.department.create({ data: { name: 'Photos', nameKey: 'photos' } });
  const team = await db.team.create({ data: { name: 'Photo Team', nameKey: 'photo team', departmentId: department.id } });
  for (const name of ['Priya Shah', 'Meera Joshi', 'Kabir Rao', 'Isha Nair']) {
    const e = await db.employee.create({ data: { fullName: name, email: `demo.${name.split(' ')[0].toLowerCase()}@techsarasolutions.com`, teamId: team.id, departmentId: department.id, registeredAt: new Date(), enrolledAt: new Date(Date.now() - 60_000) } });
    const u = await db.user.create({ data: { email: e.email, name, role: 'EMPLOYEE', employeeId: e.id } });
    people.push({ id: u.id, name, employeeId: e.id });
  }
  for (const a of people) for (const b of people) if (a !== b) await notes.sendNote(a, { recipientId: b.employeeId, text: GOOD });
  while (await designs.makeNoteDesigns());
  await designs.releaseAutomatically();
  expect(await db.designSet.count({ where: { status: 'RELEASED' } })).toBe(4);
});
afterAll(() => db.$disconnect());

describe('a photo of their own', () => {
  it('takes only real photos that are big enough to print', async () => {
    await expect(readPhoto(Buffer.from('not a picture'))).rejects.toThrow(/JPEG, PNG or WebP/);
    await expect(readPhoto(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"/>'))).rejects.toThrow(/JPEG, PNG or WebP/);
    await expect(readPhoto(await phonePhoto(300, 200))).rejects.toThrow(/too small/);
    await expect(readPhoto(Buffer.alloc(0))).rejects.toThrow(/Choose a photo/);
    await expect(readPhoto(Buffer.alloc(21 * 1024 * 1024))).rejects.toThrow(/20 MB/);
  });

  it('turns it upright and leaves the camera details behind', async () => {
    const photo = await readPhoto(await phonePhoto(4000, 3000));
    expect([photo.width, photo.height, photo.mime]).toEqual([2700, 3600, 'image/jpeg']);
    const meta = await sharp(photo.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(photo.data.includes('Secret Phone')).toBe(false);
    // A cut-out keeps its clear background.
    const cutout = await sharp({ create: { width: 900, height: 900, channels: 4, background: { r: 200, g: 0, b: 90, alpha: 0 } } }).png().toBuffer();
    expect((await readPhoto(cutout)).mime).toBe('image/png');
  });

  it('becomes a fourth choice, fitted inside the back and approved at once', async () => {
    const [priya] = people;
    const { warnings } = await uploadPhoto(priya, await phonePhoto(4000, 3000));
    expect(warnings).toEqual([]);
    const design = (await photoDesign(priya.employeeId))!;
    expect(design.approvedRevisionId).toBe(design.currentRevisionId);
    const spec = design.currentRevision!.spec as DesignSpec;
    expect(spec.layout).toBe('artwork');
    const photo = await db.asset.findUniqueOrThrow({ where: { id: spec.backArtwork!.onDarkId! } });
    expect(photo).toMatchObject({ kind: 'PHOTO', mime: 'image/jpeg', width: 2700, height: 3600 });
    // Inside the print-safe area: 12 x 16 inches with half an inch all round.
    // 2700 x 3600 pixels fill the 11 inches of width, centred, from the top of the safe area.
    const svg = (await readAsset(design.currentRevision!.backDarkId)).body.toString();
    const [, x, y, w, h] = /<image x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(svg)!.map(Number);
    expect([x, y, w]).toEqual([0, 0, 1100]);
    expect(h).toBeCloseTo(1466.67, 1);
    expect(svg).toContain('transform="translate(50.00 50.00) scale(1)"');
    // Only the front's missing test logo is mentioned. The photo itself prints cleanly.
    expect((design.currentRevision!.issues as { code: string }[]).map((i) => i.code)).toEqual(['placeholder-logo']);
    // The front is the same as on their other designs.
    const other = await db.design.findFirstOrThrow({ where: { slot: 1, set: { employeeId: priya.employeeId } }, include: { currentRevision: true } });
    expect(design.currentRevision!.frontDarkId).toBe(other.currentRevision!.frontDarkId);
    const state = await portalState(priya.employeeId);
    expect(state.designs!.map((d) => d.slot)).toEqual([1, 2, 3, PHOTO_SLOT]);
    // Only they and admins can open it.
    const { findViewableRevision } = await import('@/server/access');
    const as = (p: (typeof people)[number]) => ({ id: p.id, name: p.name, email: '', role: 'EMPLOYEE' as const, employeeId: p.employeeId, canReviewFeedback: false });
    expect(await findViewableRevision(as(priya), design.currentRevisionId!)).not.toBeNull();
    expect(await findViewableRevision(as(people[1]), design.currentRevisionId!)).toBeNull();
  });

  it('warns when a photo will print soft', async () => {
    const { warnings } = await uploadPhoto(people[3], await phonePhoto(1600, 1200));
    expect(warnings).toEqual([expect.stringMatching(/quite small/)]);
    expect(await removePhoto(people[3], people[3].employeeId, 'employee')).toBe(true);
  });

  it('is printed as chosen, and kept on record once an order used it', async () => {
    const [priya] = people;
    const first = (await photoDesign(priya.employeeId))!;
    await orders.submitSelection(priya, { ...pick, designRevisionId: first.approvedRevisionId! });
    const order = await db.shirtOrder.findFirstOrThrow({ where: { employeeId: priya.employeeId }, include: { revisions: true } });
    expect(order.revisions[0].designSlot).toBe(PHOTO_SLOT);
    const chose = await db.activity.findFirstOrThrow({ where: { employeeId: priya.employeeId, action: 'order.submitted' } });
    expect(chose.summary).toMatch(/^Chose Own photo, Round neck, size M, Navy/);

    // A second photo replaces it as the choice on offer. The ordered one stays, and a third clears the unused second.
    await uploadPhoto(priya, await phonePhoto(3000, 3000, { r: 30, g: 160, b: 90 }));
    const second = (await photoDesign(priya.employeeId))!;
    const secondPhoto = (second.currentRevision!.spec as DesignSpec).backArtwork!.onDarkId!;
    expect(second.revisions).toHaveLength(2);
    await uploadPhoto(priya, await phonePhoto(3200, 2400, { r: 200, g: 40, b: 40 }));
    const third = (await photoDesign(priya.employeeId))!;
    expect(third.revisions.map((r) => r.id).sort()).toEqual([first.approvedRevisionId!, third.currentRevisionId!].sort());
    expect(await exists(secondPhoto)).toBe(false);
    expect(await exists((first.approvedRevision!.spec as DesignSpec).backArtwork!.onDarkId!)).toBe(true);

    await expect(removePhoto(priya, priya.employeeId, 'employee')).rejects.toThrow(/Your order has this photo/);
    await expect(removePhoto(admin, priya.employeeId, 'admin')).rejects.toThrow(/Reopen their selection/);
  });

  it('goes to the printer as a photo, at full print size', async () => {
    const batch = await exportsService.requestExport(admin);
    expect(await exportsService.buildNextExport()).toBe(true);
    const done = await db.exportBatch.findUniqueOrThrow({ where: { id: batch.id } });
    const zip = unzipSync(new Uint8Array((await readAsset(done.assetId!)).body));
    const csv = strFromU8(zip['orders.csv']);
    expect(csv).toMatch(/,PHOTO-r1,Round neck,Navy,/);
    const order = await db.shirtOrder.findFirstOrThrow({ where: { employeeId: people[0].employeeId } });
    const back = sharp(zip[`print/${order.reference}-R1_back.png`]);
    expect(await back.metadata()).toMatchObject({ width: 3600, height: 4800, density: 300 });
    // The ordered photo's purple fills the middle of the print, not a later one.
    const { data } = await sharp(zip[`print/${order.reference}-R1_back.png`]).extract({ left: 1795, top: 2395, width: 10, height: 10 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    [120, 60, 200].forEach((v, i) => expect(Math.abs(data[i] - v)).toBeLessThan(15));
  });

  it('leaves an earlier order its photo, but takes it out of the choices', async () => {
    const [priya] = people;
    const one = await db.design.findFirstOrThrow({ where: { slot: 1, set: { employeeId: priya.employeeId } } });
    await orders.submitSelection(priya, { ...pick, designRevisionId: one.approvedRevisionId! });
    const before = (await photoDesign(priya.employeeId))!;
    const ordered = before.revisions.find((r) => r.id !== before.currentRevisionId)!;
    const unusedPhoto = (before.currentRevision!.spec as DesignSpec).backArtwork!.onDarkId!;
    expect(await removePhoto(priya, priya.employeeId, 'employee')).toBe(true);
    const after = (await photoDesign(priya.employeeId))!;
    expect([after.currentRevisionId, after.approvedRevisionId, after.revisions.length]).toEqual([ordered.id, null, 1]);
    expect(await exists(unusedPhoto)).toBe(false);
    expect(await exists((ordered.spec as DesignSpec).backArtwork!.onDarkId!)).toBe(true);
    expect((await portalState(priya.employeeId)).designs!.map((d) => d.slot)).toEqual([1, 2, 3]);
    // Approving the set again does not bring it back.
    const set = await db.designSet.findUniqueOrThrow({ where: { employeeId: priya.employeeId }, include: { designs: true } });
    await designs.approveSet(admin, set.id, set.designs.map((d) => d.currentRevisionId!));
    expect((await photoDesign(priya.employeeId))!.approvedRevisionId).toBeNull();
    expect(await removePhoto(priya, priya.employeeId, 'employee')).toBe(false);
    // A new photo is on offer again.
    await uploadPhoto(priya, await phonePhoto(3000, 2000, { r: 10, g: 120, b: 200 }));
    expect((await portalState(priya.employeeId)).designs!.map((d) => d.slot)).toEqual([1, 2, 3, PHOTO_SLOT]);
  });

  it('can be taken away while unused, with its files and pictures', async () => {
    const meera = people[1];
    await uploadPhoto(meera, await phonePhoto(3000, 2000));
    const design = (await photoDesign(meera.employeeId))!;
    const files = await filesOf(db, { designId: design.id });
    const { shirtPicture } = await import('@/server/art/mockup');
    const backSheet = await db.asset.findUniqueOrThrow({ where: { id: design.currentRevision!.backDarkId } });
    const { picture } = await import('@/server/art/mockup');
    const drawn = shirtPicture(backSheet, 'back', '#1b2a4a');
    await picture(drawn);
    expect(await store().exists(drawn.key)).toBe(true);
    // Identical photos share one file, so a teammate with the same picture keeps theirs.
    expect(await db.designRevision.count({ where: { backDarkId: backSheet.id } })).toBe(1);
    // An admin can remove it too.
    await removePhoto(admin, meera.employeeId, 'admin');
    expect(await photoDesign(meera.employeeId)).toBeNull();
    for (const id of files.photos) expect(await exists(id)).toBe(false);
    expect(await exists(backSheet.id)).toBe(false);
    expect(await store().exists(drawn.key)).toBe(false);
    // The front they share with their other designs stays.
    const front = await db.design.findFirstOrThrow({ where: { slot: 1, set: { employeeId: meera.employeeId } }, include: { currentRevision: true } });
    expect(await exists(front.currentRevision!.frontDarkId)).toBe(true);
    expect(await removePhoto(meera, meera.employeeId, 'employee')).toBe(false);
  });

  it('keeps the photo through approvals and a new front, and out of regenerated designs', async () => {
    const kabir = people[2];
    await uploadPhoto(kabir, await phonePhoto(3000, 2000, { r: 240, g: 90, b: 120 }));
    const set = await db.designSet.findUniqueOrThrow({ where: { employeeId: kabir.employeeId } });
    const before = (await photoDesign(kabir.employeeId))!;
    await designs.regenerateSet(admin, set.id, true);
    expect((await photoDesign(kabir.employeeId))!.currentRevisionId).toBe(before.currentRevisionId);
    const { front } = await getSetting('designDefaults');
    await updateSetting(admin, 'designDefaults', { front: { ...front, kind: 'text', text: 'TECHSARA CREW' } });
    await designs.applyDefaults(admin, 'front');
    const after = (await photoDesign(kabir.employeeId))!;
    expect(after.currentRevisionId).not.toBe(before.currentRevisionId);
    expect(after.approvedRevisionId).toBe(after.currentRevisionId);
    expect((after.currentRevision!.spec as DesignSpec).frontText?.text).toBe('TECHSARA CREW');
    expect((after.currentRevision!.spec as DesignSpec).backArtwork).toEqual((before.currentRevision!.spec as DesignSpec).backArtwork);
    expect((await db.designSet.findUniqueOrThrow({ where: { id: set.id } })).status).toBe('RELEASED');
  });

  it('follows the switches in T-shirt Defaults and the order cutoff', async () => {
    const kabir = people[2];
    const own = (await photoDesign(kabir.employeeId))!;
    await updateSetting(admin, 'shirtChoice', { ownPhoto: false });
    await expect(uploadPhoto(kabir, await phonePhoto(3000, 2000))).rejects.toThrow(/switched off/);
    await expect(orders.submitSelection(kabir, { ...pick, designRevisionId: own.approvedRevisionId! })).rejects.toThrow(/switched photo T-shirts off/);
    expect((await orders.shirtChoices()).ownPhoto).toBe(false);
    await updateSetting(admin, 'shirtChoice', { ownPhoto: true, photo: false });
    await expect(uploadPhoto(kabir, await phonePhoto(3000, 2000))).rejects.toThrow(/switched off/);
    expect((await orders.shirtChoices())).toMatchObject({ photo: false, ownPhoto: false });
    await updateSetting(admin, 'shirtChoice', { photo: true, designOpen: false, slot: 1 });
    expect((await orders.shirtChoices()).photo).toBe(false);
    await expect(uploadPhoto(kabir, await phonePhoto(3000, 2000))).rejects.toThrow(/switched off/);
    await updateSetting(admin, 'shirtChoice', { designOpen: true, slot: null, photo: true });
    await updateSetting(admin, 'event', { selectionDeadline: new Date(Date.now() - 60_000).toISOString() });
    await expect(uploadPhoto(kabir, await phonePhoto(3000, 2000))).rejects.toThrow(/closed/);
    await updateSetting(admin, 'event', { selectionDeadline: null });
    await orders.submitSelection(kabir, { ...pick, designRevisionId: own.approvedRevisionId! });
  });

  it('is deleted with the person when they start over', async () => {
    const kabir = people[2];
    const files = await filesOf(db, { design: { slot: PHOTO_SLOT, set: { employeeId: kabir.employeeId } } });
    expect(files.photos.length).toBeGreaterThan(0);
    await resetPeople(admin, [kabir.employeeId], 'reenroll');
    for (const id of files.photos) expect(await exists(id)).toBe(false);
    expect(await db.asset.count({ where: { kind: 'PHOTO', id: { in: files.photos } } })).toBe(0);
  });
});

describe('site colours', () => {
  it('keep every ready-made theme readable', () => {
    for (const theme of THEMES) {
      const { ink, muted } = themeColours(theme);
      expect(contrast(theme.background, '#eaf4ff'), theme.id).toBeGreaterThanOrEqual(10);
      expect(accentReadable(theme), theme.id).toBe(true);
      expect(contrast(ink, theme.background), theme.id).toBeGreaterThanOrEqual(12);
      expect(contrast(muted, theme.background), theme.id).toBeGreaterThanOrEqual(5.5);
      expect(contrast(emailColours(theme).link, '#ffffff'), theme.id).toBeGreaterThanOrEqual(4.5);
    }
    // The standard blue looks as it always did.
    expect(themeColours(THEMES[0])).toEqual({ ink: '#e9f6ff', muted: '#a0b8ce' });
    expect(THEMES.some((t) => t.name === 'Royal purple')).toBe(true);
    expect(accentReadable({ background: '#13082a', accent: '#2a1050' })).toBe(false);
  });

  it('can be taken from the logo’s main colour', () => {
    const pixels = Buffer.alloc(4 * 900);
    for (let i = 0; i < 900; i++) pixels.set(i % 3 ? [107, 47, 191, 255] : [255, 255, 255, 255], i * 4);
    const theme = themeFromPixels(pixels, 4)!;
    expect(accentReadable(theme)).toBe(true);
    expect(contrast(theme.background, '#eaf4ff')).toBeGreaterThanOrEqual(10);
    const [r, , b] = [1, 3, 5].map((i) => parseInt(theme.accent.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r); // purple stays purple
    expect(themeFromPixels(Buffer.alloc(4 * 400, 255), 4)).toBeNull(); // a white logo has no colour to go on
  });
});

describe('the doll’s greeting', () => {
  it('says names from the roster in the text the way they are said', async () => {
    const { namesInGreeting, spokenLines } = await import('@/server/voice');
    const greeting = 'Hey {{first_name}}!\n\nIt’s Priya’s birthday! Let’s make her day extra special with lots of love, smiles, and birthday wishes!';
    const others = await namesInGreeting(greeting);
    expect([...others]).toEqual(['priya']);
    const event = { ...(await getSetting('event')), greeting };
    expect(spokenLines(event, 'Meera Joshi', others).map((l) => l.text)).toEqual([
      'Hey {mˈiːɹɑː}!',
      'It’s {pɹˈiːjɑːz} birthday! Let’s make her day extra special with lots of love, smiles, and birthday wishes!',
    ]);
    // The second paragraph is the same for everyone, so it is recorded once.
    const [a, b] = [spokenLines(event, 'Meera Joshi', others), spokenLines(event, 'Isha Nair', others)];
    expect(a[1].key).toBe(b[1].key);
    expect(a[0].key).not.toBe(b[0].key);
  });
});

describe('a design of their own', () => {
  const isha = () => people[3];
  const own = () => db.design.findFirst({ where: { slot: OWN_SLOT, set: { employeeId: isha().employeeId } }, include: { currentRevision: true } });

  it('needs words or an image, kept short, and an image that is really theirs', async () => {
    expect(() => readOwn(isha().employeeId, { headline: '  ' })).toThrow(/main line, or add an image/);
    expect(() => readOwn(isha().employeeId, { headline: 'x'.repeat(61) })).toThrow(/under 60/);
    expect(() => readOwn(isha().employeeId, { headline: 'Hi', support: 'y'.repeat(141) })).toThrow(/under 140/);
    expect(() => readOwn(isha().employeeId, { headline: 'Hi', imageId: 'someone-elses', token: 'guess' })).toThrow(/Upload your image again/);
    expect(readOwn(isha().employeeId, { style: 'nonsense', headline: '  Team   player ' })).toEqual({ style: 'quote', headline: 'Team player', support: '', imageId: null });
  });

  it('prints their words in the style they pick, with the locked logo and colours', async () => {
    const preview = await previewOwn(isha(), { style: 'stack', headline: 'Bug hunter', support: 'Finds it before it finds you' }, 'colour_navy');
    expect(preview.problems).toEqual([]);
    expect(preview.back).toMatch(/^data:image\/webp;base64,/);
    await saveOwn(isha(), { style: 'stack', headline: 'Bug hunter', support: 'Finds it before it finds you' });
    const d = (await own())!;
    const spec = d.currentRevision!.spec as DesignSpec;
    const { design1 } = await getSetting('designDefaults');
    expect(spec).toMatchObject({ layout: 'stack', text: { headline: 'Bug hunter', support: 'Finds it before it finds you' }, colours: design1.colours });
    expect(d.approvedRevisionId).toBe(d.currentRevisionId);
    const one = await db.design.findFirstOrThrow({ where: { slot: 1, set: { employeeId: isha().employeeId } }, include: { currentRevision: true } });
    expect(d.currentRevision!.frontDarkId).toBe(one.currentRevision!.frontDarkId);
    expect((await portalState(isha().employeeId)).designs!.some((x) => x.slot === OWN_SLOT)).toBe(true);
    expect(await ownDraft(isha().employeeId)).toMatchObject({ style: 'stack', headline: 'Bug hunter', imageId: null });
  });

  it('puts their image on top with the words under it', async () => {
    const image = await uploadOwnImage(isha(), await phonePhoto(3000, 2000, { r: 240, g: 160, b: 30 }));
    await saveOwn(isha(), { headline: 'Team day', support: '', ...image });
    const d = (await own())!;
    const spec = d.currentRevision!.spec as DesignSpec;
    expect(spec).toMatchObject({ layout: 'poster', backArtwork: { onDarkId: image.imageId } });
    expect((await readAsset(d.currentRevision!.backDarkId)).body.toString()).toContain('<image');
    expect(await ownDraft(isha().employeeId)).toMatchObject({ imageId: image.imageId, token: image.token });
    // Words that the fonts cannot print are stopped before they reach the shirt.
    await expect(saveOwn(isha(), { headline: 'Party 🎉' })).rejects.toThrow(/cannot be printed yet/);
  });

  it('is ordered like any design, and follows the switch', async () => {
    const d = (await own())!;
    await orders.submitSelection(isha(), { ...pick, designRevisionId: d.approvedRevisionId! });
    const chose = await db.activity.findFirstOrThrow({ where: { employeeId: isha().employeeId, action: 'order.submitted' } });
    expect(chose.summary).toMatch(/^Chose Own design, /);
    await expect(removeExtra(isha(), isha().employeeId, 'employee', 'own')).rejects.toThrow(/Your order has this design\. Choose one of your other designs/);
    await updateSetting(admin, 'shirtChoice', { own: false });
    await expect(saveOwn(isha(), { headline: 'Again' })).rejects.toThrow(/switched off making your own design/);
    await expect(orders.submitSelection(isha(), { ...pick, sizeId: 'size_l', designRevisionId: d.approvedRevisionId! })).rejects.toThrow(/switched making your own design off/);
    await updateSetting(admin, 'shirtChoice', { own: true });
  });
});
