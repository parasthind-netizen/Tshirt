'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { verifyOtp } from '@/app/actions/auth';
import { forgetEntered } from './portal/entered';
import { allowSound } from './portal/voice';
import { Field } from './ui/bits';
import { useAction } from './ui/use-action';

/** Shown under the button when a code takes long, so that nobody reloads the page and loses their place in line. */
export function InLine({ pending }: { pending: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [pending]);
  return <p role="status" className="text-[0.925rem] text-muted empty:hidden">{slow ? 'Still sending. When many people ask together it can take up to a minute. Please keep this page open.' : ''}</p>;
}

export function OtpStep({ email, note, resend, onBack }: { email: string; note: ReactNode; resend: () => Promise<boolean>; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(45);
  const { act, pending } = useAction();
  const router = useRouter();
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // This tap is what later lets the doll greet them aloud.
    void allowSound();
    const result = await act(() => verifyOtp(email, code), { refresh: false });
    if (result) {
      forgetEntered();
      router.replace(result.data.next);
    } else setCode('');
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <p className="text-muted">{note}</p>
      <Field label="6-digit code">
        {(props) => (
          <input {...props} className="input tabular !text-2xl tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="\d{6}" />
        )}
      </Field>
      <button className="btn btn-primary w-full" disabled={pending || code.length !== 6}>{pending ? 'Checking…' : 'Continue'}</button>
      <div className="flex flex-wrap justify-between gap-3 text-[0.925rem]">
        <button type="button" className="link" onClick={onBack}>Use a different email</button>
        <button type="button" className="link disabled:text-muted disabled:no-underline" disabled={wait > 0} onClick={async () => (await resend()) && setWait(45)}>
          {wait > 0 ? `New code in ${wait}s` : 'Send a new code'}
        </button>
      </div>
    </form>
  );
}
