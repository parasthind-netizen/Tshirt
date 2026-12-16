import { findViewableRevision } from '@/server/access';
import { picture, sheetPicture } from '@/server/art/mockup';
import { db } from '@/server/db';
import { notFound, privateFile, withUser } from '@/server/http';

/** The frozen print sheet as a transparent PNG. Used for the 3D texture. */
export async function GET(request: Request, { params }: { params: Promise<{ revisionId: string; side: string }> }) {
  return withUser(async (user) => {
    const { revisionId, side } = await params;
    const revision = await findViewableRevision(user, revisionId);
    if (!revision || (side !== 'front' && side !== 'back')) return notFound();
    const light = new URL(request.url).searchParams.get('tone') === 'LIGHT';
    const id = side === 'front' ? (light ? revision.frontLightId : revision.frontDarkId) : light ? revision.backLightId : revision.backDarkId;
    return privateFile(await picture(sheetPicture(await db.asset.findUniqueOrThrow({ where: { id } }))), 'image/png');
  });
}
