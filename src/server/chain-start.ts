import { SYSTEM, type Actor, log } from './activity';
import { publishIn, shuffle } from './chains';
import { db, isUniqueViolation, type Prisma } from './db';
import { getSetting } from './settings';
import { eventPhase } from '@/lib/dates';

/** Chains that start by themselves, so that nobody has to set one up for each team. */
export const startView = {
  id: true, name: true, chainsHeld: true,
  employees: { where: { active: true }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, registeredAt: true, designSet: { select: { id: true } } } },
  chains: { where: { status: { not: 'CANCELLED' } }, select: { id: true, status: true, memberOrder: true, createdAt: true, designsGeneratedAt: true } },
} satisfies Prisma.TeamSelect;
type Team = Prisma.TeamGetPayload<{ select: typeof startView }>;

export type Start =
  | { state: 'ready'; order: string[]; draft: string | null }
  | { state: 'waiting'; names: string[] }
  /** busy: a chain is under way. held: an admin cancelled it. yours: a draft an admin is working on. small: fewer than two people. done: nobody needs one. */
  | { state: 'busy' | 'held' | 'yours' | 'small' | 'done' };

/** What should happen to this team now. `startBy` is when it stops waiting for people who have not registered. */
export function planStart(team: Team, startBy: string | null, now = new Date()): Start {
  if (team.chains.some((c) => c.status === 'SCHEDULED' || c.status === 'ACTIVE' || (c.status === 'COMPLETE' && !c.designsGeneratedAt))) return { state: 'busy' };
  if (team.chainsHeld) return { state: 'held' };
  const draft = team.chains.find((c) => c.status === 'DRAFT');
  const people = draft ? draft.memberOrder.flatMap((id) => team.employees.find((e) => e.id === id) ?? []) : team.employees;
  if (people.length < 2) return { state: 'small' };
  const here = people.filter((p) => p.registeredAt);
  const missing = people.filter((p) => !p.registeredAt);
  const waiting: Start = { state: 'waiting', names: missing.map((p) => p.fullName) };
  const limit = startBy ? new Date(startBy) : null;
  if (missing.length && (!limit || limit > now || here.length < 2)) return waiting;
  const ready = (order: typeof people): Start => ({ state: 'ready', order: order.map((p) => p.id), draft: draft?.id ?? null });
  // A draft starts when something it was waiting for happens. One that was complete from the beginning is an admin's work in progress.
  if (draft) return here.some((p) => p.registeredAt! > draft.createdAt) || (missing.length && limit! > draft.createdAt) ? ready(here) : { state: 'yours' };
  const fresh = here.filter((p) => !p.designSet);
  if (!fresh.length) return missing.length ? waiting : { state: 'done' };
  if (fresh.length >= 2) return ready(shuffle(fresh));
  // Someone who joined late, or started over alone, needs one partner. The rest of the team is left in peace.
  return ready(shuffle([fresh[0], shuffle(here.filter((p) => p !== fresh[0]))[0]]));
}

const list = new Intl.ListFormat('en');
/** “Asha, Rohan, Meera, and 5 more” */
export const nameList = (names: string[]) => list.format(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);

/** The dates of the event, if they are set, also hold for chains. */
export async function startRules(now = new Date()) {
  const [{ auto, startBy }, event, { kind }] = await Promise.all([getSetting('chains'), getSetting('event'), getSetting('method')]);
  return { auto, startBy, startsAt: event.startsAt, when: eventPhase(event, now), chains: kind === 'chain' } as const;
}

/** Worker duty: start the chain of every team that is ready. */
export async function startChains(now = new Date()) {
  const { auto, startBy, when, chains } = await startRules(now);
  if (!auto || !chains || when !== 'during') return 0;
  let started = 0;
  for (const team of await db.team.findMany({ where: { archived: false, chainsHeld: false, employees: { some: { active: true, registeredAt: { not: null } } } }, select: startView })) {
    if (planStart(team, startBy, now).state !== 'ready') continue;
    try {
      if (await start(team.id, startBy, now)) started++;
    } catch (error) {
      // An admin was quicker, or something is wrong with this team. The others go on, and this one is tried again.
      if (!isUniqueViolation(error)) console.error(`[worker] chain for team ${team.id} could not start`, error);
    }
  }
  return started;
}

async function start(teamId: string, startBy: string | null, now: Date) {
  const { turnDurationMinutes } = await getSetting('feedback');
  return db.$transaction(async (tx) => {
    // Nobody may start over, leave or edit the draft while this is decided. Same order of locks as resetPeople.
    await tx.$queryRaw`SELECT id FROM "Team" WHERE id = ${teamId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Chain" WHERE "teamId" = ${teamId} AND status = 'DRAFT' FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE "teamId" = ${teamId} ORDER BY id FOR UPDATE`;
    const plan = planStart(await tx.team.findUniqueOrThrow({ where: { id: teamId }, select: startView }), startBy, now);
    if (plan.state !== 'ready') return false;
    const chain = plan.draft
      ? await tx.chain.update({ where: { id: plan.draft }, data: { memberOrder: plan.order } })
      : await tx.chain.create({ data: { teamId, turnDurationMinutes, memberOrder: plan.order } });
    await publishIn(tx, SYSTEM, chain.id);
    return true;
  });
}

/** Let a team start by itself again after its chain was cancelled. */
export async function releaseTeam(actor: Actor, teamId: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.team.updateMany({ where: { id: teamId, chainsHeld: true }, data: { chainsHeld: false } });
    if (!count) return;
    const { name } = await tx.team.findUniqueOrThrow({ where: { id: teamId } });
    await log(tx, actor, { action: 'chain.allowed', summary: `Let the ${name} chain start by itself again`, entity: ['Team', teamId] });
  });
}
