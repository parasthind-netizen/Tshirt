'use client';
import { useRouter } from 'next/navigation';
import { openAdminLink } from '@/app/actions/auth';
import { useAction } from '@/components/ui/use-action';

/** The token sits after the # so it never reaches server or proxy logs, and needs a click so link scanners cannot spend it. */
export function AdminLink() {
  const { act, pending } = useAction();
  const router = useRouter();
  return (
    <button className="btn btn-primary w-full" disabled={pending} onClick={async () => {
      if (await act(() => openAdminLink(window.location.hash.slice(1)), { refresh: false })) router.replace('/admin');
    }}>
      {pending ? 'Signing in…' : 'Sign in as admin'}
    </button>
  );
}
