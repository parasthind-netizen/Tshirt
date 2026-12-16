'use client';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { getRegistrationHints, sendRegistrationCode } from '@/app/actions/auth';
import { InLine, OtpStep } from '@/components/otp-step';
import { Field } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';

export function RegisterForm() {
  const [form, setForm] = useState({ fullName: '', email: '', teamName: '' });
  const [hints, setHints] = useState<{ assigned: string | null; teams: string[] }>({ assigned: null, teams: [] });
  const [sent, setSent] = useState(false);
  const looked = useRef('');
  const list = useId();
  const { act, pending } = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const look = async () => {
    const email = form.email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email) || looked.current === email) return;
    looked.current = email;
    const result = await getRegistrationHints(email).catch(() => null);
    if (!result?.ok || looked.current !== email) return;
    setHints(result.data);
    if (result.data.assigned) setForm((f) => (f.teamName ? f : { ...f, teamName: result.data.assigned! }));
  };
  const send = async () => !!(await act(() => sendRegistrationCode(form), { refresh: false }));

  if (sent) {
    return <OtpStep email={form.email} resend={send} onBack={() => setSent(false)} note={<>If <strong className="text-ink">{form.email}</strong> is on the event roster, a code is on its way. Nothing after a few minutes? Check the spelling, then ask the event team to add you.</>} />;
  }
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (await send()) setSent(true); }}>
      <Field label="Full name">{(p) => <input {...p} className="input" value={form.fullName} onChange={set('fullName')} autoComplete="name" required minLength={2} maxLength={100} />}</Field>
      <Field label="Company email">{(p) => <input {...p} className="input" type="email" value={form.email} onChange={set('email')} onBlur={look} autoComplete="email" required />}</Field>
      <Field label="Team name" hint={hints.assigned ? `You’re listed in ${hints.assigned}. A different team needs approval.` : 'A new team name goes to the event team for approval.'}>
        {(p) => (
          <>
            <input {...p} className="input" list={list} value={form.teamName} onChange={set('teamName')} placeholder="Jahnvi Team, Jaimin Team, Sakshi Team" required minLength={2} maxLength={80} autoComplete="off" />
            <datalist id={list}>{hints.teams.map((t) => <option key={t} value={t} />)}</datalist>
          </>
        )}
      </Field>
      {hints.teams.length > 0 && !hints.assigned && (
        <div className="-mt-2 flex flex-wrap gap-2" role="group" aria-label="Teams in your department">
          {hints.teams.slice(0, 8).map((t) => (
            <button key={t} type="button" className="btn btn-quiet btn-sm" aria-pressed={form.teamName === t} onClick={() => setForm((f) => ({ ...f, teamName: t }))}>{t}</button>
          ))}
        </div>
      )}
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? 'Sending…' : 'Email me a code'}</button>
      <InLine pending={pending} />
      <p className="text-[0.925rem] text-muted">Already registered? <Link className="link" href="/login">Sign in</Link></p>
    </form>
  );
}
