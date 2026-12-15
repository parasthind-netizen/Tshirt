import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Reveal } from '@/components/shirt/reveal';
import { sheetSize } from '@/server/art/render';
import { db } from '@/server/db';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { readAsset } from '@/server/storage';

export const metadata: Metadata = { title: 'Your T-shirt' };

/** The 3D texture uses the dimensions frozen into the artwork, not today's print settings. */
const frozenSize = async (assetId: string) => sheetSize((await readAsset(assetId)).body);

export default async function RevealPage() {
  const user = await requireEmployee();
  const { current, order, window } = await portalState(user.employeeId);
  if (!current || !order) redirect('/portal/designs');
  const revision = await db.designRevision.findUniqueOrThrow({ where: { id: current.designRevisionId } });
  const dark = current.tone === 'DARK';
  const art = (side: string) => `/api/art/${revision.id}/${side}?tone=${current.tone}`;
  const mockup = (side: string) => `/api/mockup/${revision.id}/${side}?colour=${current.colourHex.slice(1).toLowerCase()}`;
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>Made for you, {user.name.split(' ')[0]}</h1>
          <p className="mt-1.5 text-muted">Design {current.designSlot}, {current.shirtType && `${current.shirtType}, `}size {current.size}, {current.colourName}. Order {order.reference} is saved.</p>
        </div>
        {window.open && <Link href="/portal/designs" className="btn btn-quiet">Change my choice</Link>}
      </div>
      <Reveal
        colour={current.colourHex} colourName={current.colourName} label={`Your ${current.colourName} T-shirt, front then back`}
        art={{ front: art('front'), back: art('back'), frontSize: await frozenSize(dark ? revision.frontDarkId : revision.frontLightId), backSize: await frozenSize(dark ? revision.backDarkId : revision.backLightId) }}
        mockups={{ front: mockup('front'), back: mockup('back') }}
      />
    </>
  );
}
