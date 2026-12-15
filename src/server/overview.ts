import { db } from './db';
import { readyOrders } from './exports';

export async function overview() {
  const now = new Date();
  const [rostered, registered, requests, pendingTurns, overdue, review, approved, waiting, ready, revised, failedEmail, orders] = await Promise.all([
    db.employee.count({ where: { active: true } }),
    db.employee.count({ where: { active: true, registeredAt: { not: null } } }),
    db.teamRequest.count({ where: { status: 'PENDING' } }),
    db.chainTurn.count({ where: { status: { in: ['OPEN', 'PENDING'] }, chain: { status: 'ACTIVE' } } }),
    db.chainTurn.findMany({ where: { status: 'OPEN', chain: { status: 'ACTIVE' }, deadlineAt: { lt: now } }, include: { author: true, recipient: true, chain: { include: { team: true } } }, orderBy: { deadlineAt: 'asc' } }),
    db.designSet.count({ where: { OR: [{ status: 'DRAFT' }, { feedbackChanged: true }] } }),
    db.designSet.count({ where: { status: 'APPROVED' } }),
    db.designSet.count({ where: { status: 'RELEASED', employee: { order: null, active: true } } }),
    readyOrders(),
    db.shirtOrder.count({ where: { needsRevisedExport: true } }),
    db.emailMessage.count({ where: { status: 'FAILED', createdAt: { gt: new Date(now.getTime() - 7 * 86_400_000) } } }),
    db.shirtOrder.count(),
  ]);
  return { rostered, registered, requests, pendingTurns, overdue, review, approved, waiting, ready: ready.length, revised, failedEmail, orders };
}
