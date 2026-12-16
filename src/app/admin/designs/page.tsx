import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRelease, ReleaseAll } from '@/components/admin/release-all';
import { Empty, PageHead, Pill } from '@/components/ui/bits';
import { db } from '@/server/db';
import { parseIssues } from '@/server/designs';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Designs' };
const RANK = { DRAFT: 0, APPROVED: 1, RELEASED: 2 };

export default async function Designs() {
  await requireAdmin();
  const [sets, colour, { auto }, { kind }] = await Promise.all([
    db.designSet.findMany({ include: { employee: { include: { team: true, order: true } }, designs: { include: { currentRevision: true }, orderBy: { slot: 'asc' } } } }),
    db.shirtColour.findFirst({ orderBy: [{ active: 'desc' }, { sort: 'asc' }] }), getSetting('release'), getSetting('method'),
  ]);
  const hex = (colour?.hex ?? '#1b2a4a').slice(1).toLowerCase();
  const view = sets.map((s) => ({
    ...s, problems: s.designs.filter((d) => parseIssues(d.currentRevision?.issues).some((i) => i.level === 'error')).length, edited: s.status !== 'DRAFT' && s.designs.some((d) => d.currentRevisionId !== d.approvedRevisionId),
  })).sort((a, b) => Number(b.feedbackChanged || b.edited) - Number(a.feedbackChanged || a.edited) || RANK[a.status] - RANK[b.status] || a.employee.fullName.localeCompare(b.employee.fullName));
  const approved = sets.filter((s) => s.status === 'APPROVED').length;
  return (
    <>
      <PageHead title="Designs" actions={!auto && approved > 0 && <ReleaseAll count={approved} />}>Each person gets three, made from the feedback they received, and picks one to print.</PageHead>
      <AutoRelease on={auto} waiting={sets.filter((s) => s.status !== 'RELEASED').length} />
      {view.length ? (
        <ul className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {view.map((s) => (
            <li key={s.id}>
              <Link href={`/admin/designs/${s.id}`} className="glass block p-5 transition-colors hover:!border-accent/60">
                <div className="flex items-start justify-between gap-3">
                  <div><h2>{s.employee.fullName}</h2><p className="text-[0.9rem] text-muted">{s.employee.team?.name}</p></div>
                  <div className="flex flex-col items-end gap-1.5">
                    <Pill tone={s.status === 'RELEASED' ? 'ok' : s.status === 'APPROVED' ? 'accent' : 'warn'}>{s.status === 'DRAFT' ? 'Needs review' : s.status === 'APPROVED' ? 'Approved' : 'Released'}</Pill>
                    {s.feedbackChanged && <Pill tone="warn">Feedback changed</Pill>}{s.edited && <Pill tone="warn">Unapproved edits</Pill>}{s.problems > 0 && <Pill tone="bad">{s.problems} print {s.problems === 1 ? 'problem' : 'problems'}</Pill>}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.designs.map((d) => d.currentRevision && <img key={d.id} src={`/api/mockup/${d.currentRevision.id}/back?colour=${hex}`} alt={`Back of design ${d.slot}`} width={1360} height={1200} loading="lazy" className="shirt w-full" />)}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : <div className="glass"><Empty title="No designs yet">{kind === 'open' ? 'Three designs appear here for each person who has written to and heard from enough teammates.' : 'Three drafts appear here for each person when their team completes its chain.'}</Empty></div>}
    </>
  );
}
