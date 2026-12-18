'use client';
import { Lock, PenLine } from 'lucide-react';
import { useState } from 'react';
import { ShirtSlot } from '@/components/shirt/stage-host';
import type { Question } from '@/lib/settings-schema';
import { FeedbackForm } from './form';

type Props = {
  turnId: string; recipientId: string; recipient: string; questions: Question[];
  answers: { id: string; prompt: string; role: string; value: string }[];
  submitted: string; edited: boolean; locked: string | null; title: string;
  /** The photo sent with it, and whether photos can be sent at all. */
  photo: string | null; photos: boolean;
};

/** Feedback that was submitted in a chain, with a way to change it while that is still allowed. */
export function SubmittedFeedback({ turnId, recipientId, recipient, questions, answers, submitted, edited, locked, title, photo, photos }: Props) {
  const [editing, setEditing] = useState(false);
  const first = recipient.split(' ')[0];
  if (editing) {
    return (
      <>
        <h1 className={title}>Change your feedback for {recipient}</h1>
        <FeedbackForm turnId={turnId} recipientId={recipientId} recipient={recipient} questions={questions} initial={Object.fromEntries(answers.map((a) => [a.id, a.value]))} editing onDone={() => setEditing(false)} photos={photos} photo={photo} />
      </>
    );
  }
  const given = answers.filter((a) => a.value);
  const line = given.find((a) => a.role === 'headline') ?? given.find((a) => a.role === 'strength') ?? given[0];
  return (
    <section className="grid items-center gap-8 lg:min-h-[calc(100svh-12rem)] lg:grid-cols-2">
      <ShirtSlot view="back" line={line?.value} words={`For ${first}`} className="h-[42svh] min-h-64 lg:order-last lg:h-[min(74svh,46rem)]" />
      <div>
        <h1 className={title}>Your feedback for {recipient}</h1>
        <p className="mt-3 text-muted">{edited ? 'Changed' : 'Submitted'} {submitted}. Only you and the event reviewers can open this.</p>
        <dl className="glass mt-7 divide-y divide-line">
          {given.map((a) => <div key={a.id} className="px-6 py-5"><dt className="text-[0.95rem] text-muted">{a.prompt}</dt><dd className="mt-1 whitespace-pre-wrap text-lg font-medium">{a.value}</dd></div>)}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo && <div className="px-6 py-5"><dt className="text-[0.95rem] text-muted">Your photo</dt><dd className="mt-2"><img src={photo} alt={`The photo you sent ${recipient}`} className="max-h-64 w-auto max-w-full rounded-xl border border-line object-contain" /></dd></div>}
        </dl>
        {locked
          ? <p className="mt-5 flex items-start gap-2.5 text-muted"><Lock className="mt-1 size-4 shrink-0" aria-hidden />{locked}</p>
          : (
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="button" className="btn btn-quiet btn-hero" onClick={() => setEditing(true)}><PenLine className="size-5" aria-hidden />Edit feedback</button>
              <p className="hint max-w-xs">You can change it until {first} submits a T-shirt for printing.</p>
            </div>
          )}
      </div>
    </section>
  );
}
