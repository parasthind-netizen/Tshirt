import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import { OrdersTable, StartExport } from '@/components/admin/orders-table';
import { Poll } from '@/components/portal/live';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { designName } from '@/lib/design-spec';
import { db } from '@/server/db';
import { readyOrders, revisionRef } from '@/server/exports';
import { STATUS_LABEL } from '@/server/orders';
import { mockupUrl, printTotals } from '@/server/print-list';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Final Print List' };
const BATCH = { QUEUED: ['neutral', 'Queued'], BUILDING: ['accent', 'Building files'], READY: ['ok', 'Ready'], FAILED: ['bad', 'Failed'] } as const;

export default async function Orders() {
  await requireAdmin();
  const [orders, batches, ready, { timezone: tz, selectionDeadline }, print, released, totals] = await Promise.all([
    db.shirtOrder.findMany({ include: { employee: { include: { team: true, designSet: true } }, revisions: { orderBy: { number: 'desc' }, include: { designRevision: true, exports: { include: { batch: true } } } } }, orderBy: { number: 'asc' } }),
    db.exportBatch.findMany({ orderBy: { number: 'desc' }, include: { items: { include: { orderRevision: { include: { order: true } } } } }, take: 50 }), readyOrders(), getSetting('event'), getSetting('print'),
    db.designSet.count({ where: { OR: [{ status: 'RELEASED' }, { employee: { order: { isNot: null } } }] } }), printTotals(),
  ]);
  const building = batches.some((b) => b.status === 'QUEUED' || b.status === 'BUILDING');
  return (
    <>
      {building && <Poll seconds={4} />}
      <PageHead title="Final print list" actions={<>{orders.length > 0 && <a className="btn btn-quiet" href="/api/admin/print-list" download><Download className="size-4" aria-hidden />Download list</a>}<StartExport count={ready.length} early={!selectionDeadline || new Date(selectionDeadline) > new Date()} /></>}>
        {orders.length} of {released} {released === 1 ? 'person' : 'people'} with designs {orders.length === 1 ? 'has' : 'have'} submitted a shirt.{' '}
        {selectionDeadline ? `Selections ${new Date(selectionDeadline) > new Date() ? 'close' : 'closed'} ${formatWhen(selectionDeadline, tz)}.` : 'No order cutoff is set.'} Print files are made at {print.dpi} DPI.
      </PageHead>
      {totals.length > 0 && (
        <section className="mb-6" aria-label="Shirts to order">
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {totals.map((g) => (
              <li key={`${g.type}|${g.colour}`} className="glass p-5">
                <p className="flex items-center gap-2 font-semibold"><span className="size-4 rounded-full border border-white/40" style={{ background: g.hex }} aria-hidden />{[g.colour, g.type].filter(Boolean).join(', ')}<span className="tabular ml-auto text-xl font-bold">{g.total}</span></p>
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted">{g.sizes.map(([size, n]) => <span key={size} className="tabular">{size}: <span className="font-semibold text-ink">{n}</span></span>)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="glass">
        {orders.length ? (
          <OrdersTable
            rows={orders.map((o) => {
              const r = o.revisions[0];
              const older = o.revisions.slice(1).find((x) => x.exports.some((e) => e.batch.status === 'READY'));
              return {
                id: o.id, reference: revisionRef(o.reference, r.number), image: mockupUrl(r.designRevisionId, 'back', r.colourHex), employeeId: o.employeeId, name: o.employee.fullName, team: o.employee.team?.name ?? '', design: `${designName(r.designSlot)}, revision ${r.designRevision.number}`, size: r.size, type: r.shirtType, colour: r.colourName, hex: r.colourHex,
                submitted: formatWhen(r.submittedAt, tz, false), status: o.status, label: STATUS_LABEL[o.status], revised: o.needsRevisedExport, replaces: o.needsRevisedExport && older ? revisionRef(o.reference, older.number) : null, reopened: o.employee.designSet?.selectionReopened ?? false,
              };
            })}
          />
        ) : <Empty title="Nobody has submitted a shirt yet">Each person appears here once they pick one of their three designs and press Submit for Printing.</Empty>}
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
