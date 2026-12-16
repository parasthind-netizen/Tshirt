import type { Metadata } from 'next';
import { AdminAccess, DatesForm, DomainsForm, FeedbackRules, PrintForm } from '@/components/admin/event-forms';
import { AiForm, MethodForm } from '@/components/admin/method-forms';
import { PageHead } from '@/components/ui/bits';
import { db } from '@/server/db';
import { wordsState } from '@/server/designs';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Event Settings' };

export default async function SettingsPage() {
  const user = await requireAdmin();
  const [method, ai, made, writers, event, feedback, print, admins, active, orders, approved] = await Promise.all([
    getSetting('method'), getSetting('ai'), wordsState(), db.employee.count({ where: { active: true, registeredAt: { not: null }, designSet: null, teamId: { not: null } } }),
    getSetting('event'), getSetting('feedback'), getSetting('print'),
    db.user.findMany({ where: { role: 'ADMIN' }, orderBy: { name: 'asc' } }), db.chain.count({ where: { status: 'ACTIVE' } }), db.shirtOrder.count(), db.designSet.count({ where: { status: { not: 'DRAFT' } } }),
  ]);
  return (
    <>
      <PageHead title="Event Settings">Event name, site colours and music are under Branding & Music. Shirt designs, colours, sizes and types are under T-shirt Defaults.</PageHead>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="xl:col-span-2"><MethodForm key={JSON.stringify(method)} saved={method} tz={event.timezone} writers={writers} running={active} /></div>
        <div className="xl:col-span-2"><AiForm enabled={ai.enabled} hasKey={!!ai.keyEnc} inUse={method.kind === 'open'} made={made} /></div>
        <DatesForm event={event} orders={orders} />
        <DomainsForm domains={event.allowedDomains} />
        <div className="xl:col-span-2"><FeedbackRules initial={feedback} activeChains={active} chains={method.kind === 'chain'} /></div>
        <PrintForm initial={print} approved={approved} />
        <AdminAccess admins={admins.map((a) => ({ id: a.id, name: a.name, email: a.email, canReviewFeedback: a.canReviewFeedback }))} me={user.id} />
      </div>
    </>
  );
}
