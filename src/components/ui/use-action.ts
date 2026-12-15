'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useState, useTransition } from 'react';
import type { Result } from '@/server/session';
import { toast } from './toast';

/** Run a server action with a pending flag, readable errors, and a refresh of the page's data. */
export function useAction() {
  const router = useRouter();
  const [running, setPending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const act = useCallback(
    async <T,>(call: () => Promise<Result<T>>, options: { success?: string; refresh?: boolean } = {}): Promise<{ data: T } | null> => {
      setPending(true);
      try {
        const result = await call();
        if (!result.ok) {
          toast.error(result.error);
          return null;
        }
        if (options.success) toast.ok(options.success);
        if (options.refresh !== false) startRefresh(() => router.refresh());
        return { data: result.data };
      } catch {
        toast.error('We could not reach the server. Check your connection and try again.');
        return null;
      } finally {
        setPending(false);
      }
    },
    [router],
  );
  return { act, pending: running || refreshing };
}
