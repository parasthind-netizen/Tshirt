'use client';
import { Lock, PenLine } from 'lucide-react';
import { useState } from 'react';
import { changeNote } from '@/app/actions/portal';
import { Avatar } from '@/components/portal/avatar';
import { PhotoField } from '@/components/portal/photo-field';
import { useAction } from '@/components/ui/use-action';

type Letter = { id: string; name: string; text: string; photo: string | null; at: string; edited: boolean; locked: string | null };

/** What someone sent to teammates, words and photos, each with a way to change it while that is still allowed. */
export function SentLetters({ letters, min, max, spaced, photos }: { letters: Letter[]; min: number; max: number; spaced: boolean; photos: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [removed, setRemoved] = useState(false);
  const [tried, setTried] = useState(false);
  const { act, pending } = useAction();
  const letter = letters.find((l) => l.id === editing);
  const hasPhoto = !!file || (!!letter?.photo && !removed);
  const size = [...draft.trim()].length;
  const problem = !hasPhoto && size < min ? `Write at least ${min} characters${photos ? ', or add a photo' : ''}.` : size > max ? `Shorten this by ${size - max}.` : null;
  // When every one is final for the same reason, it is said once.
  const reasons = new Set(letters.map((l) => l.locked));
  const shared = reasons.size === 1 ? letters[0].locked : null;

  const start = (l: Letter) => {
    setEditing(l.id);
    setDraft(l.text);
    setFile(null);
    setRemoved(false);
    setTried(false);
  };
  const save = async (l: Letter) => {
    setTried(true);
    if (problem) return document.getElementById(`edit-${l.id}`)?.focus();
    const form = new FormData();
    form.set('noteId', l.id);
    form.set('text', draft);
    if (file) form.set('file', file);
    else if (removed) form.set('photo', 'remove');
    if (await act(() => changeNote(form), { success: `Your feedback for ${l.name.split(' ')[0]} is saved.` })) setEditing(null);
  };

  return (
    <section className={spaced ? 'mt-16 md:mt-24' : 'mt-10'} aria-labelledby="sent-title">
      <h2 id="sent-title" className="poster !text-[clamp(2.2rem,1.4rem+2.6vw,3.6rem)] !font-normal">You sent</h2>
      <p className="mt-2 flex items-start gap-2 text-muted">
        {shared ? <><Lock className="mt-1 size-4 shrink-0" aria-hidden />{shared}</> : 'You can change it until the teammate submits their T-shirt for printing.'}
      </p>
      <ul className="mt-5 max-w-3xl">
        {letters.map((l) => (
          <li key={l.id} className="flex gap-4 border-t border-line py-5">
            <Avatar name={l.name} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span><span className="font-bold">To {l.name}</span> <span className="text-[0.95rem] text-muted">{l.at}{l.edited ? ', changed since' : ''}</span></span>
                {!l.locked && editing !== l.id && (
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => start(l)} aria-label={`Edit your feedback for ${l.name}`}><PenLine className="size-4" aria-hidden />Edit</button>
                )}
              </p>
              {editing === l.id ? (
                <div className="mt-3">
                  <label className="sr-only" htmlFor={`edit-${l.id}`}>Your feedback for {l.name}</label>
                  <textarea id={`edit-${l.id}`} className="input" rows={5} value={draft} autoFocus aria-invalid={tried && !!problem} aria-describedby={`edit-help-${l.id}`} onChange={(e) => setDraft(e.target.value)} placeholder={hasPhoto ? 'A few words with the photo, if you like.' : undefined} />
                  <div id={`edit-help-${l.id}`} className="mt-1.5 flex justify-between gap-4 text-[0.9rem] text-muted">
                    <span className={tried && problem ? 'text-bad' : ''}>{tried && problem ? problem : `${l.name.split(' ')[0]} sees the new version in place of the old one.`}</span>
                    <span className={`tabular shrink-0 ${size > max ? 'text-bad' : ''}`}>{size} / {max}</span>
                  </div>
                  {(photos || l.photo) && (
                    <div className="mt-4">
                      <PhotoField file={file} onFile={setFile} existing={l.photo} removed={removed} onRemove={() => setRemoved(true)} hint={`It can be printed on ${l.name.split(' ')[0]}’s T-shirt, if they choose it.`} />
                    </div>
                  )}
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button type="button" className="btn btn-primary" disabled={pending} onClick={() => save(l)}>{pending ? 'Saving…' : 'Save changes'}</button>
                    <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <>
                  {l.text && <p className="mt-1 whitespace-pre-wrap break-words">{l.text}</p>}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {l.photo && <img src={l.photo} alt={`The photo you sent ${l.name}`} loading="lazy" className="mt-3 max-h-56 w-auto max-w-full rounded-xl border border-line object-contain" />}
                  {l.locked && !shared && <p className="mt-2 flex items-start gap-2 text-[0.9rem] text-muted"><Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />{l.locked}</p>}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
