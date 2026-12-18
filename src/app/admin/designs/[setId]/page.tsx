import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DesignEditor } from '@/components/admin/design-editor';
import { RawFeedback, RawNotes } from '@/components/admin/raw-feedback';
import { SetActions } from '@/components/admin/set-actions';
import { Notice, PageHead, Pill } from '@/components/ui/bits';
import { designSpecSchema, PHOTO_SLOT, WORDS_SLOT } from '@/lib/design-spec';
import { formatWhen } from '@/lib/dates';
import { db } from '@/server/db';
import { fromFeedback, parseIssues } from '@/server/designs';
import { nameList } from '@/server/chain-start';
import { notesAbout } from '@/server/notes';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';
import type { Words } from '@/server/words';

export const metadata: Metadata = { title: 'Design editor' };

export default async function DesignSetPage({ params }: { params: Promise<{ setId: string }> }) {
  const user = await requireAdmin();
  const { setId } = await params;
  const [set, colours, branding, print, { timezone }] = await Promise.all([
    db.designSet.findUnique({
      where: { id: setId },
      include: { employee: { include: { order: true } }, chain: { include: { team: true } }, feedback: { include: { author: true } }, designs: { orderBy: { slot: 'asc' }, include: { currentRevision: true, approvedRevision: true, revisions: { orderBy: { number: 'desc' } } } } },
    }),
    db.shirtColour.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { id: true, name: true, hex: true, tone: true } }), getSetting('branding'), getSetting('print'), getSetting('event'),
  ]);
  if (!set) notFound();
  const { feedback } = set;
  const authors = feedback ? [] : (await notesAbout(set.employeeId, set.employee.enrolledAt)).map((n) => n.author.fullName);
  const words = set.words as Words | null;
  // A photo they removed stays only for an earlier order, and is not edited here.
  const designs = set.designs.filter((d) => (d.slot !== PHOTO_SLOT && d.slot !== WORDS_SLOT) || d.approvedRevisionId);
  const pending = designs.some((d) => d.currentRevisionId !== d.approvedRevisionId);
  const blocked = fromFeedback(set.designs).filter((d) => parseIssues(d.currentRevision!.issues).some((i) => i.level === 'error')).map((d) => d.slot);
  return (
    <>
      <p className="mb-3 text-[0.925rem]"><Link className="link" href="/admin/designs">All designs</Link></p>
      <PageHead title={`Designs for ${set.employee.fullName}`} actions={<SetActions setId={setId} status={set.status} pending={pending} blocked={blocked} seen={designs.map((d) => d.currentRevisionId!)} feedbackChanged={set.feedbackChanged} newWords={!feedback} />}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Pill tone={set.status === 'RELEASED' ? 'ok' : set.status === 'APPROVED' ? 'accent' : 'warn'}>{set.status === 'RELEASED' ? `Released ${formatWhen(set.releasedAt, timezone)}` : set.status === 'APPROVED' ? 'Approved, not released' : 'Needs review'}</Pill>
          <span>Based on feedback from {feedback ? feedback.author.fullName : authors.length ? nameList(authors) : 'teammates'}{!feedback && (!words ? '. New words are being written' : words.by === 'claude' ? '. Words by Claude' : '. Built-in words')}</span>
          {user.canReviewFeedback && (feedback?.turnId ? <RawFeedback turnId={feedback.turnId} /> : authors.length > 0 && <RawNotes employeeId={set.employeeId} />)}
        </span>
      </PageHead>
      <div className="mb-6 space-y-3">
        {set.feedbackChanged && <Notice title="The feedback behind these designs changed"><p>The approved designs still use the earlier words. Recreate the drafts to use the new feedback, or keep them as they are.</p></Notice>}
        {set.status !== 'DRAFT' && pending && <Notice title="Edits waiting for approval"><p>The employee still sees the last approved version.</p></Notice>}
        {set.employee.order && <Notice tone="accent"><p>{set.employee.fullName} has already chosen a shirt on order {set.employee.order.reference}. New edits do not change that order.</p></Notice>}
      </div>
      <DesignEditor
        colours={colours} defaultLogo={{ widthIn: branding.logoWidthIn, offsetXIn: branding.logoOffsetXIn, topIn: branding.logoTopIn }} print={print}
        designs={designs.map((d) => ({
          id: d.id, slot: d.slot, revisionId: d.currentRevisionId!, number: d.currentRevision!.number, spec: designSpecSchema.parse(d.currentRevision!.spec), issues: parseIssues(d.currentRevision!.issues),
          revisions: d.revisions.map((r) => ({ id: r.id, number: r.number, by: r.createdByName, at: formatWhen(r.createdAt, timezone), note: r.note, approved: r.id === d.approvedRevisionId, spec: designSpecSchema.parse(r.spec) })),
        }))}
      />
    </>
  );
}
