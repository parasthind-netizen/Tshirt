'use client';
import { useState } from 'react';
import { approveSet, getApprovalImpact, regenerateSet, releaseSets } from '@/app/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Props = { setId: string; status: 'DRAFT' | 'APPROVED' | 'RELEASED'; pending: boolean; blocked: number[]; seen: string[]; feedbackChanged: boolean };

export function SetActions({ setId, status, pending: edits, blocked, seen, feedbackChanged }: Props) {
  const [impact, setImpact] = useState<string[] | null>(null);
  const [recreate, setRecreate] = useState(false);
  const { act, pending } = useAction();
  const approve = () => act(() => approveSet(setId, seen), { success: status === 'RELEASED' ? 'Approved. The employee now sees the new version.' : 'All three designs approved.' });
  return (
    <>
      <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => setRecreate(true)}>{feedbackChanged ? 'Use the new feedback' : 'Recreate drafts'}</button>
      {(status === 'DRAFT' || edits) && (
        <button type="button" className="btn btn-primary" disabled={pending || blocked.length > 0} title={blocked.length ? `Fix design ${blocked.join(', ')} first` : undefined} onClick={async () => {
          const r = await act(() => getApprovalImpact(setId), { refresh: false });
          if (!r) return;
          if (r.data.length) setImpact(r.data);
          else await approve();
        }}>{status === 'DRAFT' ? 'Approve all three' : 'Approve edits'}</button>
      )}
      {status === 'APPROVED' && !edits && <button type="button" className="btn btn-primary" disabled={pending} onClick={() => act(() => releaseSets([setId]), { success: 'Released. The employee gets an email.' })}>Release to employee</button>}
      <Dialog open={!!impact} onClose={() => setImpact(null)} title="Approve these edits?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setImpact(null)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await approve()) setImpact(null); }}>Approve edits</button></>}>
        <ul className="list-disc space-y-2 pl-5">{impact?.map((t) => <li key={t}>{t}</li>)}</ul>
        <p className="mt-4 text-muted">Earlier revisions stay in the history.</p>
      </Dialog>
      <Dialog open={recreate} onClose={() => setRecreate(false)} title="Recreate all three drafts?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setRecreate(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => regenerateSet(setId), { success: 'New drafts created from feedback.' })) setRecreate(false); }}>Recreate drafts</button></>}>
        <p>This adds a new revision of each design from the latest feedback. Your edits stay in the revision history.{status !== 'DRAFT' && ' The employee keeps seeing the approved version until you approve the new one.'}</p>
      </Dialog>
    </>
  );
}
