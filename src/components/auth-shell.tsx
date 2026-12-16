import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { Backdrop, ShirtSlot } from '@/components/shirt/stage-host';
import { welcomeText } from '@/lib/settings-schema';
import { getSetting } from '@/server/settings';
import { siteShirt } from '@/server/site-shirt';

export async function AuthShell({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  const [event, method, branding, shirt] = await Promise.all([getSetting('event'), getSetting('method'), getSetting('branding'), siteShirt()]);
  return (
    <main className="mx-auto grid min-h-dvh max-w-7xl gap-x-14 px-5 py-6 sm:px-8 lg:grid-cols-[minmax(0,1.2fr)_26rem] lg:grid-rows-[auto_1fr] lg:py-9">
      <Backdrop logo={branding.portalLogoId} company={event.companyName} shirt={shirt} />
      <div className="lg:col-span-2"><Brand full logo={branding.portalLogoId} name={branding.nameWithLogo} company={event.companyName} className="h-9" /></div>
      <section className="flex min-w-0 flex-col max-lg:text-center lg:min-h-0">
        <p className="poster words-in order-2 text-[clamp(2.8rem,min(12.5vw,12svh),4.5rem)] lg:order-none lg:mt-8 lg:text-[clamp(4rem,min(7vw,13svh),7.5rem)]">{event.welcomeHeading}</p>
        <p className="rise order-3 mx-auto mt-3 max-w-md text-muted max-lg:hidden lg:mx-0 lg:mt-4">{welcomeText(event.welcomeBody, method.kind)}</p>
        {/* On wide screens as wide as a line of the headline above it, which is 5.1 times its type size, so the shirt hangs under the words. */}
        <ShirtSlot words={event.welcomeHeading} className="order-1 h-[27svh] min-h-44 lg:order-none lg:mt-2 lg:h-auto lg:min-h-80 lg:w-[min(100%,calc(5.1*clamp(4rem,min(7vw,13svh),7.5rem)))] lg:flex-1" />
      </section>
      <section className="glass rise mx-auto mt-6 w-full max-w-md self-center p-6 sm:p-8 lg:mt-0">
        <h1 className="!text-[1.75rem]">{title}</h1>
        {intro && <p className="mt-1.5 text-muted">{intro}</p>}
        <div className="mt-6">{children}</div>
        {branding.portalLogoId && !branding.nameWithLogo && <p className="hint mt-6 border-t border-line pt-4 text-center">{event.companyName}</p>}
      </section>
    </main>
  );
}
