/** Logo and company name together. `full` is for places with room for the whole name; elsewhere its first word is enough, and a logo too wide to leave room for that stands alone. */
export function Brand({ logo, name, company, full, className = 'h-8' }: { logo: string | null; name: boolean; company: string; full?: boolean; className?: string }) {
  const [first, ...rest] = company.split(' ');
  return (
    <span className={`flex min-w-0 items-center gap-x-2.5 ${logo && !full ? `flex-wrap gap-y-3 overflow-hidden ${className}` : ''}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo && <img src={`/api/logo?v=${logo}`} alt={name ? '' : company} className={`${className} w-auto min-w-0 shrink-0 object-contain`} />}
      {(name || !logo) && (
        <span className={`min-w-0 font-display font-extrabold tracking-tight ${full ? 'line-clamp-2 text-balance text-lg leading-[1.15] sm:text-xl sm:leading-[1.15]' : 'truncate text-xl'}`}>{first}{full && rest.length > 0 && <span className="font-semibold text-muted"> {rest.join(' ')}</span>}</span>
      )}
    </span>
  );
}
