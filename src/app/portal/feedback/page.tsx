import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Countdown } from '@/components/portal/countdown';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { formatWhen } from '@/lib/dates';
import { photoOf, wordsOf } from '@/server/answers';
import { portalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';
import { fillPrompt, NOTE_MAX, NOTE_MIN, people, type NoteState } from '@/server/notes';
import { editLock } from '@/server/edits';
import { shirtChoices } from '@/server/orders';
import { FeedbackForm } from './form';
import { SentLetters } from './sent';
import { SubmittedFeedback } from './submitted';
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
function Write({ n, tz, photos }: { n: NoteState; tz: string; photos: boolean }) {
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
      {open && <Writer photos={photos} need={n.need} wrote={n.wrote} toWrite={n.toWrite} min={NOTE_MIN} max={NOTE_MAX} mates={n.mates.map((m) => ({ ...m, question: fillPrompt(n.prompt, m.name) }))} />}
      {n.sent.length > 0 && (
        <SentLetters spaced={open} photos={photos} min={NOTE_MIN} max={NOTE_MAX} letters={n.sent.map((l) => ({ id: l.id, name: l.name, text: l.text, photo: l.photo ? `/api/feedback-photo/${l.id}` : null, at: formatWhen(l.at, tz, false), edited: l.edited, locked: l.locked }))} />
      )}
      <div className="mt-10">{home}</div>
    </>
  );
}

export default async function FeedbackPage() {
  const user = await requireEmployee();
  const [{ turn, event, gathering, open: choosing, notes }, offer] = await Promise.all([portalState(user.employeeId), shirtChoices()]);
  if (notes) return <Write n={notes} tz={event.timezone} photos={offer.photo} />;
  if (choosing && !turn) return <Waiting title="Not started yet" words="Coming soon">You can write to your teammates as soon as your team is confirmed.</Waiting>;
  if (!turn) return <Waiting title="Not started yet" words={gathering?.words ?? 'Coming soon'} action={gathering && gathering.people.length > 1 && <Link className="btn btn-quiet btn-hero" href="/portal">See your team</Link>}>{gathering ? `${gathering.lead} ${gathering.body}` : 'We’ll email you when it’s your turn to give feedback.'}</Waiting>;
  const written = turn.feedback[0] ? wordsOf(turn.feedback[0].answers) : undefined;
  const photo = turn.feedback[0] && photoOf(turn.feedback[0].answers) ? `/api/feedback-photo/${turn.feedback[0].id}` : null;
  if (turn.status === 'OPEN') {
    return (
      <>
        <h1 className={TITLE}>Give feedback to {turn.recipient.fullName}</h1>
        <p className="mt-3 text-muted">Due {formatWhen(turn.deadlineAt, event.timezone)} · <Countdown to={turn.deadlineAt!.toISOString()} /></p>
        <FeedbackForm key={`${turn.id}:${turn.recipientId}`} turnId={turn.id} recipientId={turn.recipientId} recipient={turn.recipient.fullName} questions={turn.questions} initial={Object.fromEntries((written ?? []).map((a) => [a.id, a.value]))} photos={offer.photo} photo={photo} />
      </>
    );
  }
  if (turn.status === 'SUBMITTED' && written) {
    const current = turn.feedback[0];
    const gone = turn.recipient.deletedAt || turn.recipient.enrolledAt > turn.chain.publishedAt!;
    const locked = gone ? 'This feedback no longer counts, because they have started over since.' : await editLock(turn.recipient);
    return (
      <SubmittedFeedback
        turnId={turn.id} recipientId={turn.recipientId} recipient={turn.recipient.fullName} questions={turn.questions} answers={written} title={TITLE}
        submitted={formatWhen(current.revision > 1 ? current.submittedAt : turn.submittedAt, event.timezone)} edited={current.revision > 1} locked={locked} photo={photo} photos={offer.photo}
      />
    );
  }
  const open = turn.chain.turns.find((t) => t.status === 'OPEN');
  return (
    <Waiting title={`You’ll write to ${turn.recipient.fullName}`} words={open ? `${open.author.fullName.split(' ')[0]} is writing now` : 'Next turn opens soon'} action={<Link className="btn btn-quiet btn-hero" href="/portal">See the circle</Link>}>
      {open ? `${open.author.fullName} is writing now. We’ll email you when your turn opens.` : 'Your turn hasn’t opened yet.'}
    </Waiting>
  );
}
