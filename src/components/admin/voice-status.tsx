'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { VoiceState } from '@/server/voice';

/** How far the worker is with recording everyone's greeting, and a way to hear it. */
export function VoiceStatus({ voice: { ready, total, problem }, player = true, className = '' }: { voice: VoiceState; player?: boolean; className?: string }) {
  const router = useRouter();
  const busy = ready < total;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(timer);
  }, [busy, router]);
  return (
    <div className={`rounded-xl border border-line p-4 ${className}`} data-testid="voice-status">
      <p className="font-medium">{busy ? `The doll’s voice: ${ready} of ${total} lines recorded` : 'The doll’s voice is ready for everyone'}</p>
      {busy && <p className="hint mt-0.5">{problem ? `Recording stopped and is tried again every 10 minutes. ${problem}` : 'Recording now. Until someone’s name is done, they hear the greeting without it.'}</p>}
      {player && ready > 0 && <audio controls preload="none" src={`/api/greeting?check=${ready}`} className="mt-3 w-full" aria-label="Listen to the greeting" />}
    </div>
  );
}
