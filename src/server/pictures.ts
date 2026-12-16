import { drawn, sheetPicture, shirtPicture } from './art/mockup';
import { db, type Prisma } from './db';
import { shirtChoices } from './orders';

/**
 * Draws the pictures of every design before anybody asks for them. One person's designs page shows about ten, and a
 * whole company opening it together would otherwise have the website drawing for many minutes.
 */
const files = { key: true, sha256: true } as const;
const revisions = (where: Prisma.DesignRevisionWhereInput) =>
  db.designRevision.findMany({
    where, orderBy: { design: { slot: 'asc' } },
    select: { id: true, frontDark: { select: files }, frontLight: { select: files }, backDark: { select: files }, backLight: { select: files } },
  });
type Revision = Awaited<ReturnType<typeof revisions>>[number];
type Colour = { hex: string; tone: 'DARK' | 'LIGHT' };

const inColour = (r: Revision, { hex, tone }: Colour) => {
  const [front, back] = tone === 'DARK' ? [r.frontDark, r.backDark] : [r.frontLight, r.backLight];
  return [shirtPicture(back, 'back', hex), shirtPicture(front, 'front', hex)];
};
const onTheModel = (r: Revision) => [r.backDark, r.frontDark, r.backLight, r.frontLight].map(sheetPicture);

async function offered() {
  const { colours } = await shirtChoices();
  const first = colours.list.find((c) => c.id === colours.defaultId) ?? colours.list[0];
  return first ? [first, ...colours.list.filter((c) => c !== first)] : [];
}

/** What someone sees as soon as their designs are released: all three in the first colour, and the first one on the 3D shirt. */
export async function drawFirstLook(setId: string) {
  const [first] = await offered();
  if (!first) return;
  const designs = await revisions({ currentFor: { setId } });
  await Promise.all([...designs.flatMap((r) => inColour(r, first)), ...designs.slice(0, 1).flatMap(onTheModel)].map(drawn));
}

/** Revisions that are finished, with the colours they were drawn in. After a restart the files themselves are checked again. */
const finished = new Map<string, string>();

/** The rest: every design in every colour on offer. Stops after a while so that the caller can look for newer work. */
export async function drawAhead(seconds = 30) {
  const colours = await offered();
  const palette = colours.map((c) => c.hex + c.tone).join();
  const current = await db.designRevision.findMany({ where: { OR: [{ currentFor: { isNot: null } }, { approvedFor: { isNot: null } }] }, select: { id: true } });
  const ids = new Set(current.map((r) => r.id));
  for (const id of finished.keys()) if (!ids.has(id)) finished.delete(id);
  const todo = [...ids].filter((id) => finished.get(id) !== palette);
  const end = Date.now() + seconds * 1000;
  let problem: unknown;
  for (let i = 0; i < todo.length && Date.now() < end; i += 10) {
    for (const r of await revisions({ id: { in: todo.slice(i, i + 10) } })) {
      try {
        await Promise.all([...onTheModel(r), ...colours.flatMap((c) => inColour(r, c))].map(drawn));
      } catch (error) {
        // Left to the website, which draws it when somebody opens it.
        problem = error;
      }
      finished.set(r.id, palette);
    }
  }
  if (problem) throw problem;
  return todo.length;
}
