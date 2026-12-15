import { asJson, type Db } from './db';

export type Actor = { id?: string | null; name: string };
export const SYSTEM: Actor = { name: 'System' };

type Entry = {
  action: string;
  summary: string;
  employeeId?: string | null;
  entity?: [type: string, id: string];
  before?: unknown;
  after?: unknown;
};

/**
 * Append-only audit trail. Callers must never pass OTP values, SMTP credentials,
 * or raw feedback answers in `before`, `after` or `summary`.
 */
export async function log(db: Db, actor: Actor, entry: Entry) {
  await db.activity.create({
    data: {
      actorId: actor.id ?? null,
      actorName: actor.name,
      action: entry.action,
      summary: entry.summary,
      employeeId: entry.employeeId ?? null,
      entityType: entry.entity?.[0],
      entityId: entry.entity?.[1],
      before: entry.before === undefined ? undefined : asJson(entry.before),
      after: entry.after === undefined ? undefined : asJson(entry.after),
    },
  });
}

/** Only the keys whose values differ, so the timeline shows what changed and nothing else. */
export function diff<T extends Record<string, unknown>>(before: T, after: T) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k] ?? null;
      a[k] = after[k] ?? null;
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}
