import { db } from '@/server/db';
import { voiceState } from '@/server/voice';

export const dynamic = 'force-dynamic';
/** `?voice` also says how the doll's recordings are doing. */
export async function GET(request: Request) {
  try {
    await db.$queryRaw`SELECT 1`;
    if (!new URL(request.url).searchParams.has('voice')) return Response.json({ ok: true });
    const { ready, total, problem } = await voiceState();
    return Response.json({ ok: true, voice: !total ? 'off' : ready === total ? 'ready' : problem ? 'problem' : 'recording' });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
