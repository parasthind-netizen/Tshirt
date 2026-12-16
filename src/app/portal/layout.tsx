import { House, PenLine, Settings2, Shirt } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { DockLink } from '@/components/portal/dock-link';
import { Live } from '@/components/portal/live';
import { MusicControls, MusicProvider } from '@/components/portal/music';
import { SmoothScroll } from '@/components/portal/smooth-scroll';
import { Welcome } from '@/components/portal/welcome';
import { Backdrop } from '@/components/shirt/stage-host';
import { SignOut } from '@/components/sign-out';
import { welcomeText } from '@/lib/settings-schema';
import { requireEmployee } from '@/server/session';
import { getSetting } from '@/server/settings';
import { siteShirt } from '@/server/site-shirt';
import { greetingFor } from '@/server/voice';

export default async function PortalLayout({ children }: { children: ReactNode }) {
  const user = await requireEmployee();
  const [event, method, branding, music, shirt, voice] = await Promise.all([getSetting('event'), getSetting('method'), getSetting('branding'), getSetting('music'), siteShirt(), greetingFor(user.name)]);
  const config = music.enabled && music.assetId ? { src: `/api/music?v=${music.assetId}`, volume: music.volume, playOn: music.playOn } : null;
  return (
    <MusicProvider config={config}>
      <Backdrop logo={branding.portalLogoId} company={event.companyName} shirt={shirt} />
      <SmoothScroll />
      <Live />
      <div className="portal-shell">
        <a href="#main" className="btn btn-primary sr-only !fixed left-4 top-4 z-50 focus:not-sr-only">Skip to content</a>
        <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-4 pt-4 sm:px-6 [&>*]:pointer-events-auto">
          <Link href="/portal" aria-label="Event home" className="pill-bar h-13 max-w-[52vw] !px-4"><Brand logo={branding.portalLogoId} name={branding.nameWithLogo} company={event.companyName} className="h-6" /></Link>
          <div className="pill-bar h-13 gap-1"><MusicControls /><SignOut compact /></div>
        </header>
        <nav aria-label="Main" className="dock fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:bottom-auto md:top-4 md:pb-0 md:[pointer-events:none]">
          <div className="pill-bar pointer-events-auto h-16 w-full max-w-md gap-1 md:h-13 md:w-auto md:max-w-none">
            <DockLink href="/portal" exact icon={<House aria-hidden />}>Home</DockLink>
            <DockLink href="/portal/feedback" icon={<PenLine aria-hidden />}>Feedback</DockLink>
            <DockLink href="/portal/designs" also="/portal/reveal" icon={<Shirt aria-hidden />}>My T-shirt</DockLink>
            {user.role === 'ADMIN' && <DockLink href="/admin" icon={<Settings2 aria-hidden />}>Admin</DockLink>}
          </div>
        </nav>
        <main id="main" className="mx-auto max-w-7xl px-5 pb-16 pt-24 sm:px-8">{children}</main>
        <footer className="mx-auto max-w-7xl px-5 pb-32 sm:px-8 md:pb-10"><p className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-line pt-5 text-[0.925rem] text-muted"><span className="font-semibold text-ink">{event.companyName}</span><span>{event.title}</span></p></footer>
      </div>
      <Welcome logo={branding.portalLogoId} nameWithLogo={branding.nameWithLogo} company={event.companyName} title={event.title} heading={event.welcomeHeading} body={welcomeText(event.welcomeBody, method.kind)} greeting={event.greeting} voice={voice && `/api/greeting?v=${voice.version}`} name={user.name.split(' ')[0]} />
    </MusicProvider>
  );
}
