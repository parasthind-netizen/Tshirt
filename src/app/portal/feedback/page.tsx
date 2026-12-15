import type { Metadata } from 'next';
import Link from 'next/link';
import { Countdown } from '@/components/portal/countdown';
import { Live } from '@/components/portal/live';
import { Empty } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import type { Answer } from '@/server/chains';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { FeedbackForm } from './form';

export const metadata: Metadata = { title: 'Feedback' };

export default async function FeedbackPage() {
  const user = await requireEmployee();
  const { turn, event } = await portalState(user.employeeId);
  if (!turn) {
    return <div className="glass"><Live /><Empty title="Your chain hasn’t started yet">We’ll email you when it’s your turn to give feedback.</Empty></div>;
  }
  const written = turn.feedback[0]?.answers as Answer[] | undefined;
  if (turn.status === 'OPEN') {
    return (
      <div className="mx-auto max-w-2xl">
        <h1>Give feedback to {turn.recipient.fullName}</h1>
        <p className="mt-2 text-muted">Due {formatWhen(turn.deadlineAt, event.timezone)} · <Countdown to={turn.deadlineAt!.toISOString()} /></p>
        <FeedbackForm key={`${turn.id}:${turn.recipientId}`} turnId={turn.id} recipientId={turn.recipientId} recipient={turn.recipient.fullName} questions={turn.questions} initial={Object.fromEntries((written ?? []).map((a) => [a.id, a.value]))} />
      </div>
    );
  }
  if (turn.status === 'SUBMITTED' && written) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1>Your feedback for {turn.recipient.fullName}</h1>
        <p className="mt-2 text-muted">Submitted {formatWhen(turn.submittedAt, event.timezone)}. Only you and the event reviewers can open this.</p>
        <dl className="glass mt-7 divide-y divide-line">
          {written.map((a) => (
            <div key={a.id} className="px-6 py-5"><dt className="text-[0.925rem] text-muted">{a.prompt}</dt><dd className="mt-1 whitespace-pre-wrap text-lg">{a.value}</dd></div>
          ))}
        </dl>
      </div>
    );
  }
  const open = turn.chain.turns.find((t) => t.status === 'OPEN');
  return (
    <div className="glass">
      <Live />
      <Empty title={`You’ll give feedback to ${turn.recipient.fullName}`} action={<Link className="btn btn-quiet" href="/portal">See the chain</Link>}>
        {open ? `${open.author.fullName} is writing now. We’ll email you when your turn opens.` : 'Your turn hasn’t opened yet.'}
      </Empty>
    </div>
  );
}
