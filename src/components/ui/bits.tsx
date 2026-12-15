import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';

type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'bad';
const TONES: Record<Tone, string> = { neutral: 'var(--muted)', accent: 'var(--accent)', ok: 'var(--color-ok)', warn: 'var(--color-warn)', bad: 'var(--color-bad)' };

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.82rem] font-medium" style={{ color: TONES[tone], background: `color-mix(in srgb, ${TONES[tone]} 14%, transparent)` }}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}

export function Field({ label, hint, children, className = '' }: { label: string; hint?: ReactNode; children: (props: { id: string; 'aria-describedby'?: string }) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <p id={`${id}-hint`} className="hint mt-1.5">{hint}</p>}
    </div>
  );
}

export function Notice({ tone = 'warn', title, children }: { tone?: 'warn' | 'bad' | 'accent'; title?: string; children?: ReactNode }) {
  const Icon = tone === 'bad' ? CircleAlert : TriangleAlert;
  return (
    <div className="flex gap-3 rounded-xl border px-4 py-3 text-[0.95rem]" style={{ borderColor: `color-mix(in srgb, ${TONES[tone]} 35%, transparent)`, background: `color-mix(in srgb, ${TONES[tone]} 8%, transparent)` }}>
      <Icon className="mt-0.5 size-5 shrink-0" style={{ color: TONES[tone] }} aria-hidden />
      <div className="min-w-0 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="px-6 py-12 text-center">
    <p className="font-display text-lg font-semibold">{title}</p>
    {children && <p className="mx-auto mt-1 max-w-md text-muted">{children}</p>}
    {action && <div className="mt-5 flex justify-center">{action}</div>}
  </div>
);

export const PageHead = ({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) => (
  <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <h1>{title}</h1>
      {children && <div className="mt-1.5 max-w-2xl text-muted">{children}</div>}
    </div>
    {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
  </header>
);
