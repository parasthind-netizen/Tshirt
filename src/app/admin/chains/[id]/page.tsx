import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CancelChain, ChainEditor, GenerateDesigns, TurnActions } from '@/components/admin/chain-actions';
import { RawFeedback } from '@/components/admin/raw-feedback';
import { Timeline } from '@/components/admin/timeline';
import { ChainRing } from '@/components/chain-ring';
import { Live } from '@/components/portal/live';
import { Notice, PageHead, Pill } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { planStart, startRules, startView } from '@/server/chain-start';
import { checkOrder } from '@/server/chains';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Feedback chain' };

export default async function ChainPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin();
  const { id } = await params;
  const chain = await db.chain.findUnique({
    where: { id }, include: { team: true, designSets: { include: { employee: true } }, turns: { include: { author: true, recipient: true, _count: { select: { feedback: true } } }, orderBy: [{ position: 'asc' }, { openedAt: 'asc' }] } },
  });
  if (!chain) notFound();
  const [{ timezone: tz }, members, check] = await Promise.all([
    getSetting('event'),
    db.employee.findMany({ where: { OR: [{ teamId: chain.teamId, active: true }, { id: { in: chain.memberOrder } }] }, select: { id: true, fullName: true, registeredAt: true, active: true } }),
    checkOrder(db, chain.teamId, chain.memberOrder),
  ]);
  const rules = await startRules();
  const plan = chain.status === 'DRAFT' && rules.auto ? planStart(await db.team.findUniqueOrThrow({ where: { id: chain.teamId }, select: startView }), rules.startBy).state : null;
  const ids = [id, ...chain.turns.map((t) => t.id)];
  const activity = await db.activity.findMany({ where: { entityType: { in: ['Chain', 'ChainTurn'] }, entityId: { in: ids } }, orderBy: { id: 'desc' }, take: 60, include: { employee: { select: { id: true, fullName: true } } } });
  const people = members.map((m) => ({ id: m.id, name: m.fullName, registered: !!m.registeredAt }));
  const name = (x: string) => people.find((p) => p.id === x)?.name ?? 'Removed';
  const draft = chain.status === 'DRAFT' || chain.status === 'SCHEDULED';
  const live = chain.turns.filter((t) => t.status !== 'CANCELLED');
  const withdrawn = chain.turns.filter((t) => t.status === 'CANCELLED');
  const now = new Date();
  const ring = draft
    ? chain.memberOrder.map((m) => ({ id: m, authorId: m, name: name(m), status: 'PENDING' as const }))
    : live.map((t) => ({ id: t.id, authorId: t.authorId, name: t.author.fullName, status: t.status as 'PENDING' | 'OPEN' | 'SUBMITTED', overdue: t.status === 'OPEN' && t.deadlineAt! < now }));
  const released = chain.designSets.filter((s) => s.status !== 'DRAFT').length;
  return (
    <>
      {!draft && <Live />}
      <p className="mb-3 text-[0.925rem]"><Link className="link" href="/admin/chains">All chains</Link></p>
      <PageHead title={chain.team.name} actions={<>{chain.status === 'COMPLETE' && <Link className="btn btn-primary" href="/admin/designs">Review designs</Link>}{chain.status !== 'COMPLETE' && chain.status !== 'CANCELLED' && <CancelChain id={id} draft={draft} submitted={live.filter((t) => t.status === 'SUBMITTED').length} />}</>}>
        {chain.status === 'DRAFT' && `Draft. Nobody has been notified.${plan === 'waiting' ? ' It starts by itself once everyone in it has registered. You can also publish it now.' : plan === 'ready' ? (rules.when === 'before' ? ` It starts by itself ${formatWhen(rules.startsAt, tz)}.` : rules.when === 'during' ? ' It starts by itself in a few seconds.' : '') : ''}`}
        {chain.status === 'SCHEDULED' && `Starts ${formatWhen(chain.scheduledAt, tz)}.`}
        {chain.status === 'ACTIVE' && `Published ${formatWhen(chain.publishedAt, tz)}.`}
        {chain.status === 'COMPLETE' && `Completed ${formatWhen(chain.completedAt, tz)}.`}
        {chain.status === 'CANCELLED' && 'Cancelled. Submitted feedback is kept.'}
      </PageHead>
      <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-7">
          {draft ? (
            <ChainEditor key={chain.memberOrder.join()} mode="draft" id={id} teamId={chain.teamId} people={people} order={chain.memberOrder} minutes={chain.turnDurationMinutes} scheduledAt={chain.scheduledAt?.toISOString() ?? null} tz={tz} initialCheck={check} />
          ) : (
            <>
              {chain.status === 'COMPLETE' && !chain.designsGeneratedAt && <Notice tone="accent" title="Designs are being created"><p className="text-muted">The background worker makes three drafts per person. This usually takes a few seconds.</p><GenerateDesigns chainId={id} /></Notice>}
              <ol className="glass divide-y divide-line" aria-label="Turns">
                {live.map((t) => {
                  const overdue = t.status === 'OPEN' && t.deadlineAt! < now;
                  return (
                    <li key={t.id} className="px-5 py-4" data-status={t.status}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-medium"><Link className="hover:underline" href={`/admin/employees/${t.authorId}`}>{t.author.fullName}</Link> <span className="text-muted" aria-label="gives feedback to">→</span> <Link className="hover:underline" href={`/admin/employees/${t.recipientId}`}>{t.recipient.fullName}</Link></p>
                          <p className={`text-[0.9rem] ${overdue ? 'text-bad' : 'text-muted'}`}>
                            {t.status === 'SUBMITTED' ? `Submitted ${formatWhen(t.submittedAt, tz)}${t._count.feedback > 1 ? `, revision ${t._count.feedback}` : ''}` : t.status === 'OPEN' ? `${overdue ? 'Was due' : 'Due'} ${formatWhen(t.deadlineAt, tz)}` : 'Opens after the turn above'}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Pill tone={overdue ? 'bad' : t.status === 'OPEN' ? 'accent' : t.status === 'SUBMITTED' ? 'ok' : 'neutral'}>{overdue ? 'Overdue' : t.status === 'OPEN' ? 'Open' : t.status === 'SUBMITTED' ? 'Submitted' : 'Waiting'}</Pill>
                          {t._count.feedback > 0 && user.canReviewFeedback && <RawFeedback turnId={t.id} />}
                          {chain.status !== 'CANCELLED' && <TurnActions turnId={t.id} status={t.status} deadline={t.deadlineAt?.toISOString() ?? null} tz={tz} author={t.author.fullName} openAuthor={live.find((x) => x.status === 'OPEN')?.author.fullName ?? null} complete={chain.status === 'COMPLETE'} released={released} />}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {chain.status === 'ACTIVE' && live.some((t) => t.status !== 'SUBMITTED') && (
                <ChainEditor key={chain.memberOrder.join()} mode="revise" id={id} teamId={chain.teamId} people={people} order={chain.memberOrder} minutes={chain.turnDurationMinutes} scheduledAt={null} tz={tz} initialCheck={check} />
              )}
              {withdrawn.length > 0 && <details className="text-[0.95rem]"><summary className="link w-fit">{withdrawn.length} withdrawn assignment{withdrawn.length > 1 ? 's' : ''}</summary><ul className="mt-2 space-y-1 text-muted">{withdrawn.map((t) => <li key={t.id}>{t.author.fullName} → {t.recipient.fullName}</li>)}</ul></details>}
            </>
          )}
          <section><h2 className="mb-3">Chain history</h2><div className="glass"><Timeline entries={activity} tz={tz} withPerson /></div></section>
        </div>
        <aside className="glass order-first h-fit p-6 xl:order-none">{ring.length > 0 && <ChainRing turns={ring} label={`${chain.team.name} chain`} />}</aside>
      </div>
    </>
  );
}
