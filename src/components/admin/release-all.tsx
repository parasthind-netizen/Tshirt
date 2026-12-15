'use client';
import { releaseSets } from '@/app/actions/admin';
import { useAction } from '@/components/ui/use-action';

export function ReleaseAll({ count }: { count: number }) {
  const { act, pending } = useAction();
  return <button type="button" className="btn btn-primary" disabled={pending} onClick={() => act(() => releaseSets(), { success: `Released ${count} ${count === 1 ? 'set' : 'sets'}. Each person gets an email.` })}>Release {count} approved {count === 1 ? 'set' : 'sets'}</button>;
}
