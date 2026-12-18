import { Avatar } from './avatar';

/** An envelope from the back. Sealed ones have arrived, the others are only outlines. */
function Envelope({ sealed, number }: { sealed: boolean; number: number }) {
  return (
    <svg viewBox="0 0 200 138" className="block w-full overflow-visible" aria-hidden>
      {sealed ? (
        <>
          <defs>
            <linearGradient id={`paper-${number}`} x1="0" y1="0" x2="0.5" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="color-mix(in srgb, var(--accent) 72%, white)" /></linearGradient>
          </defs>
          <rect x="3" y="3" width="194" height="132" rx="11" fill={`url(#paper-${number})`} />
          <path d="M8 131 78 70M192 131 122 70" stroke="color-mix(in srgb, var(--bg) 26%, transparent)" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M5 9q4-6 10-6h170q6 0 10 6l-84 74q-11 9-22 0z" fill="color-mix(in srgb, var(--accent) 34%, white)" stroke="color-mix(in srgb, var(--bg) 24%, transparent)" strokeWidth="1.6" strokeLinejoin="round" />
          <circle cx="100" cy="83" r="19" fill="var(--bg)" />
          <circle cx="100" cy="83" r="14.5" fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeDasharray="1.5 3.2" strokeLinecap="round" />
          <path d="M100 90.5c-5.5-3.8-8.2-6.5-8.2-9.7a4.5 4.5 0 0 1 8.2-2.5 4.5 4.5 0 0 1 8.2 2.5c0 3.2-2.7 5.9-8.2 9.7z" fill="var(--accent)" />
        </>
      ) : (
        <g fill="none" stroke="color-mix(in srgb, var(--accent) 48%, transparent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 7">
          <rect x="3" y="3" width="194" height="132" rx="11" />
          <path d="m9 10 80 70q11 9 22 0l80-70" />
        </g>
      )}
    </svg>
  );
}

/** What has been written about someone, before they may read it: how many letters are here, and nothing else. */
export function SealedLetters({ arrived, need }: { arrived: number; need: number }) {
  return (
    <ol className="letters" aria-label="Feedback about you">
      {Array.from({ length: need }, (_, i) => {
        const here = i < arrived;
        return (
          <li key={`${i}-${here}`} className={here ? 'letter-in' : ''}>
            <Envelope sealed={here} number={i} />
            <p className={`mt-3 text-center text-[0.95rem] font-semibold ${here ? 'text-accent' : 'text-muted'}`}>{here ? 'Arrived' : 'Still to come'}</p>
          </li>
        );
      })}
    </ol>
  );
}

export type Letter = { id: string; name: string; text: string; when: string; photo?: string | null };

export function OpenLetters({ letters, label }: { letters: Letter[]; label: string }) {
  return (
    <ol className="gap-5 md:columns-2" aria-label={label}>
      {letters.map((l) => (
        <li key={l.id} className="letter-open mb-5 break-inside-avoid rounded-[22px] p-6 sm:p-7">
          <p className="flex items-center gap-3.5"><Avatar name={l.name} lit={false} className="size-11 text-[0.95rem]" /><span className="min-w-0"><span className="block text-[1.1rem] font-extrabold leading-tight">{l.name}</span><span className="block text-[0.9rem] opacity-75">{l.when}</span></span></p>
          {l.text && <p className="mt-4 whitespace-pre-wrap break-words text-[1.075rem] font-medium leading-relaxed">{l.text}</p>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {l.photo && <img src={l.photo} alt={`A photo ${l.name} sent you`} loading="lazy" className="mt-4 w-full rounded-2xl object-cover shadow-[0_12px_30px_-18px_rgb(0_0_0/0.6)]" />}
        </li>
      ))}
    </ol>
  );
}
