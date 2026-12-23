import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { shirtChoices } from '@/server/orders';
import { ownDraft } from '@/server/photos';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { OwnDesigner } from './designer';

export const metadata: Metadata = { title: 'Make your own design' };
const TITLE = 'poster words-in !text-[clamp(2.9rem,1.6rem+4.2vw,5.25rem)] !font-normal';

/** Their own design, once their others are ready and while they can still choose. */
export default async function OwnDesignPage() {
  const user = await requireEmployee();
  const [s, offer] = await Promise.all([portalState(user.employeeId), shirtChoices()]);
  if (!s.designs || !s.window.open || !offer.own) redirect('/portal/designs');
  const draft = await ownDraft(user.employeeId);
  const colours = offer.colours.list.map(({ id, name, hex }) => ({ id, name, hex }));
  const current = colours.find((c) => c.name === s.current?.colourName)?.id;
  return <OwnDesigner draft={draft} colours={colours} colourId={current ?? offer.colours.defaultId ?? colours[0]?.id ?? ''} title={TITLE} />;
}
