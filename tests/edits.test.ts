import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DesignSpec } from '@/lib/design-spec';
import * as chains from '@/server/chains';
import { db } from '@/server/db';
import * as designs from '@/server/designs';
import * as notes from '@/server/notes';
import * as orders from '@/server/orders';
import { portalState } from '@/server/portal';
import { getSetting, updateSetting } from '@/server/settings';

/** Changing feedback after it was sent, until a T-shirt is submitted. */
const admin = { name: 'Test Admin', id: null as string | null };
const GOOD = 'Stays calm when the release breaks, finds the problem and explains the fix to all of us.';
const BETTER = 'Teaches everyone patiently and turns every hard bug into a lesson we all remember.';
const pick = { sizeId: 'size_m', colourId: 'colour_navy', typeId: 'type_round' };
type Person = { id: string; name: string; employeeId: string };
let teams = 0;

async function team(names: string[]) {
  const n = ++teams;
  const department = await db.department.upsert({ where: { nameKey: 'edits' }, update: {}, create: { name: 'Edits', nameKey: 'edits' } });
  const t = await db.team.create({ data: { name: `Edit Team ${n}`, nameKey: `edit team ${n}`, departmentId: department.id } });
  const people: Person[] = [];
  for (const name of names) {
    const e = await db.employee.create({ data: { fullName: `${name} Edit${n}`, email: `demo.${name.toLowerCase()}.e${n}@techsarasolutions.com`, teamId: t.id, departmentId: department.id, registeredAt: new Date(), enrolledAt: new Date(Date.now() - 120_000) } });
    const u = await db.user.create({ data: { email: e.email, name: e.fullName, role: 'EMPLOYEE', employeeId: e.id } });
    people.push({ id: u.id, name: e.fullName, employeeId: e.id });
  }
  return { id: t.id, people };
}
const noteFrom = (a: Person, b: Person) => db.feedback.findFirstOrThrow({ where: { authorId: a.employeeId, recipientId: b.employeeId, turnId: null, current: true } });
const sent = async (a: Person) => (await portalState(a.employeeId)).notes!.sent;

beforeAll(async () => {
  await updateSetting(admin, 'ai', { enabled: false });
});
afterAll(() => db.$disconnect());

describe('changing a note to a teammate', () => {
  let p: Person[] = [];
  beforeAll(async () => {
    await updateSetting(admin, 'method', { kind: 'open', minimum: 2 });
    ({ people: p } = await team(['Asha', 'Bilal', 'Chitra', 'Dev']));
  });

  it('replaces the words in place, for its author only', async () => {
    const [a, b, c] = p;
    await notes.sendNote(a, { recipientId: b.employeeId, text: GOOD });
    const first = await noteFrom(a, b);
    await expect(notes.editNote(c, { noteId: first.id, text: BETTER })).rejects.toThrow(/not yours/);
    await expect(notes.editNote(a, { noteId: first.id, text: 'Too short' })).rejects.toThrow(/at least/);
    expect(await notes.editNote(a, { noteId: first.id, text: GOOD })).toEqual({ changed: false });
    expect(await notes.editNote(a, { noteId: first.id, text: BETTER })).toEqual({ changed: true });
    const now = await noteFrom(a, b);
    expect([now.revision, now.submittedAt.getTime(), (now.answers as { value: string }[])[0].value]).toEqual([2, first.submittedAt.getTime(), BETTER]);
    expect(await db.feedback.count({ where: { authorId: a.employeeId, recipientId: b.employeeId, current: true } })).toBe(1);
    // The old one cannot be changed again, and the count of notes stays the same.
    await expect(notes.editNote(a, { noteId: first.id, text: GOOD })).rejects.toThrow(/changed in the meantime/);
    expect((await portalState(a.employeeId)).notes!.wrote).toBe(1);
    expect(await sent(a)).toMatchObject([{ text: BETTER, edited: true, locked: null }]);
    const logged = await db.activity.findFirstOrThrow({ where: { action: 'feedback.edited', employeeId: a.employeeId } });
    expect(JSON.stringify([logged.summary, logged.before, logged.after])).not.toContain('Teaches everyone');
  });

  it('writes the T-shirt words again when they already have designs', async () => {
    for (const x of p) for (const y of p) if (x !== y && !(x === p[0] && y === p[1])) await notes.sendNote(x, { recipientId: y.employeeId, text: GOOD });
    while (await designs.makeNoteDesigns());
    await designs.releaseAutomatically();
    const [a, b] = p;
    const before = await db.designSet.findUniqueOrThrow({ where: { employeeId: b.employeeId }, include: { designs: { where: { slot: 1 } } } });
    expect(before.status).toBe('RELEASED');
    await notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: `${GOOD} ${BETTER}`.slice(0, 590) });
    expect((await db.designSet.findUniqueOrThrow({ where: { id: before.id } })).words).toBeNull();
    while (await designs.makeNoteDesigns());
    const after = await db.designSet.findUniqueOrThrow({ where: { id: before.id }, include: { designs: { where: { slot: 1 } } } });
    expect(after.words).not.toBeNull();
    expect(after.designs[0].currentRevisionId).not.toBe(before.designs[0].currentRevisionId);
    expect(after.designs[0].approvedRevisionId).toBe(after.designs[0].currentRevisionId);
  });

  it('is final once the teammate it is about has submitted their T-shirt for printing', async () => {
    const [a, b, c] = p;
    const design = await db.design.findFirstOrThrow({ where: { slot: 1, set: { employeeId: b.employeeId } } });
    await orders.submitSelection(b, { ...pick, designRevisionId: design.approvedRevisionId! });
    await expect(notes.editNote(a, { noteId: (await noteFrom(a, b)).id, text: BETTER })).rejects.toThrow(/Bilal has submitted their T-shirt for printing/);
    expect((await sent(a)).find((l) => l.personId === b.employeeId)!.locked).toMatch(/Bilal has submitted/);
    // An order keeps its words: they are not written again.
    expect((await db.designSet.findUniqueOrThrow({ where: { employeeId: b.employeeId } })).words).not.toBeNull();
    // Their own order does not stop someone from changing what they wrote for others.
    const mine = await db.design.findFirstOrThrow({ where: { slot: 2, set: { employeeId: a.employeeId } } });
    await orders.submitSelection(a, { ...pick, designRevisionId: mine.approvedRevisionId! });
    expect(await notes.editNote(a, { noteId: (await noteFrom(a, c)).id, text: BETTER })).toEqual({ changed: true });
    expect((await sent(a)).find((l) => l.personId === c.employeeId)!.locked).toBeNull();
  });

  it('is final once the event has ended', async () => {
    const [, , c, d] = p;
    await updateSetting(admin, 'event', { startsAt: new Date(Date.now() - 86_400_000).toISOString(), endsAt: new Date(Date.now() - 60_000).toISOString() });
    await expect(notes.editNote(d, { noteId: (await noteFrom(d, c)).id, text: BETTER })).rejects.toThrow(/event has ended/);
    await updateSetting(admin, 'event', { startsAt: null, endsAt: null });
  });
});

describe('changing feedback in a chain', () => {
  let p: Person[] = [];
  let chainId = '';
  const answers = (line: string) => ({ strength: 'Calm problem solver', example: 'Stayed steady during the release and walked us through the fix.', line });
  beforeAll(async () => {
    await updateSetting(admin, 'method', { kind: 'chain' });
    const t = await team(['Esha', 'Farhan', 'Gita']);
    p = t.people;
    const { questions } = await getSetting('feedback');
    const chain = await db.chain.create({ data: { teamId: t.id, status: 'ACTIVE', memberOrder: p.map((x) => x.employeeId), questions, turnDurationMinutes: 60, publishedAt: new Date(Date.now() - 60_000) } });
    chainId = chain.id;
    for (const [i, [a, b]] of [[p[0], p[1]], [p[1], p[2]], [p[2], p[0]]].entries()) {
      await db.chainTurn.create({ data: { chainId, position: i, authorId: a.employeeId, recipientId: b.employeeId, status: i === 0 ? 'OPEN' : 'PENDING', openedAt: i === 0 ? new Date() : null, deadlineAt: i === 0 ? new Date(Date.now() + 3_600_000) : null } });
    }
  });
  const turnOf = (x: Person) => db.chainTurn.findFirstOrThrow({ where: { chainId, authorId: x.employeeId } });
  const give = async (x: Person, line: string) => {
    const turn = await turnOf(x);
    await chains.submitFeedback(x, { turnId: turn.id, recipientId: turn.recipientId, answers: answers(line) });
  };

  it('changes submitted feedback while the chain runs, without reopening the turn', async () => {
    const [e, f] = p;
    await give(e, 'Keeps the lights on');
    const turn = await turnOf(e);
    await expect(chains.editFeedback(f, { turnId: turn.id, answers: answers('Not mine to change') })).rejects.toThrow(/not yours/);
    expect(await chains.editFeedback(e, { turnId: turn.id, answers: answers('The calm in every storm') })).toEqual({ changed: true });
    const all = await db.feedback.findMany({ where: { turnId: turn.id }, orderBy: { revision: 'asc' } });
    expect(all.map((x) => [x.revision, x.current])).toEqual([[1, false], [2, true]]);
    expect((await turnOf(e)).status).toBe('SUBMITTED');
    expect((await turnOf(f)).status).toBe('OPEN');
    // A turn that is not submitted yet is written with the usual form.
    await expect(chains.editFeedback(f, { turnId: (await turnOf(f)).id, answers: answers('Too early to change') })).rejects.toThrow(/Only feedback you have submitted/);
  });

  it('makes the designs again from changed feedback once the chain is finished', async () => {
    const [e, f, g] = p;
    await give(f, 'Finds the bug before it finds you');
    await give(g, 'Learns it by Monday, teaches it by Friday');
    await designs.generatePendingDesigns();
    await designs.releaseAutomatically();
    const load = () => db.designSet.findUniqueOrThrow({ where: { employeeId: f.employeeId }, include: { designs: { orderBy: { slot: 'asc' }, include: { currentRevision: true } } } });
    const before = await load();
    expect(before.status).toBe('RELEASED');
    expect(JSON.stringify(before.designs.map((d) => d.currentRevision!.spec))).toContain('The calm in every storm');
    await chains.editFeedback(e, { turnId: (await turnOf(e)).id, answers: answers('Turns chaos into a plan') });
    const after = await load();
    const text = JSON.stringify(after.designs.map((d) => d.currentRevision!.spec as DesignSpec));
    expect(text).toContain('Turns chaos into a plan');
    expect(text).not.toContain('The calm in every storm');
    expect(after.designs.every((d) => d.approvedRevisionId === d.currentRevisionId)).toBe(true);
    expect(after.feedbackChanged).toBe(false);
  });

  it('is final once a T-shirt is submitted', async () => {
    const [e, f, g] = p;
    const design = await db.design.findFirstOrThrow({ where: { slot: 3, set: { employeeId: f.employeeId } } });
    await orders.submitSelection(f, { ...pick, designRevisionId: design.approvedRevisionId! });
    await expect(chains.editFeedback(e, { turnId: (await turnOf(e)).id, answers: answers('Too late for this one') })).rejects.toThrow(/Farhan has submitted their T-shirt for printing/);
    // Farhan can still change the feedback for Gita, who has not submitted yet.
    expect(await chains.editFeedback(f, { turnId: (await turnOf(f)).id, answers: answers('Changed after ordering') })).toEqual({ changed: true });
    expect(await chains.editFeedback(g, { turnId: (await turnOf(g)).id, answers: answers('Asks the question nobody else will') })).toEqual({ changed: true });
  });
});
