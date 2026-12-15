import { Check } from 'lucide-react';

export type RingTurn = { id: string; authorId: string; name: string; status: 'PENDING' | 'OPEN' | 'SUBMITTED'; overdue?: boolean };
const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const STATUS = { PENDING: 'waiting', OPEN: 'writing now', SUBMITTED: 'done' } as const;

/** The chain drawn as it works: a circle of people, each passing to the next. */
export function ChainRing({ turns, me, label }: { turns: RingTurn[]; me?: string; label: string }) {
  const n = turns.length;
  const R = 37;
  const node = n <= 6 ? 15 : n <= 10 ? 12 : 9;
  const at = (i: number) => (i / n) * Math.PI * 2 - Math.PI / 2;
  // Rounded so the server and browser print identical coordinates.
  const px = (v: number) => Number(v.toFixed(3));
  const point = (a: number) => [px(50 + Math.cos(a) * R), px(50 + Math.sin(a) * R)];
  const done = turns.filter((t) => t.status === 'SUBMITTED').length;
  const open = turns.find((t) => t.status === 'OPEN');
  const gap = (node / 2 + 1.6) / R;
  return (
    <figure aria-label={label} className="mx-auto w-full max-w-[27rem]">
      <div className="relative aspect-square" aria-hidden>
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full overflow-visible">
          {turns.map((t, i) => {
            const from = at(i) + gap;
            const to = at(i + 1) - gap;
            if (to <= from) return null;
            const [x1, y1] = point(from);
            const [x2, y2] = point(to);
            const passed = t.status === 'SUBMITTED';
            const heading = to + Math.PI / 2;
            const tip = (turn: number) => `${px(x2 + Math.cos(heading + turn) * 2.4)} ${px(y2 + Math.sin(heading + turn) * 2.4)}`;
            return (
              <g key={t.id} stroke={passed ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 30%, transparent)'} fill="none" strokeWidth={passed ? 0.9 : 0.6} strokeLinecap="round" strokeLinejoin="round">
                <path d={`M${x1} ${y1}A${R} ${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${x2} ${y2}`} strokeDasharray={passed ? undefined : '1.4 1.8'} />
                <path d={`M${tip(Math.PI * 0.8)}L${x2} ${y2}L${tip(-Math.PI * 0.8)}`} />
              </g>
            );
          })}
        </svg>
        {turns.map((t, i) => {
          const [x, y] = point(at(i));
          const style = t.status === 'SUBMITTED' ? 'bg-accent text-bg' : t.status === 'OPEN' ? 'border-2 border-accent bg-bg text-accent pulse-ring' : 'border border-line bg-bg text-muted';
          return (
            <div key={t.id} className={`absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full font-display font-bold ${style}`} style={{ left: `${x}%`, top: `${y}%`, width: `${node}%`, height: `${node}%`, fontSize: n <= 10 ? '1rem' : '0.75rem' }}>
              {initials(t.name)}
              {t.status === 'SUBMITTED' && n <= 10 && <span className="absolute -bottom-0.5 -right-0.5 grid size-5 place-items-center rounded-full bg-bg text-ok"><Check className="size-3.5" strokeWidth={3} /></span>}
            </div>
          );
        })}
        <div className="absolute inset-[27%] grid place-content-center text-center">
          <p className="tabular font-display text-3xl font-bold">{done} of {n}</p>
          <p className="text-[0.9rem] text-muted">{open ? `${open.authorId === me ? 'You are' : `${open.name.split(' ')[0]} is`} writing` : done === n ? 'Circle complete' : 'Starting soon'}</p>
        </div>
      </div>
      <figcaption>
        <ol className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-1 text-[0.9rem]">
          {turns.map((t) => (
            <li key={t.id} className={t.status === 'OPEN' ? 'text-ink' : 'text-muted'}>
              {t.name}{t.authorId === me ? ' (you)' : ''}: {t.overdue ? 'overdue' : STATUS[t.status]}
            </li>
          ))}
        </ol>
      </figcaption>
    </figure>
  );
}
