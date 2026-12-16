import type { Metadata } from 'next';
import { ShirtOptionsForm } from '@/components/admin/event-forms';
import { ChoiceForm, DesignDefaults } from '@/components/admin/shirt-defaults';
import { PageHead } from '@/components/ui/bits';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'T-shirt Defaults' };

export default async function ShirtDefaultsPage() {
  await requireAdmin();
  const [designs, choice, sizes, colours, types, orders, waiting, branding, method] = await Promise.all([
    getSetting('designDefaults'), getSetting('shirtChoice'), db.shirtSize.findMany({ orderBy: { sort: 'asc' } }), db.shirtColour.findMany({ orderBy: { sort: 'asc' } }), db.shirtType.findMany({ orderBy: { sort: 'asc' } }),
    db.shirtOrder.count(), db.designSet.count({ where: { employee: { order: null } } }), getSetting('branding'), getSetting('method'),
  ]);
  const on = <T extends { active: boolean }>(list: T[]) => list.filter((x) => x.active);
  const files = new Map((await db.asset.findMany({ where: { id: { in: [branding.printLogoOnDarkId, branding.printLogoOnLightId].filter((x): x is string => !!x) } } })).map((a) => [a.id, { id: a.id, name: a.filename ?? 'File', width: a.width, height: a.height }]));
  const logos = {
    dark: files.get(branding.printLogoOnDarkId ?? '') ?? null, light: files.get(branding.printLogoOnLightId ?? '') ?? null,
    placement: { widthIn: branding.logoWidthIn, offsetXIn: branding.logoOffsetXIn, topIn: branding.logoTopIn },
  };
  const ids = [...sizes, ...colours, ...types].map((x) => x.id).join();
  return (
    <>
      <PageHead title="T-shirt Defaults">Set the starting designs, the shirts on offer, and how much each employee can change.</PageHead>
      <div className="space-y-6">
        <DesignDefaults symbols={method.kind === 'open'} saved={designs} waiting={waiting} ordered={orders} logos={logos} colours={on(colours).map(({ id, name, hex, tone }) => ({ id, name, hex, tone }))} />
        <ChoiceForm saved={choice} orders={orders} colours={on(colours).map(({ id, name }) => ({ id, name }))} types={on(types).map(({ id, name }) => ({ id, name }))} />
        {/* Remounts once new rows have ids, so saving twice never recreates them. */}
        <ShirtOptionsForm
          key={ids} orders={orders} sizes={sizes.map(({ id, label, active }) => ({ id, label, active }))} types={types.map(({ id, name, active }) => ({ id, name, active }))}
          colours={colours.map(({ id, name, hex, tone, active }) => ({ id, name, hex, tone, active }))}
        />
      </div>
    </>
  );
}
