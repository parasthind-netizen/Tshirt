import { SLIP, symbolPaths, type SymbolName } from '@/lib/symbols';

/** A shirt symbol on the site, drawn the way it is printed. */
export function SymbolMark({ name, className = 'size-10' }: { name: SymbolName; className?: string }) {
  const { outline, filled } = symbolPaths(name);
  return (
    <svg viewBox="-0.5 -0.5 25.5 25.5" className={`shrink-0 ${className}`} aria-hidden>
      <path d={filled} fill="var(--accent)" transform={`translate(${SLIP} ${SLIP})`} />
      <path d={outline} fill="none" stroke="var(--ink)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
