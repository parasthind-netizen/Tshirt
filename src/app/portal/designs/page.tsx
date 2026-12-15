import type { Metadata } from 'next';
import { Live } from '@/components/portal/live';
import { Empty, Notice } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { db } from '@/server/db';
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
  const [sizes, colours] = await Promise.all([
    db.shirtSize.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { id: true, label: true } }),
    db.shirtColour.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { id: true, name: true, hex: true } }),
  ]);
  return (
    <>
      <h1>Choose your T-shirt</h1>
      <p className="mt-2 max-w-2xl text-muted">
        Three designs from the words a teammate wrote about you.{s.event.selectionDeadline && s.window.open ? ` Choose by ${formatWhen(s.event.selectionDeadline, s.event.timezone)}.` : ''}
      </p>
      {!s.window.open && <div className="mt-6"><Notice tone="accent">{s.window.reason}</Notice></div>}
      <Picker
        designs={s.designs} sizes={sizes} colours={colours} canChange={s.window.open}
        current={s.current && { slot: s.current.designSlot, size: s.current.size, colourName: s.current.colourName, colourHex: s.current.colourHex, reference: s.order!.reference }}
      />
    </>
  );
}
