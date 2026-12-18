import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PHOTO_SLOT } from '@/lib/design-spec';
import { composeMockup } from './art/mockup';
import { db, type Db } from './db';
import { getSetting } from './settings';
import { readAsset } from './storage';

/**
 * Pictures travel inside the email instead of being linked, so they show without the reader's
 * mail service having to reach this site. The HTML refers to them by these names:
 *   cid:logo_<asset id>      the site logo from Branding & Music
 *   cid:banner_<name>        a stock banner from public/email
 *   cid:order_<revision id>  the front and back of the shirt someone ordered
 *   cid:designs_<set id>     someone's three released designs
 */
type Inline = { cid: string; filename: string; content: Buffer; contentType: string; contentDisposition: 'inline' };

export async function emailLogo(client: Db = db) {
  const { portalLogoId, nameWithLogo } = await getSetting('branding', client);
  const asset = portalLogoId ? await client.asset.findUnique({ where: { id: portalLogoId } }) : null;
  if (!asset?.width || !asset.height) return null;
  return { id: asset.id, src: `cid:logo_${asset.id}`, width: asset.width, height: asset.height, withName: nameWithLogo };
}

const W = 1200;
const H = 600;

/** Shirts side by side on the event satin. */
async function shirtsBanner(shirts: { assetId: string; side: 'front' | 'back'; hex: string }[]) {
  const width = shirts.length > 2 ? 520 : 640;
  const gap = shirts.length > 1 ? (W - width - 30) / (shirts.length - 1) : 0;
  const { background, accent } = await getSetting('event');
  const layers = await Promise.all(shirts.map(async ({ assetId, side, hex }, i) => {
    const { body } = await readAsset(assetId);
    const input = await (await composeMockup(body, side, hex)).resize({ width }).png().toBuffer();
    return { input, left: Math.round(15 + gap * i), top: Math.round((H - (width * 1200) / 1360) / 2) };
  }));
  // A pool of light behind each shirt, so navy and black ones stand clear of the dark ground.
  const glow = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="g"><stop offset="0" stop-color="${accent}" stop-opacity=".62"/><stop offset=".55" stop-color="${accent}" stop-opacity=".22"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs>${layers.map((l) => `<ellipse cx="${l.left + width / 2}" cy="${H / 2}" rx="${width * 0.56}" ry="${H * 0.52}" fill="url(#g)"/>`).join('')}</svg>`);
  const standard = background.toLowerCase() === '#071426';
  const ground = standard ? sharp(path.join(process.cwd(), 'public', 'email', 'satin.jpg')) : sharp({ create: { width: W, height: H, channels: 3, background } });
  return ground.composite([{ input: glow, left: 0, top: 0 }, ...layers]).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
}

async function load(kind: string, id: string): Promise<{ content: Buffer; type: 'png' | 'jpeg' } | null> {
  switch (kind) {
    case 'logo': {
      const asset = await db.asset.findFirst({ where: { id, kind: 'LOGO' } });
      return asset && { content: await sharp((await readAsset(id)).body).resize({ width: 440, height: 88, fit: 'inside', withoutEnlargement: true }).png().toBuffer(), type: 'png' };
    }
    case 'banner':
      return { content: await fs.readFile(path.join(process.cwd(), 'public', 'email', `${id}.jpg`)), type: 'jpeg' };
    case 'order': {
      const r = await db.orderRevision.findUnique({ where: { id }, include: { designRevision: true } });
      if (!r) return null;
      const [front, back] = r.tone === 'DARK' ? [r.designRevision.frontDarkId, r.designRevision.backDarkId] : [r.designRevision.frontLightId, r.designRevision.backLightId];
      return { content: await shirtsBanner([{ assetId: front, side: 'front', hex: r.colourHex }, { assetId: back, side: 'back', hex: r.colourHex }]), type: 'jpeg' };
    }
    case 'designs': {
      const set = await db.designSet.findUnique({ where: { id }, include: { designs: { orderBy: { slot: 'asc' }, include: { approvedRevision: true } } } });
      const colour = await db.shirtColour.findFirst({ where: { active: true }, orderBy: { sort: 'asc' } });
      // The three designs that were released. A photo they added later is not part of that message.
      const released = set?.designs.flatMap((d) => (d.slot !== PHOTO_SLOT && d.approvedRevision) || []) ?? [];
      if (!released.length || !colour) return null;
      return { content: await shirtsBanner(released.map((r) => ({ assetId: colour.tone === 'DARK' ? r.backDarkId : r.backLightId, side: 'back' as const, hex: colour.hex }))), type: 'jpeg' };
    }
    default:
      return null;
  }
}

// Logos and stock banners repeat in every message.
const kept = new Map<string, Promise<{ content: Buffer; type: 'png' | 'jpeg' } | null>>();

/** Every picture the message refers to. One that cannot be made is left out, and its description shows instead. */
export async function inlineImages(html: string): Promise<Inline[]> {
  const names = [...new Set([...html.matchAll(/src="cid:((?:logo|banner|order|designs)_[a-z0-9]+)"/g)].map((m) => m[1]))];
  const images = await Promise.all(names.map(async (cid) => {
    const [kind, id] = cid.split('_');
    const repeat = kind === 'logo' || kind === 'banner';
    let job = kept.get(cid);
    if (!job) {
      job = load(kind, id);
      if (repeat) kept.set(cid, job);
    }
    const image = await job.catch((error) => {
      kept.delete(cid);
      console.error(`[email] picture ${cid} could not be made`, error);
      return null;
    });
    return image && { cid, filename: `${kind}.${image.type === 'png' ? 'png' : 'jpg'}`, content: image.content, contentType: `image/${image.type}`, contentDisposition: 'inline' as const };
  }));
  return images.filter((x) => x !== null);
}
