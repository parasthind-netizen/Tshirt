import { Activity, CalendarCog, LayoutDashboard, Link2, Mail, Music, Package, Palette, Shirt, Users, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { NavLink } from '@/components/nav-link';
import { Live } from '@/components/portal/live';
import { SignOut } from '@/components/sign-out';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

const SECTIONS = [
  ['/admin', 'Overview', LayoutDashboard], ['/admin/employees', 'Employees', Users], ['/admin/teams', 'Departments & Teams', UsersRound], ['/admin/chains', 'Feedback Chains', Link2],
  ['/admin/shirts', 'T-shirt Defaults', Palette], ['/admin/designs', 'Designs', Shirt], ['/admin/orders', 'Final Print List', Package], ['/admin/email', 'Email & Templates', Mail], ['/admin/branding', 'Branding & Music', Music],
  ['/admin/settings', 'Event Settings', CalendarCog], ['/admin/activity', 'Activity', Activity],
] as const;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireAdmin();
  const [{ portalLogoId, nameWithLogo }, { companyName }, { kind }] = await Promise.all([getSetting('branding'), getSetting('event'), getSetting('method')]);
  return (
    <div className="mx-auto max-w-[100rem] lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <Live admin />
      <a href="#main" className="btn btn-primary sr-only !absolute left-4 top-4 z-50 focus:not-sr-only">Skip to content</a>
      <aside className="px-4 pt-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:py-5 lg:pr-0">
        <div className="glass flex min-h-0 flex-col p-3 lg:flex-1">
          <div className="flex items-center justify-between px-2 py-2"><span className="min-w-0"><Brand logo={portalLogoId} name={false} company={companyName} className="h-7" />{(nameWithLogo || !portalLogoId) && <span className="mt-0.5 block truncate text-[0.8rem] text-muted">{companyName}</span>}</span><span className="lg:hidden"><SignOut compact /></span></div>
          <nav aria-label="Admin" className="mt-1 flex gap-1 overflow-x-auto lg:flex-1 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
            {SECTIONS.map(([href, label, Icon]) => <NavLink key={href} href={href} exact={href === '/admin'}><Icon className="size-[1.1rem] shrink-0" aria-hidden />{href === '/admin/chains' && kind === 'open' ? 'Feedback' : label}</NavLink>)}
          </nav>
          <div className="mt-2 hidden items-center justify-between gap-2 border-t border-line px-2 pt-3 lg:flex">
            <div className="min-w-0"><p className="truncate font-medium">{user.name}</p>{user.employeeId ? <a className="link text-[0.85rem]" href="/portal">Open my portal</a> : <p className="hint">Admin</p>}</div>
            <SignOut compact />
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 px-4 pb-20 pt-7 sm:px-7">{children}</main>
    </div>
  );
}
