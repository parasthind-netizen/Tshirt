import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { ZodError } from 'zod';
import type { Actor } from './activity';
import { readSession, type SessionUser } from './auth';
import { env } from './env';
import { AppError } from './errors';

const secure = () => env.appUrl.startsWith('https://');
const cookieName = () => (secure() ? '__Host-techsara' : 'techsara');

export async function setSessionCookie({ token, expiresAt }: { token: string; expiresAt: Date }) {
  (await cookies()).set(cookieName(), token, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', expires: expiresAt });
}
export const sessionToken = async () => (await cookies()).get(cookieName())?.value;
export const clearSessionCookie = async () => (await cookies()).set(cookieName(), '', { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: 0 });

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const token = await sessionToken();
  return token ? readSession(token) : null;
});

/** The proxy overwrites env.clientIpHeader (X-Real-IP from nginx, CF-Connecting-IP from Cloudflare), so clients cannot choose their own value. */
export const clientIp = async () => {
  const h = await headers();
  return h.get(env.clientIpHeader) ?? h.get('x-forwarded-for')?.split(',').pop()?.trim() ?? 'local';
};

// ── Page guards. Every page calls one; layouts alone are not re-run on navigation. ──
export async function requireAdmin() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role !== 'ADMIN') redirect('/portal');
  return user;
}
export async function requireEmployee() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (!user.employeeId) redirect('/admin');
  return user as SessionUser & { employeeId: string };
}

// ── Server action wrappers ──
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    if (error instanceof ZodError) return { ok: false, error: error.issues[0]?.message ?? 'Check the form and try again.' };
    console.error(error);
    return { ok: false, error: 'Something went wrong on our side. Nothing was changed. Try again.' };
  }
}

export const asAdmin = <T>(fn: (actor: Actor & { id: string }, user: SessionUser) => Promise<T>) =>
  run(async () => {
    const user = await currentUser();
    if (user?.role !== 'ADMIN') throw new AppError('Your admin session has ended. Sign in again.');
    return fn({ id: user.id, name: user.name }, user);
  });

export const asEmployee = <T>(fn: (user: SessionUser & { employeeId: string }) => Promise<T>) =>
  run(async () => {
    const user = await currentUser();
    if (!user?.employeeId) throw new AppError('Your session has ended. Sign in again.');
    return fn(user as SessionUser & { employeeId: string });
  });

/** Action arguments arrive from the browser. Anything used in a query must really be a string. */
export function str(value: unknown): string {
  if (typeof value !== 'string' || value.length > 20_000) throw new AppError('That request was not valid.');
  return value;
}
export const strs = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 5000) throw new AppError('That request was not valid.');
  return value.map(str);
};
