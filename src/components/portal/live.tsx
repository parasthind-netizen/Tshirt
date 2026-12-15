'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Pick up changes without a manual refresh. Pauses while the tab is hidden. */
export function Live({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
