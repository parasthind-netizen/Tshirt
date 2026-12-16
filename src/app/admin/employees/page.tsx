import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmployeeEditor } from '@/components/admin/employee-editor';
import { PeoplePicker, PickAll, PickOne } from '@/components/admin/people-actions';
import { RosterImport } from '@/components/admin/roster-import';
import { VoiceStatus } from '@/components/admin/voice-status';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { noteCounts } from '@/server/notes';
import { STATUS_LABEL } from '@/server/orders';
import { voiceState } from '@/server/voice';
import { requireAdmin } from '@/server/session';

export const metadata: Metadata = { title: 'Employees' };
const PAGE = 50;
const SHOW: Record<string, [string, Prisma.EmployeeWhereInput]> = {
  active: ['Active', { active: true }], registered: ['Registered', { active: true, registeredAt: { not: null } }], unregistered: ['Not registered', { active: true, registeredAt: null }],
  noteam: ['No team', { active: true, teamId: null }], unselected: ['No shirt chosen', { active: true, designSet: { status: 'RELEASED' }, order: null }], inactive: ['Disabled', { active: false }], all: ['Everyone', {}],
};

/** How far someone is with writing to the teammates they choose. */
function Written({ count }: { count?: { wrote: unknown[]; need: number; toWrite: number } }) {
  if (!count?.need) return <span className="text-muted">Nobody to write to</span>;
  return count.toWrite ? <Pill tone={count.wrote.length ? 'accent' : 'neutral'}>{count.wrote.length} of {count.need} written</Pill> : count.wrote.length ? <Pill tone="ok">{count.wrote.length} written</Pill> : <span className="text-muted">Not needed</span>;
}

export default async function Employees({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const raw = await searchParams;
  const one = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string) : '');
  const [q, department, team] = [one('q').trim(), one('department'), one('team')];
  const show = Object.hasOwn(SHOW, one('show')) ? one('show') : 'active';
  const page = Math.max(1, Math.floor(Number(one('page'))) || 1);
  const where: Prisma.EmployeeWhereInput = {
    deletedAt: null,
    AND: [SHOW[show][1], department ? { departmentId: department } : {}, team ? { teamId: team } : {},
      q ? { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }, { employeeCode: { contains: q, mode: 'insensitive' } }] } : {}],
  };
  const [voice, total, people, departments, teams] = await Promise.all([
    voiceState(),
    db.employee.count({ where }),
    db.employee.findMany({
      where, orderBy: { fullName: 'asc' }, skip: (page - 1) * PAGE, take: PAGE,
      include: { department: true, team: true, order: true, designSet: true, turnsGiven: { where: { status: { not: 'CANCELLED' } }, orderBy: { chain: { createdAt: 'desc' } }, take: 1, include: { chain: { select: { publishedAt: true } } } } },
    }),
    db.department.findMany({ orderBy: { name: 'asc' } }), db.team.findMany({ where: { archived: false }, orderBy: { name: 'asc' }, include: { department: true } }),
  ]);
  // Null while feedback is given in chains.
  const counts = await noteCounts(people.flatMap((e) => (e.active && e.teamId ? [e.teamId] : [])));
  const teamOptions = teams.map((t) => ({ name: t.name, department: t.department.name }));
  const departmentNames = departments.map((d) => d.name);
  const link = (p: number) => `/admin/employees?${new URLSearchParams({ q, department, team, show, page: String(p) })}`;
  const filtered = q || department || team;
  return (
    <>
      <PageHead title="Employees" actions={<><a className="btn btn-quiet" href="/api/admin/roster/employees.csv" download><Download className="size-4" aria-hidden />Export CSV</a><EmployeeEditor departments={departmentNames} teams={teamOptions} /><RosterImport /></>}>
        Importing makes people eligible. Each person activates their own account.
      </PageHead>
      {voice.ready < voice.total && <VoiceStatus voice={voice} player={false} className="mb-5" />}
      <form className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]" role="search">
        <input className="input" type="search" name="q" defaultValue={q} placeholder="Name, email or ID" aria-label="Search employees" />
        <select className="input" name="department" defaultValue={department} aria-label="Department"><option value="">All departments</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select className="input" name="team" defaultValue={team} aria-label="Team"><option value="">All teams</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <select className="input" name="show" defaultValue={show} aria-label="Status">{Object.entries(SHOW).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select>
        <button className="btn btn-quiet">Filter</button>
      </form>
      <div className="glass">
        {people.length ? (
          <PeoplePicker people={people.map((e) => ({ id: e.id, name: e.fullName, active: e.active }))}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th><PickAll /></th><th>Employee</th><th>Department</th><th>Team</th><th>Account</th><th>Feedback</th><th>T-shirt</th><th><span className="sr-only">Edit</span></th></tr></thead>
              <tbody>
                {people.map((e) => {
                  // A turn from before they were re-enrolled is history.
                  const turn = e.turnsGiven.find((t) => t.chain.publishedAt && t.chain.publishedAt >= e.enrolledAt);
                  const late = turn?.status === 'OPEN' && turn.deadlineAt && turn.deadlineAt < new Date();
                  return (
                    <tr key={e.id}>
                      <td><PickOne id={e.id} name={e.fullName} /></td>
                      <td><Link className="font-medium hover:underline" href={`/admin/employees/${e.id}`}>{e.fullName}</Link><span className="block text-[0.875rem] text-muted">{e.email}</span></td>
                      <td>{e.department?.name ?? <span className="text-muted">None</span>}</td>
                      <td>{e.team?.name ?? <span className="text-muted">None</span>}</td>
                      <td>{!e.active ? <Pill>Disabled</Pill> : e.registeredAt ? <Pill tone="ok">Registered</Pill> : <Pill tone="warn">Not registered</Pill>}</td>
                      <td>{counts && turn?.status !== 'OPEN' && turn?.status !== 'PENDING' ? <Written count={counts.get(e.id)} /> : !turn ? <span className="text-muted">No chain</span> : late ? <Pill tone="bad">Overdue</Pill> : turn.status === 'OPEN' ? <Pill tone="accent">Writing now</Pill> : turn.status === 'SUBMITTED' ? <Pill tone="ok">Submitted</Pill> : <Pill>Waiting</Pill>}</td>
                      <td>{e.order ? <Pill tone={e.order.needsRevisedExport ? 'warn' : 'ok'}>{STATUS_LABEL[e.order.status]}</Pill> : e.designSet?.status === 'RELEASED' ? <Pill tone="warn">Not chosen</Pill> : e.designSet ? <Pill tone="accent">In review</Pill> : <span className="text-muted">Not yet</span>}</td>
                      <td className="text-right"><EmployeeEditor departments={departmentNames} teams={teamOptions} employee={{ id: e.id, employeeCode: e.employeeCode ?? '', fullName: e.fullName, email: e.email, departmentName: e.department?.name ?? '', teamName: e.team?.name ?? '', active: e.active }} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </PeoplePicker>
        ) : <Empty title={filtered ? 'No one matches these filters' : 'No employees here yet'}>{filtered ? 'Clear a filter or search for something else.' : 'Import a CSV or Excel roster to get started. The import dialog has a template.'}</Empty>}
      </div>
      <div className="mt-4 flex items-center justify-between text-[0.925rem] text-muted">
        <p>{total} {total === 1 ? 'person' : 'people'}</p>
        {total > PAGE && <nav className="flex gap-2" aria-label="Pages">{page > 1 && <Link className="btn btn-quiet btn-sm" href={link(page - 1)}>Previous</Link>}{page * PAGE < total && <Link className="btn btn-quiet btn-sm" href={link(page + 1)}>Next</Link>}</nav>}
      </div>
    </>
  );
}
