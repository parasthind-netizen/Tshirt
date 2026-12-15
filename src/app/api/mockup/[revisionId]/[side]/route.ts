import { HEX } from '@/lib/colour';
import { findViewableRevision } from '@/server/access';
import { cached, composeMockup } from '@/server/art/mockup';
import { db } from '@/server/db';
import { notFound, privateFile, withUser } from '@/server/http';
import { readAsset } from '@/server/storage';

/** A shirt photo-style mockup in one of the configured colours, made from the frozen print sheet. */
export async function GET(request: Request, { params }: { params: Promise<{ revisionId: string; side: string }> }) {
  return withUser(async (user) => {
    const { revisionId, side } = await params;
    const revision = await findViewableRevision(user, revisionId);
    const hex = `#${new URL(request.url).searchParams.get('colour') ?? ''}`.toLowerCase();
    if (!revision || (side !== 'front' && side !== 'back') || !HEX.test(hex)) return notFound();
    // Only real shirt colours, so nobody can fill the cache with arbitrary ones.
    const colour = (await db.shirtColour.findFirst({ where: { hex: { equals: hex, mode: 'insensitive' } } }))
      ?? (await db.orderRevision.findFirst({ where: { designRevisionId: revisionId, colourHex: { equals: hex, mode: 'insensitive' } } }));
    if (!colour) return notFound();
    const dark = colour.tone === 'DARK';
    const id = side === 'front' ? (dark ? revision.frontDarkId : revision.frontLightId) : dark ? revision.backDarkId : revision.backLightId;
    const { asset, body } = await readAsset(id);
    return privateFile(
      await cached(`mockup/${asset.sha256}-${side}-${hex.slice(1)}.webp`, 'image/webp', async () => (await composeMockup(body, side, hex)).webp({ quality: 90 }).toBuffer()),
      'image/webp',
    );
  });
}
