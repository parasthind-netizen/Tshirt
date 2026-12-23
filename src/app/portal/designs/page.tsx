import type { Metadata } from 'next';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { Notice } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { isExtra, OWN_SLOT, PHOTO_SLOT, WORDS_SLOT } from '@/lib/design-spec';
import { db } from '@/server/db';
import { shirtChoices } from '@/server/orders';
import { people } from '@/server/notes';
import { frozenSizes, portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { Picker } from './picker';

export const metadata: Metadata = { title: 'My T-shirt' };
const TITLE = 'poster words-in !text-[clamp(2.9rem,1.6rem+4.2vw,5.25rem)] !font-normal';

export default async function DesignsPage({ searchParams }: { searchParams: Promise<{ pick?: string }> }) {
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
  const made = s.designs.filter((d) => !isExtra(d.slot));
  // Photos are choices while the event team allows them, and stay visible if their order already has one.
  const ordered = (slot: number) => s.current?.designSlot === slot;
  const own = s.designs.find((d) => d.slot === PHOTO_SLOT && (offer.ownPhoto || ordered(d.slot)));
  const given = s.designs.filter((d) => d.slot > PHOTO_SLOT && d.slot < OWN_SLOT && (offer.photo || ordered(d.slot)));
  const mine = s.designs.find((d) => d.slot === OWN_SLOT && (offer.own || ordered(d.slot)));
  // A teammate's words, as written, where people read their letters.
  const words = s.designs.find((d) => d.slot === WORDS_SLOT && (offer.words || ordered(d.slot)));
  const writers = offer.words && s.open && s.window.open ? (s.notes?.about ?? []).filter((l) => l.text && l.name !== 'A former teammate') : [];
  const senders = new Map((await db.employee.findMany({ where: { id: { in: [...given.flatMap((d) => d.photoBy ?? []), ...(words?.wordsBy ? [words.wordsBy] : [])] } }, select: { id: true, fullName: true, deletedAt: true } })).map((p) => [p.id, p.deletedAt ? null : p.fullName.split(' ')[0]]));
  const designs = [...(offer.designOpen ? made : made.filter((d) => d.slot === offer.slot)), ...given, ...(words ? [words] : []), ...(own ? [own] : []), ...(mine ? [mine] : [])];
  const label = (d: (typeof designs)[number]) => (d.slot === PHOTO_SLOT ? 'Your photo' : d.slot === OWN_SLOT ? 'Your design'
    : d.slot === WORDS_SLOT ? `Words from ${(d.wordsBy && senders.get(d.wordsBy)) || 'a teammate'}`
      : d.slot > PHOTO_SLOT ? `Photo from ${(d.photoBy && senders.get(d.photoBy)) || 'a teammate'}` : `Design ${d.slot}`);
  const withSizes = await Promise.all(designs.map(async (d) => ({ slot: d.slot, revisionId: d.revisionId, label: label(d), ...(await frozenSizes(d.revisionId)) })));
  const photos = given.length > 0;
  return (
    <Picker
      heading={
        <>
          <h1 className={TITLE}>{designs.length > 1 || offer.ownPhoto ? 'Choose your T-shirt' : 'Your T-shirt'}</h1>
          <p className="mt-3 max-w-xl text-muted">
            {made.length > 1 && offer.designOpen ? 'Three designs, made for you' : 'This design was made for you'}{photos ? `, and ${given.length === 1 ? 'a photo' : 'photos'} your teammates sent` : ''}{offer.ownPhoto ? ', or a photo of your own' : ''}.{offer.own ? ' Or make your own.' : ''}{s.event.selectionDeadline && s.window.open ? ` Choose by ${formatWhen(s.event.selectionDeadline, s.event.timezone)}.` : ''}
          </p>
          {!s.window.open && <div className="mt-5"><Notice tone="accent">{s.window.reason}</Notice></div>}
        </>
      }
      designs={withSizes} sizes={offer.sizes.map(({ id, label }) => ({ id, name: label }))} colours={offer.colours.list.map(({ id, name, hex, tone }) => ({ id, name, hex, tone }))} types={offer.types.list.map(({ id, name }) => ({ id, name }))}
      defaults={{ slot: offer.slot, colourId: offer.colours.defaultId, typeId: offer.types.defaultId }} canChange={s.window.open} photo={offer.ownPhoto} own={offer.own} picked={Number((await searchParams).pick) || null} writers={writers.map((l) => ({ id: l.personId, name: l.name, text: l.text }))} wordsBy={words?.wordsBy ?? null}
      current={s.current && { slot: s.current.designSlot, revisionId: s.current.designRevisionId, size: s.current.size, type: s.current.shirtType, colourName: s.current.colourName, reference: s.order!.reference }}
    />
  );
}
