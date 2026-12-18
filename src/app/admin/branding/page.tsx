import type { Metadata } from 'next';
import { LogoPanel, MusicPanel, PrintLogoPanel } from '@/components/admin/branding-panels';
import { SiteShirtPanel } from '@/components/admin/site-shirt';
import { DatesForm, EventIdentity } from '@/components/admin/event-forms';
import { PageHead } from '@/components/ui/bits';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';
import { logoTheme } from '@/server/uploads';
import { voiceState } from '@/server/voice';

export const metadata: Metadata = { title: 'Branding & Music' };

export default async function Branding() {
  await requireAdmin();
  const [event, branding, music, print, colours, drafts, released, orders, voice] = await Promise.all([
    getSetting('event'), getSetting('branding'), getSetting('music'), getSetting('print'), db.shirtColour.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { id: true, name: true, hex: true, tone: true } }),
    db.designSet.count({ where: { status: 'DRAFT' } }), db.designSet.count({ where: { status: { not: 'DRAFT' } } }), db.shirtOrder.count(), voiceState(),
  ]);
  const assets = new Map((await db.asset.findMany({ where: { id: { in: [branding.portalLogoId, branding.printLogoOnDarkId, branding.printLogoOnLightId, music.assetId].filter((x): x is string => !!x) } } })).map((a) => [a.id, { id: a.id, name: a.filename ?? 'File', width: a.width, height: a.height }]));
  const asset = (id: string | null) => (id ? (assets.get(id) ?? null) : null);
  const fromLogo = await logoTheme(branding.portalLogoId ?? branding.printLogoOnLightId ?? branding.printLogoOnDarkId);
  return (
    <>
      <PageHead title="Branding & Music" />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6"><EventIdentity event={event} voice={voice} fromLogo={fromLogo} /><DatesForm event={event} orders={orders} /></div>
        <div className="space-y-6"><LogoPanel logo={asset(branding.portalLogoId)} nameWithLogo={branding.nameWithLogo} company={event.companyName} /><MusicPanel key={music.assetId ?? 'none'} track={asset(music.assetId)} initial={{ enabled: music.enabled, playOn: music.playOn, volume: music.volume }} /></div>
        <div className="space-y-6 xl:col-span-2">
          <SiteShirtPanel logoId={branding.portalLogoId} company={event.companyName} colours={colours} initial={branding.siteShirt} />
          <PrintLogoPanel dark={asset(branding.printLogoOnDarkId)} light={asset(branding.printLogoOnLightId)} colours={colours} print={print} drafts={drafts} released={released} initial={{ logoWidthIn: branding.logoWidthIn, logoOffsetXIn: branding.logoOffsetXIn, logoTopIn: branding.logoTopIn }} />
        </div>
      </div>
    </>
  );
}
