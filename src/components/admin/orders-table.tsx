'use client';
import { Package } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { setOrderStatus, startExport } from '@/app/actions/admin';
import { Pill } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Row = {
  id: string; reference: string; image: string; employeeId: string; name: string; team: string; design: string; size: string; type: string; colour: string; hex: string; submitted: string;
  status: 'SUBMITTED' | 'EXPORTED' | 'ORDERED' | 'RECEIVED' | 'HANDED_OVER'; label: string; revised: boolean; replaces: string | null; reopened: boolean;
};
const TONE = { SUBMITTED: 'warn', EXPORTED: 'accent', ORDERED: 'accent', RECEIVED: 'accent', HANDED_OVER: 'ok' } as const;

export function StartExport({ count, early }: { count: number; early: boolean }) {
  const [open, setOpen] = useState(false);
  const { act, pending } = useAction();
  return (
    <>
      <button type="button" className="btn btn-primary" disabled={!count} onClick={() => setOpen(true)}><Package className="size-4" aria-hidden />{count ? `Export ${count} for vendor` : 'Nothing to export'}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Create vendor export" footer={<><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => startExport(), { success: 'Export started. The ZIP appears below when it’s ready.' })) setOpen(false); }}>Create export</button></>}>
        <p>{count} {count === 1 ? 'order goes' : 'orders go'} into a new ZIP and {count === 1 ? 'is' : 'are'} marked Exported when the files are ready.</p>
        {early && <p className="mt-3 text-warn">Selections are still open. Anyone who changes their shirt after this will need a revised export.</p>}
      </Dialog>
    </>
  );
}

export function OrdersTable({ rows }: { rows: Row[] }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const { act, pending } = useAction();
  const shown = rows.filter((r) => (filter === 'revised' ? r.revised : !filter || r.status === filter));
  const selected = shown.filter((r) => picked.has(r.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const mark = async (status: 'ORDERED' | 'RECEIVED' | 'HANDED_OVER', label: string) => {
    if (await act(() => setOrderStatus(selected.map((r) => r.id), status), { success: `${selected.length} marked ${label}.` })) setPicked(new Set());
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <select className="input !w-auto" aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All orders</option><option value="SUBMITTED">Submitted</option><option value="EXPORTED">Exported</option><option value="ORDERED">Ordered</option><option value="RECEIVED">Received</option><option value="HANDED_OVER">Handed over</option><option value="revised">Needs revised export</option>
        </select>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Update selected orders">
          {([['ORDERED', 'Mark ordered', 'ordered'], ['RECEIVED', 'Mark received', 'received'], ['HANDED_OVER', 'Mark handed over', 'handed over']] as const).map(([s, text, label]) => <button key={s} type="button" className="btn btn-quiet btn-sm" disabled={pending || !selected.length} onClick={() => mark(s, label)}>{text}</button>)}
          <button type="button" className="btn btn-quiet btn-sm" disabled={pending || !selected.length} onClick={async () => { if (await act(() => startExport(selected.map((r) => r.id)), { success: 'Export started.' })) setPicked(new Set()); }}>Export selected</button>
        </div>
        <p className="hint ml-auto">{selected.length ? `${selected.length} selected` : `${shown.length} shown`}</p>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th><input type="checkbox" className="check" aria-label="Select all" checked={!!shown.length && selected.length === shown.length} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((r) => r.id)) : new Set())} /></th><th>Order</th><th>Employee</th><th>Design</th><th>Type</th><th>Size</th><th>Colour</th><th>Submitted</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td><input type="checkbox" className="check" aria-label={`Select ${r.reference}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="tabular whitespace-nowrap font-medium">{r.reference}</td>
                <td><Link className="hover:underline" href={`/admin/employees/${r.employeeId}`}>{r.name}</Link><span className="block text-[0.875rem] text-muted">{r.team}</span></td>
                <td><span className="flex items-center gap-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={r.image} alt="" width={1360} height={1200} loading="lazy" className="shirt w-20 shrink-0" />{r.design}</span></td><td>{r.type || <span className="text-muted">Not recorded</span>}</td><td>{r.size}</td>
                <td><span className="flex items-center gap-2"><span className="size-4 rounded-full border border-white/40" style={{ background: r.hex }} aria-hidden />{r.colour}</span></td>
                <td className="tabular whitespace-nowrap">{r.submitted}</td>
                <td><div className="flex flex-col items-start gap-1"><Pill tone={TONE[r.status]}>{r.label}</Pill>{r.reopened && <Pill tone="warn">Reopened</Pill>}{r.revised && <span className="text-[0.85rem] text-warn">Revised export needed{r.replaces && `, replaces ${r.replaces}`}</span>}</div></td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={9} className="!py-8 text-center text-muted">No orders with this status.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
