import { frontSpec, specFromTemplate } from '@/lib/design-defaults';
import { LAYOUTS, OWN_SLOT, PHOTO_SLOT, WORDS_SLOT, designName, designSpecSchema, isExtra, isTeammatePhoto, type DesignSpec, type Issue } from '@/lib/design-spec';
import { log, SYSTEM, type Actor } from './activity';
import { renderDesign, type RenderContext } from './art/render';
import type { Answer } from './chains';
import { asJson, db, Prisma, type Tx } from './db';
import { firstName, queueEmail } from './email';
import { AppError } from './errors';
import { allTeams, noteRules, notesAbout } from './notes';
import { drawFirstLook } from './pictures';
import { getSetting } from './settings';
import { filesOf, forget, photoSpec, prune, wordsSpec } from './photo-file';
import { saveAsset } from './storage';
import { claudeWords, printWords, ruleWords, waitsForClaude, type Words } from './words';
import { photoOf, wordsOf } from './answers';
import type { SymbolName } from '@/lib/symbols';

export const parseIssues = (value: unknown) => (value ?? []) as Issue[];
const hasErrors = (value: unknown) => parseIssues(value).some((i) => i.level === 'error');
/** The three designs made from feedback, without the photos. */
export const fromFeedback = <T extends { slot: number }>(designs: T[]) => designs.filter((d) => !isExtra(d.slot));

/** What one design is filled with. */
type Fill = { answers: Pick<Answer, 'role' | 'value'>[]; symbol: SymbolName | null };
/** One teammate's answers go into all three designs. */
const fromAnswers = (answers: Answer[]): Fill[] => [1, 2, 3].map(() => ({ answers: wordsOf(answers), symbol: null }));
/** Feedback that is only a photo still makes three designs, with built-in words. */
const fromFeedback3 = (id: string, answers: unknown): Fill[] => (wordsOf(answers).some((a) => a.value) ? fromAnswers(answers as Answer[]) : fromWords(ruleWords({ id, notes: [], names: [] })));
/** Several teammates' words have become three ideas, one for each design. */
const fromWords = ({ ideas }: Words): Fill[] => ideas.map((i) => ({ symbol: i.symbol, answers: [{ role: 'headline', value: i.line }, { role: 'strength', value: i.title }, { role: 'example', value: i.detail }] }));

/** The admin's three default designs, filled with the feedback this person received. */
async function draftSpecs(fills: Fill[], name: string, team: string): Promise<DesignSpec[]> {
  const { design1, design2, design3, front } = await getSetting('designDefaults');
  return [design1, design2, design3].map((t, i) => specFromTemplate(t, fills[i].answers, { firstName: firstName(name), team }, front, fills[i].symbol));
}

export async function renderContext(): Promise<RenderContext> {
  const [branding, print, colours] = await Promise.all([getSetting('branding'), getSetting('print'), db.shirtColour.findMany({ where: { active: true } })]);
  return { branding, print, colours };
}

/** Render and freeze a spec as immutable files. Happens before the database transaction that records it. */
export async function freeze(spec: DesignSpec) {
  const art = await renderDesign(spec, await renderContext());
  const save = (svg: string) => saveAsset({ kind: 'ART_SVG', body: Buffer.from(svg), mime: 'image/svg+xml', ext: 'svg' });
  const [frontDark, frontLight, backDark, backLight] = await Promise.all([save(art.frontDark), save(art.frontLight), save(art.backDark), save(art.backLight)]);
  return { spec: asJson(spec), issues: asJson(art.issues), frontDarkId: frontDark.id, frontLightId: frontLight.id, backDarkId: backDark.id, backLightId: backLight.id };
}
type Frozen = Awaited<ReturnType<typeof freeze>>;

export async function addRevision(tx: Tx, designId: string, frozen: Frozen, actor: Actor, note: string | null) {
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
    const frozen = await Promise.all((await draftSpecs(fromFeedback3(entry.recipientId, entry.answers), entry.recipient.fullName, chain.team.name)).map(freeze));
    await db.$transaction(async (tx) => {
      const [person] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Employee" WHERE id = ${entry.recipientId} AND "enrolledAt" <= ${chain.publishedAt} FOR UPDATE`;
      if (!person) return;
      const now = await tx.designSet.findUnique({ where: { employeeId: entry.recipientId }, include: { designs: true } });
      if (now?.feedbackId === entry.id || (now && now.status !== 'DRAFT')) return;
      const set = now
        ? await tx.designSet.update({ where: { id: now.id }, data: { chainId, feedbackId: entry.id, feedbackChanged: false }, include: { designs: true } })
        : await tx.designSet.create({ data: { employeeId: entry.recipientId, chainId, feedbackId: entry.id, designs: { create: [1, 2, 3].map((slot) => ({ slot })) } }, include: { designs: true } });
      for (const design of fromFeedback(set.designs)) await addRevision(tx, design.id, frozen[design.slot - 1], SYSTEM, now ? 'Updated feedback' : 'Generated from feedback');
      await log(tx, SYSTEM, { action: 'design.created', summary: 'Created three design drafts from the feedback they received', employeeId: entry.recipientId, entity: ['DesignSet', set.id] });
    });
    await syncTeammateDesigns(entry.recipientId);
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

/** Whether the notes that words were made from are all still as they were. A teammate may have changed one meanwhile. */
const unchanged = async (tx: Tx, noteIds: string[]) => (await tx.feedback.count({ where: { id: { in: noteIds }, current: true } })) === noteIds.length;

const namesIn = (notes: Awaited<ReturnType<typeof notesAbout>>) => notes.flatMap((n) => [n.author.fullName, n.recipient.fullName]);
const textsIn = (notes: Awaited<ReturnType<typeof notesAbout>>) => notes.map((n) => wordsOf(n.answers).map((a) => a.value).filter(Boolean).join('\n')).filter(Boolean);
const linesOf = (words: unknown) => ((words as Words | null)?.ideas ?? []).map((i) => i.line);

/**
 * For the method where everybody chooses their teammates: designs for each person who has written and heard enough, and
 * new ones for those whose words were thrown away. Claude answers a few at a time, so that a whole company finishing
 * together is served within minutes.
 */
export async function makeNoteDesigns(batch = 8, together = 4) {
  const rules = await noteRules();
  const todo: { employee: { id: string; fullName: string; enrolledAt: Date }; team: string; setId: string | null }[] = [];
  if (rules.open) {
    const ready = (await allTeams(rules)).flatMap(({ team, counts }) => counts.filter((c) => c.ready && !c.person.designSet).map((c) => ({ employee: c.person, team: team.name, setId: null })));
    // Whoever is still in a running chain gets their T-shirt from that.
    const chained = new Set((await db.chainTurn.findMany({ where: { recipientId: { in: ready.map((r) => r.employee.id) }, status: { not: 'CANCELLED' }, chain: { OR: [{ status: 'ACTIVE' }, { status: 'COMPLETE', designsGeneratedAt: null }] } }, select: { recipientId: true } })).map((t) => t.recipientId));
    todo.push(...ready.filter((r) => !chained.has(r.employee.id)));
  }
  const again = await db.designSet.findMany({ where: { feedbackId: null, words: { equals: Prisma.DbNull }, employee: { order: null } }, include: { employee: { include: { team: true } } } });
  todo.push(...again.map((s) => ({ employee: s.employee, team: s.employee.team?.name ?? '', setId: s.id })));
  let made = 0;
  const one = async ({ employee, team, setId }: (typeof todo)[number]) => {
    const notes = await notesAbout(employee.id, employee.enrolledAt);
    if (!notes.length) return;
    const input = { id: employee.id, notes: textsIn(notes), names: namesIn(notes) };
    // Only photos and no words: nothing for Claude to read, so the built-in words are used.
    const words = input.notes.length ? await printWords(input, !!setId) : ruleWords(input);
    if (words === 'later') return;
    made++;
    const basis = notes.map((n) => n.id);
    if (setId) return void (await replaceWords(SYSTEM, setId, words, basis));
    const frozen = await Promise.all((await draftSpecs(fromWords(words), employee.fullName, team)).map(freeze));
    await db.$transaction(async (tx) => {
      const [person] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Employee" WHERE id = ${employee.id} AND "enrolledAt" = ${employee.enrolledAt} AND "deletedAt" IS NULL FOR UPDATE`;
      // A note changed while the words were written: the next round starts again from what is there now.
      if (!person || (await tx.designSet.findUnique({ where: { employeeId: employee.id } })) || !(await unchanged(tx, basis))) return;
      const set = await tx.designSet.create({ data: { employeeId: employee.id, words: asJson(words), designs: { create: [1, 2, 3].map((slot) => ({ slot })) } }, include: { designs: true } });
      for (const design of set.designs) await addRevision(tx, design.id, frozen[design.slot - 1], SYSTEM, words.by === 'claude' ? 'Written by Claude from their feedback' : 'Built-in words chosen from their feedback');
      await log(tx, SYSTEM, { action: 'design.created', summary: `Created three design drafts from what ${notes.length === 1 ? 'a teammate' : `${notes.length} teammates`} wrote`, employeeId: employee.id, entity: ['DesignSet', set.id] });
    });
    await syncTeammateDesigns(employee.id);
  };
  const now = todo.filter((t) => !waitsForClaude(t.employee.id)).slice(0, batch);
  for (let i = 0; i < now.length; i += together) {
    await Promise.all(now.slice(i, i + together).map((t) => one(t).catch((error) => console.error(`[worker] designs for ${t.employee.id} failed`, error))));
  }
  return made;
}

/** New words for someone who has designs already. If they can see their designs, they see the new ones at once. */
async function replaceWords(actor: Actor, setId: string, words: Words, basis?: string[]) {
  const set = await db.designSet.findUniqueOrThrow({ where: { id: setId }, include: { employee: { include: { team: true } }, designs: true } });
  const frozen = await Promise.all((await draftSpecs(fromWords(words), set.employee.fullName, set.employee.team?.name ?? '')).map(freeze));
  const saved = await db.$transaction(async (tx) => {
    // Words are left unwritten when a note changed meanwhile, so that the worker writes them again.
    if (basis && !(await unchanged(tx, basis))) return false;
    for (const design of fromFeedback(set.designs)) await addRevision(tx, design.id, frozen[design.slot - 1], actor, words.by === 'claude' ? 'New words by Claude' : 'New built-in words');
    await tx.designSet.update({ where: { id: setId }, data: { words: asJson(words) } });
    await log(tx, actor, { action: 'design.regenerated', summary: 'Made all three designs again from their feedback', employeeId: set.employeeId, entity: ['DesignSet', setId] });
    return true;
  });
  if (saved && actor === SYSTEM && set.status !== 'DRAFT') await approveLatest(actor, setId);
}

/** A print problem leaves the approved version in place and the new one waiting for an admin. */
async function approveLatest(actor: Actor, setId: string) {
  const designs = await db.design.findMany({ where: { setId }, select: { currentRevisionId: true } });
  await approveSet(actor, setId, designs.map((d) => d.currentRevisionId!)).catch(ignoreAppError);
}

/** Designs that got built-in words because Claude was not there. Orders stay as they are. */
const withoutClaude = { feedbackId: null, words: { path: ['by'], equals: 'rules' }, employee: { order: null } } satisfies Prisma.DesignSetWhereInput;
export async function wordsState() {
  const sets = await db.designSet.findMany({ where: { feedbackId: null }, select: { words: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  const all = sets.flatMap((s) => (s.words ? [s.words as Words] : []));
  return { claude: all.filter((w) => w.by === 'claude').length, rules: all.filter((w) => w.by === 'rules').length, redo: await db.designSet.count({ where: withoutClaude }), waiting: sets.length - all.length, problem: all.find((w) => w.problem)?.problem ?? null };
}
/** Lets Claude write new words for everyone who got built-in ones. The worker does it, a few at a time. */
export async function askClaudeAgain(actor: Actor) {
  const { enabled, keyEnc } = await getSetting('ai');
  if (!enabled || !keyEnc) throw new AppError('Save an API key and switch Claude on first.');
  const { count } = await db.designSet.updateMany({ where: withoutClaude, data: { words: Prisma.DbNull } });
  if (count) await log(db, actor, { action: 'design.words_requested', summary: `Asked Claude for new words for ${count} ${count === 1 ? 'person' : 'people'}` });
  return count;
}

/**
 * Replace drafts with fresh ones from the latest feedback, on request. Words from several teammates are written anew,
 * unless `keepWords` asks only for the current layouts.
 */
export async function regenerateSet(actor: Actor, setId: string, keepWords = false) {
  const set = await db.designSet.findUniqueOrThrow({ where: { id: setId }, include: { employee: { include: { team: true } }, chain: { include: { team: true } }, designs: true } });
  if (!set.chain || !set.feedbackId) {
    const saved = set.words as Words | null;
    if (keepWords && !saved) return; // The worker is about to make new ones.
    if (keepWords) return replaceWords(actor, setId, saved!);
    const notes = await notesAbout(set.employeeId, set.employee.enrolledAt);
    const input = { id: set.employeeId, notes: textsIn(notes), names: namesIn(notes), avoid: linesOf(saved) };
    if (!notes.length) throw new AppError('Nothing that was written about this person counts any more.');
    return replaceWords(actor, setId, (input.notes.length && (await claudeWords(input))) || ruleWords(input));
  }
  const { chain, chainId, feedbackId } = { ...set, chain: set.chain, chainId: set.chainId!, feedbackId: set.feedbackId };
  const feedback = await db.feedback.findFirst({ where: { recipientId: set.employeeId, current: true, turn: { chainId } }, orderBy: { submittedAt: 'desc' } })
    ?? await db.feedback.findUniqueOrThrow({ where: { id: feedbackId } });
  const frozen = await Promise.all((await draftSpecs(fromFeedback3(set.employeeId, feedback.answers), set.employee.fullName, chain.team.name)).map(freeze));
  await db.$transaction(async (tx) => {
    for (const design of fromFeedback(set.designs)) await addRevision(tx, design.id, frozen[design.slot - 1], actor, 'Regenerated from feedback');
    await tx.designSet.update({ where: { id: setId }, data: { feedbackId: feedback.id, feedbackChanged: false } });
    await log(tx, actor, { action: 'design.regenerated', summary: 'Regenerated all three drafts from feedback', employeeId: set.employeeId, entity: ['DesignSet', setId] });
  });
}

/** What teammates gave this person that counts for their T-shirt, by who gave it: a photo, words, or both. */
async function given(set: { employeeId: string; chainId: string | null; employee: { enrolledAt: Date } }) {
  const all = set.chainId
    ? await db.feedback.findMany({ where: { current: true, recipientId: set.employeeId, turn: { chainId: set.chainId, status: 'SUBMITTED' } }, include: { author: true } })
    : await notesAbout(set.employeeId, set.employee.enrolledAt);
  return new Map(all.map((f) => [f.authorId, {
    photoId: photoOf(f.answers), text: wordsOf(f.answers).map((a) => a.value).filter(Boolean).join('\n\n'),
    name: f.author.deletedAt ? null : f.author.fullName,
  }] as const));
}

const specIn = (d: { currentRevision: { spec: unknown } | null }) => d.currentRevision?.spec as DesignSpec | null;

/**
 * Keeps what teammates gave someone in step with their T-shirt choices, until that person submits their T-shirt. Each
 * photo a teammate sent is a design of its own, from design 5 on: a changed photo is drawn again, a removed one goes.
 * The words they chose to print (design 99) follow what that teammate wrote, and go if the words are gone. Where designs
 * go out by themselves, a new photo is on offer at once; otherwise it waits for an admin like the rest.
 */
export async function syncTeammateDesigns(recipientId: string) {
  const choice = await getSetting('shirtChoice');
  const set = await db.designSet.findUnique({ where: { employeeId: recipientId }, include: { designs: { include: { currentRevision: true } }, employee: { include: { order: true } } } });
  if (!set || set.employee.order || !choice.designOpen) return 0;
  const gifts = await given(set);
  const sent = new Map([...gifts].flatMap(([author, g]) => (choice.photo && g.photoId ? [[author, { photoId: g.photoId, name: g.name ?? 'a former teammate' }] as const] : [])));
  const photoBy = (d: { currentRevision: { spec: unknown } | null }) => specIn(d)?.photoBy ?? '';
  const photoIn = (d: { currentRevision: { spec: unknown } | null }) => specIn(d)?.backArtwork?.onDarkId ?? null;
  const theirs = set.designs.filter((d) => isTeammatePhoto(d.slot));
  const draw = choice.photo ? [...sent].filter(([author, p]) => photoIn(theirs.find((d) => photoBy(d) === author) ?? { currentRevision: null }) !== p.photoId) : [];
  const frozen = (await Promise.all(draw.map(async ([author, p]) => [author, await freeze(await photoSpec(p.photoId, author))] as const)))
    .filter(([, f]) => !hasErrors(f.issues));
  // The words they chose: drawn again when the teammate changed them, gone when there are none any more.
  const chosen = set.designs.find((d) => d.slot === WORDS_SLOT && d.approvedRevisionId);
  const writer = chosen && specIn(chosen)?.wordsBy;
  const now = writer ? gifts.get(writer) : undefined;
  let words: Frozen | 'gone' | null = null;
  if (chosen && (!now?.text || !now.name)) words = 'gone';
  else if (chosen && now && now.text !== specIn(chosen)?.text.headline) {
    const f = await freeze(await wordsSpec(now.text, writer!, firstName(now.name!)));
    words = hasErrors(f.issues) ? 'gone' : f;
  }
  if (!frozen.length && !words && (!choice.photo || theirs.every((d) => sent.has(photoBy(d))))) return 0;
  const auto = (await getSetting('release')).auto;
  const dropped: Awaited<ReturnType<typeof filesOf>>[] = [];
  const touched: string[] = [];
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE id = ${set.id} FOR UPDATE`;
    if (await tx.shirtOrder.findUnique({ where: { employeeId: recipientId } })) return;
    const designs = await tx.design.findMany({ where: { setId: set.id }, include: { currentRevision: true } });
    const drop = async (d: (typeof designs)[number], summary: string) => {
      if (await tx.orderRevision.count({ where: { designRevision: { designId: d.id } } })) return;
      dropped.push(await filesOf(tx, { designId: d.id }));
      await tx.design.delete({ where: { id: d.id } });
      await log(tx, SYSTEM, { action: 'design.photo_removed', summary, employeeId: recipientId, entity: ['DesignSet', set.id] });
    };
    if (choice.photo) for (const d of designs.filter((x) => isTeammatePhoto(x.slot) && !sent.has(photoBy(x)))) await drop(d, 'A photo a teammate had sent was taken back');
    let next = Math.max(PHOTO_SLOT, ...designs.filter((d) => isTeammatePhoto(d.slot)).map((d) => d.slot)) + 1;
    for (const [author, f] of frozen) {
      const existing = designs.find((x) => isTeammatePhoto(x.slot) && photoBy(x) === author);
      // There is room for 93 photos per person, far more than a team sends.
      if ((existing && photoIn(existing) === sent.get(author)!.photoId) || (!existing && next >= OWN_SLOT)) continue;
      const design = existing ?? (await tx.design.create({ data: { setId: set.id, slot: next++ } }));
      const revision = await addRevision(tx, design.id, f, SYSTEM, `Photo from ${sent.get(author)!.name}`);
      if (auto || set.status === 'DRAFT') await tx.design.update({ where: { id: design.id }, data: { approvedRevisionId: revision.id } });
      touched.push(design.id);
      await log(tx, SYSTEM, { action: 'design.photo', summary: `${existing ? 'Changed the photo' : 'Added a photo'} from ${sent.get(author)!.name} to their T-shirt choices`, employeeId: recipientId, entity: ['DesignRevision', revision.id] });
    }
    const mine = designs.find((d) => d.slot === WORDS_SLOT && d.approvedRevisionId && specIn(d)?.wordsBy === writer);
    if (mine && words === 'gone') await drop(mine, 'The words a teammate had written were changed, so they are no longer a choice');
    else if (mine && words) {
      const revision = await addRevision(tx, mine.id, words as Frozen, SYSTEM, `Words from ${now!.name}, as changed`);
      await tx.design.update({ where: { id: mine.id }, data: { approvedRevisionId: revision.id } });
      touched.push(mine.id);
      await log(tx, SYSTEM, { action: 'design.words', summary: `${now!.name} changed the words they wrote, and the T-shirt choice with them`, employeeId: recipientId, entity: ['DesignRevision', revision.id] });
    }
  });
  for (const files of dropped) await forget(files);
  for (const id of touched) await prune(id);
  return touched.length + dropped.length;
}
/**
 * After someone changed what they wrote in a finished chain: the designs of the person it is about are made again from
 * it, unless they have ordered. Where designs go out by themselves, they see the new ones at once.
 */
export async function refreshChainDesigns(recipientId: string, chainId: string) {
  const set = await db.designSet.findFirst({ where: { employeeId: recipientId, chainId, employee: { order: null } } });
  if (!set) return false;
  await regenerateSet(SYSTEM, set.id);
  if (set.status !== 'DRAFT' && (await getSetting('release')).auto) await approveLatest(SYSTEM, set.id);
  return true;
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
  const notes = changed.map((d) => `${designName(d.slot)}: revision ${d.currentRevision!.number} replaces approved revision ${d.approvedRevision!.number}.`);
  const order = set.employee.order;
  if (order && changed.length) {
    notes.push(`Order ${order.reference} keeps the artwork it was submitted with (${designName(order.revisions[0].designSlot).toLowerCase()}, revision ${order.revisions[0].designRevision.number}). Reopen the selection if it should use the new version.`);
  }
  return notes;
}

export async function approveSet(actor: Actor, setId: string, seenRevisionIds: string[]) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE id = ${setId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Design" WHERE "setId" = ${setId} ORDER BY id FOR UPDATE`;
    const set = await tx.designSet.findUniqueOrThrow({ where: { id: setId }, include: { designs: { include: { currentRevision: true, approvedRevision: true }, orderBy: { slot: 'asc' } } } });
    const made = fromFeedback(set.designs);
    if (made.length !== 3) throw new AppError('A set needs exactly three designs.');
    for (const d of made) {
      if (!d.currentRevisionId || !seenRevisionIds.includes(d.currentRevisionId)) throw new AppError('A design changed while you were reviewing. Refresh and check it again.');
      if (hasErrors(d.currentRevision!.issues)) throw new AppError(`Design ${d.slot} has a print problem. Fix it before approving.`);
    }
    // Photos and chosen words go along when they were seen and can be printed; what the employee chose only while it is on offer. They never hold back the other three.
    const photo = set.designs.filter((d) => isExtra(d.slot) && (isTeammatePhoto(d.slot) || d.approvedRevisionId) && d.currentRevisionId && seenRevisionIds.includes(d.currentRevisionId) && !hasErrors(d.currentRevision!.issues));
    for (const d of [...made, ...photo]) if (d.approvedRevisionId !== d.currentRevisionId) await tx.design.update({ where: { id: d.id }, data: { approvedRevisionId: d.currentRevisionId } });
    await tx.designSet.update({ where: { id: setId }, data: { status: set.status === 'RELEASED' ? 'RELEASED' : 'APPROVED', approvedAt: new Date() } });
    const versions = (pick: 'approvedRevision' | 'currentRevision') => Object.fromEntries(set.designs.map((d) => [designName(d.slot).toLowerCase(), d[pick] ? `revision ${d[pick].number}` : null]));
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
    await (part === 'front' ? applyFront(actor, set.id) : regenerateSet(actor, set.id, true));
    if (set.status !== 'DRAFT') await approveLatest(actor, set.id);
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
    const made = fromFeedback(set.designs);
    if (made.length !== 3 || made.some((d) => !d.currentRevision || hasErrors(d.currentRevision.issues))) continue;
    try {
      // Ready to look at before anybody is told. If that fails, the website draws them when they are opened.
      await drawFirstLook(set.id).catch((error) => console.error(`[worker] pictures for set ${set.id} failed`, error));
      if (set.status === 'DRAFT') await approveSet(SYSTEM, set.id, set.designs.flatMap((d) => d.currentRevision?.id ?? []));
      released += await releaseSets(SYSTEM, [set.id]);
    } catch (error) {
      // Usually someone is editing it right now. Either way the next round picks it up, and the others go on.
      if (!(error instanceof AppError)) console.error(`[worker] release of set ${set.id} failed`, error);
    }
  }
  return released;
}
