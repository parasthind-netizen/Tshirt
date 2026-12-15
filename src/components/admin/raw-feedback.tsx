'use client';
import { useState } from 'react';
import { openFeedback } from '@/app/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Entries = Extract<Awaited<ReturnType<typeof openFeedback>>, { ok: true }>['data'];

export function RawFeedback({ turnId }: { turnId: string }) {
  const [entries, setEntries] = useState<Entries | null>(null);
  const { act, pending } = useAction();
  return (
    <>
      <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { const r = await act(() => openFeedback(turnId)); if (r) setEntries(r.data); }}>Read feedback</button>
      <Dialog open={!!entries} onClose={() => setEntries(null)} title={entries ? `${entries[0].author} about ${entries[0].recipient}` : ''}>
        <p className="hint mb-5">Confidential. Opening this was recorded in the activity log.</p>
        {entries?.map((e) => (
          <section key={e.revision} className={e.current ? '' : 'mt-6 border-t border-line pt-5 opacity-75'}>
            {entries.length > 1 && <h3 className="mb-2">{e.current ? 'Current version' : `Replaced version ${e.revision}`}</h3>}
            <dl className="space-y-4">{e.answers.map((a) => <div key={a.id}><dt className="hint">{a.prompt}</dt><dd className="whitespace-pre-wrap">{a.value}</dd></div>)}</dl>
          </section>
        ))}
      </Dialog>
    </>
  );
}
