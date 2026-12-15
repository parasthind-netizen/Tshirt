import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { currentUser } from '@/server/session';
import { RegisterForm } from './form';

export const metadata: Metadata = { title: 'Register' };

export default async function RegisterPage() {
  if (await currentUser()) redirect('/');
  return (
    <AuthShell title="Register" intro="For everyone on the event roster.">
      <RegisterForm />
    </AuthShell>
  );
}
