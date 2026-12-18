import { db } from './db';
import { AppError } from './errors';

/** Sliding-window limit. Returns silently when allowed and throws a readable error when not. */
export async function rateLimit(key: string, max: number, windowMinutes: number, message = 'Too many attempts. Wait a few minutes and try again.') {
  const since = new Date(Date.now() - windowMinutes * 60_000);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'rate:' + key}))`;
    if ((await tx.rateEvent.count({ where: { key, createdAt: { gt: since } } })) >= max) throw new AppError(message);
    await tx.rateEvent.create({ data: { key } });
  });
}
