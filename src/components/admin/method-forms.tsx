'use client';
import { Check, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { askClaudeAgain, saveAi, saveMethod, tryAi } from '@/app/actions/admin';
import { SymbolMark } from '@/components/symbol';
import { Field, Notice, Pill } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import { fromLocalInput, toLocalInput } from '@/lib/dates';
import type { Settings } from '@/lib/settings-schema';

type Method = Settings['method'];
const dots = Array.from({ length: 6 }, (_, i) => [50 + Math.cos((i / 6) * Math.PI * 2 - Math.PI / 2) * 34, 50 + Math.sin((i / 6) * Math.PI * 2 - Math.PI / 2) * 34].map((v) => Number(v.toFixed(2))));

/** The two methods at a glance: one line round the circle, or lines between everybody. */
function Sketch({ kind }: { kind: Method['kind'] }) {
  return (
    <svg viewBox="0 0 100 100" className="size-16 shrink-0 sm:size-24" aria-hidden>
      {kind === 'chain' ? <circle cx="50" cy="50" r="34" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeDasharray="5 4.5" strokeLinecap="round" />
        : dots.flatMap(([x, y], i) => [1, 2, 3].map((d) => dots[(i + d) % 6]).map(([a, b], j) => <path key={`${i}-${j}`} d={`M${x} ${y}L${a} ${b}`} stroke="var(--accent)" strokeWidth="1.3" opacity="0.55" />))}
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="8.5" fill={i % 2 && kind === 'chain' ? 'var(--solid)' : 'var(--accent)'} stroke="var(--accent)" strokeWidth="2" />)}
    </svg>
  );
}

const KINDS: Record<Method['kind'], { title: string; text: (minimum: number) => string }> = {
  chain: { title: 'Feedback chain', text: () => 'One after another, round a circle. Everyone writes to one teammate, and one teammate’s words become the T-shirt.' },
  open: { title: 'Everyone picks teammates', text: (n) => `All at the same time. Everyone writes to at least ${n} teammates of their choice, then reads what was written about them. All of it together becomes the T-shirt, with a symbol.` },
};

export function MethodForm({ saved, tz, writers, running }: { saved: Method; tz: string; /** Registered people without a T-shirt, who would be asked to write. */ writers: number; running: number }) {
  const [form, setForm] = useState({ ...saved, finishBy: toLocalInput(saved.finishBy, tz) });
  const [confirm, setConfirm] = useState(false);
  const { act, pending } = useAction();
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const changed = form.kind !== saved.kind;
  const save = async () => {
    if (await act(() => saveMethod({ ...form, finishBy: fromLocalInput(form.finishBy, tz) }), { success: changed ? `Feedback now works like this: ${KINDS[form.kind].title}.` : 'Saved.' })) setConfirm(false);
  };
  return (
    <form id="method" className="glass scroll-mt-6 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); if (changed) setConfirm(true); else void save(); }}>
      <h2>How feedback is given</h2>
      <p className="hint mt-1">This is for the whole event. You can change it at any time.</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-2" role="radiogroup" aria-label="How feedback is given">
        {(Object.keys(KINDS) as Method['kind'][]).map((kind) => {
          const on = form.kind === kind;
          return (
            <button key={kind} type="button" role="radio" aria-checked={on} onClick={() => set({ kind })} className={`relative flex items-center gap-5 rounded-2xl border p-5 text-left max-sm:flex-col max-sm:items-start max-sm:gap-3 sm:pr-12 transition-colors ${on ? 'border-accent bg-[color-mix(in_srgb,var(--accent)_13%,transparent)]' : 'border-line hover:bg-[var(--glass-strong)]'}`}>
              <Sketch kind={kind} />
              <span className="min-w-0"><span className="block text-[1.1rem] font-extrabold">{KINDS[kind].title}{saved.kind === kind && <span className="ml-2 align-middle"><Pill tone="ok">In use</Pill></span>}</span><span className="mt-1 block text-[0.95rem] text-muted">{KINDS[kind].text(form.minimum || 3)}</span></span>
              <span className={`absolute right-4 top-4 grid size-6 place-items-center rounded-full border-2 ${on ? 'border-accent bg-accent text-bg' : 'border-line'}`} aria-hidden>{on && <Check className="size-4" strokeWidth={3.5} />}</span>
            </button>
          );
        })}
      </div>
      {form.kind === 'open' && (
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Field label="Teammates to write to, and to hear from" hint="In a smaller team it is everybody else in the team.">{(p) => <input {...p} className="input" type="number" min={1} max={10} value={form.minimum || ''} onChange={(e) => set({ minimum: Number(e.target.value) })} required />}</Field>
          <Field label="Remind people every (hours)" hint="Up to three reminders each. 0 sends none.">{(p) => <input {...p} className="input" type="number" min={0} max={168} value={form.remindHours} onChange={(e) => set({ remindHours: Number(e.target.value) })} required />}</Field>
          <Field label="Question above the text box" hint="{{first_name}} becomes the name of the teammate.">{(p) => <input {...p} className="input" maxLength={160} value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} required />}</Field>
          <Field label="Do not wait any longer after (optional)" hint={`Then one piece of feedback is enough for a T-shirt. Time zone: ${tz}`}>{(p) => <input {...p} className="input" type="datetime-local" value={form.finishBy} onChange={(e) => set({ finishBy: e.target.value })} />}</Field>
        </div>
      )}
      <button className="btn btn-primary mt-6" disabled={pending}>{changed ? 'Switch to this' : 'Save'}</button>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={form.kind === 'open' ? 'Let everyone pick teammates?' : 'Go back to feedback chains?'} footer={<><button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={() => void save()}>{pending ? 'Switching…' : 'Switch now'}</button></>}>
        <ul className="list-disc space-y-2 pl-5">
          {form.kind === 'open' ? (
            <>
              <li>{writers ? `${writers} registered ${writers === 1 ? 'person' : 'people'} without a T-shirt can write at once and ${writers === 1 ? 'gets' : 'get'} an email about it. Others can when they register.` : 'People can write as soon as they register.'}</li>
              <li>The person a text is about sees who wrote it, once enough teammates have written. The form says so before anybody sends anything.</li>
              <li>{running ? `${running} running ${running === 1 ? 'chain carries' : 'chains carry'} on to the end. No new ones start.` : 'No new feedback chains start.'}</li>
            </>
          ) : (
            <>
              <li>Feedback chains start again for teams where people have no T-shirt yet.</li>
              <li>What people have written freely is kept, but no new T-shirts are made from it.</li>
            </>
          )}
          <li>T-shirts and orders that exist stay as they are.</li>
        </ul>
      </Dialog>
    </form>
  );
}

type Ideas = Extract<Awaited<ReturnType<typeof tryAi>>, { ok: true }>['data'];
type AiProps = { enabled: boolean; hasKey: boolean; inUse: boolean; made: { claude: number; rules: number; redo: number; waiting: number; problem: string | null } };

export function AiForm({ enabled, hasKey, inUse, made }: AiProps) {
  const [key, setKey] = useState('');
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const { act, pending } = useAction();
  const on = enabled && hasKey;
  const step = (n: number, children: ReactNode) => <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--glass-strong)] text-[0.85rem] font-bold">{n}</span><span>{children}</span></li>;
  return (
    <section id="ai" className="glass scroll-mt-6 p-5 sm:p-6" aria-labelledby="ai-title">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="ai-title" className="flex items-center gap-2.5"><Sparkles className="size-5 text-accent" aria-hidden />Claude AI for the T-shirt words</h2><Pill tone={on ? 'ok' : 'warn'}>{on ? 'On' : hasKey ? 'Switched off' : 'No API key yet'}</Pill></div>
      <p className="hint mt-1 max-w-3xl">When everyone picks teammates, Claude reads what was written about a person and writes three T-shirt ideas, each with a symbol. The text is sent to Anthropic without names, email addresses or phone numbers. Without a key, built-in lines are chosen by matching words.</p>
      {made.problem && <div className="mt-4"><Notice title="Claude was not available for some T-shirts"><p>{made.problem} They got built-in words instead.</p></Notice></div>}
      <div className="mt-5 grid items-start gap-6 lg:grid-cols-2">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => saveAi({ key, enabled: true }), { success: 'Key checked and saved. Claude writes the T-shirt words now.' })) setKey(''); }}>
          <Field label={hasKey ? 'Replace the API key' : 'Claude API key'} hint={hasKey ? 'A key is saved. It is encrypted and never shown again.' : 'It is checked, encrypted and never shown again.'}>{(p) => <input {...p} className="input" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} required />}</Field>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-primary" disabled={pending || !key.trim()}>{pending ? 'Checking…' : 'Check and save'}</button>
            {hasKey && <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => act(() => saveAi({ enabled: !enabled }), { success: enabled ? 'Claude is switched off.' : 'Claude is switched on.' })}>{enabled ? 'Switch off' : 'Switch on'}</button>}
            {hasKey && <button type="button" className="btn btn-danger" disabled={pending} onClick={() => act(() => saveAi({ clearKey: true }), { success: 'The key was removed.' })}>Remove key</button>}
          </div>
        </form>
        {on ? (
          <div className="rounded-2xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-semibold">{inUse ? `${made.claude} T-shirt${made.claude === 1 ? '' : 's'} written by Claude so far` : 'See what it can do'}</p><button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { const r = await act(() => tryAi(), { refresh: false }); if (r) setIdeas(r.data); }}>{pending ? 'Asking Claude…' : 'Show an example'}</button></div>
            {ideas ? <ul className="mt-4 space-y-3">{ideas.map((i) => <li key={i.line} className="flex items-center gap-4"><SymbolMark name={i.symbol} /><span className="min-w-0"><span className="block font-bold">{i.line}</span><span className="block text-[0.9rem] text-muted">{i.title}. {i.detail}</span></span></li>)}</ul> : <p className="hint mt-2">Claude writes three ideas from made-up feedback. It takes a few seconds and costs a cent or two.</p>}
          </div>
        ) : !hasKey && (
          <ol className="space-y-2.5 text-[0.95rem]">
            {step(1, <>Open <a className="link" href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noreferrer">platform.claude.com</a> and sign in. This is separate from a claude.ai subscription.</>)}
            {step(2, 'Add a little credit to the account, then press Create key.')}
            {step(3, 'Paste the key here. Do not send it to anybody in a message.')}
          </ol>
        )}
      </div>
      {made.waiting > 0 && <p className="mt-5 border-t border-line pt-4">New words are being written for {made.waiting} {made.waiting === 1 ? 'person' : 'people'}.</p>}
      {on && made.redo > 0 && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="max-w-xl text-[0.95rem]">{made.redo} {made.redo === 1 ? 'person has' : 'people have'} T-shirts with built-in words and {made.redo === 1 ? 'has' : 'have'} not ordered yet.</p>
          <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => act(() => askClaudeAgain(), { success: 'Claude is writing new words. They appear one after another.' })}>Let Claude write new ones</button>
        </div>
      )}
    </section>
  );
}
