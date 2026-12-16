'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Fetch the page again at fixed times, for work whose progress is not announced. */
export function Poll({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}

/**
 * Keeps an open page up to date: the server says when something on it changed, and the page is fetched again. What
 * someone has typed or selected stays. Several changes in a row become one update, and a hidden tab waits until it is seen.
 */
export function Live({ admin = false }: { admin?: boolean }) {
  const router = useRouter();
  // Nothing may disturb the reveal while it plays.
  const still = usePathname().startsWith('/portal/reveal');
  useEffect(() => {
    if (still) return;
    const gap = admin ? 2500 : 1000;
    let source: EventSource;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    let missed = false;
    let opened = false;
    const update = () => {
      timer = undefined;
      missed = document.visibilityState !== 'visible';
      if (missed) return;
      last = Date.now();
      router.refresh();
    };
    /** Some time within this many milliseconds, so that a whole company does not ask in the same instant. */
    const soon = (within: number) => {
      timer ??= setTimeout(update, Math.max(Math.random() * within, last + gap - Date.now()));
    };
    const connect = () => {
      source = new EventSource(`/api/live${admin ? '?admin' : ''}`);
      source.onopen = () => {
        // Back after a break, so something may have been missed.
        if (opened) soon(8000);
        opened = true;
      };
      source.onmessage = (e) => soon(e.data === 'all' ? 8000 : 300);
    };
    connect();
    const seen = () => document.visibilityState === 'visible' && missed && soon(0);
    document.addEventListener('visibilitychange', seen);
    // A browser gives up on the connection when the server answers with an error, as it does during an update.
    const check = setInterval(() => {
      if (source.readyState !== EventSource.CLOSED) return;
      opened = true;
      connect();
      // Someone who was signed out meanwhile is taken to the sign-in page by this.
      soon(4000);
    }, 10_000);
    // For what depends on the clock, and as a safety net.
    const slow = setInterval(() => soon(10_000), 120_000);
    return () => {
      source.close();
      clearTimeout(timer);
      clearInterval(check);
      clearInterval(slow);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [router, admin, still]);
  return null;
}
