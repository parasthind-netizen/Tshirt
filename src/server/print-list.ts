import { db } from './db';
import { revisionRef } from './exports';
import { STATUS_LABEL } from './orders';
import { toCsv } from './roster';

/** Everyone's final choice, newest first. This is for admins: it has names. The vendor ZIP does not. */
export async function printList(take?: number) {
  const orders = await db.shirtOrder.findMany({
    include: { employee: { include: { team: true, department: true } }, revisions: { orderBy: { number: 'desc' }, take: 1 } }, orderBy: { updatedAt: 'desc' }, take,
  });
  return orders.map((o) => {
    const r = o.revisions[0];
    return {
      id: o.id, reference: revisionRef(o.reference, r.number), employeeId: o.employeeId, name: o.employee.fullName, code: o.employee.employeeCode, team: o.employee.team?.name ?? '', department: o.employee.department?.name ?? '',
      slot: r.designSlot, revisionId: r.designRevisionId, type: r.shirtType, size: r.size, colour: r.colourName, hex: r.colourHex, status: STATUS_LABEL[o.status], submittedAt: r.submittedAt,
    };
  });
}

export const mockupUrl = (revisionId: string, side: 'front' | 'back', hex: string) => `/api/mockup/${revisionId}/${side}?colour=${hex.slice(1).toLowerCase()}`;

/** How many of each shirt to order, by type, colour and size. */
export async function printTotals() {
  const [list, sizes] = await Promise.all([printList(), db.shirtSize.findMany({ orderBy: { sort: 'asc' } })]);
  const order = new Map(sizes.map((s, i) => [s.label, i]));
  const groups = new Map<string, { type: string; colour: string; hex: string; sizes: Map<string, number>; total: number }>();
  for (const o of list) {
    const key = `${o.type}|${o.colour}`;
    const g = groups.get(key) ?? { type: o.type, colour: o.colour, hex: o.hex, sizes: new Map<string, number>(), total: 0 };
    g.sizes.set(o.size, (g.sizes.get(o.size) ?? 0) + 1);
    g.total++;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total).map((g) => ({ ...g, sizes: [...g.sizes].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99)) }));
}

export async function printListCsv() {
  const list = (await printList()).sort((a, b) => a.name.localeCompare(b.name));
  return toCsv([
    ['Employee', 'Employee ID', 'Department', 'Team', 'Order', 'Design', 'Shirt type', 'Size', 'Colour', 'Quantity', 'Status', 'Submitted (UTC)'],
    ...list.map((o) => [o.name, o.code, o.department, o.team, o.reference, `Design ${o.slot}`, o.type, o.size, o.colour, 1, o.status, o.submittedAt.toISOString().slice(0, 16).replace('T', ' ')]),
  ]);
}
