'use client';
import { ArrowDown, ArrowUp, CornerDownLeft, Plus, Shuffle, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cancelChain, checkChain, extendTurn, generateNow, letTeamStart, previewChainRevision, publishChain, reopenTurn, reviseChain, saveChain, saveChainStart, shuffleChain, startChain } from '@/app/actions/admin';
import { Field, Notice } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import { duration, formatWhen, fromLocalInput, toLocalInput } from '@/lib/dates';

export function StartChain({ teamId }: { teamId: string }) {
  const { act, pending } = useAction();
  const router = useRouter();
  return <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { const r = await act(() => startChain(teamId), { refresh: false }); if (r) router.push(`/admin/chains/${r.data}`); }}>Set up chain</button>;
}

export function LetTeamStart({ teamId }: { teamId: string }) {
  const { act, pending } = useAction();
  return <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={() => act(() => letTeamStart(teamId), { success: 'This team starts by itself again.' })}>Start by itself again</button>;
}

/** The switch for chains that start without an admin. `ready` counts the teams that would start at once. */
export function ChainStart({ on, startBy, tz, ready, notYet }: { on: boolean; startBy: string | null; tz: string; ready: number; notYet: string | null }) {
  const [confirm, setConfirm] = useState(false);
  const saved = toLocalInput(startBy, tz);
  const [limit, setLimit] = useState(saved);
  const { act, pending } = useAction();
  const set = async (auto: boolean) => {
    if (await act(() => saveChainStart({ auto, startBy }), { success: auto ? 'Chains now start by themselves.' : 'Chains now wait for you to start them.' })) setConfirm(false);
  };
  return (
    <div className="glass mb-9 p-5">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="check mt-0.5" checked={on} disabled={pending} onChange={(e) => (e.target.checked && ready && !notYet ? setConfirm(true) : void set(e.target.checked))} />
        <span>
          <span className="font-semibold">Start chains automatically</span>
          <span className="hint block">{on ? 'A team’s chain starts as soon as everyone in the team has registered, in a random order. Someone who joins or starts over later gets a round of their own with a teammate.' : 'You set up and publish the chain of each team yourself.'}</span>
          {on && notYet && <span className="mt-1.5 block text-[0.925rem] text-warn">{notYet}</span>}
        </span>
      </label>
      {on && (
        <form className="mt-4 flex flex-wrap items-start gap-3 sm:pl-8" onSubmit={(e) => { e.preventDefault(); void act(() => saveChainStart({ auto: on, startBy: fromLocalInput(limit, tz) }), { success: limit ? 'Date saved.' : 'Teams now wait until everyone has registered.' }); }}>
          <div className="w-full sm:max-w-sm"><Field label="Do not wait for late people after (optional)" hint={`Then a team starts with those who have registered, at least two. Time zone: ${tz}`}>{(p) => <input {...p} className="input" type="datetime-local" value={limit} onChange={(e) => setLimit(e.target.value)} />}</Field></div>
          <button className="btn btn-quiet sm:mt-[1.9rem]" disabled={pending || limit === saved}>Save date</button>
        </form>
      )}
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Start chains automatically?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={() => void set(true)}>Turn on and start</button></>}>
        <p>{ready === 1 ? 'One team has registered completely and starts' : `${ready} teams have registered completely and start`} within a few seconds. The first person in each gets an email.</p>
      </Dialog>
    </div>
  );
}

export function GenerateDesigns({ chainId }: { chainId: string }) {
  const { act, pending } = useAction();
  return <button type="button" className="btn btn-quiet btn-sm mt-2" disabled={pending} onClick={() => act(() => generateNow(chainId), { success: 'Designs created.' })}>{pending ? 'Creating…' : 'Create them now'}</button>;
}

export function CancelChain({ id, draft, submitted }: { id: string; draft: boolean; submitted: number }) {
  const [open, setOpen] = useState(false);
  const { act, pending } = useAction();
  return (
    <>
      <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>Cancel chain</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Cancel this chain?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Keep the chain</button><button type="button" className="btn btn-danger" disabled={pending} onClick={async () => { if (await act(() => cancelChain(id), { success: 'Chain cancelled.' })) setOpen(false); }}>Cancel chain</button></>}>
        {draft ? <p>Nobody has been notified yet. The team then waits until you set up a new chain, or let it start by itself again under Feedback Chains.</p> : <p>Unfinished turns are withdrawn and nobody else will be asked to write. {submitted ? `The ${submitted} submitted feedback ${submitted === 1 ? 'entry is' : 'entries are'} kept, but will not become T-shirt designs.` : ''} The team then waits until you set up a new chain, or let it start by itself again under Feedback Chains.</p>}
      </Dialog>
    </>
  );
}

type TurnProps = { turnId: string; status: string; deadline: string | null; tz: string; author: string; openAuthor: string | null; complete: boolean; released: number };

export function TurnActions({ turnId, status, deadline, tz, author, openAuthor, complete, released }: TurnProps) {
  const [mode, setMode] = useState<'extend' | 'reopen' | null>(null);
  const [value, setValue] = useState('');
  const { act, pending } = useAction();
  const done = () => setMode(null);
  if (status === 'OPEN') {
    const suggest = () => toLocalInput(new Date(Math.max(Date.now(), new Date(deadline!).getTime()) + 86_400_000), tz);
    return (
      <>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setValue(suggest()); setMode('extend'); }}>Extend</button>
        <Dialog open={mode === 'extend'} onClose={done} title={`Extend ${author}’s deadline`} footer={<><button type="button" className="btn btn-quiet" onClick={done}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending || !value} onClick={async () => { if (await act(() => extendTurn(turnId, fromLocalInput(value, tz)!), { success: 'Deadline extended.' })) done(); }}>Save deadline</button></>}>
          <p className="mb-4 text-muted">Current deadline: {formatWhen(deadline, tz)}. Reminders follow the new deadline.</p>
          <Field label="New deadline" hint={`Time zone: ${tz}`}>{(p) => <input {...p} type="datetime-local" className="input" value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
        </Dialog>
      </>
    );
  }
  if (status === 'SUBMITTED') {
    return (
      <>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMode('reopen')}>Reopen</button>
        <Dialog open={mode === 'reopen'} onClose={done} title={`Reopen ${author}’s turn?`} footer={<><button type="button" className="btn btn-quiet" onClick={done}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => reopenTurn(turnId), { success: 'Turn reopened.' })) done(); }}>Reopen turn</button></>}>
          <ul className="list-disc space-y-2 pl-5">
            <li>{author} gets an email and can revise their answers. The earlier version stays on record.</li>
            {openAuthor && <li>{openAuthor}’s open turn pauses, then reopens with a full deadline.</li>}
            {complete && <li>The chain returns to running until {author} submits again.</li>}
            {complete && released > 0 && <li>Designs that are already approved or released stay as they are. You’ll be told if the new feedback differs.</li>}
          </ul>
        </Dialog>
      </>
    );
  }
  return null;
}

type EditorProps = {
  mode: 'draft' | 'revise'; id: string; teamId: string; people: { id: string; name: string; registered: boolean }[]; order: string[];
  minutes: number; scheduledAt: string | null; tz: string; initialCheck: { errors: string[]; warnings: string[] };
};

export function ChainEditor({ mode, id, teamId, people, order: saved, minutes: savedMinutes, scheduledAt, tz, initialCheck }: EditorProps) {
  const [order, setOrder] = useState(saved);
  const [minutes, setMinutes] = useState(savedMinutes);
  const [schedule, setSchedule] = useState(toLocalInput(scheduledAt, tz));
  const [check, setCheck] = useState(initialCheck);
  const [editing, setEditing] = useState(mode === 'draft');
  const [preview, setPreview] = useState<{ impact: string[]; warnings: string[]; kept: string } | null>(null);
  const first = useRef(true);
  const { act, pending } = useAction();
  const name = (x: string) => people.find((p) => p.id === x)?.name ?? 'Removed';
  const spare = people.filter((p) => !order.includes(p.id));
  const changed = order.join() !== saved.join();

  useEffect(() => {
    if (first.current) return void (first.current = false);
    const timer = setTimeout(async () => {
      const r = await checkChain(teamId, order).catch(() => null);
      if (r?.ok) setCheck(r.data);
    }, 250);
    return () => clearTimeout(timer);
  }, [order, teamId]);

  const move = (i: number, by: number) => setOrder((o) => { const n = [...o]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });
  const draft = (at: string | null) => saveChain(id, { order, turnDurationMinutes: minutes, scheduledAt: at });
  if (!editing) return <button type="button" className="btn btn-quiet" onClick={() => setEditing(true)}>Revise pending assignments</button>;

  return (
    <section className="glass p-5 sm:p-6" aria-label="Chain order">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>{mode === 'draft' ? 'Order' : 'Revise pending assignments'}</h2>
        {mode === 'draft' && <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { const r = await act(() => shuffleChain(teamId), { refresh: false }); if (r) setOrder(r.data); }}><Shuffle className="size-4" aria-hidden />Shuffle</button>}
      </div>
      {mode === 'revise' && <p className="mt-1 text-muted">Submitted pairs and the person writing now must keep their place.</p>}
      <ol className="mt-4 space-y-2">
        {order.map((x, i) => (
          <li key={x} className="flex items-center gap-3 rounded-xl border border-line bg-black/15 py-2 pl-4 pr-2">
            <span className="tabular w-5 text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1"><span className="font-medium">{name(x)}</span>{order.length > 1 && <span className="text-muted"> gives to {name(order[(i + 1) % order.length])}{i === order.length - 1 && <CornerDownLeft className="ml-1.5 inline size-3.5" aria-label="back to the start" />}</span>}</span>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${name(x)} up`}><ArrowUp className="size-4" aria-hidden /></button>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${name(x)} down`}><ArrowDown className="size-4" aria-hidden /></button>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => setOrder((o) => o.filter((y) => y !== x))} aria-label={`Remove ${name(x)}`}><X className="size-4" aria-hidden /></button>
          </li>
        ))}
      </ol>
      {spare.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{spare.map((p) => <button key={p.id} type="button" className="btn btn-quiet btn-sm" onClick={() => setOrder((o) => [...o, p.id])}><Plus className="size-4" aria-hidden />{p.name}</button>)}</div>}
      <div className="mt-5 space-y-3" aria-live="polite">
        {check.errors.length > 0 && <Notice tone="bad" title="Fix before publishing">{check.errors.map((t) => <p key={t}>{t}</p>)}</Notice>}
        {check.warnings.length > 0 && <Notice title="Check these">{check.warnings.map((t) => <p key={t}>{t}</p>)}</Notice>}
      </div>
      {mode === 'draft' ? (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Time for each turn (hours)" hint={`Each person gets ${duration(minutes)} from when their turn opens.`}>{(p) => <input {...p} className="input" type="number" min={0.1} max={720} step="any" value={Math.round((minutes / 60) * 100) / 100} onChange={(e) => setMinutes(Math.round(Number(e.target.value) * 60))} />}</Field>
            <Field label="Start automatically (optional)" hint={`Time zone: ${tz}`}>{(p) => <input {...p} className="input" type="datetime-local" value={schedule} onChange={(e) => setSchedule(e.target.value)} />}</Field>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            {schedule
              ? <button type="button" className="btn btn-primary" disabled={pending || check.errors.length > 0} onClick={() => act(() => draft(fromLocalInput(schedule, tz)), { success: 'Chain scheduled.' })}>Schedule chain</button>
              : <button type="button" className="btn btn-primary" disabled={pending || check.errors.length > 0} onClick={async () => { if (await act(() => draft(null), { refresh: false })) await act(() => publishChain(id), { success: 'Chain published. The first turn is open.' }); }}>Publish now</button>}
            <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => act(() => draft(null), { success: 'Draft saved.' })}>Save draft</button>
          </div>
        </>
      ) : (
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="btn btn-primary" disabled={pending || !changed || check.errors.length > 0} onClick={async () => { const r = await act(() => previewChainRevision(id, order), { refresh: false }); if (r) setPreview(r.data); }}>Preview impact</button>
          <button type="button" className="btn btn-quiet" onClick={() => { setOrder(saved); setEditing(false); }}>Discard changes</button>
        </div>
      )}
      <Dialog open={!!preview} onClose={() => setPreview(null)} title="Apply these changes?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setPreview(null)}>Go back</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => reviseChain(id, order, saved), { success: 'Assignments revised.' })) setPreview(null); }}>Apply changes</button></>}>
        <ul className="list-disc space-y-1.5 pl-5">{preview?.impact.map((t) => <li key={t}>{t}</li>)}</ul>
        <p className="mt-4 text-muted">{preview?.kept}</p>
        {!!preview?.warnings.length && <div className="mt-4"><Notice>{preview.warnings.map((t) => <p key={t}>{t}</p>)}</Notice></div>}
      </Dialog>
    </section>
  );
}
