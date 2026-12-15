/** The uploaded portal logo, or a plain wordmark until one exists. */
export function Brand({ hasLogo, className = 'h-8' }: { hasLogo: string | null; className?: string }) {
  if (hasLogo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/logo?v=${hasLogo}`} alt="Techsara" className={`${className} w-auto object-contain`} />;
  }
  return <span className="font-display text-xl font-bold tracking-tight">Techsara</span>;
}
