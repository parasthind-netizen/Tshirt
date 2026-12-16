const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

/** A teammate as a lit ball, as in the team circle. */
export const Avatar = ({ name, lit = true, className = 'size-12' }: { name: string; lit?: boolean; className?: string }) => (
  <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-extrabold ${className} ${lit ? 'bg-[radial-gradient(circle_at_32%_25%,#fff,var(--accent)_45%,color-mix(in_srgb,var(--accent)_60%,var(--bg)))] text-bg' : 'border border-line bg-[radial-gradient(circle_at_32%_25%,color-mix(in_srgb,var(--accent)_35%,var(--bg)),var(--bg)_70%)] text-ink'}`}>{initials(name)}</span>
);
