import { sheetSize } from './art/render';
import { formatWhen } from '@/lib/dates';
import { nameList, planStart, startRules, startView } from './chain-start';
import { parseQuestions } from './chains';
import { db } from './db';
import { noteState } from './notes';
import { selectionWindow } from './orders';
import { getSetting } from './settings';
import { readAsset } from './storage';

/** Before someone's chain starts: who in their team has registered, and what the team is waiting for. */
async function gathering(employeeId: string, teamId: string, timezone: string) {
  const [team, rules] = await Promise.all([db.team.findUniqueOrThrow({ where: { id: teamId }, select: startView }), startRules()]);
  const { state } = planStart(team, rules.startBy);
  const rank = (p: (typeof team.employees)[number]) => (p.id === employeeId ? 0 : p.registeredAt ? 1 : 2);
  const people = [...team.employees].sort((a, b) => rank(a) - rank(b)).map((p) => ({ id: p.id, name: p.fullName, registered: !!p.registeredAt }));
  const missing = people.filter((p) => !p.registered).map((p) => p.name);
  const here = people.length - missing.length;
  const mail = 'We’ll email you when it’s your turn.';
  const say = (lead: string, body: string, words: string | null = null) => ({ team: team.name, people, lead, body: `${body} ${mail}`, words });
  if (people.length < 2) return say(`${team.name} is your team.`, 'You’re the first one here. The feedback chain starts when your teammates have joined too.');
  if (state === 'busy') return say(`${team.name} is your team.`, 'Your team’s feedback chain is already under way. Your own round comes after it.');
  if (missing.length && state !== 'ready') {
    const latest = rules.auto && rules.startBy && new Date(rules.startBy) > new Date() ? `, or ${formatWhen(rules.startBy, timezone)} at the latest` : '';
    return say(`Waiting for ${nameList(missing)} to register.`, `You’re done. ${here} of ${people.length} in ${team.name} ${here === 1 ? 'has' : 'have'} registered. The feedback chain starts once everyone has${latest}.`, missing.length === 1 ? `Waiting for ${missing[0].split(' ')[0]}` : `Waiting for ${missing.length} more`);
  }
  const soon = !rules.auto || state !== 'ready' || rules.when === 'after' ? 'The event team starts the feedback chain soon.' : rules.when === 'before' ? `The feedback chain starts ${formatWhen(rules.startsAt, timezone)}.` : 'The feedback chain starts in a moment.';
  return say(missing.length ? `${team.name} is ready to start.` : `Everyone in ${team.name} has registered.`, soon, 'Nearly there');
}

/**
 * Everything the portal shows, scoped to one employee. Feedback written about them is included only where everybody
 * chooses their own teammates, and only once enough of them have written.
 */
export async function portalState(employeeId: string) {
  const [event, { kind }, choice, employee] = await Promise.all([
    getSetting('event'), getSetting('method'), getSetting('shirtChoice'),
    db.employee.findUniqueOrThrow({
      where: { id: employeeId },
      include: {
        team: true, department: true, teamRequests: { where: { status: 'PENDING' } },
        designSet: { include: { designs: { orderBy: { slot: 'asc' }, include: { approvedRevision: { select: { id: true, number: true, spec: true } } } } } },
        order: { include: { revisions: { orderBy: { number: 'desc' }, take: 1 } } },
      },
    }),
  ]);
  const open = kind === 'open';
  const turn = await db.chainTurn.findFirst({
    where: { authorId: employeeId, status: { not: 'CANCELLED' }, chain: { ...(open ? { OR: [{ status: 'ACTIVE' }, { status: 'COMPLETE', designsGeneratedAt: null }] } : { status: { in: ['ACTIVE', 'COMPLETE'] } }), publishedAt: { gte: employee.enrolledAt } } }, orderBy: { chain: { publishedAt: 'desc' } },
    include: { recipient: true, feedback: { where: { current: true } }, chain: { include: { team: true, turns: { where: { status: { not: 'CANCELLED' } }, orderBy: { position: 'asc' }, include: { author: { select: { id: true, fullName: true } } } } } } },
  });
  const released = employee.designSet?.status === 'RELEASED' ? employee.designSet : null;
  const order = employee.order;
  return {
    event, employee, order, current: order?.revisions[0] ?? null,
    open, notes: open && !turn && employee.team ? await noteState(employeeId, employee.team.id) : null,
    gathering: !open && !turn && employee.team ? await gathering(employeeId, employee.team.id, event.timezone) : null,
    turn: turn && { ...turn, questions: parseQuestions(turn.chain.questions) },
    designs: released ? released.designs.filter((d) => d.approvedRevision).map((d) => ({ slot: d.slot, revisionId: d.approvedRevision!.id, photoBy: (d.approvedRevision!.spec as { photoBy?: string | null }).photoBy ?? null, wordsBy: (d.approvedRevision!.spec as { wordsBy?: string | null }).wordsBy ?? null })) : null,
    window: selectionWindow({ deadline: event.selectionDeadline, reopened: released?.selectionReopened ?? false, status: order?.status }),
    /** Whether they may upload a photo of their own to print instead. */
    photo: choice.photo && choice.ownPhoto && choice.designOpen,
  };
}
export type PortalState = Awaited<ReturnType<typeof portalState>>;

type Shirt = { hex: string; tone: 'DARK' | 'LIGHT' };

/** Dimensions frozen into the artwork when it was drawn, not today's print settings. */
export async function frozenSizes(revisionId: string) {
  const r = await db.designRevision.findUniqueOrThrow({ where: { id: revisionId } });
  const size = async (id: string) => sheetSize((await readAsset(id)).body);
  return { frontSize: await size(r.frontDarkId), backSize: await size(r.backDarkId) };
}

/** Addresses of one frozen revision for the 3D shirt and its flat stand-ins. The routes check who may open them. */
export async function shirtArt(revisionId: string, { hex, tone }: Shirt) {
  const colour = hex.toLowerCase();
  return {
    colour,
    art: { front: `/api/art/${revisionId}/front?tone=${tone}`, back: `/api/art/${revisionId}/back?tone=${tone}`, ...(await frozenSizes(revisionId)) },
    mockups: { front: `/api/mockup/${revisionId}/front?colour=${colour.slice(1)}`, back: `/api/mockup/${revisionId}/back?colour=${colour.slice(1)}` },
  };
}
