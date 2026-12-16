import pg from 'pg';
import { env } from './env';

/**
 * Open pages hear at once that something changed, and then fetch themselves again. The database sends the notice
 * (migration 0006), so it does not matter which copy of the website, or the worker, made the change.
 * A page is told only that something changed, never what.
 */
export type Change = { action: string; employee: string | null; team: string | null };
export type Viewer = { admin: boolean; employeeId: string | null; teamId: string | null };
/** `now` concerns a few people. `all` concerns everybody, so pages spread their answer over a few seconds. */
type Notice = 'now' | 'all';
type Page = Viewer & { tell: (notice: Notice) => void; beat: () => void; close: () => void };

/** What happens to one person and changes nothing on their screen. */
const QUIET = /^(email|auth|reveal)\.|^feedback\.(viewed|received)$/;
/** What teammates see too: who has registered, whose turn it is, how far the circle is. */
const TEAM = /^(chain|turn|team|roster|employee)\.|^feedback\.submitted$/;
const EVERYONE = /^(settings|branding)\.|^employee\.deleted$/;

export function noticeFor(viewer: Viewer, { action, employee, team }: Change): Notice | null {
  if (viewer.admin) return 'now';
  if (EVERYONE.test(action)) return 'all';
  if (employee && employee === viewer.employeeId) return QUIET.test(action) ? null : 'now';
  return team && team === viewer.teamId && TEAM.test(action) ? 'now' : null;
}

type Hub = { pages: Set<Page>; client: pg.Client | null; listening: Promise<void> | null; beat?: NodeJS.Timeout };
// Kept on globalThis because the website may load this file more than once, and one connection is enough.
const shared = globalThis as unknown as { __live?: Hub };
const first = !shared.__live;
const hub = (shared.__live ??= { pages: new Set(), client: null, listening: null });

function hear(text: string | undefined) {
  const change = JSON.parse(text ?? '{}') as Change;
  for (const page of hub.pages) {
    const notice = noticeFor(page, change);
    // Their team may be what changed.
    if (change.employee && change.employee === page.employeeId) page.teamId = change.team;
    if (notice) page.tell(notice);
  }
}

function listen(again = false) {
  if (hub.client) return hub.listening;
  const client = (hub.client = new pg.Client({ connectionString: env.databaseUrl, keepAlive: true }));
  const lost = () => {
    if (hub.client !== client) return;
    hub.client = null;
    void client.end().catch(() => {});
    setTimeout(() => hub.pages.size && void listen(true), 2000);
  };
  client.on('error', lost);
  client.on('end', lost);
  client.on('notification', (m) => hear(m.payload));
  return (hub.listening = (async () => {
    try {
      await client.connect();
      await client.query('LISTEN event_change');
      // Something may have happened while nobody was listening.
      if (again) hub.pages.forEach((page) => page.tell('all'));
    } catch (error) {
      console.error('[live] cannot listen for changes, trying again', error);
      lost();
    }
  })());
}

function leave(page: Page) {
  if (!hub.pages.delete(page) || hub.pages.size) return;
  clearInterval(hub.beat);
  hub.beat = undefined;
  const { client } = hub;
  hub.client = null;
  void client?.end().catch(() => {});
}

/** A stream of notices for one open page. It ends when the page goes away. */
export function liveStream(viewer: Viewer, signal: AbortSignal) {
  const bytes = new TextEncoder();
  let page: Page;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (text: string) => {
        try {
          controller.enqueue(bytes.encode(text));
        } catch {
          leave(page);
        }
      };
      page = {
        ...viewer, tell: (notice) => write(`data: ${notice}\n\n`), beat: () => write(':\n\n'),
        close: () => {
          leave(page);
          try {
            controller.close();
          } catch {
            // Already closed from the other side.
          }
        },
      };
      hub.pages.add(page);
      // Proxies drop a connection that stays silent for long.
      hub.beat ??= setInterval(() => hub.pages.forEach((p) => p.beat()), 25_000);
      signal.addEventListener('abort', page.close, { once: true });
      await listen();
      write('retry: 2000\n\n');
    },
    cancel: () => leave(page),
  });
}

/** Otherwise a restart would wait for every open page to go away. */
export const closeLive = () => [...hub.pages].forEach((page) => page.close());
if (first) process.once('SIGTERM', closeLive);
