'use client';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { removeEmployeePhoto } from '@/app/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

/** For a photo that should not be printed. The employee can then choose one of their designs, or upload another photo. */
export function RemovePhoto({ employeeId, name }: { employeeId: string; name: string }) {
  const [asking, setAsking] = useState(false);
  const { act, pending } = useAction();
  return (
    <>
      <button type="button" className="btn btn-danger btn-sm" onClick={() => setAsking(true)}><Trash2 className="size-4" aria-hidden />Remove photo</button>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Remove this photo?" footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={pending} onClick={async () => { if (await act(() => removeEmployeePhoto(employeeId), { success: 'Photo removed.' })) setAsking(false); }}>{pending ? 'Removing…' : 'Remove photo'}</button>
        </>
      }>
        <p>The photo {name} uploaded is deleted. They can still choose one of their three designs, or upload another photo while selections are open.</p>
        <p className="hint mt-3">If you do not want anyone to print photos, switch photos off under T-shirt Defaults.</p>
      </Dialog>
    </>
  );
}
