import type { Metadata } from 'next';
import Link from 'next/link';
import { ChainStart, LetTeamStart, StartChain } from '@/components/admin/chain-actions';
import { NoteBoard } from '@/components/admin/note-board';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { duration, formatWhen } from '@/lib/dates';
import { nameList, planStart, startRules, startView } from '@/server/chain-start';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Feedback Chains' };
const CHAIN_TONE = { DRAFT: 'neutral', SCHEDULED: 'warn', ACTIVE: 'accent', COMPLETE: 'ok', CANCELLED: 'neutral' } as const;
const ORDER = { ACTIVE: 0, SCHEDULED: 1, DRAFT: 2, COMPLETE: 3, CANCELLED: 4 };

export default async function Chains() {
  const user = await requireAdmin();
  const [chains, teams, { timezone }, rules, all] = await Promise.all([
    db.chain.findMany({ include: { team: { include: { department: true } }, turns: { where: { status: { not: 'CANCELLED' } }, include: { author: true, recipient: true }, orderBy: { position: 'asc' } } }, orderBy: { createdAt: 'desc' } }),
    db.team.findMany({ where: { archived: false, chains: { none: { status: { in: ['DRAFT', 'SCHEDULED', 'ACTIVE'] } } }, OR: [{ chains: { none: { status: 'COMPLETE' } } }, { employees: { some: { active: true, designSet: null } } }] }, include: { department: true, employees: { where: { active: true }, select: { designSet: { select: { id: true } } } }, _count: { select: { chains: { where: { status: 'COMPLETE' } } } } }, orderBy: { name: 'asc' } }),
    getSetting('event'), startRules(), db.team.findMany({ where: { archived: false }, select: startView }),
  ]);
  const now = new Date();
  const plans = new Map(all.map((t) => [t.id, planStart(t, rules.startBy, now)]));
  /** What the team is waiting for, in words. */
  const next = (id: string) => {
    const plan = plans.get(id);
    if (!rules.auto || !plan) return null;
    if (plan.state === 'held') return 'Its chain was cancelled, so it does not start by itself.';
    if (plan.state === 'waiting') return `Waiting for ${nameList(plan.names)} to register.`;
    if (plan.state === 'yours') return 'Everyone was registered when this draft was made, so it waits for you to publish it.';
    if (plan.state === 'ready') return rules.when === 'before' ? `Everyone is ready. Starts ${formatWhen(rules.startsAt, timezone)}.` : rules.when === 'after' ? null : 'Starts in a few seconds.';
    return null;
  };
  const late = (c: (typeof chains)[number]) => c.turns.find((t) => t.status === 'OPEN' && c.status === 'ACTIVE' && t.deadlineAt! < now);
  const sorted = [...chains].sort((a, b) => Number(!!late(b)) - Number(!!late(a)) || ORDER[a.status] - ORDER[b.status]);
  const head = !rules.chains ? <NoteBoard canRead={user.canReviewFeedback} /> : (
    <>
      <PageHead title="Feedback Chains">Everyone writes to one teammate and hears from another. One turn is open at a time in each team.</PageHead>
      <ChainStart
        key={rules.startBy ?? ''} on={rules.auto} startBy={rules.startBy} tz={timezone} ready={[...plans.values()].filter((p) => p.state === 'ready').length}
        notYet={rules.when === 'before' ? `The event starts ${formatWhen(rules.startsAt, timezone)}. No chain starts by itself before that.` : rules.when === 'after' ? 'The event has ended, so no new chain starts by itself. You can change the dates under Event Settings.' : null}
      />
    </>
  );
  if (!rules.chains && !sorted.length) return head;
  return (
    <>
      {head}
      {rules.chains && teams.length > 0 && (
        <section className="mb-9">
          <h2 className="mb-3">{rules.auto ? 'Teams that have not started' : 'Teams that need a chain'}</h2>
          <ul className="glass divide-y divide-line">
            {teams.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div><p className="font-medium">{t.name}</p><p className="text-[0.9rem] text-muted">{t.department.name}, {t.employees.length} {t.employees.length === 1 ? 'member' : 'members'}{t._count.chains > 0 && `. ${t.employees.filter((e) => !e.designSet).length} joined or started over after the last chain`}</p>{t.employees.length >= 2 && next(t.id) && <p className="text-[0.9rem]">{next(t.id)}</p>}</div>
                {t.employees.length >= 2 ? <div className="flex flex-wrap gap-2">{rules.auto && plans.get(t.id)?.state === 'held' && <LetTeamStart teamId={t.id} />}<StartChain teamId={t.id} /></div> : <p className="hint">Needs at least two members</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!rules.chains && <h2 className="mb-3 mt-10">Feedback chains from before</h2>}
      <div className="glass">
        {sorted.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Team</th><th>Status</th><th>Progress</th><th>Now</th><th>Deadline</th></tr></thead>
              <tbody>
                {sorted.map((c) => {
                  const open = c.turns.find((t) => t.status === 'OPEN');
                  const done = c.turns.filter((t) => t.status === 'SUBMITTED').length;
                  const overdue = late(c);
                  return (
                    <tr key={c.id}>
                      <td><Link className="font-medium hover:underline" href={`/admin/chains/${c.id}`}>{c.team.name}</Link><span className="block text-[0.875rem] text-muted">{c.team.department.name}</span></td>
                      <td>{overdue ? <Pill tone="bad">Overdue</Pill> : <Pill tone={CHAIN_TONE[c.status]}>{c.status[0] + c.status.slice(1).toLowerCase()}</Pill>}</td>
                      <td className="tabular">{c.turns.length ? `${done} of ${c.turns.length}` : `${c.memberOrder.length} members`}</td>
                      <td>{open ? `${open.author.fullName} → ${open.recipient.fullName}` : c.status === 'SCHEDULED' ? `Starts ${formatWhen(c.scheduledAt, timezone)}` : c.status === 'DRAFT' && next(c.teamId) ? next(c.teamId) : <span className="text-muted">Nothing open</span>}</td>
                      <td className={overdue ? 'text-bad' : ''}>{open ? (overdue ? `${duration((now.getTime() - open.deadlineAt!.getTime()) / 60_000)} late` : formatWhen(open.deadlineAt, timezone)) : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No chains yet">{rules.auto ? 'The first one starts as soon as everyone in a team has registered.' : 'Set one up for a team above. You can review the order before anyone is notified.'}</Empty>}
      </div>
    </>
  );
}
