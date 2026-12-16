import { frontSpec, specFromTemplate } from '@/lib/design-defaults';
import { LAYOUTS, designSpecSchema, type DesignSpec, type Issue } from '@/lib/design-spec';
import { log, SYSTEM, type Actor } from './activity';
import { renderDesign, type RenderContext } from './art/render';
import type { Answer } from './chains';
import { asJson, db, type Tx } from './db';
import { firstName, queueEmail } from './email';
import { AppError } from './errors';
import { drawFirstLook } from './pictures';
import { getSetting } from './settings';
import { saveAsset } from './storage';

export const parseIssues = (value: unknown) => (value ?? []) as Issue[];
const hasErrors = (value: unknown) => parseIssues(value).some((i) => i.level === 'error');

/** The admin's three default designs, filled with the feedback this person received. */
async function draftSpecs(answers: Answer[], name: string, team: string): Promise<DesignSpec[]> {
  const { design1, design2, design3, front } = await getSetting('designDefaults');
  return [design1, design2, design3].map((t) => specFromTemplate(t, answers, { firstName: firstName(name), team }, front));
}

export async function renderContext(): Promise<RenderContext> {
  const [branding, print, colours] = await Promise.all([getSetting('branding'), getSetting('print'), db.shirtColour.findMany({ where: { active: true } })]);
  return { branding, print, colours };
}

/** Render and freeze a spec as immutable files. Happens before the database transaction that records it. */
async function freeze(spec: DesignSpec) {
  const art = await renderDesign(spec, await renderContext());
  const save = (svg: string) => saveAsset({ kind: 'ART_SVG', body: Buffer.from(svg), mime: 'image/svg+xml', ext: 'svg' });
  const [frontDark, frontLight, backDark, backLight] = await Promise.all([save(art.frontDark), save(art.frontLight), save(art.backDark), save(art.backLight)]);
  return { spec: asJson(spec), issues: asJson(art.issues), frontDarkId: frontDark.id, frontLightId: frontLight.id, backDarkId: backDark.id, backLightId: backLight.id };
}
type Frozen = Awaited<ReturnType<typeof freeze>>;

async function addRevision(tx: Tx, designId: string, frozen: Frozen, actor: Actor, note: string | null) {
  await tx.$queryRaw`SELECT id FROM "Design" WHERE id = ${designId} FOR UPDATE`;
  const last = await tx.designRevision.findFirst({ where: { designId }, orderBy: { number: 'desc' } });
  const revision = await tx.designRevision.create({ data: { designId, number: (last?.number ?? 0) + 1, ...frozen, note, createdByName: actor.name } });
  await tx.design.update({ where: { id: designId }, data: { currentRevisionId: revision.id } });
  return revision;
}

/** Create three drafts per member of a finished chain. Safe to repeat; finished work is never overwritten. */
export async function generateDesigns(chainId: string) {
  const chain = await db.chain.findUniqueOrThrow({ where: { id: chainId }, include: { team: true } });
  if (chain.status !== 'COMPLETE') throw new AppError('The chain must be complete before designs are generated.');
  const feedback = (await db.feedback.findMany({ where: { current: true, turn: { chainId, status: 'SUBMITTED' } }, include: { recipient: true } }))
    // Someone who started over, or left, gets nothing from an old chain.
    .filter((f) => !f.recipient.deletedAt && chain.publishedAt && f.recipient.enrolledAt <= chain.publishedAt);
  const problems: unknown[] = [];
  for (const entry of feedback) {
    // One person's trouble must not keep the designs from their teammates.
    await designsFor(entry).catch((error) => problems.push(error));
  }
  if (problems.length) throw problems[0];
  await db.chain.update({ where: { id: chainId }, data: { designsGeneratedAt: new Date() } });

  async function designsFor(entry: (typeof feedback)[number]) {
    const existing = await db.designSet.findUnique({ where: { employeeId: entry.recipientId } });
    if (existing?.feedbackId === entry.id) return;
    if (existing && existing.status !== 'DRAFT') {
      // Approved or released art stays as it is; an admin decides whether the new words should replace it.
      await db.designSet.update({ where: { id: existing.id }, data: { feedbackChanged: true } });
      await log(db, SYSTEM, { action: 'design.feedback_changed', summary: 'New feedback arrived after the designs were approved', employeeId: entry.recipientId, entity: ['DesignSet', existing.id] });
      return;
    }
    const frozen = await Promise.all((await draftSpecs(entry.answers as Answer[], entry.recipient.fullName, chain.team.name)).map(freeze));
    await db.$transaction(async (tx) => {
      const [person] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Employee" WHERE id = ${entry.recipientId} AND "enrolledAt" <= ${chain.publishedAt} FOR UPDATE`;
      if (!person) return;
      const now = await tx.designSet.findUnique({ where: { employeeId: entry.recipientId }, include: { designs: true } });
      if (now?.feedbackId === entry.id || (now && now.status !== 'DRAFT')) return;
      const set = now
        ? await tx.designSet.update({ where: { id: now.id }, data: { chainId, feedbackId: entry.id, feedbackChanged: false }, include: { designs: true } })
        : await tx.designSet.create({ data: { employeeId: entry.recipientId, chainId, feedbackId: entry.id, designs: { create: [1, 2, 3].map((slot) => ({ slot })) } }, include: { designs: true } });
      for (const design of set.designs) await addRevision(tx, design.id, frozen[design.slot - 1], SYSTEM, now ? 'Updated feedback' : 'Generated from feedback');
      await log(tx, SYSTEM, { action: 'design.created', summary: 'Created three design drafts from the feedback they received', employeeId: entry.recipientId, entity: ['DesignSet', set.id] });
    });
  }
}

const retryAt = new Map<string, number>();
export async function generatePendingDesigns() {
  for (const { id } of await db.chain.findMany({ where: { status: 'COMPLETE', designsGeneratedAt: null }, select: { id: true } })) {
    if ((retryAt.get(id) ?? 0) > Date.now()) continue;
    try {
      await generateDesigns(id);
      retryAt.delete(id);
    } catch (error) {
      // The other teams go on. This one is tried again in a minute.
      console.error(`[worker] designs for chain ${id} failed`, error);
      retryAt.set(id, Date.now() + 60_000);
    }
  }
}

/** Replace drafts with fresh ones from the latest feedback, on request, after feedback changed. */
export async function regenerateSet(actor: Actor, setId: string) {
  const set = await db.designSet.findUniqueOrThrow({ where: { id: setId }, include: { employee: true, chain: { include: { team: true } }, designs: true } });
  const feedback = await db.feedback.findFirst({ where: { recipientId: set.employeeId, current: true, turn: { chainId: set.chainId } }, orderBy: { submittedAt: 'desc' } })
    ?? await db.feedback.findUniqueOrThrow({ where: { id: set.feedbackId } });
  const frozen = await Promise.all((await draftSpecs(feedback.answers as Answer[], set.employee.fullName, set.chain.team.name)).map(freeze));
  await db.$transaction(async (tx) => {
    for (const design of set.designs) await addRevision(tx, design.id, frozen[design.slot - 1], actor, 'Regenerated from feedback');
    await tx.designSet.update({ where: { id: setId }, data: { feedbackId: feedback.id, feedbackChanged: false } });
    await log(tx, actor, { action: 'design.regenerated', summary: 'Regenerated all three drafts from feedback', employeeId: set.employeeId, entity: ['DesignSet', setId] });
  });
}

export async function previewDesign(raw: unknown) {
  return renderDesign(designSpecSchema.parse(raw), await renderContext());
}

export async function saveDesign(actor: Actor, designId: string, raw: unknown, expectedRevisionId: string, note?: string) {
  const spec = designSpecSchema.parse(raw);
  const frozen = await freeze(spec);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Design" WHERE id = ${designId} FOR UPDATE`;
    const design = await tx.design.findUniqueOrThrow({ where: { id: designId }, include: { set: true, currentRevision: true } });
    if (design.currentRevisionId !== expectedRevisionId) throw new AppError('Someone else saved a newer revision. Refresh to see it before you edit.');
    const revision = await addRevision(tx, designId, frozen, actor, note?.trim().slice(0, 200) || null);
    const before = design.currentRevision?.spec as DesignSpec | undefined;
    await log(tx, actor, {
      action: 'design.edited', summary: `Saved design ${design.slot}, revision ${revision.number} (${LAYOUTS[spec.layout]})`, employeeId: design.set.employeeId, entity: ['DesignRevision', revision.id],
      before: before && { revision: design.currentRevision!.number, ...before }, after: { revision: revision.number, ...spec },
    });
  });
}

/** What approving the pending revisions would mean for this person's existing order. */
export async function approvalImpact(setId: string) {
  const set = await db.designSet.findUniqueOrThrow({
    where: { id: setId }, include: { designs: { include: { currentRevision: true, approvedRevision: true }, orderBy: { slot: 'asc' } }, employee: { include: { order: { include: { revisions: { orderBy: { number: 'desc' }, take: 1, include: { designRevision: true } } } } } } },
  });
  const changed = set.designs.filter((d) => d.approvedRevisionId && d.approvedRevisionId !== d.currentRevisionId);
  const notes = changed.map((d) => `Design ${d.slot}: revision ${d.currentRevision!.number} replaces approved revision ${d.approvedRevision!.number}.`);
  const order = set.employee.order;
  if (order && changed.length) {
    notes.push(`Order ${order.reference} keeps the artwork it was submitted with (design ${order.revisions[0].designSlot}, revision ${order.revisions[0].designRevision.number}). Reopen the selection if it should use the new version.`);
  }
  return notes;
}

export async function approveSet(actor: Actor, setId: string, seenRevisionIds: string[]) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE id = ${setId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Design" WHERE "setId" = ${setId} ORDER BY id FOR UPDATE`;
    const set = await tx.designSet.findUniqueOrThrow({ where: { id: setId }, include: { designs: { include: { currentRevision: true, approvedRevision: true }, orderBy: { slot: 'asc' } } } });
    if (set.designs.length !== 3) throw new AppError('A set needs exactly three designs.');
    for (const d of set.designs) {
      if (!d.currentRevisionId || !seenRevisionIds.includes(d.currentRevisionId)) throw new AppError('A design changed while you were reviewing. Refresh and check it again.');
      if (hasErrors(d.currentRevision!.issues)) throw new AppError(`Design ${d.slot} has a print problem. Fix it before approving.`);
    }
    for (const d of set.designs) if (d.approvedRevisionId !== d.currentRevisionId) await tx.design.update({ where: { id: d.id }, data: { approvedRevisionId: d.currentRevisionId } });
    await tx.designSet.update({ where: { id: setId }, data: { status: set.status === 'RELEASED' ? 'RELEASED' : 'APPROVED', approvedAt: new Date() } });
    const versions = (pick: 'approvedRevision' | 'currentRevision') => Object.fromEntries(set.designs.map((d) => [`design ${d.slot}`, d[pick] ? `revision ${d[pick].number}` : null]));
    await log(tx, actor, { action: 'design.approved', summary: 'Approved the set of three designs', employeeId: set.employeeId, entity: ['DesignSet', setId], before: versions('approvedRevision'), after: versions('currentRevision') });
  });
}

export async function releaseSets(actor: Actor, ids?: string[]) {
  const sets = await db.designSet.findMany({ where: { status: 'APPROVED', ...(ids ? { id: { in: ids } } : {}) } });
  if (!sets.length) throw new AppError('Approve the designs before releasing them.');
  for (const set of sets) {
    await db.$transaction(async (tx) => {
      const claimed = await tx.designSet.updateMany({ where: { id: set.id, status: 'APPROVED' }, data: { status: 'RELEASED', releasedAt: new Date() } });
      if (!claimed.count) return;
      await log(tx, actor, { action: 'design.released', summary: 'Released three designs to the employee', employeeId: set.employeeId, entity: ['DesignSet', set.id] });
      await queueEmail(tx, 'designs_ready', { key: `designs-ready:${set.id}`, employeeId: set.employeeId, shirts: `designs_${set.id}` });
    });
  }
  return sets.length;
}

/** Re-render drafts after a logo or print-size change. Approved and ordered revisions are left alone. */
export async function refreshDrafts(actor: Actor) {
  const designs = await db.design.findMany({ where: { set: { status: 'DRAFT' } }, include: { currentRevision: true, set: true } });
  for (const design of designs) {
    const frozen = await freeze(designSpecSchema.parse(design.currentRevision!.spec));
    await db.$transaction((tx) => addRevision(tx, design.id, frozen, actor, 'Updated to the current logo and print size'));
  }
  if (designs.length) await log(db, actor, { action: 'design.refreshed', summary: `Applied the current logo and print size to ${designs.length} draft designs` });
  return designs.length;
}

/** Redraw only the front. Backs stay as they are, including anything edited by hand. */
async function applyFront(actor: Actor, setId: string) {
  const front = frontSpec((await getSetting('designDefaults')).front);
  const set = await db.designSet.findUniqueOrThrow({ where: { id: setId }, include: { designs: { include: { currentRevision: true, approvedRevision: true } } } });
  // For a set that is already approved, build on what was approved, so unfinished edits are not published along with the front.
  const frozen = await Promise.all(set.designs.map((d) => freeze({ ...designSpecSchema.parse((d.approvedRevision ?? d.currentRevision)!.spec), ...front })));
  await db.$transaction(async (tx) => {
    for (const [i, design] of set.designs.entries()) await addRevision(tx, design.id, frozen[i], actor, 'Updated to the default front design');
    await log(tx, actor, { action: 'design.front_applied', summary: 'Changed the front to the default front design', employeeId: set.employeeId, entity: ['DesignSet', setId] });
  });
}

/**
 * Bring existing designs up to date with the defaults, for everyone who has not ordered a shirt yet.
 * Sets that employees can already see are approved again straight away. Ordered shirts never change.
 */
export async function applyDefaults(actor: Actor, part: 'front' | 'all' = 'all') {
  const sets = await db.designSet.findMany({ where: { employee: { order: null } }, select: { id: true, status: true } });
  const one = async (set: (typeof sets)[number]) => {
    await (part === 'front' ? applyFront(actor, set.id) : regenerateSet(actor, set.id));
    if (set.status === 'DRAFT') return;
    const designs = await db.design.findMany({ where: { setId: set.id }, select: { currentRevisionId: true } });
    // A print problem leaves the approved version in place and the new one waiting for an admin.
    await approveSet(actor, set.id, designs.map((d) => d.currentRevisionId!)).catch(ignoreAppError);
  };
  for (let i = 0; i < sets.length; i += 4) await Promise.all(sets.slice(i, i + 4).map(one));
  return sets.length;
}

const ignoreAppError = (error: unknown) => {
  if (!(error instanceof AppError)) throw error;
};

/** With automatic release on, every set that can be printed goes to its employee without waiting for an admin. */
export async function releaseAutomatically() {
  if (!(await getSetting('release')).auto) return 0;
  const waiting = await db.designSet.findMany({ where: { status: { not: 'RELEASED' } }, include: { designs: { include: { currentRevision: { select: { id: true, issues: true } } } } } });
  let released = 0;
  for (const set of waiting) {
    if (set.designs.length !== 3 || set.designs.some((d) => !d.currentRevision || hasErrors(d.currentRevision.issues))) continue;
    try {
      // Ready to look at before anybody is told. If that fails, the website draws them when they are opened.
      await drawFirstLook(set.id).catch((error) => console.error(`[worker] pictures for set ${set.id} failed`, error));
      if (set.status === 'DRAFT') await approveSet(SYSTEM, set.id, set.designs.map((d) => d.currentRevision!.id));
      released += await releaseSets(SYSTEM, [set.id]);
    } catch (error) {
      // Usually someone is editing it right now. Either way the next round picks it up, and the others go on.
      if (!(error instanceof AppError)) console.error(`[worker] release of set ${set.id} failed`, error);
    }
  }
  return released;
}
