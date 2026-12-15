'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';

export function NavLink({ href, exact, children, className = '' }: { href: string; exact?: boolean; children: ReactNode; className?: string }) {
  const path = usePathname();
  const active = exact ? path === href : path === href || path.startsWith(`${href}/`);
  const ref = useRef<HTMLAnchorElement>(null);
  // On phones the menu scrolls sideways, so bring the current section into view.
  useEffect(() => {
    const menu = ref.current?.parentElement;
    if (active && menu && menu.scrollWidth > menu.clientWidth) menu.scrollLeft = ref.current!.offsetLeft - menu.offsetLeft - 24;
  }, [active]);
  return (
    <Link ref={ref} href={href} aria-current={active ? 'page' : undefined} className={`flex items-center gap-2.5 whitespace-nowrap rounded-[10px] px-3 py-2 text-[0.95rem] font-medium transition-colors ${active ? 'bg-[var(--glass-strong)] text-ink' : 'text-muted hover:text-ink'} ${className}`}>
      {children}
    </Link>
  );
}
