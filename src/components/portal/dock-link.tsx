'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** Icon over label on phones, a plain tab on larger screens. */
export function DockLink({ href, exact, also, icon, children }: { href: string; exact?: boolean; also?: string; icon: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const active = exact ? path === href : path.startsWith(href) || (!!also && path.startsWith(also));
  return (
    <Link
      href={href} aria-current={active ? 'page' : undefined}
      className={`flex h-full flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-full px-3 text-[0.78rem] font-semibold transition-colors md:flex-none md:flex-row md:px-5 md:text-[0.95rem] [&>svg]:size-5 md:[&>svg]:hidden ${active ? 'bg-accent text-bg' : 'text-muted hover:text-ink'}`}
    >
      {icon}{children}
    </Link>
  );
}
