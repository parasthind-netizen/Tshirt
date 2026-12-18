import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Reveal } from '@/components/shirt/reveal';
import { PHOTO_SLOT } from '@/lib/design-spec';
import { portalState, shirtArt } from '@/server/portal';
import { requireEmployee } from '@/server/session';

export const metadata: Metadata = { title: 'Your T-shirt' };

export default async function RevealPage() {
  const user = await requireEmployee();
  const { current, order, window } = await portalState(user.employeeId);
  if (!current || !order) redirect('/portal/designs');
  const first = user.name.split(' ')[0];
  const { art, mockups } = await shirtArt(current.designRevisionId, { hex: current.colourHex, tone: current.tone });
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="poster words-in !text-[clamp(2.7rem,1.5rem+4.6vw,5.25rem)] !font-normal">Made for {first}</h1>
          <p className="mt-2 text-muted">{current.designSlot === PHOTO_SLOT ? 'Your photo' : `Design ${current.designSlot}`}, {current.shirtType && `${current.shirtType}, `}size {current.size}, {current.colourName}. Order {order.reference} is saved.</p>
        </div>
        {window.open && <Link href="/portal/designs" className="btn btn-quiet">Change my choice</Link>}
      </div>
      <Reveal colour={current.colourHex} colourName={current.colourName} label={`Your ${current.colourName} T-shirt, front then back`} words={`Made for ${first}`} art={art} mockups={mockups} />
    </>
  );
}
