'use client';
import { ArrowLeft, Check, Search, Send } from 'lucide-react';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { writeNote } from '@/app/actions/portal';
import { Avatar } from '@/components/portal/avatar';
import { PhotoField } from '@/components/portal/photo-field';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { useAction } from '@/components/ui/use-action';

export type Mate = { id: string; name: string; first: string; registered: boolean; needs: number; question: string };
type Props = { mates: Mate[]; need: number; wrote: number; toWrite: number; min: number; max: number; /** Whether a photo can be sent instead of, or with, the words. */ photos: boolean };

/** Choose a teammate, write, send, next. What was typed for somebody waits for them when another teammate is chosen. */
export function Writer({ mates, need, wrote, toWrite, min, max, photos }: Props) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [pictures, setPictures] = useState<Record<string, File | null>>({});
  const [tried, setTried] = useState(false);
  const [find, setFind] = useState('');
  const [sentTo, setSentTo] = useState<{ name: string; left: number } | null>(null);
  const { act, pending } = useAction();
  const top = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const mate = mates.find((m) => m.id === chosen);
  const text = mate ? (texts[mate.id] ?? '') : '';
  const picture = mate ? (pictures[mate.id] ?? null) : null;
  const size = [...text.trim()].length;
  const problem = !picture && size < min ? (size ? `Write at least ${min} characters${photos ? ', or add a photo' : ''}.` : `Write a few lines${photos ? ', or add a photo' : ''}.`) : size > max ? `Shorten this by ${size - max}.` : null;
  // Whole words only, about as many as fit on the shirt.
  const flat = text.replace(/\s+/g, ' ').trimStart();
  const line = useDeferredValue([...flat].length > 80 ? `${[...flat].slice(0, 80).join('').replace(/\s\S*$/, '')}…` : flat);
  const shown = mates.filter((m) => m.name.toLowerCase().includes(find.trim().toLowerCase()));
  const suggested = new Set(mates.filter((m) => m.needs > 0).slice(0, Math.max(1, toWrite)).map((m) => m.id));

  useEffect(() => {
    if (chosen) field.current?.focus();
  }, [chosen]);
  const choose = (id: string) => {
    setChosen(id);
    setTried(false);
    setSentTo(null);
  };
  const send = async () => {
    setTried(true);
    if (!mate || problem) return field.current?.focus();
    const form = new FormData();
    form.set('recipientId', mate.id);
    form.set('text', text);
    if (picture) form.set('file', picture);
    if (!(await act(() => writeNote(form)))) return;
    setTexts(({ [mate.id]: _, ...rest }) => rest);
    setPictures(({ [mate.id]: _, ...rest }) => rest);
    setSentTo({ name: mate.first, left: Math.max(0, toWrite - 1) });
    setChosen(null);
    setFind('');
    top.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  return (
    <form className="mt-8 grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]" noValidate onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <div className="glass min-w-0 self-start p-5 sm:p-8">
        <div ref={top} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3" role="status">
          {sentTo ? (
            <p className="rise flex items-center gap-3 text-[1.125rem] font-bold"><span className="grid size-9 place-items-center rounded-full bg-ok text-bg"><Check className="size-5" strokeWidth={3} aria-hidden /></span>Sent to {sentTo.name}. {sentTo.left ? `${sentTo.left} to go.` : 'That’s everyone you need.'}</p>
          ) : <p className="text-[1.125rem] font-bold">{wrote >= need || !toWrite ? `${wrote} written` : `${wrote} of ${need} written`}</p>}
          <span className="flex gap-1.5" aria-hidden>{Array.from({ length: Math.max(need, 1) }, (_, i) => <span key={i} className={`h-2 w-9 rounded-full transition-colors duration-500 ${i < wrote ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--accent)_20%,transparent)]'}`} />)}</span>
        </div>

        {!mate ? (
          <fieldset className="mt-7 min-w-0">
            <legend className="label !mb-3 !text-[1.125rem]">{toWrite ? 'Who would you like to write to?' : 'Write to someone else as well?'}</legend>
            {mates.length > 8 && <div className="relative mb-4"><Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden /><input className="input !pl-10" type="search" placeholder="Find a teammate" aria-label="Find a teammate" value={find} onChange={(e) => setFind(e.target.value)} /></div>}
            <ul className="-mx-1.5 grid max-h-[30rem] gap-2.5 overflow-y-auto px-1.5 py-1 sm:grid-cols-2">
              {shown.map((m) => (
                <li key={m.id}>
                  <button type="button" className="mate" onClick={() => choose(m.id)}>
                    <Avatar name={m.name} lit={suggested.has(m.id)} />
                    <span className="min-w-0 text-left">
                      <span className="block truncate text-[1.05rem] font-bold">{m.name}</span>
                      <span className={`block text-[0.9rem] ${suggested.has(m.id) ? 'text-accent' : 'text-muted'}`}>{texts[m.id]?.trim() || pictures[m.id] ? 'Draft not sent yet' : m.needs ? `Needs ${m.needs} more` : 'Has enough already'}{!m.registered && ', not registered yet'}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!shown.length && <p className="py-6 text-center text-muted">Nobody in your team has that name.</p>}
            {toWrite > 0 && mates.length > 1 && <p className="hint mt-4">The teammates who need it most come first. Choose them and everybody gets a T-shirt.</p>}
          </fieldset>
        ) : (
          <div className="mt-7">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="flex min-w-0 items-center gap-3.5 max-sm:w-full"><Avatar name={mate.name} /><span className="min-w-0"><span className="block text-[0.9rem] text-muted">Writing to</span><span className="block truncate text-[1.2rem] font-extrabold leading-tight">{mate.name}</span></span></p>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setChosen(null)}><ArrowLeft className="size-4" aria-hidden />Choose someone else</button>
            </div>
            <label className="label mt-6 !text-[1.125rem]" htmlFor="note">{mate.question}</label>
            <textarea ref={field} id="note" className="input" rows={7} value={text} aria-invalid={tried && !!problem} aria-describedby="note-help" onChange={(e) => setTexts((t) => ({ ...t, [mate.id]: e.target.value }))} placeholder="Say what they do well, and a moment that showed it." />
            <div id="note-help" className="mt-1.5 flex justify-between gap-4 text-[0.9rem] text-muted"><span className={tried && problem ? 'text-bad' : ''}>{tried && problem ? problem : picture ? 'A few words with the photo are welcome, but not needed.' : 'A few honest lines are enough.'}</span><span className={`tabular shrink-0 ${size > max ? 'text-bad' : ''}`}>{size} / {max}</span></div>
            {photos && (
              <div className="mt-5">
                <p className="label">{picture ? 'Your photo' : 'Or send a photo instead, or as well'}</p>
                <PhotoField file={picture} onFile={(f) => setPictures((p) => ({ ...p, [mate.id]: f }))} hint={`It can be printed on ${mate.first}’s T-shirt, if ${mate.first} chooses it.`} />
              </div>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
              <button className="btn btn-primary btn-hero" disabled={pending}><Send className="size-5" aria-hidden />{pending ? 'Sending…' : `Send to ${mate.first}`}</button>
              <p className="hint max-w-xs">{mate.first} will see your name, your words{photos ? ' and your photo' : ''}, and may print them on their T-shirt with your first name. You can change them until {mate.first} submits a T-shirt for printing.</p>
            </div>
          </div>
        )}
      </div>
      <div className="max-lg:hidden">
        <div className="lg:sticky lg:top-24">
          <ShirtSlot view="back" line={line} words={mate ? undefined : 'Good words go here'} className="h-[min(66svh,42rem)]" />
          <p className="mx-auto mt-2 max-w-sm text-center text-[0.95rem] text-muted">{mate ? `The best of what teammates write becomes a line and a symbol on ${mate.first}’s T-shirt.` : 'Your words, and those of others, become a T-shirt.'}</p>
        </div>
      </div>
    </form>
  );
}
