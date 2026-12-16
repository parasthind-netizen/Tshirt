'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { sendLoginCode, setupCodeSignIn } from '@/app/actions/auth';
import { InLine, OtpStep } from '@/components/otp-step';
import { Field } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';

function SetupForm({ email, setEmail, onBack }: { email: string; setEmail: (v: string) => void; onBack: () => void }) {
  const [code, setCode] = useState('');
  const { act, pending } = useAction();
  const router = useRouter();
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (await act(() => setupCodeSignIn(email, code), { refresh: false })) router.replace('/admin'); }}>
      <p className="text-muted">For the admin, until the site can send email.</p>
      <Field label="Company email">{(props) => <input {...props} className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus={!email} />}</Field>
      <Field label="Setup code">{(props) => <input {...props} className="input" type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="current-password" spellCheck={false} required autoFocus={!!email} />}</Field>
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? 'Signing in…' : 'Sign in as admin'}</button>
      <button type="button" className="link text-[0.925rem]" onClick={onBack}>Use an emailed code instead</button>
    </form>
  );
}

export function LoginForm({ setup }: { setup: boolean }) {
  const [mode, setMode] = useState<'email' | 'setup'>('email');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { act, pending } = useAction();
  const send = async () => !!(await act(() => sendLoginCode(email), { refresh: false }));
  if (setup && mode === 'setup') return <SetupForm email={email} setEmail={setEmail} onBack={() => setMode('email')} />;
  if (sent) {
    return <OtpStep email={email} resend={send} onBack={() => setSent(false)} note={<>If <strong className="text-ink">{email}</strong> is registered, a code is on its way. It expires in 10 minutes.</>} />;
  }
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (await send()) setSent(true); }}>
      <Field label="Company email">
        {(props) => <input {...props} className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />}
      </Field>
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? 'Sending…' : 'Email me a code'}</button>
      <InLine pending={pending} />
      <p className="text-[0.925rem] text-muted">First time here? <Link className="link" href="/register">Register for the event</Link></p>
      {setup && <p className="border-t border-line pt-4 text-[0.925rem] text-muted">Setting up the site? <button type="button" className="link" onClick={() => setMode('setup')}>Use the admin setup code</button></p>}
    </form>
  );
}
