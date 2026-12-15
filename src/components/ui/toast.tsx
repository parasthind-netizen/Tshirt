'use client';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';

type Toast = { id: number; kind: 'ok' | 'error'; text: string };
let listener: ((t: Toast) => void) | null = null;
let next = 1;

export const toast = {
  ok: (text: string) => listener?.({ id: next++, kind: 'ok', text }),
  error: (text: string) => listener?.({ id: next++, kind: 'error', text }),
};

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const drop = (id: number) => setItems((all) => all.filter((t) => t.id !== id));
    listener = (t) => {
      setItems((all) => [...all.slice(-2), t]);
      // Errors stay until dismissed so nobody has to race to read them.
      if (t.kind === 'ok') setTimeout(() => drop(t.id), 4500);
    };
    return () => {
      listener = null;
    };
  }, []);
  return (
    <div style={{ bottom: 'calc(1rem + var(--dock, 0px))' }} className="pointer-events-none fixed inset-x-4 z-[100] flex flex-col items-center gap-2 sm:items-end" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="rise pointer-events-auto flex max-w-md items-start gap-3 rounded-xl border border-line px-4 py-3 shadow-2xl" style={{ background: 'var(--solid)' }}>
          {t.kind === 'ok' ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok" aria-hidden /> : <CircleAlert className="mt-0.5 size-5 shrink-0 text-bad" aria-hidden />}
          <p className="min-w-0 text-[0.95rem] [overflow-wrap:anywhere]">{t.text}</p>
          <button type="button" aria-label="Dismiss" className="-mr-1 rounded p-1 text-muted hover:text-ink" onClick={() => setItems((all) => all.filter((i) => i.id !== t.id))}>
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
