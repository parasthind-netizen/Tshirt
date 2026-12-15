import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { setupCodeOpen } from '@/server/auth';
import { currentUser } from '@/server/session';
import { LoginForm } from './form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  const user = await currentUser();
  if (user) redirect(user.role === 'ADMIN' ? '/admin' : '/portal');
  return (
    <AuthShell title="Sign in" intro="We’ll email you a one-time code.">
      <LoginForm setup={await setupCodeOpen()} />
    </AuthShell>
  );
}
