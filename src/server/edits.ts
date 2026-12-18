import { eventPhase } from '@/lib/dates';
import { db, type Db } from './db';
import { firstName } from './email';
import { getSetting } from './settings';

/**
 * Feedback, and a photo sent with it, can be changed by whoever gave it until the person it is about submits their
 * T-shirt for printing: from then on the words and pictures on it are final. Gives the reason per person it is about,
 * or null while it can still be changed.
 */
export async function editLocks(recipients: { id: string; fullName: string }[], client: Db = db) {
  const [event, orders] = await Promise.all([
    getSetting('event', client),
    client.shirtOrder.findMany({ where: { employeeId: { in: recipients.map((r) => r.id) } }, select: { employeeId: true } }),
  ]);
  const ordered = new Set(orders.map((o) => o.employeeId));
  const reason = (recipient: { id: string; fullName: string }) =>
    eventPhase(event) === 'after' ? 'The event has ended, so feedback can no longer be changed.'
      : ordered.has(recipient.id) ? `${firstName(recipient.fullName)} has submitted their T-shirt for printing, so this is final now.`
        : null;
  return new Map(recipients.map((r) => [r.id, reason(r)]));
}

export const editLock = async (recipient: { id: string; fullName: string }, client: Db = db) => (await editLocks([recipient], client)).get(recipient.id) ?? null;
