import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { EmployeeEditor } from '@/components/admin/employee-editor';
import { PeopleActions } from '@/components/admin/people-actions';
import { RawFeedback, RawNotes } from '@/components/admin/raw-feedback';
import { ReopenSelection } from '@/components/admin/reopen-selection';
import { RemovePhoto } from '@/components/admin/remove-photo';
import { Timeline } from '@/components/admin/timeline';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { designName, isChosen, OWN_SLOT, PHOTO_SLOT } from '@/lib/design-spec';
import { db } from '@/server/db';
import { noteCounts, notesAmong } from '@/server/notes';
import { revisionRef } from '@/server/exports';
import { selectionWindow, STATUS_LABEL } from '@/server/orders';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Employee' };
const TURN = { OPEN: ['accent', 'Open'], PENDING: ['neutral', 'Waiting'], SUBMITTED: ['ok', 'Submitted'], CANCELLED: ['neutral', 'Withdrawn'] } as const;

const Facts = ({ items, className }: { items: [string, ReactNode][]; className: string }) => (
  <dl className={className}>{items.map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}</dl>
);

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin();
  const { id } = await params;
  const [e, event, departments, teams, activity, firstColour] = await Promise.all([
    db.employee.findUnique({
      where: { id },
      include: {
        department: true, team: true, user: true, teamRequests: { where: { status: 'PENDING' } },
        turnsGiven: { include: { recipient: true, chain: { include: { team: true } } }, orderBy: { chain: { createdAt: 'desc' } } },
        turnsReceived: { include: { author: true, chain: { include: { team: true } } }, orderBy: { chain: { createdAt: 'desc' } } },
        designSet: { include: { designs: { include: { currentRevision: true, approvedRevision: true }, orderBy: { slot: 'asc' } } } },
        order: { include: { revisions: { orderBy: { number: 'desc' }, include: { designRevision: true, exports: { include: { batch: true } } } } } },
      },
    }),
    getSetting('event'), db.department.findMany({ orderBy: { name: 'asc' } }), db.team.findMany({ where: { archived: false }, include: { department: true }, orderBy: { name: 'asc' } }),
    db.activity.findMany({ where: { employeeId: id }, orderBy: { id: 'desc' }, take: 200 }), db.shirtColour.findFirst({ orderBy: [{ active: 'desc' }, { sort: 'asc' }] }),
  ]);
  if (!e || e.deletedAt) notFound();
  const tz = event.timezone;
  const { order, designSet: set } = e;
  const now = order?.revisions[0];
  const shot = (rev: string, side: string, hex: string) => `/api/mockup/${rev}/${side}?colour=${hex.slice(1).toLowerCase()}`;
  const stillOpen = selectionWindow({ deadline: event.selectionDeadline, reopened: false, status: order?.status }).open;
  // Chains from before they were re-enrolled are kept for teammates, and are not theirs any more.
  const current = (t: { chain: { publishedAt: Date | null } }) => !t.chain.publishedAt || t.chain.publishedAt >= e.enrolledAt;
  const [counts, notes] = await Promise.all([e.teamId && e.active ? noteCounts([e.teamId]) : null, notesAmong(db, [id])]);
  const count = counts?.get(id);
  const about = notes.filter((n) => n.recipientId === id && n.submittedAt >= e.enrolledAt).length;
  const names = new Map((await db.employee.findMany({ where: { id: { in: notes.flatMap((n) => [n.authorId, n.recipientId]) } }, select: { id: true, fullName: true } })).map((p) => [p.id, p.fullName]));
  const turns = [
    ...e.turnsGiven.filter(current).map((t) => ({ ...t, text: `Gives feedback to ${t.recipient.fullName}` })),
    ...e.turnsReceived.filter(current).map((t) => ({ ...t, text: `Receives feedback from ${t.author.fullName}` })),
  ];
  return (
    <>
      <p className="mb-3 text-[0.925rem]"><Link className="link" href="/admin/employees">All employees</Link></p>
      <PageHead title={e.fullName} actions={<EmployeeEditor labelled departments={departments.map((d) => d.name)} teams={teams.map((t) => ({ name: t.name, department: t.department.name }))} employee={{ id, employeeCode: e.employeeCode ?? '', fullName: e.fullName, email: e.email, departmentName: e.department?.name ?? '', teamName: e.team?.name ?? '', active: e.active }} />}>
        {e.email}
      </PageHead>
      <Facts className="glass grid grid-cols-2 gap-5 p-5 sm:grid-cols-3 lg:grid-cols-6" items={[
        ['Employee ID', e.employeeCode ?? 'None'], ['Department', e.department?.name ?? 'None'],
        ['Team', <>{e.team?.name ?? 'None'}{e.teamRequests[0] && <Link href="/admin/teams" className="link block text-[0.875rem]">Asked for {e.teamRequests[0].requestedName}</Link>}</>],
        ['Status', e.active ? <Pill tone="ok">Active</Pill> : <Pill>Disabled</Pill>], ['Registered', e.registeredAt ? formatWhen(e.registeredAt, tz, false) : 'Not yet'], ['Last sign-in', e.user?.lastLoginAt ? formatWhen(e.user.lastLoginAt, tz, false) : 'Never'],
      ]} />

      <div className="mt-4"><PeopleActions people={[{ id, name: e.fullName, active: e.active }]} afterDelete="/admin/employees" /></div>

      <section className="mt-9">
        <h2 className="mb-3">Chosen T-shirt</h2>
        {now && order ? (
          <div className="glass grid gap-6 p-5 lg:grid-cols-[1.2fr_1fr]" data-testid="chosen-shirt">
            <div className="grid grid-cols-2 gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {(['front', 'back'] as const).map((side) => <img key={side} src={shot(now.designRevisionId, side, now.colourHex)} alt={`${side === 'front' ? 'Front' : 'Back'} of the chosen T-shirt`} width={1360} height={1200} className="shirt w-full" />)}
            </div>
            <div>
              <Facts className="grid grid-cols-2 gap-x-5 gap-y-4" items={[
                ['Order', revisionRef(order.reference, now.number)], ['Status', <Pill tone={order.needsRevisedExport ? 'warn' : 'ok'}>{STATUS_LABEL[order.status]}</Pill>],
                ['Design', `${designName(now.designSlot)}, revision ${now.designRevision.number}`], ['Size', now.size], ['Shirt type', now.shirtType || 'Not recorded'],
                ['Colour', <span className="flex items-center gap-2"><span className="size-4 rounded-full border border-white/40" style={{ background: now.colourHex }} aria-hidden />{now.colourName}</span>], ['Submitted', formatWhen(now.submittedAt, tz)],
              ]} />
              {order.needsRevisedExport && <p className="mt-4 text-warn">The vendor has an earlier version. Create a revised export.</p>}
              {order.revisions.length > 1 && (
                <div className="mt-5 border-t border-line pt-4">
                  <p className="hint mb-1.5">Earlier versions</p>
                  <ul className="space-y-1 text-[0.925rem]">
                    {order.revisions.slice(1).map((r) => <li key={r.id}>{revisionRef(order.reference, r.number)}: {designName(r.designSlot).toLowerCase()}, {r.shirtType && `${r.shirtType}, `}{r.size}, {r.colourName}{r.exports.length ? `, in export ${r.exports.map((x) => x.batch.number).join(', ')}` : ''}</li>)}
                  </ul>
                </div>
              )}
              {set && <div className="mt-5"><ReopenSelection setId={set.id} reopened={set.selectionReopened} open={stillOpen} /></div>}
            </div>
          </div>
        ) : (
          <div className="glass">
            <Empty title="No T-shirt chosen yet" action={set?.status === 'RELEASED' ? <ReopenSelection setId={set.id} reopened={set.selectionReopened} open={stillOpen} /> : undefined}>
              {set?.status === 'RELEASED' ? 'Their designs are released and waiting for a choice.' : 'They can choose once their designs are released.'}
            </Empty>
          </div>
        )}
      </section>

      <section className="mt-9">
        <div className="mb-3 flex items-baseline justify-between"><h2>Designs</h2>{set && <Link className="link text-[0.925rem]" href={`/admin/designs/${set.id}`}>Open in editor</Link>}</div>
        {set ? (
          <ul className={`grid gap-4 ${set.designs.length > 3 ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3'}`}>
            {set.designs.map((d) => {
              const shown = (d.approvedRevision ?? d.currentRevision)!;
              return (
                <li key={d.id} className={`glass p-4 ${now?.designSlot === d.slot ? '!border-accent' : ''}`}>
                  <p className="flex items-center justify-between font-medium">{designName(d.slot)}{now?.designSlot === d.slot ? <Pill tone="ok">Chosen</Pill> : d.approvedRevisionId ? <Pill tone="accent">{isChosen(d.slot) ? 'On offer' : 'Approved'}</Pill> : isChosen(d.slot) ? <Pill tone="neutral">Removed</Pill> : <Pill tone="warn">Draft</Pill>}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shot(shown.id, 'back', firstColour?.hex ?? '#1b2a4a')} alt={`Back of ${designName(d.slot).toLowerCase()}`} width={1360} height={1200} className="shirt mt-2 w-full" loading="lazy" />
                  <p className="hint">{d.slot < PHOTO_SLOT ? `Revision ${shown.number}` : !d.approvedRevisionId && isChosen(d.slot) ? 'Removed. Kept only for an earlier version of their order.' : d.slot === PHOTO_SLOT ? 'Uploaded by them' : d.slot === OWN_SLOT ? 'Made by them' : shown.note}</p>
                  {(d.slot === PHOTO_SLOT || d.slot === OWN_SLOT) && d.approvedRevisionId && <div className="mt-3"><RemovePhoto employeeId={id} name={e.fullName} kind={d.slot === OWN_SLOT ? 'own' : 'photo'} /></div>}
                </li>
              );
            })}
          </ul>
        ) : <div className="glass"><Empty title="No designs yet">{count ? 'Three designs are made once they have written to and heard from enough teammates.' : 'Three drafts are created when their team completes its chain.'}</Empty></div>}
      </section>

      <section className="mt-9">
        <h2 className="mb-3">Feedback</h2>
        {(count || notes.length > 0) && (
          <div className="glass mb-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <p>{count?.need ? <>Has written to <strong>{count.wrote.length}</strong> of {count.need} teammates, and heard from <strong>{count.heard.length}</strong> of {count.need}.</> : 'Wrote to teammates of their own choice.'}</p>
              {user.canReviewFeedback && about > 0 && <RawNotes employeeId={id} />}
            </div>
            {notes.length > 0 && (
              <ul className="divide-y divide-line border-t border-line">
                {notes.map((n) => (
                  <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <p>{n.authorId === id ? <>Wrote to <Link className="link" href={`/admin/employees/${n.recipientId}`}>{names.get(n.recipientId)}</Link></> : <>Heard from <Link className="link" href={`/admin/employees/${n.authorId}`}>{names.get(n.authorId)}</Link></>}</p>
                    <p className="text-[0.9rem] text-muted">{formatWhen(n.submittedAt, tz)}{n.submittedAt < e.enrolledAt && ', before they started over'}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {(!count || turns.length > 0) && <div className="glass">
          {turns.length ? (
            <ul className="divide-y divide-line">
              {turns.map((t) => {
                const late = t.status === 'OPEN' && t.deadlineAt && t.deadlineAt < new Date();
                return (
                  <li key={t.id + t.text} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="font-medium">{t.text}</p>
                      <p className="text-[0.9rem] text-muted"><Link className="link" href={`/admin/chains/${t.chainId}`}>{t.chain.team.name}</Link>{t.submittedAt ? `, submitted ${formatWhen(t.submittedAt, tz)}` : t.deadlineAt ? `, due ${formatWhen(t.deadlineAt, tz)}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-3"><Pill tone={late ? 'bad' : TURN[t.status][0]}>{late ? 'Overdue' : TURN[t.status][1]}</Pill>{t.submittedAt && user.canReviewFeedback && <RawFeedback turnId={t.id} />}</div>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="Not in a chain yet">Assignments appear here when their team’s chain is published.</Empty>}
        </div>}
      </section>

      <section className="mt-9"><h2 className="mb-3">Activity</h2><div className="glass" data-testid="employee-activity"><Timeline entries={activity} tz={tz} /></div></section>
    </>
  );
}
