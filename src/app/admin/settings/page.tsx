import type { Metadata } from 'next';
import { AdminAccess, DatesForm, DomainsForm, FeedbackRules, PrintForm, ShirtOptionsForm } from '@/components/admin/event-forms';
import { PageHead } from '@/components/ui/bits';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Event Settings' };

export default async function SettingsPage() {
  const user = await requireAdmin();
  const [event, feedback, print, sizes, colours, admins, active, orders, approved] = await Promise.all([
    getSetting('event'), getSetting('feedback'), getSetting('print'), db.shirtSize.findMany({ orderBy: { sort: 'asc' } }), db.shirtColour.findMany({ orderBy: { sort: 'asc' } }),
    db.user.findMany({ where: { role: 'ADMIN' }, orderBy: { name: 'asc' } }), db.chain.count({ where: { status: 'ACTIVE' } }), db.shirtOrder.count(), db.designSet.count({ where: { status: { not: 'DRAFT' } } }),
  ]);
  return (
    <>
      <PageHead title="Event Settings">Event name, colours, welcome text and music are under Branding & Music.</PageHead>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <DatesForm event={event} orders={orders} />
        <DomainsForm domains={event.allowedDomains} />
        <div className="xl:col-span-2"><FeedbackRules initial={feedback} activeChains={active} /></div>
        <div className="xl:col-span-2"><ShirtOptionsForm sizes={sizes.map(({ id, label, active: on }) => ({ id, label, active: on }))} colours={colours.map(({ id, name, hex, tone, active: on }) => ({ id, name, hex, tone, active: on }))} orders={orders} /></div>
        <PrintForm initial={print} approved={approved} />
        <AdminAccess admins={admins.map((a) => ({ id: a.id, name: a.name, email: a.email, canReviewFeedback: a.canReviewFeedback }))} me={user.id} />
      </div>
    </>
  );
}
