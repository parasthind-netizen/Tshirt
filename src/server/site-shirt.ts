import { db } from './db';
import { getSetting } from './settings';

/** The 3D shirt of the website: where its print sits, and the colours it changes through, a light one first. */
export async function siteShirt() {
  const [{ siteShirt: { colourIds, ...print } }, all] = await Promise.all([getSetting('branding'), db.shirtColour.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { id: true, hex: true, tone: true } })]);
  const used = colourIds ? all.filter((c) => colourIds.includes(c.id)) : all;
  const first = Math.max(0, used.findIndex((c) => c.tone === 'LIGHT'));
  return { ...print, colours: [...used.slice(first), ...used.slice(0, first)].map((c) => c.hex) };
}
