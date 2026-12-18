import { PHOTO_SLOT } from '@/lib/design-spec';
import { log, type Actor } from './activity';
import { db, Prisma, type Db, type Tx } from './db';
import { AppError } from './errors';
import { filesOf, forget } from './photos';
import { getSetting } from './settings';
import { employeeSnapshot } from './teams';

export type ResetMode = 'reenroll' | 'delete';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const some = (names: string[], limit = 6) => `${names.slice(0, limit).join(', ')}${names.length > limit ? ` and ${names.length - limit} more` : ''}`;

async function load(client: Db, ids: string[]) {
  const people = await client.employee.findMany({
    where: { id: { in: ids }, deletedAt: null }, orderBy: { fullName: 'asc' },
    include: { user: true, team: true, designSet: true, order: { include: { revisions: { include: { exports: { include: { batch: true } } } } } } },
  });
  if (!people.length) throw new AppError('Select at least one person. If you did, someone may have deleted them already.');
  const found = people.map((p) => p.id);
  const chains = await client.chain.findMany({
    where: { OR: [{ turns: { some: { OR: [{ authorId: { in: found } }, { recipientId: { in: found } }] } } }, { memberOrder: { hasSome: found } }] },
    include: { team: true, turns: { where: { status: { not: 'CANCELLED' } }, include: { author: true } } }, orderBy: { id: 'asc' },
  });
  return { people, ids: found, chains };
}

/** What starting someone over, or deleting them, will do to them and to their teammates. Shown before anything happens. */
export async function resetImpact(rawIds: string[], mode: ResetMode) {
  const { people, ids, chains } = await load(db, rawIds);
  const notes: string[] = [];
  const who = people.length === 1 ? people[0].fullName : plural(people.length, 'person', 'people');
  notes.push(mode === 'delete'
    ? `${who} will be removed from the roster and can no longer sign in. To bring someone back, add or import them again.`
    : `${who} will be signed out and must register again with an email code, then take part from the beginning.`);
  const orders = people.flatMap((p) => p.order ?? []);
  const sets = people.filter((p) => p.designSet).length;
  if (sets || orders.length) notes.push(`${[sets && plural(sets, 'set of designs', 'sets of designs'), orders.length && `${plural(orders.length, 'shirt order')} (${some(orders.map((o) => o.reference))})`].filter(Boolean).join(' and ')} will be deleted.`);
  const gone = orders.filter((o) => o.status !== 'SUBMITTED' || o.revisions.some((r) => r.exports.length));
  if (gone.length) notes.push(`The vendor already has ${some(gone.map((o) => o.reference))}. Tell them not to print ${gone.length === 1 ? 'it' : 'them'}.`);
  for (const chain of chains.filter((c) => c.status === 'ACTIVE')) {
    const others = chain.turns.filter((t) => !ids.includes(t.authorId));
    const wrote = others.filter((t) => t.status === 'SUBMITTED');
    notes.push(`The running ${chain.team.name} chain is cancelled for the whole team.${wrote.length ? ` ${some(wrote.map((t) => t.author.fullName))} will have to write again.` : ''}`);
  }
  const teams = [...new Set(people.flatMap((p) => (p.team ? [p.team.name] : [])))];
  const [{ auto }, { kind }] = await Promise.all([getSetting('chains'), getSetting('method')]);
  if (kind === 'open' && mode === 'reenroll' && teams.length) notes.push('What was written about them so far no longer counts for their T-shirt. They write to their teammates again, and teammates can write to them again.');
  const chained = kind === 'chain' && teams.length > 0;
  if (chained && auto && (mode === 'reenroll' || chains.some((c) => c.status === 'ACTIVE'))) notes.push(`A new feedback chain starts by itself once everyone in ${some(teams)} has registered.`);
  else if (chained && mode === 'reenroll') notes.push(`Afterwards, set up a new feedback chain for ${some(teams)} under Feedback Chains.`);
  if (chains.some((c) => c.status === 'COMPLETE' && c.turns.some((t) => !ids.includes(t.authorId)))) notes.push('Teammates who are not selected keep their own designs and orders.');
  return notes;
}

/**
 * Start people over, or delete them. Teammates keep designs and orders made from words these people wrote,
 * so that feedback stays until nobody depends on it any more.
 */
export async function resetPeople(actor: Actor, rawIds: string[], mode: ResetMode) {
  const { count, photos } = await db.$transaction(async (tx) => {
    const before = await load(tx, rawIds);
    // Same order as everywhere else: chains first, then people. Read again once nothing can move.
    if (before.chains.length) await tx.$queryRaw`SELECT id FROM "Chain" WHERE id IN (${Prisma.join(before.chains.map((c) => c.id))}) ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id IN (${Prisma.join(before.ids)}) ORDER BY id FOR UPDATE`;
    const { people, ids, chains } = await load(tx, rawIds);
    if (await tx.exportItem.count({ where: { orderRevision: { order: { employeeId: { in: ids } } }, batch: { status: { in: ['QUEUED', 'BUILDING'] } } } })) {
      throw new AppError('A vendor export with one of these shirts is being built right now. Try again in a minute.');
    }
    const now = new Date();
    const snapshots = new Map<string, unknown>();
    for (const p of people) snapshots.set(p.id, { ...(await employeeSnapshot(tx, p.id)), order: p.order?.reference ?? null });

    // Orders and designs.
    const items = { orderRevision: { order: { employeeId: { in: ids } } } };
    const batches = (await tx.exportItem.findMany({ where: items, select: { batchId: true } })).map((i) => i.batchId);
    await tx.exportItem.deleteMany({ where: items });
    await tx.exportBatch.deleteMany({ where: { id: { in: batches }, items: { none: {} } } });
    await tx.shirtOrder.deleteMany({ where: { employeeId: { in: ids } } });
    // Photos they uploaded go for good once the transaction is through.
    const photos = await filesOf(tx, { design: { slot: { gte: PHOTO_SLOT }, set: { employeeId: { in: ids } } } });
    await tx.designSet.deleteMany({ where: { employeeId: { in: ids } } });

    // Accounts. An admin keeps admin access and only loses the employee side.
    await tx.user.updateMany({ where: { employeeId: { in: ids }, role: 'ADMIN' }, data: { employeeId: null } });
    await tx.user.deleteMany({ where: { employeeId: { in: ids } } });
    await tx.otpCode.deleteMany({ where: { email: { in: people.map((p) => p.email) }, purpose: { in: ['LOGIN', 'REGISTRATION'] } } });
    await tx.teamRequest.deleteMany({ where: { employeeId: { in: ids } } });
    // Keep the delivery log, but let the same emails be sent again the second time round.
    await tx.emailMessage.updateMany({ where: { employeeId: { in: ids }, status: 'QUEUED' }, data: { status: 'SKIPPED', lastError: mode === 'delete' ? 'The person was deleted' : 'The person was re-enrolled' } });
    await tx.$executeRaw`UPDATE "EmailMessage" SET "dedupeKey" = "dedupeKey" || ${`:before:${now.getTime()}`} WHERE "employeeId" IN (${Prisma.join(ids)})`;
    await tx.employee.updateMany({ where: { id: { in: ids } }, data: { registeredAt: null, enrolledAt: now } });
    // Starting over includes the chain, also where an admin had cancelled it.
    if (mode === 'reenroll') await tx.team.updateMany({ where: { id: { in: people.flatMap((p) => p.teamId ?? []) } }, data: { chainsHeld: false } });

    if (mode === 'delete') {
      // What was written about them goes with them. What they wrote stays only where a teammate still counts on it.
      await tx.feedback.deleteMany({ where: { turnId: null, recipientId: { in: ids } } });
      await tx.$executeRaw`DELETE FROM "Feedback" f USING "Employee" r WHERE r.id = f."recipientId" AND f."turnId" IS NULL AND f."authorId" IN (${Prisma.join(ids)}) AND (NOT f.current OR f."submittedAt" < r."enrolledAt")`;
    }
    for (const chain of chains) {
      if (chain.status === 'DRAFT' || chain.status === 'SCHEDULED') {
        if (mode !== 'delete') continue;
        const memberOrder = chain.memberOrder.filter((id) => !ids.includes(id));
        await tx.chain.update({ where: { id: chain.id }, data: { memberOrder, ...(memberOrder.length < 2 ? { status: 'DRAFT', scheduledAt: null } : {}) } });
        continue;
      }
      if (chain.status === 'ACTIVE') {
        await tx.chainTurn.updateMany({ where: { chainId: chain.id, status: { in: ['OPEN', 'PENDING'] } }, data: { status: 'CANCELLED' } });
        await tx.chain.update({ where: { id: chain.id }, data: { status: 'CANCELLED' } });
        await log(tx, actor, { action: 'chain.cancelled', summary: `Cancelled the ${chain.team.name} chain because ${some(people.filter((p) => chain.memberOrder.includes(p.id)).map((p) => p.fullName))} ${mode === 'delete' ? 'left' : 'started over'}`, entity: ['Chain', chain.id], before: { status: 'ACTIVE' } });
      }
      await dropIfAbandoned(tx, chain.id);
    }

    for (const p of people) {
      if (mode === 'reenroll') {
        await log(tx, actor, { action: 'employee.reenrolled', summary: 'Re-enrolled: must register again and start from the beginning', employeeId: p.id, entity: ['Employee', p.id], before: snapshots.get(p.id), after: { registered: false, order: null } });
        continue;
      }
      const tied = (await tx.chainTurn.count({ where: { OR: [{ authorId: p.id }, { recipientId: p.id }] } })) + (await tx.feedback.count({ where: { OR: [{ authorId: p.id }, { recipientId: p.id }] } }));
      if (tied) {
        // A teammate's shirt still rests on this person's words. Keep an empty shell with nothing personal in it.
        await tx.employee.update({ where: { id: p.id }, data: { fullName: 'Deleted employee', email: `deleted-${p.id}@deleted.invalid`, employeeCode: null, teamId: null, departmentId: null, active: false, deletedAt: now } });
      } else await tx.employee.delete({ where: { id: p.id } });
      await log(tx, actor, { action: 'employee.deleted', summary: `Deleted ${p.fullName} from the roster`, entity: ['Employee', p.id] });
    }
    // Shells whose last tie has just gone.
    if (mode === 'delete') await tx.employee.deleteMany({ where: { deletedAt: { not: null }, ...untied } });
    return { count: people.length, photos };
  }, { timeout: 60_000 });
  await forget(photos).catch((error) => console.error('[people] photo files could not all be removed', error));
  return count;
}

const untied = { turnsGiven: { none: {} }, turnsReceived: { none: {} }, feedbackGiven: { none: {} }, feedbackReceived: { none: {} } };

/** A finished or cancelled chain that nobody uses any more is only test data. Remove it with its feedback. */
async function dropIfAbandoned(tx: Tx, chainId: string) {
  const chain = await tx.chain.findUniqueOrThrow({ where: { id: chainId }, include: { _count: { select: { designSets: true } }, turns: { include: { author: true, _count: { select: { feedback: true } } } } } });
  // A withdrawn turn that nobody wrote for gives its author no stake in the chain.
  const everyoneLeft = chain.turns.filter((t) => t.status !== 'CANCELLED' || t._count.feedback).every((t) => t.author.deletedAt || (chain.publishedAt && t.author.enrolledAt > chain.publishedAt));
  if (chain._count.designSets || !everyoneLeft) return;
  const people = [...new Set(chain.turns.flatMap((t) => [t.authorId, t.recipientId]))];
  await tx.feedback.deleteMany({ where: { turn: { chainId } } });
  await tx.chain.delete({ where: { id: chainId } });
  // Shells kept only for this chain can go too.
  await tx.employee.deleteMany({ where: { id: { in: people }, deletedAt: { not: null }, ...untied } });
}

/** Block or restore sign-in. Nothing else about the person changes. */
export async function setPeopleActive(actor: Actor, rawIds: string[], active: boolean) {
  return db.$transaction(async (tx) => {
    const people = await tx.employee.findMany({ where: { id: { in: rawIds }, deletedAt: null, active: !active } });
    for (const p of people) {
      await tx.employee.update({ where: { id: p.id }, data: { active } });
      if (!active) await tx.session.deleteMany({ where: { user: { employeeId: p.id, role: 'EMPLOYEE' } } });
      await log(tx, actor, { action: active ? 'roster.reactivated' : 'roster.deactivated', summary: active ? 'Account enabled' : 'Account disabled', employeeId: p.id, entity: ['Employee', p.id], before: { active: !active }, after: { active } });
    }
    return people.length;
  });
}
