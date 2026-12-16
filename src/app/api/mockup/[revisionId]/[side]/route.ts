import { HEX } from '@/lib/colour';
import { findViewableRevision } from '@/server/access';
import { picture, shirtPicture } from '@/server/art/mockup';
import { db } from '@/server/db';
import { notFound, privateFile, withUser } from '@/server/http';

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
    return privateFile(await picture(shirtPicture(await db.asset.findUniqueOrThrow({ where: { id } }), side, hex)), 'image/webp');
  });
}
