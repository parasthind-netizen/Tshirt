import type { Metadata } from 'next';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { Notice } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { shirtChoices } from '@/server/orders';
import { people } from '@/server/notes';
import { frozenSizes, portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { Picker } from './picker';

export const metadata: Metadata = { title: 'My T-shirt' };
const TITLE = 'poster words-in !text-[clamp(2.9rem,1.6rem+4.2vw,5.25rem)] !font-normal';

export default async function DesignsPage() {
  const user = await requireEmployee();
  const s = await portalState(user.employeeId);
  if (!s.designs) {
    return (
      <section className="grid items-center gap-8 md:min-h-[calc(100svh-12rem)] md:grid-cols-2">
        <ShirtSlot view="back" words="On the cutting table" className="h-[42svh] min-h-64 md:order-last md:h-[min(72svh,44rem)]" />
        <div>
          <h1 className={TITLE}>Your designs aren’t ready yet</h1>
          <p className="mt-4 max-w-md text-[1.075rem] text-muted">{!s.open ? 'They’re made from the feedback a teammate writes about you, once your team completes its circle.' : s.notes?.ready ? 'Your teammates’ words are being turned into three designs right now.' : `They’re made from what your teammates write about you${s.notes?.need ? `, once you have written to ${people(s.notes.need)} and heard from ${s.notes.need}` : ''}.`}</p>
        </div>
      </section>
    );
  }
  const offer = await shirtChoices();
  const designs = offer.designOpen ? s.designs : s.designs.filter((d) => d.slot === offer.slot);
  const withSizes = await Promise.all(designs.map(async (d) => ({ ...d, ...(await frozenSizes(d.revisionId)) })));
  return (
    <Picker
      heading={
        <>
          <h1 className={TITLE}>{designs.length > 1 ? 'Choose your T-shirt' : 'Your T-shirt'}</h1>
          <p className="mt-3 max-w-xl text-muted">
            {designs.length > 1 ? 'Three designs, made for you.' : 'This design was made for you.'}{s.event.selectionDeadline && s.window.open ? ` Choose by ${formatWhen(s.event.selectionDeadline, s.event.timezone)}.` : ''}
          </p>
          {!s.window.open && <div className="mt-5"><Notice tone="accent">{s.window.reason}</Notice></div>}
        </>
      }
      designs={withSizes} sizes={offer.sizes.map(({ id, label }) => ({ id, name: label }))} colours={offer.colours.list.map(({ id, name, hex, tone }) => ({ id, name, hex, tone }))} types={offer.types.list.map(({ id, name }) => ({ id, name }))}
      defaults={{ slot: offer.slot, colourId: offer.colours.defaultId, typeId: offer.types.defaultId }} canChange={s.window.open}
      current={s.current && { slot: s.current.designSlot, size: s.current.size, type: s.current.shirtType, colourName: s.current.colourName, reference: s.order!.reference }}
    />
  );
}
