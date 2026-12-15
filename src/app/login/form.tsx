'use client';
import Link from 'next/link';
import { useState } from 'react';
import { sendLoginCode } from '@/app/actions/auth';
import { OtpStep } from '@/components/otp-step';
import { Field } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { act, pending } = useAction();
  const send = async () => !!(await act(() => sendLoginCode(email), { refresh: false }));
  if (sent) {
    return <OtpStep email={email} resend={send} onBack={() => setSent(false)} note={<>If <strong className="text-ink">{email}</strong> is registered, a code is on its way. It expires in 10 minutes.</>} />;
  }
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (await send()) setSent(true); }}>
      <Field label="Company email">
        {(props) => <input {...props} className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />}
      </Field>
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? 'Sending…' : 'Email me a code'}</button>
      <p className="text-[0.925rem] text-muted">First time here? <Link className="link" href="/register">Register for the event</Link></p>
    </form>
  );
}
