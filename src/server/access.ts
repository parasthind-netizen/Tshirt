import type { SessionUser } from './auth';
import { db } from './db';

/**
 * An employee can open an artwork revision of their own released designs, or one in their own order. Revisions before
 * the approved one stay open too, so a page that still shows them does not break when their designs are made again.
 * Newer ones, not approved yet, stay hidden.
 */
export async function findViewableRevision(user: SessionUser, revisionId: string) {
  const revision = await db.designRevision.findUnique({
    where: { id: revisionId },
    include: { design: { select: { set: { select: { employeeId: true, status: true } }, approvedRevision: { select: { number: true } } } } },
  });
  if (!revision || user.role === 'ADMIN') return revision;
  const own = revision.design.set.employeeId === user.employeeId;
  const shown = own && revision.design.set.status === 'RELEASED' && !!revision.design.approvedRevision && revision.number <= revision.design.approvedRevision.number;
  if (shown) return revision;
  const ordered = await db.orderRevision.count({ where: { designRevisionId: revisionId, order: { employeeId: user.employeeId ?? '' } } });
  return ordered ? revision : null;
}
