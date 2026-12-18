import { eventPhase, formatWhen } from '@/lib/dates';
import { log } from './activity';
import { rateLimit } from './rate';
import type { Answer } from './chains';
import { asJson, db, isUniqueViolation, Prisma, type Db } from './db';
import { photoAnswer, photoOf, wordsOf } from './answers';
import { editLocks } from './edits';
import { storePhoto } from './photo-file';
import { firstName, queueEmail } from './email';
import { AppError } from './errors';
import { getSetting } from './settings';

/**
 * The second way to give feedback: everybody chooses teammates and writes to them, all at the same time. A person can
 * read what was written about them, and gets a T-shirt made from it, once enough teammates have written.
 */
export const NOTE_MIN = 20;
export const NOTE_MAX = 600;

export async function noteRules(now = new Date(), client: Db = db) {
  const [method, event] = await Promise.all([getSetting('method', client), getSetting('event', client)]);
  return { ...method, open: method.kind === 'open', when: eventPhase(event, now), over: !!method.finishBy && new Date(method.finishBy) <= now, startsAt: event.startsAt, timezone: event.timezone };
}
export type NoteRules = Awaited<ReturnType<typeof noteRules>>;

export const noteTeamView = {
  id: true, name: true,
  employees: { where: { active: true }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, registeredAt: true, enrolledAt: true, designSet: { select: { id: true, status: true } }, order: { select: { status: true } } } },
} satisfies Prisma.TeamSelect;
export type NoteTeam = Prisma.TeamGetPayload<{ select: typeof noteTeamView }>;
export type NotePerson = NoteTeam['employees'][number];
export type Note = { id: string; authorId: string; recipientId: string; submittedAt: Date };

/** Every current note that one of these people wrote or received. */
export const notesAmong = (client: Db, ids: string[]): Promise<Note[]> =>
  client.feedback.findMany({ where: { turnId: null, current: true, OR: [{ authorId: { in: ids } }, { recipientId: { in: ids } }] }, select: { id: true, authorId: true, recipientId: true, submittedAt: true }, orderBy: { submittedAt: 'asc' } });

export type Count = { person: NotePerson; need: number; wrote: Note[]; heard: Note[]; toWrite: number; toHear: number; /** May read what was written about them. */ readable: boolean; /** Their T-shirt can be made. */ ready: boolean };

/** Where everybody in a team stands. What happened before someone started over no longer counts for them. */
export function countTeam(people: NotePerson[], notes: Note[], rules: Pick<NoteRules, 'minimum' | 'over'>): Count[] {
  // In a small team everybody hears from everybody.
  const need = Math.max(0, Math.min(rules.minimum, people.length - 1));
  return people.map((person) => {
    const mine = (key: 'authorId' | 'recipientId') => notes.filter((n) => n[key] === person.id && n.submittedAt >= person.enrolledAt);
    const [wrote, heard] = [mine('authorId'), mine('recipientId')];
    // Somebody who has a T-shirt already, also one from a feedback chain, may write but need not, and waits for nobody.
    const left = (n: number) => (person.designSet ? 0 : Math.max(0, need - n));
    const [toWrite, toHear] = [left(wrote.length), left(heard.length)];
    const readable = heard.length > 0 && (rules.over || heard.length >= need);
    return { person, need, wrote, heard, toWrite, toHear, readable, ready: !!person.registeredAt && readable && (rules.over || !toWrite) };
  });
}

/** A note counts until one of the two starts over. Then it can be written again. */
const stands = (note: Note, a: { enrolledAt: Date }, b: { enrolledAt: Date }) => note.submittedAt >= a.enrolledAt && note.submittedAt >= b.enrolledAt;

/** How much of what people still need can arrive if everybody writes as much as they must. `taken` are notes already planned. */
function reachable(counts: Count[], has: (from: Count, to: Count) => boolean, taken: [from: Count, to: Count][]) {
  const planned = (key: 0 | 1, c: Count) => taken.filter((t) => t[key] === c).length;
  const writers = new Map(counts.map((c) => [c, new Set<Count>()]));
  const arriving = new Map(counts.map((c) => [c, 0]));
  const can = (from: Count, to: Count) => from !== to && !has(from, to) && !writers.get(from)!.has(to) && !taken.some((t) => t[0] === from && t[1] === to);
  // Finds a place for one more note from this writer, moving others to another teammate where that helps.
  const place = (from: Count, seen: Set<Count>): boolean => {
    for (const to of counts) {
      if (seen.has(to) || !can(from, to) || to.toHear - planned(1, to) <= 0) continue;
      seen.add(to);
      if (arriving.get(to)! < to.toHear - planned(1, to)) {
        arriving.set(to, arriving.get(to)! + 1);
        writers.get(from)!.add(to);
        return true;
      }
      for (const [other, theirs] of writers) {
        if (other === from || !theirs.has(to) || !place(other, seen)) continue;
        theirs.delete(to);
        writers.get(from)!.add(to);
        return true;
      }
    }
    return false;
  };
  let total = 0;
  for (const from of counts) for (let i = from.toWrite - planned(0, from); i > 0 && place(from, new Set()); i--) total++;
  return total;
}

/**
 * Teammates this person can still write to, the one who needs it most first. Following the order gives everybody enough,
 * also when all write only as much as they must.
 */
export function pickOrder(counts: Count[], meId: string) {
  const at = counts.findIndex((c) => c.person.id === meId);
  const me = counts[at];
  const n = counts.length;
  const has = (from: Count, to: Count) => from.wrote.some((w) => w.recipientId === to.person.id && stands(w, from.person, to.person));
  // First those with the fewest possible writers left for what they need.
  const order = counts
    .map((c, i) => ({ c, around: (i - at + n) % n, writers: counts.filter((w) => w !== c && w !== me && w.toWrite > 0 && !has(w, c)).length }))
    .filter(({ c }) => c !== me && !has(me, c))
    .sort((a, b) => Number(!a.c.toHear) - Number(!b.c.toHear) || a.writers - a.c.toHear - (b.writers - b.c.toHear) || b.c.toHear - a.c.toHear || Number(!a.c.person.registeredAt) - Number(!b.c.person.registeredAt) || a.around - b.around)
    .map(({ c }) => c);
  // Then make sure that the first few leave enough for everybody else. In a very large team there are writers to spare.
  if (n > 80) return order;
  const first: Count[] = [];
  let best = reachable(counts, has, []);
  for (const c of order) {
    if (first.length >= me.toWrite || !c.toHear) break;
    const after = reachable(counts, has, [...first, c].map((to) => [me, to]));
    if (after < best - 1) continue;
    first.push(c);
    best = after;
  }
  return [...first, ...order.filter((c) => !first.includes(c))];
}

const loadTeam = (client: Db, id: string) => client.team.findUniqueOrThrow({ where: { id }, select: noteTeamView });

/** Why nobody can write right now, if that is so. */
const closedReason = (rules: NoteRules) =>
  rules.when === 'before' ? `Writing opens ${formatWhen(rules.startsAt, rules.timezone)}.` : rules.when === 'after' ? 'The event has ended, so no more feedback can be sent.' : null;

const NOBODY = 'A former teammate';
const textOf = (answers: unknown) => wordsOf(answers).map((a) => a.value).filter(Boolean).join('\n\n');

/** What one person may see. Names and words about them stay out of it until enough teammates have written. */
export async function noteState(employeeId: string, teamId: string) {
  const [rules, team] = await Promise.all([noteRules(), loadTeam(db, teamId)]);
  const ids = team.employees.map((p) => p.id);
  const counts = countTeam(team.employees, await notesAmong(db, ids), rules);
  const me = counts.find((c) => c.person.id === employeeId);
  if (!me) return null;
  const full = await db.feedback.findMany({
    where: { id: { in: [...me.wrote, ...(me.readable ? me.heard : [])].map((n) => n.id) } }, orderBy: { submittedAt: 'asc' },
    select: { id: true, authorId: true, recipientId: true, answers: true, submittedAt: true, revision: true, author: { select: { fullName: true, deletedAt: true } }, recipient: { select: { fullName: true, deletedAt: true } } },
  });
  const letter = (who: 'author' | 'recipient') => (f: (typeof full)[number]) => ({ id: f.id, personId: who === 'author' ? f.authorId : f.recipientId, name: f[who].deletedAt ? NOBODY : f[who].fullName, text: textOf(f.answers), photo: !!photoOf(f.answers), at: f.submittedAt, edited: f.revision > 1 });
  const mine = full.filter((f) => f.authorId === employeeId);
  const locks = await editLocks(mine.map((f) => ({ id: f.recipientId, fullName: f.recipient.fullName })));
  const closed = closedReason(rules);
  const first = (c: Count) => firstName(c.person.fullName);
  return {
    team: team.name, prompt: rules.prompt, closed, over: rules.over, size: team.employees.length,
    // When the last one that was needed was sent, and arrived.
    wroteAt: me.toWrite ? null : me.wrote[Math.max(0, me.need - 1)]?.submittedAt ?? null, heardAt: me.readable ? (me.heard[me.need - 1] ?? me.heard.at(-1))!.submittedAt : null,
    need: me.need, wrote: me.wrote.length, heard: me.heard.length, toWrite: me.toWrite, toHear: me.toHear, readable: me.readable, ready: me.ready,
    mates: pickOrder(counts, employeeId).map((c) => ({ id: c.person.id, name: c.person.fullName, first: first(c), registered: !!c.person.registeredAt, needs: c.toHear })),
    // Each with the reason it can no longer be changed, if there is one.
    sent: mine.map((f) => ({ ...letter('recipient')(f), locked: f.recipient.deletedAt ? 'They are no longer on the team.' : (locks.get(f.recipientId) ?? null) })),
    about: me.readable ? full.filter((f) => f.recipientId === employeeId).map(letter('author')) : null,
  };
}
export type NoteState = NonNullable<Awaited<ReturnType<typeof noteState>>>;

export const fillPrompt = (prompt: string, name: string) => prompt.replace(/\{\{\s*first_name\s*\}\}/g, firstName(name));

/** A few lines, a photo, or both. With a photo the words may be as short as a caption. */
function noteText(raw: string, photo: boolean) {
  const text = raw.normalize('NFC').replace(/\r\n/g, '\n').trim();
  const length = [...text].length;
  if (!photo && length < NOTE_MIN) throw new AppError(length ? `Write at least ${NOTE_MIN} characters, or add a photo.` : 'Write a few lines, or add a photo.');
  if (length > NOTE_MAX) throw new AppError(`Keep it under ${NOTE_MAX} characters.`);
  return text;
}

/** Photos are on offer as long as the event team prints them. */
async function photosAllowed() {
  const choice = await getSetting('shirtChoice');
  if (!choice.photo || !choice.designOpen) throw new AppError('The event team has switched photos off. Write a few lines instead.');
}

export async function sendNote(user: { id: string; name: string; employeeId: string }, input: { recipientId: string; text: string; photo?: Buffer | null }) {
  const text = noteText(input.text, !!input.photo);
  if (input.recipientId === user.employeeId) throw new AppError('Choose a teammate. You cannot write to yourself.');
  if (input.photo) await photosAllowed();
  // Kept before anything is written. A photo that is not used in the end is cleared away later.
  const photo = input.photo ? await storePhoto(input.photo) : null;
  try {
    return await db.$transaction(async (tx) => {
      const rules = await noteRules(new Date(), tx);
      if (!rules.open) throw new AppError('Feedback is given in a chain now. Refresh the page to see whose turn it is.');
      const closed = closedReason(rules);
      if (closed) throw new AppError(closed);
      // Nobody may start over, leave or change teams while this is decided. Always in the same order.
      await tx.$queryRaw`SELECT id FROM "Employee" WHERE id IN (${Prisma.join([user.employeeId, input.recipientId])}) ORDER BY id FOR UPDATE`;
      const [me, them] = await Promise.all([user.employeeId, input.recipientId].map((id) => tx.employee.findUnique({ where: { id } })));
      if (!me?.teamId || !me.active || !them?.active || them.deletedAt || them.teamId !== me.teamId) throw new AppError('This person is not in your team any more. Refresh the page and choose someone else.');
      const before = await tx.feedback.findFirst({ where: { turnId: null, current: true, authorId: me.id, recipientId: them.id } });
      if (before && stands(before, me, them)) return { duplicate: true };
      if (before) await tx.feedback.update({ where: { id: before.id }, data: { current: false } });
      const answers: Answer[] = [{ id: 'note', prompt: fillPrompt(rules.prompt, them.fullName), role: 'example', value: text }, ...(photo ? [photoAnswer(photo.id)] : [])];
      const note = await tx.feedback.create({ data: { authorId: me.id, recipientId: them.id, revision: (before?.revision ?? 0) + 1, answers: asJson(answers) } });
      const actor = { id: user.id, name: user.name };
      await log(tx, actor, { action: 'feedback.submitted', summary: `Submitted feedback${photo ? ' with a photo' : ''} for ${them.fullName}`, employeeId: me.id, entity: ['Feedback', note.id] });
      await log(tx, actor, { action: 'feedback.received', summary: 'A teammate submitted feedback about them', employeeId: them.id, entity: ['Feedback', note.id] });
      return { duplicate: false };
    }).then(async (sent) => {
      // A photo sent after their designs were made joins them at once.
      if (photo && !sent.duplicate) await photoDesigns(input.recipientId);
      return sent;
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { duplicate: true };
    throw error;
  }
}

/**
 * Changes a note that was sent, its words, its photo or both, until the person it is about submits their T-shirt for
 * printing. The note keeps its place, and the designs of the person it is about are made again if they have any.
 * `photo` is a new picture, 'keep' for the one there is, or null to take it away.
 */
export async function editNote(user: { id: string; name: string; employeeId: string }, input: { noteId: string; text: string; photo?: Buffer | 'keep' | null }) {
  const want = input.photo === undefined ? 'keep' : input.photo;
  const found = await db.feedback.findFirst({ where: { id: input.noteId, authorId: user.employeeId, turnId: null }, select: { recipientId: true, answers: true } });
  if (!found) throw new AppError('This feedback is not yours.');
  const kept = want === 'keep' ? photoOf(found.answers) : null;
  const text = noteText(input.text, !!(kept || Buffer.isBuffer(want)));
  await rateLimit(`edit:${user.employeeId}`, 30, 60, 'You have changed your feedback many times in a short while. Wait a little and try again.');
  if (Buffer.isBuffer(want)) await photosAllowed();
  const photo = Buffer.isBuffer(want) ? (await storePhoto(want)).id : kept;
  const result = await db.$transaction(async (tx) => {
    const rules = await noteRules(new Date(), tx);
    if (!rules.open) throw new AppError('Feedback is given in a chain now. Refresh the page to see whose turn it is.');
    if (rules.when === 'after') throw new AppError(closedReason(rules)!);
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id IN (${Prisma.join([user.employeeId, found.recipientId])}) ORDER BY id FOR UPDATE`;
    const note = await tx.feedback.findUniqueOrThrow({ where: { id: input.noteId }, include: { author: true, recipient: true } });
    if (!note.current || (want === 'keep' && photoOf(note.answers) !== kept)) throw new AppError('This feedback was changed in the meantime. Refresh the page to see it.');
    if (note.recipient.deletedAt || !stands(note, note.author, note.recipient)) throw new AppError('This feedback no longer counts, because one of you has started over since.');
    const lock = (await editLocks([note.recipient], tx)).get(note.recipientId);
    if (lock) throw new AppError(lock);
    if (text === textOf(note.answers) && photo === photoOf(note.answers)) return { changed: false };
    const [before] = wordsOf(note.answers);
    await tx.feedback.update({ where: { id: note.id }, data: { current: false } });
    // The changed note keeps its place among the others: the time it was first sent.
    const answers = [{ ...before, value: text }, ...(photo ? [photoAnswer(photo)] : [])];
    const changed = await tx.feedback.create({ data: { authorId: note.authorId, recipientId: note.recipientId, revision: note.revision + 1, submittedAt: note.submittedAt, answers: asJson(answers) } });
    // Their T-shirt words are written again from what is there now, if the words changed.
    if (text !== textOf(note.answers)) await tx.designSet.updateMany({ where: { employeeId: note.recipientId, feedbackId: null, employee: { order: null } }, data: { words: Prisma.DbNull } });
    const actor = { id: user.id, name: user.name };
    await log(tx, actor, { action: 'feedback.edited', summary: `Changed their feedback for ${note.recipient.fullName}`, employeeId: note.authorId, entity: ['Feedback', changed.id] });
    await log(tx, actor, { action: 'feedback.changed', summary: 'A teammate changed the feedback they wrote about them', employeeId: note.recipientId, entity: ['Feedback', changed.id] });
    return { changed: true };
  });
  if (result.changed) await photoDesigns(found.recipientId);
  return result;
}

/** Loaded when needed: the designs module itself reads notes. */
const photoDesigns = async (recipientId: string) => (await import('./designs')).syncTeammateDesigns(recipientId);

/** Whether someone who has just registered is asked to write at once. Then that email is their welcome. */
export async function writesNow(client: Db, employeeId: string) {
  const { teamId } = await client.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { teamId: true } });
  const rules = await noteRules(new Date(), client);
  if (!teamId || !rules.open || rules.when !== 'during') return false;
  const { employees } = await loadTeam(client, teamId);
  return !!countTeam(employees, await notesAmong(client, [employeeId]), rules).find((c) => c.person.id === employeeId)?.toWrite;
}

export const people = (n: number) => `${n} ${n === 1 ? 'teammate' : 'teammates'}`;

/** Every team that has people, or the teams named, and where everybody in them stands. */
export async function allTeams(rules: NoteRules, only?: string[], client: Db = db) {
  const teams = await client.team.findMany({ where: { archived: false, employees: { some: { active: true } }, ...(only ? { id: { in: only } } : {}) }, orderBy: { name: 'asc' }, select: { ...noteTeamView, department: { select: { name: true } } } });
  const notes = await notesAmong(client, teams.flatMap((t) => t.employees.map((p) => p.id)));
  const touching = new Map<string, Note[]>();
  for (const n of notes) for (const id of [n.authorId, n.recipientId]) touching.set(id, [...(touching.get(id) ?? []), n]);
  return teams.map((team) => ({ team, counts: countTeam(team.employees, [...new Set(team.employees.flatMap((p) => touching.get(p.id) ?? []))], rules) }));
}

/** Where the people of some teams stand, by person. Null while feedback is given in chains. */
export async function noteCounts(teamIds: string[]) {
  const rules = await noteRules();
  if (!rules.open) return null;
  return new Map((await allTeams(rules, teamIds)).flatMap(({ counts }) => counts.map((c) => [c.person.id, c] as const)));
}

/**
 * Worker duty: tell people that they can write, remind those who have not finished, find writers for anyone left short,
 * and say when there is something to read.
 */
export async function notifyWriters(now = new Date()) {
  const rules = await noteRules(now);
  if (!rules.open || rules.when === 'before') return;
  const teams = await allTeams(rules);
  // Whoever is still in a running chain has that to do first.
  const chained = new Set((await db.chainTurn.findMany({ where: { status: { not: 'CANCELLED' }, chain: { status: 'ACTIVE' } }, select: { authorId: true } })).map((t) => t.authorId));
  const open = teams.flatMap(({ team, counts }) => counts.filter((c) => c.person.registeredAt && c.toWrite > 0 && !chained.has(c.person.id)).map((c) => ({ team, c })));
  const sent = new Map((await db.emailMessage.findMany({ where: { templateKey: { in: ['notes_open', 'notes_reminder', 'notes_wanted', 'notes_ready'] }, NOT: { dedupeKey: { contains: ':before:' } } }, select: { dedupeKey: true, createdAt: true } })).map((m) => [m.dedupeKey, m.createdAt]));
  for (const { counts } of teams) for (const { person, readable, heard } of counts) {
    if (readable && person.registeredAt && !sent.has(`notes-ready:${person.id}`)) await queueEmail(db, 'notes_ready', { key: `notes-ready:${person.id}`, employeeId: person.id, vars: { teammates: people(heard.length) } });
  }
  if (rules.when === 'after') return;
  const hour = 3_600_000;
  const every = rules.remindHours * hour;
  for (const { team, c } of open) {
    const { id } = c.person;
    const vars = { team_name: team.name, teammates: people(c.toWrite) };
    const told = sent.get(`notes-open:${id}`);
    if (!told) {
      await queueEmail(db, 'notes_open', { key: `notes-open:${id}`, employeeId: id, vars });
      continue;
    }
    // Only the latest reminder that is due, and three at most.
    const due = every && !rules.over ? Math.min(3, Math.floor((now.getTime() - told.getTime()) / every)) : 0;
    if (due > 0 && !sent.has(`notes-reminder:${id}:${due}`)) await queueEmail(db, 'notes_reminder', { key: `notes-reminder:${id}:${due}`, employeeId: id, vars });
  }
  if (rules.over) return;
  for (const { team, counts } of teams) {
    const latest = Math.max(0, ...counts.flatMap((c) => c.wrote.map((n) => n.submittedAt.getTime())));
    // The page asks people first, as soon as it happens. Give them a moment.
    if (now.getTime() - latest < 10 * 60_000) continue;
    for (const c of counts.filter((x) => x.person.registeredAt && x.toHear > 0)) {
      const others = counts.filter((x) => x !== c && !x.wrote.some((n) => n.recipientId === c.person.id && stands(n, x.person, c.person)));
      const short = c.toHear - others.filter((x) => x.toWrite > 0).length;
      if (short <= 0) continue;
      const key = (x: Count) => `notes-wanted:${x.person.id}:${c.person.id}`;
      const recent = others.filter((x) => sent.has(key(x)) && now.getTime() - sent.get(key(x))!.getTime() < (every || 24 * hour)).length;
      const ask = others.filter((x) => x.person.registeredAt && !x.toWrite && !sent.has(key(x))).sort((a, b) => a.wrote.length - b.wrote.length).slice(0, Math.max(0, short + 1 - recent));
      for (const x of ask) await queueEmail(db, 'notes_wanted', { key: key(x), employeeId: x.person.id, vars: { team_name: team.name, recipient_name: c.person.fullName } });
    }
  }
}

/** The notes about one person that count, oldest first. */
export const notesAbout = (recipientId: string, since: Date) =>
  db.feedback.findMany({ where: { turnId: null, current: true, recipientId, submittedAt: { gte: since } }, orderBy: { submittedAt: 'asc' }, include: { author: true, recipient: true } });
