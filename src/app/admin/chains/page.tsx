import type { Metadata } from 'next';
import Link from 'next/link';
import { StartChain } from '@/components/admin/chain-actions';
import { Live } from '@/components/portal/live';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { duration, formatWhen } from '@/lib/dates';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Feedback Chains' };
const CHAIN_TONE = { DRAFT: 'neutral', SCHEDULED: 'warn', ACTIVE: 'accent', COMPLETE: 'ok', CANCELLED: 'neutral' } as const;
const ORDER = { ACTIVE: 0, SCHEDULED: 1, DRAFT: 2, COMPLETE: 3, CANCELLED: 4 };

export default async function Chains() {
  await requireAdmin();
  const [chains, teams, { timezone }] = await Promise.all([
    db.chain.findMany({ include: { team: { include: { department: true } }, turns: { where: { status: { not: 'CANCELLED' } }, include: { author: true, recipient: true }, orderBy: { position: 'asc' } } }, orderBy: { createdAt: 'desc' } }),
    db.team.findMany({ where: { archived: false, chains: { none: { status: { in: ['DRAFT', 'SCHEDULED', 'ACTIVE'] } } }, OR: [{ chains: { none: { status: 'COMPLETE' } } }, { employees: { some: { active: true, designSet: null } } }] }, include: { department: true, employees: { where: { active: true }, select: { designSet: { select: { id: true } } } }, _count: { select: { chains: { where: { status: 'COMPLETE' } } } } }, orderBy: { name: 'asc' } }),
    getSetting('event'),
  ]);
  const now = new Date();
  const late = (c: (typeof chains)[number]) => c.turns.find((t) => t.status === 'OPEN' && c.status === 'ACTIVE' && t.deadlineAt! < now);
  const sorted = [...chains].sort((a, b) => Number(!!late(b)) - Number(!!late(a)) || ORDER[a.status] - ORDER[b.status]);
  return (
    <>
      <Live />
      <PageHead title="Feedback Chains">Everyone writes to one teammate and hears from another. One turn is open at a time in each team.</PageHead>
      {teams.length > 0 && (
        <section className="mb-9">
          <h2 className="mb-3">Teams that need a chain</h2>
          <ul className="glass divide-y divide-line">
            {teams.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div><p className="font-medium">{t.name}</p><p className="text-[0.9rem] text-muted">{t.department.name}, {t.employees.length} {t.employees.length === 1 ? 'member' : 'members'}{t._count.chains > 0 && `. ${t.employees.filter((e) => !e.designSet).length} joined or started over after the last chain`}</p></div>
                {t.employees.length >= 2 ? <StartChain teamId={t.id} /> : <p className="hint">Needs at least two members</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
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
                      <td>{open ? `${open.author.fullName} → ${open.recipient.fullName}` : c.status === 'SCHEDULED' ? `Starts ${formatWhen(c.scheduledAt, timezone)}` : <span className="text-muted">Nothing open</span>}</td>
                      <td className={overdue ? 'text-bad' : ''}>{open ? (overdue ? `${duration((now.getTime() - open.deadlineAt!.getTime()) / 60_000)} late` : formatWhen(open.deadlineAt, timezone)) : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No chains yet">Set one up for a team above. You can review the order before anyone is notified.</Empty>}
      </div>
    </>
  );
}
