import { sheetSize } from './art/render';
import { parseQuestions } from './chains';
import { db } from './db';
import { selectionWindow } from './orders';
import { getSetting } from './settings';
import { readAsset } from './storage';

/** Everything the portal shows, scoped to one employee. Never includes feedback written about them. */
export async function portalState(employeeId: string) {
  const [event, employee] = await Promise.all([
    getSetting('event'),
    db.employee.findUniqueOrThrow({
      where: { id: employeeId },
      include: {
        team: true, department: true, teamRequests: { where: { status: 'PENDING' } },
        designSet: { include: { designs: { orderBy: { slot: 'asc' }, include: { approvedRevision: { select: { id: true, number: true } } } } } },
        order: { include: { revisions: { orderBy: { number: 'desc' }, take: 1 } } },
      },
    }),
  ]);
  const turn = await db.chainTurn.findFirst({
    where: { authorId: employeeId, status: { not: 'CANCELLED' }, chain: { status: { in: ['ACTIVE', 'COMPLETE'] }, publishedAt: { gte: employee.enrolledAt } } }, orderBy: { chain: { publishedAt: 'desc' } },
    include: { recipient: true, feedback: { where: { current: true } }, chain: { include: { team: true, turns: { where: { status: { not: 'CANCELLED' } }, orderBy: { position: 'asc' }, include: { author: { select: { id: true, fullName: true } } } } } } },
  });
  const released = employee.designSet?.status === 'RELEASED' ? employee.designSet : null;
  const order = employee.order;
  return {
    event, employee, order, current: order?.revisions[0] ?? null,
    turn: turn && { ...turn, questions: parseQuestions(turn.chain.questions) },
    designs: released ? released.designs.filter((d) => d.approvedRevision).map((d) => ({ slot: d.slot, revisionId: d.approvedRevision!.id })) : null,
    window: selectionWindow({ deadline: event.selectionDeadline, reopened: released?.selectionReopened ?? false, status: order?.status }),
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
