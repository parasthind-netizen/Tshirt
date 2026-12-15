import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { AmbientShirt } from '@/components/shirt/ambient-shirt';
import { getSetting } from '@/server/settings';

export async function AuthShell({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  const [event, branding] = await Promise.all([getSetting('event'), getSetting('branding')]);
  return (
    <main className="mx-auto grid min-h-dvh max-w-6xl items-center gap-x-12 gap-y-6 px-5 py-8 lg:grid-cols-[1fr_26rem]">
      <section className="lg:self-stretch lg:py-6">
        <Brand hasLogo={branding.portalLogoId} className="h-9" />
        <div className="mt-8 lg:mt-14">
          <p className="max-w-xl font-display text-[clamp(2.1rem,1.3rem+3.2vw,3.6rem)] font-bold leading-[1.04] tracking-[-0.025em]">{event.welcomeHeading}</p>
          <p className="mt-4 max-w-md text-muted">{event.welcomeBody}</p>
        </div>
        <div className="relative mt-4 hidden h-[26rem] lg:block">
          <AmbientShirt />
        </div>
      </section>
      <section className="glass p-6 sm:p-8">
        <h1 className="!text-2xl">{title}</h1>
        {intro && <p className="mt-1.5 text-muted">{intro}</p>}
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}
