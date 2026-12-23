'use server';
import { z } from 'zod';
import type { OrderStatus } from '@/generated/prisma/client';
import type { TemplateKey } from '@/lib/email-templates';
import { cleanCredential } from '@/lib/mail-errors';
import { HEX } from '@/lib/colour';
import { accentReadable } from '@/lib/theme';
import type { Settings } from '@/lib/settings-schema';
import { log } from '@/server/activity';
import { photoOf, wordsOf } from '@/server/answers';
import { composeMockup } from '@/server/art/mockup';
import { saveAdmin } from '@/server/auth';
import { releaseTeam } from '@/server/chain-start';
import * as chains from '@/server/chains';
import { encryptSecret } from '@/server/crypto';
import { db } from '@/server/db';
import * as designs from '@/server/designs';
import * as email from '@/server/email';
import { AppError } from '@/server/errors';
import { requestExport } from '@/server/exports';
import { notesAbout } from '@/server/notes';
import * as orders from '@/server/orders';
import * as people from '@/server/people';
import { removeExtra } from '@/server/photos';
import * as roster from '@/server/roster';
import { asAdmin, str, strs } from '@/server/session';
import { getSetting, updateSetting } from '@/server/settings';
import { decideTeamRequest, saveTeam } from '@/server/teams';
import { checkKey, trySample } from '@/server/words';
import { setLogo, setMusicTrack, uploadImage, type LogoSlot } from '@/server/uploads';

const fileFrom = (form: FormData) => {
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) throw new AppError('Choose a file first.');
  return file;
};

// Roster
export async function previewRoster(form: FormData) {
  return asAdmin(async () => roster.previewImport(Buffer.from(await fileFrom(form).arrayBuffer())));
}
const importRows = z.array(z.object({
  line: z.number(), data: z.object({ employeeCode: z.string(), fullName: z.string(), email: z.string(), department: z.string(), team: z.string(), active: z.boolean() }),
}));
export async function commitRoster(rows: z.infer<typeof importRows>) {
  return asAdmin((actor) => roster.commitImport(actor, importRows.parse(rows)));
}
export async function saveEmployee(id: string | null, form: roster.EmployeeForm) {
  return asAdmin(async (actor) => (await roster.saveEmployee(actor, id === null ? null : str(id), form)).id);
}
export async function getEmployeeImpact(id: string) {
  return asAdmin(() => roster.employeeImpact(str(id)));
}

const resetMode = (mode: unknown) => z.enum(['reenroll', 'delete']).parse(mode);
export async function getResetImpact(ids: string[], mode: people.ResetMode) {
  return asAdmin(() => people.resetImpact(strs(ids), resetMode(mode)));
}
export async function resetPeople(ids: string[], mode: people.ResetMode) {
  return asAdmin((actor) => people.resetPeople(actor, strs(ids), resetMode(mode)));
}
export async function setPeopleActive(ids: string[], active: boolean) {
  return asAdmin((actor) => people.setPeopleActive(actor, strs(ids), active === true));
}

// Teams
export async function saveTeamAction(input: { id?: string; name: string; departmentName: string; archived?: boolean }) {
  return asAdmin(async (actor) => {
    await saveTeam(actor, { id: input.id ? str(input.id) : undefined, name: str(input.name), departmentName: str(input.departmentName), archived: input.archived === true });
  });
}
export async function decideRequest(id: string, decision: { approve: boolean; teamId?: string; departmentName?: string }) {
  return asAdmin(async (actor) => {
    await decideTeamRequest(actor, str(id), { approve: decision.approve === true, teamId: decision.teamId ? str(decision.teamId) : undefined, departmentName: decision.departmentName ? str(decision.departmentName) : undefined });
  });
}

// Chains
export async function startChain(teamId: string) {
  return asAdmin(async (actor) => (await chains.createChain(actor, str(teamId))).id);
}
export async function shuffleChain(teamId: string) {
  return asAdmin(() => chains.shuffledMembers(str(teamId)));
}
export async function checkChain(teamId: string, order: string[]) {
  return asAdmin(() => chains.checkOrder(db, str(teamId), strs(order)));
}
export async function saveChain(id: string, input: { order: string[]; turnDurationMinutes: number; scheduledAt: string | null }) {
  return asAdmin((actor) => chains.saveDraft(actor, str(id), { order: strs(input.order), turnDurationMinutes: Number(input.turnDurationMinutes), scheduledAt: input.scheduledAt ? str(input.scheduledAt) : null }));
}
export async function publishChain(id: string) {
  return asAdmin((actor) => chains.publishChain(actor, str(id)));
}
export async function extendTurn(turnId: string, deadline: string) {
  return asAdmin((actor) => chains.extendTurn(actor, str(turnId), str(deadline)));
}
export async function reopenTurn(turnId: string) {
  return asAdmin((actor) => chains.reopenTurn(actor, str(turnId)));
}
export async function previewChainRevision(id: string, order: string[]) {
  return asAdmin(() => chains.previewRevision(str(id), strs(order)));
}
export async function reviseChain(id: string, order: string[], expected: string[]) {
  return asAdmin((actor) => chains.reviseChain(actor, str(id), strs(order), strs(expected)));
}
export async function cancelChain(id: string) {
  return asAdmin((actor) => chains.cancelChain(actor, str(id)));
}
export async function saveChainStart(input: Settings['chains']) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'chains', { auto: input.auto === true, startBy: input.startBy ? str(input.startBy) : null })));
}
export async function letTeamStart(teamId: string) {
  return asAdmin((actor) => releaseTeam(actor, str(teamId)));
}
/** Raw feedback opens only for authorised reviewers, and each opening is recorded. */
export async function openFeedback(turnId: string) {
  return asAdmin(async (actor, user) => {
    if (!user.canReviewFeedback) throw new AppError('You do not have permission to read raw feedback.');
    const entries = await db.feedback.findMany({ where: { turnId: str(turnId) }, include: { author: true, recipient: true }, orderBy: { revision: 'desc' } });
    if (!entries.length) throw new AppError('Nothing has been submitted for this turn.');
    await log(db, actor, { action: 'feedback.viewed', summary: `Opened raw feedback for ${entries[0].recipient.fullName}`, employeeId: entries[0].authorId, entity: ['Feedback', entries[0].id] });
    return entries.map((e) => ({ id: e.id, revision: e.revision, current: e.current, at: e.submittedAt.toISOString(), author: e.author.fullName, recipient: e.recipient.fullName, answers: wordsOf(e.answers).filter((a) => a.value), photo: photoOf(e.answers) ? `/api/feedback-photo/${e.id}` : null }));
  });
}
export async function openNotes(employeeId: string) {
  return asAdmin(async (actor, user) => {
    if (!user.canReviewFeedback) throw new AppError('You do not have permission to read raw feedback.');
    const person = await db.employee.findUniqueOrThrow({ where: { id: str(employeeId) } });
    const notes = await notesAbout(person.id, person.enrolledAt);
    if (!notes.length) throw new AppError('Nobody has written about this person yet.');
    await log(db, actor, { action: 'feedback.viewed', summary: `Opened raw feedback about ${person.fullName}`, employeeId: person.id, entity: ['Employee', person.id] });
    return { about: person.fullName, entries: notes.map((n) => ({ id: n.id, author: n.author.fullName, at: n.submittedAt.toISOString(), text: wordsOf(n.answers).map((a) => a.value).filter(Boolean).join('\n\n'), photo: photoOf(n.answers) ? `/api/feedback-photo/${n.id}` : null })) };
  });
}
export async function saveMethod(input: Settings['method']) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'method', { kind: input.kind, minimum: input.minimum, finishBy: input.finishBy ? str(input.finishBy) : null, remindHours: input.remindHours, prompt: input.prompt })));
}

// Claude
export async function saveAi(input: { key?: string; enabled?: boolean; clearKey?: boolean }) {
  return asAdmin(async (actor) => {
    const key = input.key ? cleanCredential(str(input.key)) : '';
    if (key) await checkKey(key);
    await updateSetting(actor, 'ai', { ...(input.enabled === undefined ? {} : { enabled: input.enabled === true }), ...(key ? { keyEnc: encryptSecret(key, 'ai-key') } : input.clearKey === true ? { keyEnc: null } : {}) });
  });
}
export async function tryAi() {
  return asAdmin(() => trySample());
}
export async function askClaudeAgain() {
  return asAdmin((actor) => designs.askClaudeAgain(actor));
}

// Designs
export async function generateNow(chainId: string) {
  return asAdmin(() => designs.generateDesigns(str(chainId)));
}
/** Unsaved edits, lit exactly like the saved mockups. */
export async function previewDesign(spec: unknown, colourId: string) {
  return asAdmin(async () => {
    const colour = (await db.shirtColour.findUnique({ where: { id: str(colourId) } })) ?? (await db.shirtColour.findFirstOrThrow({ orderBy: { sort: 'asc' } }));
    const art = await designs.previewDesign(spec);
    const shot = async (side: 'front' | 'back') => {
      const svg = colour.tone === 'DARK' ? (side === 'front' ? art.frontDark : art.backDark) : side === 'front' ? art.frontLight : art.backLight;
      return `data:image/webp;base64,${(await (await composeMockup(Buffer.from(svg), side, colour.hex)).webp({ quality: 82 }).toBuffer()).toString('base64')}`;
    };
    const [front, back] = await Promise.all([shot('front'), shot('back')]);
    return { issues: art.issues, front, back };
  });
}
export async function saveDesign(designId: string, spec: unknown, expectedRevisionId: string, note: string) {
  return asAdmin((actor) => designs.saveDesign(actor, str(designId), spec, str(expectedRevisionId), str(note)));
}
export async function getApprovalImpact(setId: string) {
  return asAdmin(() => designs.approvalImpact(str(setId)));
}
/** Takes away a photo or a design an employee made for their shirt, for example one that should not be printed. */
export async function removeEmployeePhoto(employeeId: string, kind: 'photo' | 'own' = 'photo') {
  return asAdmin(async (actor) => {
    if (!(await removeExtra(actor, str(employeeId), 'admin', kind === 'own' ? 'own' : 'photo'))) throw new AppError(`They have no ${kind === 'own' ? 'design of their own' : 'photo'} to remove.`);
  });
}
export async function approveSet(setId: string, seen: string[]) {
  return asAdmin((actor) => designs.approveSet(actor, str(setId), strs(seen)));
}
export async function releaseSets(ids?: string[]) {
  return asAdmin((actor) => designs.releaseSets(actor, ids ? strs(ids) : undefined));
}
export async function regenerateSet(setId: string) {
  return asAdmin((actor) => designs.regenerateSet(actor, str(setId)));
}
export async function refreshDrafts() {
  return asAdmin((actor) => designs.refreshDrafts(actor));
}
export async function uploadArtwork(form: FormData) {
  return asAdmin(async () => {
    const asset = await uploadImage(fileFrom(form), 'ARTWORK');
    return { id: asset.id, width: asset.width, height: asset.height };
  });
}

// Orders and export
export async function setOrderStatus(ids: string[], status: OrderStatus) {
  return asAdmin((actor) => orders.setOrderStatus(actor, strs(ids), z.enum(['ORDERED', 'RECEIVED', 'HANDED_OVER']).parse(status)));
}
export async function getReopenImpact(setId: string) {
  return asAdmin(() => orders.reopenImpact(str(setId)));
}
export async function setReopened(setId: string, reopened: boolean) {
  return asAdmin((actor) => orders.setSelectionReopened(actor, str(setId), reopened === true));
}
export async function startExport(orderIds?: string[]) {
  return asAdmin(async (actor) => (await requestExport(actor, orderIds ? strs(orderIds) : undefined)).number);
}
export async function saveShirtOptions(input: orders.ShirtOptions) {
  return asAdmin((actor) => orders.saveShirtOptions(actor, input));
}

// T-shirt defaults
export async function saveDesignDefaults(input: Settings['designDefaults']) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'designDefaults', { front: input.front, design1: input.design1, design2: input.design2, design3: input.design3 })));
}
export async function applyDesignDefaults(part: 'front' | 'all') {
  return asAdmin((actor) => designs.applyDefaults(actor, part === 'front' ? 'front' : 'all'));
}
export async function setAutoRelease(auto: boolean) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'release', { auto: auto === true })));
}
export async function saveShirtChoice(input: Settings['shirtChoice']) {
  return asAdmin(async (actor) => {
    const [colour, type] = await Promise.all([
      input.colourId ? db.shirtColour.findFirst({ where: { id: str(input.colourId), active: true } }) : null, input.typeId ? db.shirtType.findFirst({ where: { id: str(input.typeId), active: true } }) : null,
    ]);
    if ((input.colourId && !colour) || (input.typeId && !type)) throw new AppError('That default is no longer on offer. Refresh and choose again.');
    await updateSetting(actor, 'shirtChoice', input);
  });
}

// Settings
export async function saveEvent(patch: Partial<Settings['event']>) {
  return asAdmin(async (actor) => {
    const next = { ...(await getSetting('event')), ...patch };
    if (next.startsAt && next.endsAt && next.startsAt >= next.endsAt) throw new AppError('The event must end after it starts.');
    if ((patch.accent || patch.background) && HEX.test(next.accent) && HEX.test(next.background) && !accentReadable(next)) throw new AppError('Choose a lighter accent colour. Buttons print the background colour on it, so the two must stand apart.');
    await updateSetting(actor, 'event', patch);
  });
}
export async function saveFeedbackRules(patch: Partial<Settings['feedback']>) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'feedback', patch)));
}
export async function saveBranding(patch: Pick<Settings['branding'], 'logoWidthIn' | 'logoOffsetXIn' | 'logoTopIn'>) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'branding', { logoWidthIn: patch.logoWidthIn, logoOffsetXIn: patch.logoOffsetXIn, logoTopIn: patch.logoTopIn })));
}
export async function saveSiteShirt(siteShirt: Settings['branding']['siteShirt']) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'branding', { siteShirt })));
}
export async function setNameWithLogo(show: boolean) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'branding', { nameWithLogo: show === true })));
}
export async function saveMusic(patch: Pick<Settings['music'], 'enabled' | 'playOn' | 'volume'>) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'music', { enabled: patch.enabled, playOn: patch.playOn, volume: patch.volume })));
}
export async function savePrint(patch: Settings['print']) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'print', patch)));
}
export async function uploadLogo(slot: LogoSlot, form: FormData | null) {
  return asAdmin((actor) => setLogo(actor, slot, form ? fileFrom(form) : null));
}
export async function uploadMusic(form: FormData | null) {
  return asAdmin((actor) => setMusicTrack(actor, form ? fileFrom(form) : null));
}
export async function saveAdminAccess(input: { email: string; name: string; canReviewFeedback: boolean; active: boolean }) {
  return asAdmin((actor) => saveAdmin(actor, { email: str(input.email), name: str(input.name), canReviewFeedback: input.canReviewFeedback === true, active: input.active === true }));
}

// Email
export type SmtpForm = Pick<Settings['smtp'], 'host' | 'port' | 'tls' | 'username' | 'fromName' | 'fromAddress' | 'ratePerMinute'> & { password: string; clearPassword: boolean };
export async function saveSmtp(form: SmtpForm) {
  return asAdmin(async (actor) => {
    const { password, clearPassword, host, port, tls, username, fromName, fromAddress, ratePerMinute } = form;
    const before = await getSetting('smtp');
    // A saved credential never follows a changed host, so it cannot be sent to a server it was not entered for.
    const moved = !!before.passwordEnc && before.host !== host.trim() && !password.trim();
    await updateSetting(actor, 'smtp', {
      host, port, tls, username, fromName, fromAddress, ratePerMinute,
      ...(password.trim() ? { passwordEnc: encryptSecret(cleanCredential(str(password))) } : clearPassword || moved ? { passwordEnc: null } : {}),
    });
    return { credentialCleared: moved };
  });
}
export async function setEventEmails(enabled: boolean) {
  return asAdmin(async (actor) => void (await updateSetting(actor, 'smtp', { eventEmailsEnabled: enabled === true })));
}
export async function saveTemplate(input: { key: TemplateKey; subject: string; body: string; enabled: boolean }) {
  return asAdmin((actor) => email.saveTemplate(actor, { key: str(input.key) as TemplateKey, subject: str(input.subject), body: str(input.body), enabled: input.enabled === true }));
}
export async function sendTest(to: string) {
  return asAdmin((actor) => email.sendTestEmail(actor, z.email('Enter a valid email address').parse(to)));
}
export async function retryEmail(id: string) {
  return asAdmin((actor) => email.retryEmail(actor, str(id)));
}
