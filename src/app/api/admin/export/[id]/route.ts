import { log } from '@/server/activity';
import { db } from '@/server/db';
import { notFound, streamAsset, withAdmin } from '@/server/http';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAdmin(async (user) => {
    const batch = await db.exportBatch.findFirst({ where: { id: (await params).id, status: 'READY' } });
    const asset = batch?.assetId ? await db.asset.findUnique({ where: { id: batch.assetId } }) : null;
    if (!batch || !asset) return notFound();
    await log(db, { id: user.id, name: user.name }, { action: 'export.downloaded', summary: `Downloaded vendor export ${batch.number}`, entity: ['ExportBatch', batch.id] });
    return streamAsset(request, asset, { 'Content-Disposition': `attachment; filename="${asset.filename}"`, 'Cache-Control': 'private, no-store' });
  });
}
