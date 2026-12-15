import type { Metadata } from 'next';
import { OrdersTable, StartExport } from '@/components/admin/orders-table';
import { Live } from '@/components/portal/live';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { db } from '@/server/db';
import { readyOrders, revisionRef } from '@/server/exports';
import { STATUS_LABEL } from '@/server/orders';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Shirt Orders' };
const BATCH = { QUEUED: ['neutral', 'Queued'], BUILDING: ['accent', 'Building files'], READY: ['ok', 'Ready'], FAILED: ['bad', 'Failed'] } as const;

export default async function Orders() {
  await requireAdmin();
  const [orders, batches, ready, { timezone: tz, selectionDeadline }, print] = await Promise.all([
    db.shirtOrder.findMany({ include: { employee: { include: { team: true, designSet: true } }, revisions: { orderBy: { number: 'desc' }, include: { designRevision: true, exports: { include: { batch: true } } } } }, orderBy: { number: 'asc' } }),
    db.exportBatch.findMany({ orderBy: { number: 'desc' }, include: { items: { include: { orderRevision: { include: { order: true } } } } }, take: 50 }), readyOrders(), getSetting('event'), getSetting('print'),
  ]);
  const building = batches.some((b) => b.status === 'QUEUED' || b.status === 'BUILDING');
  return (
    <>
      <Live seconds={building ? 4 : 20} />
      <PageHead title="Shirt Orders" actions={<StartExport count={ready.length} early={!selectionDeadline || new Date(selectionDeadline) > new Date()} />}>
        {selectionDeadline ? `Selections ${new Date(selectionDeadline) > new Date() ? 'close' : 'closed'} ${formatWhen(selectionDeadline, tz)}.` : 'No order cutoff is set.'} Print files are made at {print.dpi} DPI.
      </PageHead>
      <div className="glass">
        {orders.length ? (
          <OrdersTable
            rows={orders.map((o) => {
              const r = o.revisions[0];
              const older = o.revisions.slice(1).find((x) => x.exports.some((e) => e.batch.status === 'READY'));
              return {
                id: o.id, reference: revisionRef(o.reference, r.number), employeeId: o.employeeId, name: o.employee.fullName, team: o.employee.team?.name ?? '', design: `Design ${r.designSlot}, revision ${r.designRevision.number}`, size: r.size, type: r.shirtType, colour: r.colourName, hex: r.colourHex,
                submitted: formatWhen(r.submittedAt, tz, false), status: o.status, label: STATUS_LABEL[o.status], revised: o.needsRevisedExport, replaces: o.needsRevisedExport && older ? revisionRef(o.reference, older.number) : null, reopened: o.employee.designSet?.selectionReopened ?? false,
              };
            })}
          />
        ) : <Empty title="No orders yet">Orders appear as employees choose a design, size and colour.</Empty>}
      </div>
      <section className="mt-9">
        <h2 className="mb-3">Vendor exports</h2>
        <div className="glass">
          {batches.length ? (
            <ul className="divide-y divide-line">
              {batches.map((b) => {
                const replaced = b.items.filter((i) => i.replaces);
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div className="min-w-0">
                      <p className="font-medium">Export {b.number}, {b.items.length} {b.items.length === 1 ? 'shirt' : 'shirts'}</p>
                      <p className="text-[0.9rem] text-muted">{formatWhen(b.createdAt, tz)} by {b.createdByName}. {b.items.slice(0, 6).map((i) => revisionRef(i.orderRevision.order.reference, i.orderRevision.number)).join(', ')}{b.items.length > 6 && ` and ${b.items.length - 6} more`}</p>
                      {replaced.length > 0 && <p className="text-[0.9rem] text-warn">Replaces {replaced.map((i) => i.replaces).join(', ')}</p>}
                      {b.error && <p className="text-[0.9rem] text-bad">{b.error}</p>}
                    </div>
                    <div className="flex items-center gap-3"><Pill tone={BATCH[b.status][0]}>{BATCH[b.status][1]}</Pill>{b.status === 'READY' && <a className="btn btn-quiet btn-sm" href={`/api/admin/export/${b.id}`} download>Download ZIP</a>}</div>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="Nothing exported yet">Each export is a ZIP with an order sheet, print files and mockups. Names, emails and raw feedback are left out.</Empty>}
        </div>
      </section>
    </>
  );
}
