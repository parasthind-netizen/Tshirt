import type { SessionUser } from './auth';
import { db } from './db';

/** An employee can open an artwork revision only if it was released to them or is in their own order. */
export async function findViewableRevision(user: SessionUser, revisionId: string) {
  const own = { set: { employeeId: user.employeeId ?? '', status: 'RELEASED' as const } };
  return db.designRevision.findFirst({
    where: {
      id: revisionId,
      ...(user.role === 'ADMIN' ? {} : {
        OR: [{ approvedFor: own }, { orderRevisions: { some: { order: { employeeId: user.employeeId ?? '' } } } }],
      }),
    },
  });
}
