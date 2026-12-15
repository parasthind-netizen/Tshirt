import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { AdminLink } from './open';

export const metadata: Metadata = { title: 'Admin sign-in' };
export default function AdminLinkPage() {
  return (
    <AuthShell title="Admin sign-in" intro="This one-time link was created on the server.">
      <AdminLink />
    </AuthShell>
  );
}
