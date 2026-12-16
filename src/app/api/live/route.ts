import { db } from '@/server/db';
import { withUser } from '@/server/http';
import { liveStream } from '@/server/live';

export const dynamic = 'force-dynamic';

/** Tells an open page when to fetch itself again. Admin pages hear about everything, employee pages about themselves and their team. */
export async function GET(request: Request) {
  return withUser(async (user) => {
    const admin = user.role === 'ADMIN' && new URL(request.url).searchParams.has('admin');
    const person = admin || !user.employeeId ? null : await db.employee.findUnique({ where: { id: user.employeeId }, select: { teamId: true } });
    return new Response(liveStream({ admin, employeeId: user.employeeId, teamId: person?.teamId ?? null }, request.signal), {
      // no-transform keeps compression, which would hold the notices back, out of the way.
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
    });
  });
}
