'use client';
import { useState } from 'react';
import { openFeedback, openNotes } from '@/app/actions/admin';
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
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {e.photo && <img src={e.photo} alt={`Photo sent with version ${e.revision}`} className="mt-4 max-h-72 w-auto max-w-full rounded-xl border border-line object-contain" />}
          </section>
        ))}
      </Dialog>
    </>
  );
}

type Notes = Extract<Awaited<ReturnType<typeof openNotes>>, { ok: true }>['data'];

/** Everything teammates wrote about one person when they chose whom to write to. */
export function RawNotes({ employeeId }: { employeeId: string }) {
  const [notes, setNotes] = useState<Notes | null>(null);
  const { act, pending } = useAction();
  return (
    <>
      <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { const r = await act(() => openNotes(employeeId)); if (r) setNotes(r.data); }}>Read feedback</button>
      <Dialog open={!!notes} onClose={() => setNotes(null)} title={notes ? `Feedback about ${notes.about}` : ''}>
        <p className="hint mb-5">Confidential. Opening this was recorded in the activity log.</p>
        <dl className="space-y-5 text-left">{notes?.entries.map((e) => <div key={e.id}><dt className="font-semibold">{e.author}</dt><dd className="mt-0.5 whitespace-pre-wrap">{e.text}{/* eslint-disable-next-line @next/next/no-img-element */}{e.photo && <img src={e.photo} alt={`Photo from ${e.author}`} className="mt-3 max-h-72 w-auto max-w-full rounded-xl border border-line object-contain" />}</dd></div>)}</dl>
      </Dialog>
    </>
  );
}
