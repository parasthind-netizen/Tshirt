import { notFound } from '@/server/http';
import { getSetting } from '@/server/settings';
import { readAsset } from '@/server/storage';

/** The portal logo is the one uploaded file shown before sign-in. */
export async function GET() {
  const { portalLogoId } = await getSetting('branding');
  if (!portalLogoId) return notFound();
  const { asset, body } = await readAsset(portalLogoId);
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': asset.mime, 'Cache-Control': 'public, max-age=86400' } });
}
