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

/** Answers with the part a media player asked for. iPhones play nothing from a server that ignores ranges. */
async function ranged(request: Request, size: number, headers: Record<string, string>, read: (range?: { start: number; end: number }) => Promise<BodyInit>) {
  const base = { 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', ...headers };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    return new Response(await read({ start, end }), { status: 206, headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
  }
  return new Response(await read(), { headers: { ...base, 'Content-Length': String(size) } });
}
export const streamAsset = (request: Request, asset: { key: string; mime: string; size: number }, headers: Record<string, string> = {}) =>
  ranged(request, asset.size, { 'Content-Type': asset.mime, ...headers }, (range) => store().stream(asset.key, range));
export const mediaBytes = (request: Request, body: Buffer, mime: string) =>
  ranged(request, body.length, { 'Content-Type': mime, Vary: 'Cookie' }, async (range) => new Uint8Array(range ? body.subarray(range.start, range.end + 1) : body));
