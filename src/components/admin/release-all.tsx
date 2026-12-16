'use client';
import { useState } from 'react';
import { releaseSets, setAutoRelease } from '@/app/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

export function ReleaseAll({ count }: { count: number }) {
  const { act, pending } = useAction();
  return <button type="button" className="btn btn-primary" disabled={pending} onClick={() => act(() => releaseSets(), { success: `Released ${count} ${count === 1 ? 'set' : 'sets'}. Each person gets an email.` })}>Release {count} approved {count === 1 ? 'set' : 'sets'}</button>;
}

export function AutoRelease({ on, waiting }: { on: boolean; waiting: number }) {
  const [confirm, setConfirm] = useState(false);
  const { act, pending } = useAction();
  const set = async (auto: boolean) => {
    if (await act(() => setAutoRelease(auto), { success: auto ? 'Designs now go out automatically.' : 'Designs now wait for you to release them.' })) setConfirm(false);
  };
  return (
    <div className="glass mb-6 p-5">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="check mt-0.5" checked={on} disabled={pending} onChange={(e) => (e.target.checked && waiting ? setConfirm(true) : void set(e.target.checked))} />
        <span>
          <span className="font-semibold">Send designs to employees automatically</span>
          <span className="hint block">{on ? 'As soon as a team finishes its feedback, everyone in it gets their three designs and an email. Nobody checks the words first. A set with a print problem waits here for you.' : 'Designs wait here until you approve and release each set.'}</span>
        </span>
      </label>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Send designs automatically?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={() => void set(true)}>Turn on and send</button></>}>
        <p>{waiting} {waiting === 1 ? 'set is' : 'sets are'} waiting now and will go out within a few seconds. Each person gets an email.</p>
      </Dialog>
    </div>
  );
}
