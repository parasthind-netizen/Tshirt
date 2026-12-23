import sharp from 'sharp';
import { OWN_SLOT } from '@/lib/design-spec';
import { picture } from '@/server/art/mockup';
import { db } from '@/server/db';
import { notFound, privateFile, withUser } from '@/server/http';
import { store } from '@/server/storage';

/** The image on the signed-in person's own design, small, to show while they change it. Nobody else's. */
export async function GET() {
  return withUser(async (user) => {
    if (!user.employeeId) return notFound();
    const design = await db.design.findFirst({ where: { slot: OWN_SLOT, set: { employeeId: user.employeeId } }, include: { approvedRevision: true } });
    const imageId = (design?.approvedRevision?.spec as { backArtwork?: { onDarkId?: string | null } | null } | undefined)?.backArtwork?.onDarkId;
    const asset = imageId && (await db.asset.findUnique({ where: { id: imageId } }));
    if (!asset) return notFound();
    const small = await picture({
      key: `cache/v3/feedback-photo/${asset.sha256}-720.webp`, mime: 'image/webp',
      draw: async () => sharp(await store().get(asset.key)).resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
    });
    return privateFile(small, 'image/webp');
  });
}
