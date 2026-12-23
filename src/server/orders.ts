import type { OrderStatus } from '@/generated/prisma/client';
import { z } from 'zod';
import { HEX } from '@/lib/colour';
import { OWN_SLOT, PHOTO_SLOT, WORDS_SLOT, designName, isExtra } from '@/lib/design-spec';
import { diff, log, type Actor } from './activity';
import { db, type Db, type Tx } from './db';
import { queueEmail } from './email';
import { AppError } from './errors';
import { getSetting } from './settings';

export const STATUS_LABEL: Record<OrderStatus, string> = { SUBMITTED: 'Submitted', EXPORTED: 'Exported', ORDERED: 'Ordered', RECEIVED: 'Received', HANDED_OVER: 'Handed over' };

type WindowInput = { deadline: string | null; reopened: boolean; status?: OrderStatus };

/** Whether an employee may submit or change a selection right now. */
export function selectionWindow({ deadline, reopened, status }: WindowInput) {
  if (reopened) return { open: true, reason: null };
  if (status && status !== 'SUBMITTED' && status !== 'EXPORTED') return { open: false, reason: 'Your shirt has been ordered from the printer, so it can no longer be changed here.' };
  if (deadline && new Date(deadline) <= new Date()) return { open: false, reason: 'Selections have closed. Ask the event team if you need a change.' };
  return { open: true, reason: null };
}

const describe = (r: { designSlot: number; shirtType: string; size: string; colourName: string }) =>
  [designName(r.designSlot), r.shirtType, `size ${r.size}`, r.colourName].filter(Boolean).join(', ');

/** Defaults and locks, resolved against what is on offer now. A default that was switched off falls back to the first option. */
export async function shirtChoices(client: Db = db) {
  const choice = await getSetting('shirtChoice', client);
  const [sizes, colours, types] = [
    await client.shirtSize.findMany({ where: { active: true }, orderBy: { sort: 'asc' } }), await client.shirtColour.findMany({ where: { active: true }, orderBy: { sort: 'asc' } }), await client.shirtType.findMany({ where: { active: true }, orderBy: { sort: 'asc' } }),
  ];
  const resolve = <T extends { id: string }>(list: T[], id: string | null, open: boolean) => {
    const chosen = list.find((x) => x.id === id) ?? (open ? undefined : list[0]);
    return { list: open || !chosen ? list : [chosen], defaultId: chosen?.id ?? null };
  };
  return { sizes, colours: resolve(colours, choice.colourId, choice.colourOpen), types: resolve(types, choice.typeId, choice.typeOpen), slot: choice.slot, designOpen: choice.designOpen, photo: choice.photo && choice.designOpen, ownPhoto: choice.photo && choice.ownPhoto && choice.designOpen, words: choice.words && choice.designOpen, own: choice.own && choice.designOpen };
}

export async function submitSelection(user: { id: string; name: string; employeeId: string }, input: { designRevisionId: string; sizeId: string; colourId: string; typeId: string }) {
  return db.$transaction(async (tx) => {
    const actor = { id: user.id, name: user.name };
    await tx.$queryRaw`SELECT id FROM "DesignSet" WHERE "employeeId" = ${user.employeeId} FOR UPDATE`;
    const set = await tx.designSet.findUnique({ where: { employeeId: user.employeeId }, include: { designs: true } });
    if (set?.status !== 'RELEASED') throw new AppError('Your designs are not ready yet.');
    const design = set.designs.find((d) => d.approvedRevisionId === input.designRevisionId);
    if (!design) throw new AppError('This design was updated while you were choosing. Refresh to see the latest version.');
    const offer = await shirtChoices(tx);
    const allowed = design.slot === PHOTO_SLOT ? offer.ownPhoto : design.slot === WORDS_SLOT ? offer.words : design.slot === OWN_SLOT ? offer.own : isExtra(design.slot) ? offer.photo : offer.designOpen || design.slot === offer.slot;
    const what = design.slot === WORDS_SLOT ? 'printing a teammate’s words' : design.slot === OWN_SLOT ? 'making your own design' : 'photo T-shirts';
    if (!allowed) throw new AppError(isExtra(design.slot) ? `The event team has switched ${what} off. Choose one of your designs.` : 'The event team has set one design for everyone. Refresh to see it.');
    const size = offer.sizes.find((s) => s.id === input.sizeId);
    const colour = offer.colours.list.find((c) => c.id === input.colourId);
    const type = offer.types.list.find((t) => t.id === input.typeId);
    const [event, existing] = [
      await getSetting('event', tx), await tx.shirtOrder.findUnique({ where: { employeeId: user.employeeId }, include: { revisions: { orderBy: { number: 'desc' } } } }),
    ];
    if (!size || !colour || !type) throw new AppError('That size, colour or shirt type is not on offer any more. Refresh and choose again.');
    const window = selectionWindow({ deadline: event.selectionDeadline, reopened: set.selectionReopened, status: existing?.status });
    if (!window.open) throw new AppError(window.reason!);

    const choice = { designSlot: design.slot, designRevisionId: input.designRevisionId, shirtType: type.name, size: size.label, colourName: colour.name, colourHex: colour.hex, tone: colour.tone };
    const previous = existing?.revisions[0];
    const same = previous && previous.designRevisionId === choice.designRevisionId && previous.shirtType === choice.shirtType && previous.size === choice.size && previous.colourName === choice.colourName && previous.colourHex === choice.colourHex;
    if (existing && same) {
      // A repeat click or an unchanged resubmission never creates a second order revision.
      if (set.selectionReopened) {
        await tx.designSet.update({ where: { id: set.id }, data: { selectionReopened: false } });
        await log(tx, actor, { action: 'order.confirmed', summary: 'Kept the same shirt after the selection was reopened', employeeId: user.employeeId, entity: ['ShirtOrder', existing.id] });
      }
      return { reference: existing.reference };
    }
    let order;
    if (existing) {
      const exported = await tx.exportItem.count({ where: { orderRevision: { orderId: existing.id }, batch: { status: { not: 'FAILED' } } } });
      order = await tx.shirtOrder.update({ where: { id: existing.id }, data: { status: 'SUBMITTED', currentRevision: { increment: 1 }, needsRevisedExport: exported > 0 } });
    } else {
      const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval(pg_get_serial_sequence('"ShirtOrder"', 'number')) AS n`;
      order = await tx.shirtOrder.create({ data: { number: Number(n), reference: `TS-${String(n).padStart(4, '0')}`, employeeId: user.employeeId } });
    }
    const revision = await tx.orderRevision.create({ data: { orderId: order.id, number: order.currentRevision, ...choice } });
    await tx.designSet.update({ where: { id: set.id }, data: { selectionReopened: false } });
    const summary = (r: typeof choice) => ({ design: r.designSlot, type: r.shirtType, size: r.size, colour: r.colourName });
    await log(tx, actor, {
      action: existing ? 'order.changed' : 'order.submitted', summary: `${existing ? 'Changed their shirt to' : 'Chose'} ${describe(choice)} (${order.reference})`, employeeId: user.employeeId, entity: ['ShirtOrder', order.id],
      before: previous && { design: previous.designSlot, type: previous.shirtType, size: previous.size, colour: previous.colourName }, after: summary(choice),
    });
    await queueEmail(tx, 'shirt_submitted', { key: `shirt-submitted:${order.id}:${order.currentRevision}`, employeeId: user.employeeId, vars: { order_reference: order.reference, shirt_summary: describe(choice) }, shirts: `order_${revision.id}` });
    return { reference: order.reference };
  });
}

export async function reopenImpact(setId: string) {
  const set = await db.designSet.findUniqueOrThrow({ where: { id: setId }, include: { employee: { include: { order: true } } } });
  const order = set.employee.order;
  if (!order) return ['They can choose a shirt even though the deadline has passed.'];
  const notes = [`${set.employee.fullName} can replace order ${order.reference}. The current version stays on record and valid until they submit a new one.`];
  if (order.status !== 'SUBMITTED') notes.push(`This order is already ${STATUS_LABEL[order.status].toLowerCase()}. If they change it, it returns to Submitted and is flagged for a revised export. Tell the vendor to expect a replacement.`);
  return notes;
}

export async function setSelectionReopened(actor: Actor, setId: string, reopened: boolean) {
  await db.$transaction(async (tx) => {
    const set = await tx.designSet.findUniqueOrThrow({ where: { id: setId } });
    if (set.status !== 'RELEASED') throw new AppError('Release the designs first.');
    if (set.selectionReopened === reopened) return;
    await tx.designSet.update({ where: { id: setId }, data: { selectionReopened: reopened } });
    await log(tx, actor, { action: reopened ? 'order.reopened' : 'order.reopen_withdrawn', summary: reopened ? 'Reopened the shirt selection' : 'Closed the reopened selection', employeeId: set.employeeId, entity: ['DesignSet', setId] });
  });
}

export async function setOrderStatus(actor: Actor, ids: string[], status: OrderStatus) {
  await db.$transaction(async (tx) => {
    const orders = await tx.shirtOrder.findMany({ where: { id: { in: ids } } });
    if (!orders.length) throw new AppError('Select at least one order.');
    if (status === 'SUBMITTED' || status === 'EXPORTED') throw new AppError('Orders move to Exported when a vendor ZIP is created.');
    const blocked = orders.filter((o) => o.status === 'SUBMITTED' || o.needsRevisedExport);
    if (blocked.length) throw new AppError(`Export ${blocked.map((o) => o.reference).join(', ')} before updating fulfilment.`);
    for (const order of orders) {
      if (order.status === status) continue;
      await tx.shirtOrder.update({ where: { id: order.id }, data: { status } });
      if (status === 'RECEIVED') {
        const revision = await tx.orderRevision.findFirstOrThrow({ where: { orderId: order.id }, orderBy: { number: 'desc' } });
        await queueEmail(tx, 'shirt_received', { key: `shirt-received:${order.id}:${order.currentRevision}`, employeeId: order.employeeId, vars: { order_reference: order.reference, shirt_summary: describe(revision) }, shirts: `order_${revision.id}` });
      }
      await log(tx, actor, { action: 'order.status', summary: `${order.reference} marked ${STATUS_LABEL[status].toLowerCase()}`, employeeId: order.employeeId, entity: ['ShirtOrder', order.id], before: { status: STATUS_LABEL[order.status] }, after: { status: STATUS_LABEL[status] } });
    }
  });
}

/** Record that the reveal was watched, at most once per order revision per hour. */
export async function logReveal(user: { id: string; name: string; employeeId: string }, mode: '3d' | 'static') {
  const recent = await db.activity.findFirst({ where: { employeeId: user.employeeId, action: 'reveal.played', at: { gt: new Date(Date.now() - 3_600_000) } }, orderBy: { at: 'desc' } });
  const order = await db.shirtOrder.findUnique({ where: { employeeId: user.employeeId } });
  if (!order || (recent && (recent.after as { revision?: number } | null)?.revision === order.currentRevision)) return;
  await log(db, user, { action: 'reveal.played', summary: mode === '3d' ? 'Played the 3D reveal' : 'Viewed the static reveal', employeeId: user.employeeId, entity: ['ShirtOrder', order.id], after: { mode, revision: order.currentRevision } });
}

// ── Shirt options ──

const optionsInput = z.object({
  sizes: z.array(z.object({ id: z.string().optional(), label: z.string().trim().min(1, 'Name every size').max(20), active: z.boolean() })).min(1, 'Keep at least one size').max(30),
  types: z.array(z.object({ id: z.string().optional(), name: z.string().trim().min(1, 'Name every shirt type').max(40), active: z.boolean() })).min(1, 'Keep at least one shirt type').max(20),
  colours: z.array(z.object({ id: z.string().optional(), name: z.string().trim().min(1, 'Name every colour').max(40), hex: z.string().regex(HEX, 'Use a 6-digit hex colour'), tone: z.enum(['DARK', 'LIGHT']), active: z.boolean() })).min(1, 'Keep at least one colour').max(30),
});
export type ShirtOptions = z.input<typeof optionsInput>;

const readOptions = async (tx: Tx) => ({
  sizes: (await tx.shirtSize.findMany({ orderBy: { sort: 'asc' } })).map((s) => `${s.label}${s.active ? '' : ' (off)'}`),
  types: (await tx.shirtType.findMany({ orderBy: { sort: 'asc' } })).map((t) => `${t.name}${t.active ? '' : ' (off)'}`),
  colours: (await tx.shirtColour.findMany({ orderBy: { sort: 'asc' } })).map((c) => `${c.name} ${c.hex} ${c.tone.toLowerCase()}${c.active ? '' : ' (off)'}`),
});

/** Options are switched off rather than deleted. Submitted orders hold their own copy of the labels. */
export async function saveShirtOptions(actor: Actor, raw: ShirtOptions) {
  const input = optionsInput.parse(raw);
  for (const list of [input.sizes.map((s) => s.label), input.colours.map((c) => c.name), input.types.map((t) => t.name)]) {
    if (new Set(list.map((v) => v.toLowerCase())).size !== list.length) throw new AppError('Each size, colour and shirt type needs a different name.');
  }
  if (!input.sizes.some((s) => s.active) || !input.colours.some((c) => c.active) || !input.types.some((t) => t.active)) throw new AppError('Keep at least one size, one colour and one shirt type switched on.');
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('shirt-options'))`;
    const before = await readOptions(tx);
    const keep = (items: { id?: string }[]) => items.flatMap((i) => (i.id ? [i.id] : []));
    await tx.shirtSize.deleteMany({ where: { id: { notIn: keep(input.sizes) } } });
    await tx.shirtType.deleteMany({ where: { id: { notIn: keep(input.types) } } });
    await tx.shirtColour.deleteMany({ where: { id: { notIn: keep(input.colours) } } });
    for (const [sort, { id, ...data }] of input.sizes.entries()) await (id ? tx.shirtSize.update({ where: { id }, data: { ...data, sort } }) : tx.shirtSize.create({ data: { ...data, sort } }));
    for (const [sort, { id, ...data }] of input.types.entries()) await (id ? tx.shirtType.update({ where: { id }, data: { ...data, sort } }) : tx.shirtType.create({ data: { ...data, sort } }));
    for (const [sort, { id, ...data }] of input.colours.entries()) await (id ? tx.shirtColour.update({ where: { id }, data: { ...data, sort } }) : tx.shirtColour.create({ data: { ...data, sort } }));
    const change = diff(before, await readOptions(tx));
    if (change.changed) await log(tx, actor, { action: 'settings.shirt_options', summary: 'Updated shirt types, sizes and colours', before: change.before, after: change.after });
  });
}

export async function remindSelections(now = new Date()) {
  const [{ selectionDeadline }, { selectionReminderHoursBefore }] = await Promise.all([getSetting('event'), getSetting('feedback')]);
  if (!selectionDeadline) return;
  const deadline = new Date(selectionDeadline).getTime();
  if (deadline <= now.getTime()) return;
  const due = [...selectionReminderHoursBefore].sort((a, b) => a - b).find((h) => deadline - h * 3_600_000 <= now.getTime());
  if (!due) return;
  const waiting = await db.designSet.findMany({ where: { status: 'RELEASED', releasedAt: { lt: new Date(deadline - due * 3_600_000) }, employee: { order: null, active: true } } });
  for (const set of waiting) await queueEmail(db, 'selection_reminder', { key: `selection-reminder:${set.employeeId}:${deadline}:${due}`, employeeId: set.employeeId });
}
