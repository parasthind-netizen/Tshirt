'use client';
import { useDeferredValue, useState } from 'react';
import { changeFeedback, sendFeedback } from '@/app/actions/portal';
import { PhotoField } from '@/components/portal/photo-field';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import type { Question } from '@/lib/settings-schema';

type Props = {
  turnId: string; recipientId: string; recipient: string; questions: Question[]; initial: Record<string, string>;
  /** Changing feedback that was submitted already. `onDone` leaves the form. */
  editing?: boolean; onDone?: () => void;
  /** Whether a photo can be sent instead of, or with, the answers, and the address of the one sent before. */
  photos?: boolean; photo?: string | null;
};

export function FeedbackForm({ turnId, recipientId, recipient, questions, initial, editing = false, onDone, photos = false, photo = null }: Props) {
  const [answers, setAnswers] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [removed, setRemoved] = useState(false);
  const hasPhoto = !!file || (!!photo && !removed);
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { act, pending } = useAction();
  const first = recipient.split(' ')[0];
  // The shirt behind the form prints this answer while it is being typed.
  const lead = questions.find((q) => q.role === 'headline') ?? questions.find((q) => q.role === 'strength') ?? questions[0];
  const line = useDeferredValue([...(answers[lead.id] ?? '')].slice(0, 90).join(''));
  const size = (id: string) => [...(answers[id] ?? '').trim()].length;
  // With a photo, the answers are up to them.
  const problem = (q: Question) => (!hasPhoto && size(q.id) < q.minChars ? `Write at least ${q.minChars} characters${photos ? ', or add a photo' : ''}.` : size(q.id) > q.maxChars ? `Shorten this by ${size(q.id) - q.maxChars}.` : null);
  const form = () => {
    const data = new FormData();
    data.set('turnId', turnId);
    data.set('recipientId', recipientId);
    data.set('answers', JSON.stringify(answers));
    if (file) data.set('file', file);
    else if (removed) data.set('photo', 'remove');
    return data;
  };
  const review = () => {
    setTried(true);
    const wrong = questions.find(problem);
    if (wrong) document.getElementById(`q-${wrong.id}`)?.focus();
    else setConfirm(true);
  };
  return (
    <form className="mt-8 grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]" noValidate onSubmit={(e) => { e.preventDefault(); review(); }}>
      <div className="glass space-y-8 p-6 sm:p-8">
        {questions.map((q) => {
          const error = tried ? problem(q) : null;
          const props = {
            id: `q-${q.id}`, className: 'input', value: answers[q.id] ?? '', 'aria-invalid': !!error, 'aria-describedby': `h-${q.id}`,
            onChange: (e: { target: { value: string } }) => setAnswers((a) => ({ ...a, [q.id]: e.target.value })),
          };
          return (
            <div key={q.id}>
              <label className="label !text-[1.125rem]" htmlFor={`q-${q.id}`}>{q.prompt}</label>
              {q.maxChars > 100 ? <textarea {...props} rows={5} /> : <input {...props} autoComplete="off" />}
              <div id={`h-${q.id}`} className="mt-1.5 flex justify-between gap-4 text-[0.9rem] text-muted">
                <span className={error ? 'text-bad' : ''}>{error ?? q.help}</span>
                <span className={`tabular shrink-0 ${size(q.id) > q.maxChars ? 'text-bad' : ''}`}>{size(q.id)} / {q.maxChars}</span>
              </div>
            </div>
          );
        })}
        {(photos || photo) && (
          <div>
            <p className="label !text-[1.125rem]">{hasPhoto ? 'Your photo' : 'Or send a photo instead, or as well'}</p>
            <PhotoField file={file} onFile={setFile} existing={photo} removed={removed} onRemove={() => setRemoved(true)} hint={`With a photo, the answers above are up to you. It can be printed on ${first}’s T-shirt, if ${first} chooses it.`} />
          </div>
        )}
      </div>
      <div className="lg:row-span-2">
        <div className="lg:sticky lg:top-24">
          <ShirtSlot view="back" line={line} className="h-[40svh] min-h-64 lg:h-[min(66svh,42rem)]" />
          <p className="mx-auto mt-2 max-w-sm text-center text-[0.95rem] text-muted">{line.trim() ? `A first look. The event team turns it into ${first}’s finished designs.` : `“${lead.prompt}” appears on the shirt as you type.`}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-primary btn-hero" disabled={pending}>{editing ? 'Review changes' : 'Review and submit'}</button>
        {editing && <button type="button" className="btn btn-quiet btn-hero" onClick={onDone}>Cancel</button>}
        <p className="hint">Parts of this may be printed on {first}’s T-shirt.</p>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={editing ? 'Save your changes?' : 'Ready to submit?'} footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Keep editing</button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={async () => {
            const done = editing
              ? await act(() => changeFeedback(form()), { success: 'Your changes are saved.' })
              : await act(() => sendFeedback(form()), { success: 'Feedback submitted. Thank you.' });
            if (!done) return;
            setConfirm(false);
            onDone?.();
          }}>{pending ? 'Saving…' : editing ? 'Save changes' : 'Submit feedback'}</button>
        </>
      }>
        <p className="mb-4 text-muted">You can still change it {editing ? 'again ' : 'afterwards, '}until {first} submits a T-shirt for printing.</p>
        <dl className="space-y-4">{questions.filter((q) => answers[q.id]?.trim()).map((q) => <div key={q.id}><dt className="hint">{q.prompt}</dt><dd className="whitespace-pre-wrap">{answers[q.id]}</dd></div>)}</dl>
        {hasPhoto && <p className="mt-4 font-semibold">With a photo.</p>}
      </Dialog>
    </form>
  );
}
