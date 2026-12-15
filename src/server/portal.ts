import { parseQuestions } from './chains';
import { db } from './db';
import { selectionWindow } from './orders';
import { getSetting } from './settings';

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
    where: { authorId: employeeId, status: { not: 'CANCELLED' }, chain: { status: { in: ['ACTIVE', 'COMPLETE'] } } }, orderBy: { chain: { publishedAt: 'desc' } },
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
