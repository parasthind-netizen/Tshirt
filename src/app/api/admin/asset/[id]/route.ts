import { db } from '@/server/db';
import { notFound, streamAsset, withAdmin } from '@/server/http';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAdmin(async () => {
    const asset = await db.asset.findFirst({ where: { id: (await params).id, kind: { in: ['LOGO', 'ARTWORK'] } } });
    return asset ? streamAsset(request, asset) : notFound();
  });
}
