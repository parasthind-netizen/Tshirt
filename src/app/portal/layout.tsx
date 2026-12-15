import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { NavLink } from '@/components/nav-link';
import { MusicControls, MusicProvider } from '@/components/portal/music';
import { Welcome } from '@/components/portal/welcome';
import { SignOut } from '@/components/sign-out';
import { requireEmployee } from '@/server/session';
import { getSetting } from '@/server/settings';

export default async function PortalLayout({ children }: { children: ReactNode }) {
  const user = await requireEmployee();
  const [event, branding, music] = await Promise.all([getSetting('event'), getSetting('branding'), getSetting('music')]);
  const config = music.enabled && music.assetId ? { src: `/api/music?v=${music.assetId}`, volume: music.volume, playOn: music.playOn } : null;
  return (
    <MusicProvider config={config}>
      <a href="#main" className="btn btn-primary sr-only !absolute left-4 top-4 z-50 focus:not-sr-only">Skip to content</a>
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 pt-5">
        <Link href="/portal" aria-label="Event home"><Brand hasLogo={branding.portalLogoId} /></Link>
        <nav aria-label="Main" className="order-last flex w-full gap-1 overflow-x-auto md:order-none md:w-auto">
          <NavLink href="/portal" exact>Home</NavLink>
          <NavLink href="/portal/feedback">Feedback</NavLink>
          <NavLink href="/portal/designs">My T-shirt</NavLink>
          {user.role === 'ADMIN' && <NavLink href="/admin">Admin</NavLink>}
        </nav>
        <div className="ml-auto flex items-center gap-2"><MusicControls /><SignOut compact /></div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-5 pb-24 pt-8 sm:pt-12">{children}</main>
      <Welcome title={event.title} heading={event.welcomeHeading} body={event.welcomeBody} name={user.name.split(' ')[0]} />
    </MusicProvider>
  );
}
