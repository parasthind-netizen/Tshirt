import { findViewableRevision } from '@/server/access';
import { cached } from '@/server/art/mockup';
import { rasterise } from '@/server/art/render';
import { notFound, privateFile, withUser } from '@/server/http';
import { readAsset } from '@/server/storage';

/** The frozen print sheet as a transparent PNG. Used for the 3D texture. */
export async function GET(request: Request, { params }: { params: Promise<{ revisionId: string; side: string }> }) {
  return withUser(async (user) => {
    const { revisionId, side } = await params;
    const revision = await findViewableRevision(user, revisionId);
    if (!revision || (side !== 'front' && side !== 'back')) return notFound();
    const light = new URL(request.url).searchParams.get('tone') === 'LIGHT';
    const id = side === 'front' ? (light ? revision.frontLightId : revision.frontDarkId) : light ? revision.backLightId : revision.backDarkId;
    const { asset, body } = await readAsset(id);
    return privateFile(await cached(`art/${asset.sha256}-1536.png`, 'image/png', () => rasterise(body, 1536)), 'image/png');
  });
}
