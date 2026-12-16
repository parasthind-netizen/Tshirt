import type { Metadata } from 'next';
import Link from 'next/link';
import { TeamEditor, TeamRequestActions } from '@/components/admin/team-forms';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Departments & Teams' };

export default async function Teams() {
  await requireAdmin();
  const [requests, departments, { timezone }, { kind }] = await Promise.all([
    db.teamRequest.findMany({ where: { status: 'PENDING' }, include: { employee: { include: { team: true, department: true } } }, orderBy: { createdAt: 'asc' } }),
    db.department.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { employees: { where: { active: true } } } },
        teams: { orderBy: [{ archived: 'asc' }, { name: 'asc' }], include: { employees: { where: { active: true }, orderBy: { fullName: 'asc' } }, chains: { orderBy: { createdAt: 'desc' }, take: 1 } } },
      },
    }),
    getSetting('event'), getSetting('method'),
  ]);
  const names = departments.map((d) => d.name);
  const teams = departments.flatMap((d) => d.teams.filter((t) => !t.archived).map((t) => ({ id: t.id, name: t.name, department: d.name })));
  return (
    <>
      <PageHead title="Departments & Teams" actions={<TeamEditor departments={names} />}>{kind === 'open' ? 'People choose whom to write to within their own team.' : 'Each team runs one circular feedback chain.'}</PageHead>
      {requests.length > 0 && (
        <section className="mb-9">
          <h2 className="mb-3">Team requests</h2>
          <ul className="glass divide-y divide-line">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="font-medium"><Link className="hover:underline" href={`/admin/employees/${r.employeeId}`}>{r.employee.fullName}</Link> asked for “{r.requestedName}”</p>
                  <p className="text-[0.9rem] text-muted">{r.reason === 'CONFLICT' ? `Currently assigned to ${r.employee.team?.name ?? 'another team'}` : 'No approved team matches this name'}. {r.employee.department?.name ?? 'No department'}. {formatWhen(r.createdAt, timezone)}</p>
                </div>
                <TeamRequestActions id={r.id} name={r.requestedName} department={r.employee.department?.name ?? ''} departments={names} teams={teams} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {!departments.length && <div className="glass"><Empty title="No departments yet">They’re created automatically when you import the roster, or you can add a team here.</Empty></div>}
      <div className="space-y-9">
        {departments.map((d) => (
          <section key={d.id}>
            <h2 className="mb-3">{d.name} <span className="text-base font-normal text-muted">{d._count.employees} {d._count.employees === 1 ? 'person' : 'people'}</span></h2>
            {d.teams.length ? (
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {d.teams.map((t) => {
                  const chain = t.chains[0];
                  return (
                    <li key={t.id} className={`glass flex flex-col p-5 ${t.archived ? 'opacity-60' : ''}`}>
                      <div className="flex items-start justify-between gap-3">
                        <h3>{t.name}</h3>
                        {t.archived ? <Pill>Archived</Pill> : chain ? <Link href={`/admin/chains/${chain.id}`}><Pill tone={chain.status === 'COMPLETE' ? 'ok' : chain.status === 'ACTIVE' ? 'accent' : 'neutral'}>Chain {chain.status.toLowerCase()}</Pill></Link> : kind === 'chain' && <Pill>No chain</Pill>}
                      </div>
                      <p className="mt-2 flex-1 text-[0.95rem] text-muted">{t.employees.map((e) => e.fullName).join(', ') || 'No members yet'}</p>
                      <div className="mt-4"><TeamEditor departments={names} team={{ id: t.id, name: t.name, departmentName: d.name, archived: t.archived }} /></div>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-muted">No teams in this department yet.</p>}
          </section>
        ))}
      </div>
    </>
  );
}
