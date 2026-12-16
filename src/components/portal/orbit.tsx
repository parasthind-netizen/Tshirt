import { Check, PenLine } from 'lucide-react';
import type { CSSProperties } from 'react';

export type OrbitTurn = { id: string; authorId: string; name: string; status: 'PENDING' | 'OPEN' | 'SUBMITTED' };
const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

/** The chain as a ring of people seen at an angle. It swings round on scroll until whoever is writing stands in front. `captions` are for a part of them and for all. */
export function Orbit({ turns, me, captions = ['have written', 'circle complete'] }: { turns: OrbitTurn[]; me: string; captions?: [string, string] }) {
  const n = turns.length;
  const writing = turns.findIndex((t) => t.status === 'OPEN');
  const front = writing >= 0 ? writing : Math.max(0, turns.findIndex((t) => t.authorId === me));
  const step = 360 / n;
  const angle = (i: number) => 90 + (i - front) * step;
  const done = turns.filter((t) => t.status === 'SUBMITTED').length;
  const size = n <= 4 ? 17 : n <= 7 ? 14 : n <= 12 ? 10.5 : 8;
  const R = 46;
  const gap = ((size / 80) * 100) / 2 / R + 0.05;
  const point = (a: number) => `${(50 + Math.cos(a) * R).toFixed(3)} ${(50 + Math.sin(a) * R).toFixed(3)}`;
  return (
    <div className="orbit mx-auto max-w-[44rem]" aria-hidden>
      <svg viewBox="0 0 100 100" className="orbit-plane overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {/* 50 units of radius map to 40cqw, so the ring passes under the people. */}
        <g transform="translate(50 50) scale(1.08696) translate(-50 -50)">
          <circle cx="50" cy="50" r={R} stroke="color-mix(in srgb, var(--accent) 12%, transparent)" strokeWidth="5" />
          {turns.map((t, i) => {
            const from = (angle(i) * Math.PI) / 180 + gap;
            const to = (angle(i + 1) * Math.PI) / 180 - gap;
            if (to <= from) return null;
            const passed = t.status === 'SUBMITTED';
            const tip = (a: number, r: number) => `${(50 + Math.cos(a) * r).toFixed(3)} ${(50 + Math.sin(a) * r).toFixed(3)}`;
            return (
              <g key={t.id} stroke={passed ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 45%, transparent)'} strokeWidth={passed ? 1.1 : 0.7}>
                <path d={`M${point(from)}A${R} ${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}`} strokeDasharray={passed ? undefined : '1.6 2.2'} />
                <path d={`M${tip(to - 0.07, R - 2.6)}L${point(to)}L${tip(to - 0.07, R + 2.6)}`} />
              </g>
            );
          })}
          <circle className="comet" cx="50" cy="50" r={R} pathLength="100" stroke="#fff" strokeWidth="1.5" strokeDasharray="5 95" opacity="0.85" />
        </g>
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <p className="poster text-[clamp(2.6rem,11cqw,5.5rem)]">{done}/{n}</p>
        <p className="text-[clamp(0.85rem,2.4cqw,1.05rem)] text-muted">{captions[done === n ? 1 : 0]}</p>
      </div>
      {turns.map((t, i) => (
        <div key={t.id} className="orbit-node" style={{ '--a': `${angle(i)}deg`, width: `${size}cqw` } as CSSProperties}>
          <div className={`relative grid aspect-square place-items-center rounded-full text-[length:calc(1em*1)] font-extrabold shadow-[0_18px_30px_-12px_rgb(0_0_0/0.8)] ${t.status === 'SUBMITTED' ? 'bg-[radial-gradient(circle_at_32%_25%,#fff,var(--accent)_45%,color-mix(in_srgb,var(--accent)_60%,var(--bg)))] text-bg' : t.status === 'OPEN' ? 'pulse-ring border-2 border-accent bg-bg text-accent' : 'border border-line bg-[radial-gradient(circle_at_32%_25%,color-mix(in_srgb,var(--accent)_35%,var(--bg)),var(--bg)_70%)] text-muted'}`}>
            <span style={{ fontSize: `${size * 0.36}cqw` }}>{initials(t.name)}</span>
            {t.status !== 'PENDING' && <span className="absolute -bottom-[4%] -right-[4%] grid size-[36%] place-items-center rounded-full bg-bg text-ok">{t.status === 'SUBMITTED' ? <Check className="size-[62%]" strokeWidth={3.5} /> : <PenLine className="size-[58%] text-accent" strokeWidth={2.6} />}</span>}
          </div>
          {n <= 7 && <p className="absolute left-1/2 top-full mt-1.5 -translate-x-1/2 whitespace-nowrap text-[clamp(0.8rem,2.5cqw,1rem)] font-semibold">{t.authorId === me ? 'You' : t.name.split(' ')[0]}</p>}
        </div>
      ))}
    </div>
  );
}
