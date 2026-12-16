import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Countdown } from '@/components/portal/countdown';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { formatWhen } from '@/lib/dates';
import type { Answer } from '@/server/chains';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { FeedbackForm } from './form';

export const metadata: Metadata = { title: 'Feedback' };
const TITLE = 'poster words-in !text-[clamp(2.9rem,1.6rem+4.8vw,5.75rem)] !font-normal';

/** Nothing to write yet: say so, with the shirt for company. */
const Waiting = ({ title, words, children, action }: { title: string; words: string; children: ReactNode; action?: ReactNode }) => (
  <section className="grid items-center gap-8 md:min-h-[calc(100svh-12rem)] md:grid-cols-2">
    <ShirtSlot view="back" words={words} className="h-[42svh] min-h-64 md:order-last md:h-[min(72svh,44rem)]" />
    <div>
      <h1 className={TITLE}>{title}</h1>
      <p className="mt-4 max-w-md text-[1.075rem] text-muted">{children}</p>
      {action && <div className="mt-7">{action}</div>}
    </div>
  </section>
);

export default async function FeedbackPage() {
  const user = await requireEmployee();
  const { turn, event, gathering } = await portalState(user.employeeId);
  if (!turn) return <Waiting title="Not started yet" words={gathering?.words ?? 'Coming soon'} action={gathering && gathering.people.length > 1 && <Link className="btn btn-quiet btn-hero" href="/portal">See your team</Link>}>{gathering ? `${gathering.lead} ${gathering.body}` : 'We’ll email you when it’s your turn to give feedback.'}</Waiting>;
  const written = turn.feedback[0]?.answers as Answer[] | undefined;
  if (turn.status === 'OPEN') {
    return (
      <>
        <h1 className={TITLE}>Give feedback to {turn.recipient.fullName}</h1>
        <p className="mt-3 text-muted">Due {formatWhen(turn.deadlineAt, event.timezone)} · <Countdown to={turn.deadlineAt!.toISOString()} /></p>
        <FeedbackForm key={`${turn.id}:${turn.recipientId}`} turnId={turn.id} recipientId={turn.recipientId} recipient={turn.recipient.fullName} questions={turn.questions} initial={Object.fromEntries((written ?? []).map((a) => [a.id, a.value]))} />
      </>
    );
  }
  if (turn.status === 'SUBMITTED' && written) {
    const line = written.find((a) => a.role === 'headline') ?? written.find((a) => a.role === 'strength') ?? written[0];
    return (
      <section className="grid items-center gap-8 lg:min-h-[calc(100svh-12rem)] lg:grid-cols-2">
        <ShirtSlot view="back" line={line.value} words={`For ${turn.recipient.fullName.split(' ')[0]}`} className="h-[42svh] min-h-64 lg:order-last lg:h-[min(74svh,46rem)]" />
        <div>
          <h1 className={TITLE}>Your feedback for {turn.recipient.fullName}</h1>
          <p className="mt-3 text-muted">Submitted {formatWhen(turn.submittedAt, event.timezone)}. Only you and the event reviewers can open this.</p>
          <dl className="glass mt-7 divide-y divide-line">
            {written.map((a) => <div key={a.id} className="px-6 py-5"><dt className="text-[0.95rem] text-muted">{a.prompt}</dt><dd className="mt-1 whitespace-pre-wrap text-lg font-medium">{a.value}</dd></div>)}
          </dl>
        </div>
      </section>
    );
  }
  const open = turn.chain.turns.find((t) => t.status === 'OPEN');
  return (
    <Waiting title={`You’ll write to ${turn.recipient.fullName}`} words={open ? `${open.author.fullName.split(' ')[0]} is writing now` : 'Next turn opens soon'} action={<Link className="btn btn-quiet btn-hero" href="/portal">See the circle</Link>}>
      {open ? `${open.author.fullName} is writing now. We’ll email you when your turn opens.` : 'Your turn hasn’t opened yet.'}
    </Waiting>
  );
}
