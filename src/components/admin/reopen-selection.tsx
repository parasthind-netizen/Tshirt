'use client';
import { useState } from 'react';
import { getReopenImpact, setReopened } from '@/app/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

export function ReopenSelection({ setId, reopened, open }: { setId: string; reopened: boolean; open: boolean }) {
  const [impact, setImpact] = useState<string[] | null>(null);
  const { act, pending } = useAction();
  if (reopened) return <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={() => act(() => setReopened(setId, false), { success: 'Selection closed again.' })}>Close reopened selection</button>;
  if (open) return <p className="hint">Selections are still open, so they can change this themselves.</p>;
  return (
    <>
      <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { const r = await act(() => getReopenImpact(setId), { refresh: false }); if (r) setImpact(r.data); }}>Reopen selection</button>
      <Dialog open={!!impact} onClose={() => setImpact(null)} title="Reopen this selection?" footer={
        <><button type="button" className="btn btn-quiet" onClick={() => setImpact(null)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => setReopened(setId, true), { success: 'Selection reopened.' })) setImpact(null); }}>Reopen selection</button></>
      }>
        <ul className="list-disc space-y-2 pl-5">{impact?.map((t) => <li key={t}>{t}</li>)}</ul>
      </Dialog>
    </>
  );
}
