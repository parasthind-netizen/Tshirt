import type { SessionUser } from './auth';
import { currentUser } from './session';
import { store } from './storage';

export const notFound = () => new Response('Not found', { status: 404 });

/** Private, immutable bytes: cached by this browser only, never by a shared cache. */
export const privateFile = (body: Buffer, mime: string) =>
  new Response(new Uint8Array(body), { headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=86400', Vary: 'Cookie' } });

export async function withUser(fn: (user: SessionUser) => Promise<Response>) {
  const user = await currentUser();
  return user ? fn(user) : new Response('Sign in first', { status: 401 });
}
export const withAdmin = (fn: (user: SessionUser) => Promise<Response>) =>
  // Same answer as a missing file, so employees learn nothing about what exists.
  withUser(async (user) => (user.role === 'ADMIN' ? fn(user) : notFound()));

export async function streamAsset(request: Request, asset: { key: string; mime: string; size: number }, headers: Record<string, string> = {}) {
  const base = { 'Content-Type': asset.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', ...headers };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, asset.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), asset.size - 1) : asset.size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${asset.size}` } });
    return new Response(await store().stream(asset.key, { start, end }), { status: 206, headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${asset.size}`, 'Content-Length': String(end - start + 1) } });
  }
  return new Response(await store().stream(asset.key), { headers: { ...base, 'Content-Length': String(asset.size) } });
}
