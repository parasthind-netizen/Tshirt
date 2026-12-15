import type { Metadata } from 'next';
import { Live } from '@/components/portal/live';
import { Empty, Notice } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { shirtChoices } from '@/server/orders';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { Picker } from './picker';

export const metadata: Metadata = { title: 'My T-shirt' };

export default async function DesignsPage() {
  const user = await requireEmployee();
  const s = await portalState(user.employeeId);
  if (!s.designs) {
    return <div className="glass"><Live /><Empty title="Your designs aren’t ready yet">They’re made from the feedback a teammate writes about you, once your team completes its circle.</Empty></div>;
  }
  const offer = await shirtChoices();
  const designs = offer.designOpen ? s.designs : s.designs.filter((d) => d.slot === offer.slot);
  return (
    <>
      <h1>{designs.length > 1 ? 'Choose your T-shirt' : 'Your T-shirt'}</h1>
      <p className="mt-2 max-w-2xl text-muted">
        {designs.length > 1 ? 'Three designs, made for you.' : 'This design was made for you.'}{s.event.selectionDeadline && s.window.open ? ` Choose by ${formatWhen(s.event.selectionDeadline, s.event.timezone)}.` : ''}
      </p>
      {!s.window.open && <div className="mt-6"><Notice tone="accent">{s.window.reason}</Notice></div>}
      <Picker
        designs={designs} sizes={offer.sizes.map(({ id, label }) => ({ id, name: label }))} colours={offer.colours.list.map(({ id, name, hex }) => ({ id, name, hex }))} types={offer.types.list.map(({ id, name }) => ({ id, name }))}
        defaults={{ slot: offer.slot, colourId: offer.colours.defaultId, typeId: offer.types.defaultId }} canChange={s.window.open}
        current={s.current && { slot: s.current.designSlot, size: s.current.size, type: s.current.shirtType, colourName: s.current.colourName, reference: s.order!.reference }}
      />
    </>
  );
}
