import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/portal/avatar';
import { Countdown } from '@/components/portal/countdown';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { formatWhen } from '@/lib/dates';
import type { Answer } from '@/server/chains';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { fillPrompt, NOTE_MAX, NOTE_MIN, people, type NoteState } from '@/server/notes';
import { FeedbackForm } from './form';
import { Writer } from './writer';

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

/** Everybody chooses their own teammates here. */
function Write({ n, tz }: { n: NoteState; tz: string }) {
  const home = <Link className="btn btn-quiet btn-hero" href="/portal#about-you">See what’s about you</Link>;
  if (n.size < 2) return <Waiting title="You’re the first" words="Coming soon">{n.team} has nobody else yet. You can write as soon as a teammate joins.</Waiting>;
  const open = !n.closed && n.mates.length > 0;
  const wanting = n.mates.filter((m) => m.needs > 0).length;
  return (
    <>
      <h1 className={TITLE}>{n.toWrite ? `Write to ${n.wrote ? `${n.toWrite} more` : people(n.toWrite)}` : n.wrote ? 'Thank you' : 'Good words welcome'}</h1>
      <p className="mt-3 max-w-2xl text-muted">
        {n.closed ?? (n.toWrite
          ? `Choose someone in ${n.team}, tell them what they do well, and send it. Then the next one. Your T-shirt needs ${n.need === 1 ? 'one' : n.need} from you and ${n.need === 1 ? 'one' : n.need} about you.`
          : `${n.wrote ? `You’ve written to ${people(n.wrote)}.` : 'Your T-shirt doesn’t need it, but your teammates will be glad.'}${wanting ? ` ${wanting === 1 ? `${n.mates[0].name} is` : `${wanting} teammates are`} still waiting for more, if you have a minute.` : ''}`)}
      </p>
      {open && <Writer need={n.need} wrote={n.wrote} toWrite={n.toWrite} min={NOTE_MIN} max={NOTE_MAX} mates={n.mates.map((m) => ({ ...m, question: fillPrompt(n.prompt, m.name) }))} />}
      {n.sent.length > 0 && (
        <section className={open ? 'mt-16 md:mt-24' : 'mt-10'} aria-labelledby="sent-title">
          <h2 id="sent-title" className="poster !text-[clamp(2.2rem,1.4rem+2.6vw,3.6rem)] !font-normal">You wrote</h2>
          <ul className="mt-5 max-w-3xl">
            {n.sent.map((l) => (
              <li key={l.id} className="flex gap-4 border-t border-line py-5">
                <Avatar name={l.name} />
                <div className="min-w-0"><p><span className="font-bold">To {l.name}</span> <span className="text-[0.95rem] text-muted">{formatWhen(l.at, tz, false)}</span></p><p className="mt-1 whitespace-pre-wrap break-words">{l.text}</p></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-10">{home}</div>
    </>
  );
}

export default async function FeedbackPage() {
  const user = await requireEmployee();
  const { turn, event, gathering, open: choosing, notes } = await portalState(user.employeeId);
  if (notes) return <Write n={notes} tz={event.timezone} />;
  if (choosing && !turn) return <Waiting title="Not started yet" words="Coming soon">You can write to your teammates as soon as your team is confirmed.</Waiting>;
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
