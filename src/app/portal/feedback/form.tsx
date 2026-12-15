'use client';
import { useState } from 'react';
import { sendFeedback } from '@/app/actions/portal';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import type { Question } from '@/lib/settings-schema';

type Props = { turnId: string; recipientId: string; recipient: string; questions: Question[]; initial: Record<string, string> };

export function FeedbackForm({ turnId, recipientId, recipient, questions, initial }: Props) {
  const [answers, setAnswers] = useState(initial);
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { act, pending } = useAction();
  const size = (id: string) => [...(answers[id] ?? '').trim()].length;
  const problem = (q: Question) => (size(q.id) < q.minChars ? `Write at least ${q.minChars} characters.` : size(q.id) > q.maxChars ? `Shorten this by ${size(q.id) - q.maxChars}.` : null);
  const review = () => {
    setTried(true);
    const first = questions.find(problem);
    if (first) document.getElementById(`q-${first.id}`)?.focus();
    else setConfirm(true);
  };
  return (
    <form className="glass mt-7 space-y-8 p-6 sm:p-8" noValidate onSubmit={(e) => { e.preventDefault(); review(); }}>
      {questions.map((q) => {
        const error = tried ? problem(q) : null;
        const props = {
          id: `q-${q.id}`, className: 'input', value: answers[q.id] ?? '', 'aria-invalid': !!error, 'aria-describedby': `h-${q.id}`,
          onChange: (e: { target: { value: string } }) => setAnswers((a) => ({ ...a, [q.id]: e.target.value })),
        };
        return (
          <div key={q.id}>
            <label className="label !text-[1.05rem]" htmlFor={`q-${q.id}`}>{q.prompt}</label>
            {q.maxChars > 100 ? <textarea {...props} rows={5} /> : <input {...props} autoComplete="off" />}
            <div id={`h-${q.id}`} className="mt-1.5 flex justify-between gap-4 text-[0.875rem] text-muted">
              <span className={error ? 'text-bad' : ''}>{error ?? q.help}</span>
              <span className={`tabular shrink-0 ${size(q.id) > q.maxChars ? 'text-bad' : ''}`}>{size(q.id)} / {q.maxChars}</span>
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-primary" disabled={pending}>Review and submit</button>
        <p className="hint">Parts of this may be printed on {recipient}’s T-shirt.</p>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Ready to submit?" footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Keep editing</button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={async () => {
            if (await act(() => sendFeedback({ turnId, recipientId, answers }), { success: 'Feedback submitted. Thank you.' })) setConfirm(false);
          }}>{pending ? 'Submitting…' : 'Submit feedback'}</button>
        </>
      }>
        <p className="mb-4 text-muted">Your feedback for {recipient} can’t be edited after you submit.</p>
        <dl className="space-y-4">{questions.map((q) => <div key={q.id}><dt className="hint">{q.prompt}</dt><dd className="whitespace-pre-wrap">{answers[q.id]}</dd></div>)}</dl>
      </Dialog>
    </form>
  );
}
