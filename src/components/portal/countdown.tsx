'use client';
import { useEffect, useState } from 'react';
import { duration } from '@/lib/dates';

export function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return null;
  const minutes = (new Date(to).getTime() - now) / 60_000;
  return <span className={minutes < 120 ? 'text-warn' : 'text-ink'}>{duration(minutes)} {minutes < 0 ? 'overdue' : 'left'}</span>;
}
