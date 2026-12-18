import type { ChainTurn, Employee } from '@/generated/prisma/client';
import { formatWhen } from '@/lib/dates';
import { questionSchema, type Question } from '@/lib/settings-schema';
import { log, SYSTEM, type Actor } from './activity';
import { asJson, db, isUniqueViolation, type Db, type Tx } from './db';
import { queueEmail } from './email';
import { rateLimit } from './rate';
import { refreshChainDesigns, syncTeammateDesigns } from './designs';
import { photoAnswer, photoOf, wordsOf } from './answers';
import { editLock } from './edits';
import { storePhoto } from './photo-file';
import { AppError } from './errors';
import { getSetting } from './settings';

export const parseQuestions = (value: unknown): Question[] => questionSchema.array().parse(value);
export type Answer = { id: string; prompt: string; role: Question['role']; value: string };

/** Every chain mutation takes this row lock first, so turns can only advance one at a time. */
async function lockChain(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Chain" WHERE id = ${id} FOR UPDATE`;
  return tx.chain.findUniqueOrThrow({
    where: { id }, include: { team: true, turns: { where: { status: { not: 'CANCELLED' } }, orderBy: { position: 'asc' }, include: { author: true, recipient: true } } },
  });
}

export async function checkOrder(client: Db, teamId: string, order: string[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const people = new Map((await client.employee.findMany({ where: { OR: [{ id: { in: order } }, { teamId }] }, include: { designSet: { select: { id: true } } } })).map((e) => [e.id, e]));
  if (order.length < 2) errors.push('A chain needs at least two members.');
  if (new Set(order).size !== order.length) errors.push('Each member can appear only once. A repeat could pair someone with themselves.');
  for (const id of order) {
    const person = people.get(id);
    if (!person) errors.push('Someone in this order no longer exists.');
    else if (!person.active) errors.push(`${person.fullName} is inactive.`);
    else if (person.teamId !== teamId) errors.push(`${person.fullName} is not in this team.`);
    else if (!person.registeredAt) warnings.push(`${person.fullName} has not registered yet. Their turn will wait until they do.`);
  }
  for (const person of people.values()) {
    if (person.teamId === teamId && person.active && !person.designSet && !order.includes(person.id)) warnings.push(`${person.fullName} is in the team but not in this chain, so it gives them no T-shirt design.`);
  }
  return { errors, warnings };
}

export async function shuffledMembers(teamId: string) {
  const members = await db.employee.findMany({ where: { teamId, active: true }, select: { id: true, designSet: { select: { id: true } } } });
  // For a second round, start with the people who still need a shirt. One person alone needs partners, so then take everyone.
  const fresh = members.filter((m) => !m.designSet);
  return shuffle((fresh.length >= 2 ? fresh : members).map((e) => e.id));
}

export function shuffle<T>(list: T[]) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export async function createChain(actor: Actor, teamId: string) {
  const { turnDurationMinutes } = await getSetting('feedback');
  const memberOrder = await shuffledMembers(teamId);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Team" WHERE id = ${teamId} FOR UPDATE`;
    const open = await tx.chain.findFirst({ where: { teamId, status: { in: ['DRAFT', 'SCHEDULED', 'ACTIVE'] } } });
    if (open) return open;
    const chain = await tx.chain.create({ data: { teamId, turnDurationMinutes, memberOrder }, include: { team: true } });
    await tx.team.update({ where: { id: teamId }, data: { chainsHeld: false } });
    await log(tx, actor, { action: 'chain.created', summary: `Created a draft chain for ${chain.team.name}`, entity: ['Chain', chain.id] });
    return chain;
  });
}

const names = async (client: Db, ids: string[]) => {
  const found = new Map((await client.employee.findMany({ where: { id: { in: ids } } })).map((e) => [e.id, e.fullName]));
  return ids.map((id) => found.get(id) ?? 'Removed');
};

export async function saveDraft(actor: Actor, id: string, input: { order: string[]; turnDurationMinutes: number; scheduledAt: string | null }) {
  if (!Number.isInteger(input.turnDurationMinutes) || input.turnDurationMinutes < 5 || input.turnDurationMinutes > 43_200) throw new AppError('Set a turn length between 5 minutes and 30 days.');
  await db.$transaction(async (tx) => {
    const chain = await lockChain(tx, id);
    if (chain.status !== 'DRAFT' && chain.status !== 'SCHEDULED') throw new AppError('This chain is already published. Use Revise pending assignments instead.');
    const { errors } = await checkOrder(tx, chain.teamId, input.order);
    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (scheduledAt) {
      if (errors.length) throw new AppError(errors.join(' '));
      if (!(scheduledAt > new Date())) throw new AppError('Schedule a time in the future, or publish now.');
    }
    await tx.chain.update({ where: { id }, data: { memberOrder: input.order, turnDurationMinutes: input.turnDurationMinutes, scheduledAt, status: scheduledAt ? 'SCHEDULED' : 'DRAFT' } });
    await log(tx, actor, {
      action: scheduledAt ? 'chain.scheduled' : 'chain.edited', summary: `${scheduledAt ? 'Scheduled' : 'Saved'} the ${chain.team.name} chain`, entity: ['Chain', id],
      before: { order: await names(tx, chain.memberOrder), turnDurationMinutes: chain.turnDurationMinutes, scheduledAt: chain.scheduledAt },
      after: { order: await names(tx, input.order), turnDurationMinutes: input.turnDurationMinutes, scheduledAt },
    });
  });
}

export async function publishIn(tx: Tx, actor: Actor, id: string) {
  const chain = await lockChain(tx, id);
  if (chain.status !== 'DRAFT' && chain.status !== 'SCHEDULED') throw new AppError('This chain is already published.');
  if ((await getSetting('method', tx)).kind !== 'chain') throw new AppError('Everyone chooses their own teammates now, so no chain can start. You can change that under Event Settings.');
  const { errors } = await checkOrder(tx, chain.teamId, chain.memberOrder);
  if (errors.length) throw new AppError(errors.join(' '));
  // Questions are copied, so later edits to the form never change a chain in progress.
  const { questions } = await getSetting('feedback', tx);
  const order = chain.memberOrder;
  await tx.chain.update({ where: { id }, data: { status: 'ACTIVE', publishedAt: new Date(), questions: asJson(questions) } });
  await tx.chainTurn.createMany({ data: order.map((authorId, position) => ({ chainId: id, position, authorId, recipientId: order[(position + 1) % order.length] })) });
  await log(tx, actor, { action: 'chain.published', summary: `Published the ${chain.team.name} chain`, entity: ['Chain', id], after: { order: await names(tx, order) } });
  await advance(tx, id, actor);
}

export async function publishChain(actor: Actor, id: string) {
  try {
    await db.$transaction((tx) => publishIn(tx, actor, id));
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('This team already has a running chain.');
    throw error;
  }
}

async function openTurn(tx: Tx, turn: ChainTurn & { author: Employee; recipient: Employee }, chain: { turnDurationMinutes: number; team: { name: string } }, actor: Actor) {
  const now = new Date();
  const deadlineAt = new Date(now.getTime() + chain.turnDurationMinutes * 60_000);
  await tx.chainTurn.update({ where: { id: turn.id }, data: { status: 'OPEN', openedAt: now, deadlineAt, overdueNotifiedAt: null, openCount: { increment: 1 } } });
  await log(tx, actor, { action: 'turn.opened', summary: `Turn opened: give feedback to ${turn.recipient.fullName}`, employeeId: turn.authorId, entity: ['ChainTurn', turn.id], after: { deadlineAt } });
  await notifyTurn(tx, turn, chain.team.name, deadlineAt, turn.openCount + 1);
}

async function notifyTurn(tx: Tx, turn: { id: string; authorId: string; recipient: Employee }, teamName: string, deadlineAt: Date, occurrence: number) {
  const { timezone } = await getSetting('event', tx);
  await queueEmail(tx, 'turn_opened', {
    key: `turn-opened:${turn.id}:${occurrence}`, employeeId: turn.authorId, vars: { team_name: teamName, recipient_name: turn.recipient.fullName, feedback_deadline: formatWhen(deadlineAt, timezone) },
  });
}

/** Open the next pending turn, or finish the chain. Does nothing while a turn is already open. */
async function advance(tx: Tx, chainId: string, actor: Actor) {
  const chain = await lockChain(tx, chainId);
  if (chain.turns.some((t) => t.status === 'OPEN')) return;
  const next = chain.turns.find((t) => t.status === 'PENDING');
  if (next) return openTurn(tx, next, chain, actor);
  await tx.chain.update({ where: { id: chainId }, data: { status: 'COMPLETE', completedAt: new Date(), designsGeneratedAt: null } });
  await log(tx, SYSTEM, { action: 'chain.completed', summary: `${chain.team.name} completed its chain`, entity: ['Chain', chainId] });
  for (const turn of chain.turns) {
    await queueEmail(tx, 'chain_complete', { key: `chain-complete:${chainId}:${turn.authorId}`, employeeId: turn.authorId, vars: { team_name: chain.team.name } });
  }
}

/** The answers to a chain's questions, checked against their lengths. With a photo, the words are up to them. */
function readAnswers(questions: unknown, input: Record<string, string>, photo: string | null = null): Answer[] {
  const answers: Answer[] = parseQuestions(questions).map((q) => {
    const value = String(input[q.id] ?? '').normalize('NFC').replace(/\r\n/g, '\n').trim();
    const length = [...value].length;
    if (!photo && length < q.minChars) throw new AppError(`“${q.prompt}” needs at least ${q.minChars} characters, or add a photo.`);
    if (length > q.maxChars) throw new AppError(`“${q.prompt}” can be at most ${q.maxChars} characters.`);
    return { id: q.id, prompt: q.prompt, role: q.role, value };
  });
  return photo ? [...answers, photoAnswer(photo)] : answers;
}

/** A new photo is kept before anything is written; one that ends up unused is cleared away later. */
async function newPhoto(photo: Buffer | null | undefined) {
  if (!photo) return null;
  const choice = await getSetting('shirtChoice');
  if (!choice.photo || !choice.designOpen) throw new AppError('The event team has switched photos off. Write your feedback instead.');
  return (await storePhoto(photo)).id;
}

export async function submitFeedback(user: { id: string; name: string; employeeId: string }, input: { turnId: string; recipientId: string; answers: Record<string, string>; photo?: Buffer | 'keep' | null }) {
  const found = await db.chainTurn.findFirst({ where: { id: input.turnId, authorId: user.employeeId }, select: { chainId: true, feedback: { where: { current: true }, select: { answers: true } } } });
  if (!found) throw new AppError('This feedback turn is not yours.');
  // A turn an admin reopened still has the photo from before, unless it is changed.
  const photo = input.photo === 'keep' ? photoOf(found.feedback[0]?.answers) : await newPhoto(input.photo);
  return db.$transaction(async (tx) => {
    const chain = await lockChain(tx, found.chainId);
    const turn = chain.turns.find((t) => t.id === input.turnId);
    if (turn?.status === 'SUBMITTED') return { duplicate: true };
    if (!turn || turn.status !== 'OPEN' || chain.status !== 'ACTIVE') throw new AppError('This turn is not open right now. Refresh the page to see the latest status.');
    if (turn.recipientId !== input.recipientId) throw new AppError(`Your assignment changed. You are now giving feedback to ${turn.recipient.fullName}. Refresh before you submit.`);
    const answers = readAnswers(chain.questions, input.answers, photo);
    const revision = (await tx.feedback.count({ where: { turnId: turn.id } })) + 1;
    await tx.feedback.updateMany({ where: { turnId: turn.id, current: true }, data: { current: false } });
    const feedback = await tx.feedback.create({ data: { turnId: turn.id, revision, authorId: turn.authorId, recipientId: turn.recipientId, answers: asJson(answers) } });
    const late = turn.deadlineAt && turn.deadlineAt < new Date();
    await tx.chainTurn.update({ where: { id: turn.id }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
    const actor = { id: user.id, name: user.name };
    await log(tx, actor, { action: 'feedback.submitted', summary: `Submitted feedback for ${turn.recipient.fullName}${revision > 1 ? ` (revision ${revision})` : ''}${late ? ', after the deadline' : ''}`, employeeId: turn.authorId, entity: ['Feedback', feedback.id] });
    await log(tx, actor, { action: 'feedback.received', summary: 'A teammate submitted feedback about them', employeeId: turn.recipientId, entity: ['Feedback', feedback.id] });
    await advance(tx, chain.id, SYSTEM);
    return { duplicate: false };
  });
}

/**
 * Changes feedback that was already submitted, without reopening the turn, until its author or the person it is about has
 * submitted a T-shirt. Where the chain is finished, the designs of the person it is about are made again from it.
 */
export async function editFeedback(user: { id: string; name: string; employeeId: string }, input: { turnId: string; answers: Record<string, string>; photo?: Buffer | 'keep' | null }) {
  const found = await db.chainTurn.findFirst({ where: { id: input.turnId, authorId: user.employeeId }, select: { chainId: true, feedback: { where: { current: true }, select: { answers: true } } } });
  if (!found) throw new AppError('This feedback is not yours.');
  const want = input.photo === undefined ? 'keep' : input.photo;
  const kept = want === 'keep' ? photoOf(found.feedback[0]?.answers) : null;
  await rateLimit(`edit:${user.employeeId}`, 30, 60, 'You have changed your feedback many times in a short while. Wait a little and try again.');
  const photo = Buffer.isBuffer(want) ? await newPhoto(want) : kept;
  const result = await db.$transaction(async (tx) => {
    const chain = await lockChain(tx, found.chainId);
    const turn = chain.turns.find((t) => t.id === input.turnId);
    if (!turn || turn.status !== 'SUBMITTED') throw new AppError('Only feedback you have submitted can be changed here. Refresh the page.');
    if (chain.status !== 'ACTIVE' && chain.status !== 'COMPLETE') throw new AppError('This feedback chain was cancelled, so its feedback can no longer be changed.');
    if ([turn.author, turn.recipient].some((p) => p.deletedAt || p.enrolledAt > chain.publishedAt!)) throw new AppError('This feedback no longer counts, because one of you has started over since.');
    const lock = await editLock(turn.recipient, tx);
    if (lock) throw new AppError(lock);
    const answers = readAnswers(chain.questions, input.answers, photo);
    const current = await tx.feedback.findFirst({ where: { turnId: turn.id, current: true } });
    if (want === 'keep' && photoOf(current?.answers) !== kept) throw new AppError('This feedback was changed in the meantime. Refresh the page to see it.');
    if (current && JSON.stringify(current.answers) === JSON.stringify(answers)) return null;
    const revision = (await tx.feedback.count({ where: { turnId: turn.id } })) + 1;
    await tx.feedback.updateMany({ where: { turnId: turn.id, current: true }, data: { current: false } });
    const feedback = await tx.feedback.create({ data: { turnId: turn.id, revision, authorId: turn.authorId, recipientId: turn.recipientId, answers: asJson(answers) } });
    const actor = { id: user.id, name: user.name };
    await log(tx, actor, { action: 'feedback.edited', summary: `Changed their feedback for ${turn.recipient.fullName} (revision ${revision})`, employeeId: turn.authorId, entity: ['Feedback', feedback.id] });
    await log(tx, actor, { action: 'feedback.changed', summary: 'A teammate changed the feedback they wrote about them', employeeId: turn.recipientId, entity: ['Feedback', feedback.id] });
    const words = JSON.stringify(wordsOf(current?.answers)) !== JSON.stringify(wordsOf(answers));
    return { recipientId: turn.recipientId, done: chain.status === 'COMPLETE', words };
  });
  // Designs are made after the transaction. If the chain is still running, they are made from the new words anyway.
  if (result?.done) {
    if (result.words) await refreshChainDesigns(result.recipientId, found.chainId);
    await syncTeammateDesigns(result.recipientId);
  }
  return { changed: !!result };
}

export async function extendTurn(actor: Actor, turnId: string, deadline: string) {
  const deadlineAt = new Date(deadline);
  if (!(deadlineAt > new Date())) throw new AppError('Choose a deadline in the future.');
  const { chainId } = await db.chainTurn.findUniqueOrThrow({ where: { id: turnId } });
  await db.$transaction(async (tx) => {
    const turn = (await lockChain(tx, chainId)).turns.find((t) => t.id === turnId);
    if (turn?.status !== 'OPEN') throw new AppError('Only the open turn has a deadline to extend.');
    await tx.chainTurn.update({ where: { id: turnId }, data: { deadlineAt, overdueNotifiedAt: null } });
    await log(tx, actor, { action: 'turn.deadline_changed', summary: 'Changed the feedback deadline', employeeId: turn.authorId, entity: ['ChainTurn', turnId], before: { deadlineAt: turn.deadlineAt }, after: { deadlineAt } });
  });
}

/** Give a submitted turn back to its author. Any open turn pauses, so one turn stays open at a time. */
export async function reopenTurn(actor: Actor, turnId: string) {
  const { chainId } = await db.chainTurn.findUniqueOrThrow({ where: { id: turnId } });
  try {
    await db.$transaction(async (tx) => {
      const chain = await lockChain(tx, chainId);
      const turn = chain.turns.find((t) => t.id === turnId);
      if (turn?.status !== 'SUBMITTED' || (chain.status !== 'ACTIVE' && chain.status !== 'COMPLETE')) throw new AppError('Only a submitted turn can be reopened.');
      if ([turn.author, turn.recipient].some((p) => p.deletedAt || p.enrolledAt > chain.publishedAt!)) throw new AppError('One of these two has started over or left since. Set up a new chain instead.');
      const paused = chain.turns.find((t) => t.status === 'OPEN');
      if (paused) {
        await tx.chainTurn.update({ where: { id: paused.id }, data: { status: 'PENDING', openedAt: null, deadlineAt: null } });
        await log(tx, actor, { action: 'turn.paused', summary: `Turn paused while ${turn.author.fullName} revises earlier feedback`, employeeId: paused.authorId, entity: ['ChainTurn', paused.id], before: { deadlineAt: paused.deadlineAt } });
      }
      if (chain.status === 'COMPLETE') await tx.chain.update({ where: { id: chainId }, data: { status: 'ACTIVE', completedAt: null } });
      await log(tx, actor, { action: 'turn.reopened', summary: `Reopened feedback for ${turn.recipient.fullName}`, employeeId: turn.authorId, entity: ['ChainTurn', turnId], before: { submittedAt: turn.submittedAt } });
      await openTurn(tx, turn, chain, actor);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('This team has a newer running chain, so this one cannot be reopened.');
    throw error;
  }
}

type LockedChain = Awaited<ReturnType<typeof lockChain>>;

function planRevision(chain: LockedChain, order: string[]) {
  const n = order.length;
  const edge = (i: number) => ({ authorId: order[i], recipientId: order[(i + 1) % n] });
  const matches = (t: ChainTurn) => t.position < n && edge(t.position).authorId === t.authorId && edge(t.position).recipientId === t.recipientId;
  for (const turn of chain.turns) {
    if (turn.status === 'SUBMITTED' && !matches(turn)) {
      throw new AppError(`${turn.author.fullName} has already written feedback for ${turn.recipient.fullName}. Keep submitted pairs where they are, or reopen that turn first.`);
    }
  }
  const open = chain.turns.find((t) => t.status === 'OPEN');
  if (open && order[open.position] !== open.authorId) throw new AppError(`It is ${open.author.fullName}’s turn now. Keep them in place, or cancel the chain and start a new one.`);
  const kept = new Set(chain.turns.filter(matches).map((t) => t.position));
  return {
    open, openRecipient: open ? edge(open.position).recipientId : null, openChanged: !!open && !matches(open),
    replaced: chain.turns.filter((t) => !matches(t) && t.id !== open?.id),
    created: order.map((_, position) => ({ position, ...edge(position) })).filter((t) => !kept.has(t.position) && t.position !== open?.position),
  };
}

export async function previewRevision(chainId: string, order: string[]) {
  const chain = await db.$transaction((tx) => lockChain(tx, chainId));
  const { errors, warnings } = await checkOrder(db, chain.teamId, order);
  if (errors.length) throw new AppError(errors.join(' '));
  const plan = planRevision(chain, order);
  const people = new Map((await db.employee.findMany({ where: { id: { in: order } } })).map((e) => [e.id, e.fullName]));
  const impact = [
    ...(plan.openChanged ? [`${plan.open!.author.fullName} (turn open now) switches from ${plan.open!.recipient.fullName} to ${people.get(plan.openRecipient!)}. They get a new email and keep their deadline.`] : []),
    ...plan.replaced.map((t) => `Withdrawn: ${t.author.fullName} → ${t.recipient.fullName}`),
    ...plan.created.map((t) => `New: ${people.get(t.authorId)} → ${people.get(t.recipientId)}`),
    ...chain.turns.filter((t) => !order.includes(t.authorId)).map((t) => `${t.author.fullName} leaves the chain and will not receive a T-shirt design from it.`),
  ];
  const submitted = chain.turns.filter((t) => t.status === 'SUBMITTED').length;
  return { impact, warnings, kept: submitted === 1 ? '1 submitted feedback entry stays exactly as it is.' : `${submitted} submitted feedback entries stay exactly as they are.` };
}

export async function reviseChain(actor: Actor, chainId: string, order: string[], expectedOrder: string[]) {
  await db.$transaction(async (tx) => {
    const chain = await lockChain(tx, chainId);
    if (chain.status !== 'ACTIVE') throw new AppError('Only a running chain can be revised.');
    if (chain.memberOrder.join() !== expectedOrder.join()) throw new AppError('Someone else changed this chain. Refresh and review it again.');
    const { errors } = await checkOrder(tx, chain.teamId, order);
    if (errors.length) throw new AppError(errors.join(' '));
    const plan = planRevision(chain, order);
    if (!plan.openChanged && !plan.replaced.length && !plan.created.length) return;
    await tx.chainTurn.updateMany({ where: { id: { in: plan.replaced.map((t) => t.id) } }, data: { status: 'CANCELLED' } });
    await tx.chainTurn.createMany({ data: plan.created.map((t) => ({ ...t, chainId })) });
    if (plan.openChanged) {
      const turn = await tx.chainTurn.update({ where: { id: plan.open!.id }, data: { recipientId: plan.openRecipient!, openCount: { increment: 1 } }, include: { recipient: true } });
      await log(tx, actor, { action: 'turn.reassigned', summary: `Assignment changed to ${turn.recipient.fullName}`, employeeId: turn.authorId, entity: ['ChainTurn', turn.id], before: { recipient: plan.open!.recipient.fullName }, after: { recipient: turn.recipient.fullName } });
      await notifyTurn(tx, turn, chain.team.name, turn.deadlineAt!, turn.openCount);
    }
    await tx.chain.update({ where: { id: chainId }, data: { memberOrder: order } });
    await log(tx, actor, { action: 'chain.revised', summary: `Revised pending assignments in ${chain.team.name}`, entity: ['Chain', chainId], before: { order: await names(tx, chain.memberOrder) }, after: { order: await names(tx, order) } });
    await advance(tx, chainId, actor);
  });
}

export async function cancelChain(actor: Actor, chainId: string) {
  await db.$transaction(async (tx) => {
    const chain = await lockChain(tx, chainId);
    if (chain.status === 'COMPLETE' || chain.status === 'CANCELLED') throw new AppError('This chain has already finished.');
    await tx.chainTurn.updateMany({ where: { chainId, status: { in: ['OPEN', 'PENDING'] } }, data: { status: 'CANCELLED' } });
    await tx.chain.update({ where: { id: chainId }, data: { status: 'CANCELLED' } });
    await tx.team.update({ where: { id: chain.teamId }, data: { chainsHeld: true } });
    await log(tx, actor, { action: 'chain.cancelled', summary: `Cancelled the ${chain.team.name} chain. Submitted feedback is kept.`, entity: ['Chain', chainId], before: { status: chain.status } });
  });
}

// ── Worker duties ──

export async function publishDueChains() {
  // While everybody writes freely, a scheduled chain waits.
  if ((await getSetting('method')).kind !== 'chain') return;
  const due = await db.chain.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } }, include: { team: true } });
  for (const chain of due) {
    try {
      await publishChain(SYSTEM, chain.id);
    } catch (error) {
      if (!(error instanceof AppError)) {
        // Not the schedule's fault: it stays due, and the other teams go on.
        console.error(`[worker] scheduled chain ${chain.id} failed`, error);
        continue;
      }
      const reset = await db.chain.updateMany({ where: { id: chain.id, status: 'SCHEDULED' }, data: { status: 'DRAFT', scheduledAt: null } });
      if (reset.count) await log(db, SYSTEM, { action: 'chain.schedule_failed', summary: `Could not publish the ${chain.team.name} chain on schedule: ${error.message}`, entity: ['Chain', chain.id] });
    }
  }
}

export async function remindOpenTurns(now = new Date()) {
  const [{ reminderMinutesBefore }, { timezone }] = await Promise.all([getSetting('feedback'), getSetting('event')]);
  const turns = await db.chainTurn.findMany({ where: { status: 'OPEN', chain: { status: 'ACTIVE' } }, include: { author: true, recipient: true, chain: { include: { team: true } } } });
  for (const turn of turns) {
    if (!turn.deadlineAt || !turn.openedAt) continue;
    const deadline = turn.deadlineAt.getTime();
    const vars = { team_name: turn.chain.team.name, recipient_name: turn.recipient.fullName, feedback_deadline: formatWhen(turn.deadlineAt, timezone) };
    if (turn.deadlineAt > now) {
      // Only the latest reminder that is due. Late starts never trigger a burst of old ones.
      const due = [...reminderMinutesBefore].sort((a, b) => a - b).find((m) => deadline - m * 60_000 <= now.getTime());
      if (due && deadline - due * 60_000 > turn.openedAt.getTime()) {
        await queueEmail(db, 'feedback_reminder', { key: `turn-reminder:${turn.id}:${turn.openCount}:${deadline}:${due}`, employeeId: turn.authorId, vars });
      }
    } else if (!turn.overdueNotifiedAt) {
      await db.$transaction(async (tx) => {
        const claimed = await tx.chainTurn.updateMany({ where: { id: turn.id, status: 'OPEN', overdueNotifiedAt: null, deadlineAt: turn.deadlineAt }, data: { overdueNotifiedAt: now } });
        if (!claimed.count) return;
        await log(tx, SYSTEM, { action: 'turn.overdue', summary: `Feedback for ${turn.recipient.fullName} is overdue`, employeeId: turn.authorId, entity: ['ChainTurn', turn.id], after: { deadlineAt: turn.deadlineAt } });
        for (const admin of await tx.user.findMany({ where: { role: 'ADMIN', active: true } })) {
          await queueEmail(tx, 'overdue_admin', { key: `turn-overdue:${turn.id}:${deadline}:${admin.id}`, to: { email: admin.email, name: admin.name }, vars: { ...vars, employee_name: turn.author.fullName } });
        }
      });
    }
  }
}
