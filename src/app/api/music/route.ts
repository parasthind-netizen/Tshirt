import { db } from '@/server/db';
import { notFound, streamAsset, withUser } from '@/server/http';
import { getSetting } from '@/server/settings';

export async function GET(request: Request) {
  return withUser(async (user) => {
    const music = await getSetting('music');
    const asset = music.assetId && (music.enabled || user.role === 'ADMIN') ? await db.asset.findUnique({ where: { id: music.assetId } }) : null;
    return asset ? streamAsset(request, asset) : notFound();
  });
}
