'use client';
import { LogOut } from 'lucide-react';
import { signOut } from '@/app/actions/auth';

export function SignOut({ compact }: { compact?: boolean }) {
  return (
    <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { await signOut(); window.location.assign('/login'); }}>
      <LogOut className="size-4" aria-hidden /> <span className={compact ? 'sr-only' : ''}>Sign out</span>
    </button>
  );
}
