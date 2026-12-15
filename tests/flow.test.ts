import { strFromU8, unzipSync } from 'fflate';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startMailCatcher } from '../scripts/lib-mail';
import * as auth from '@/server/auth';
import * as chains from '@/server/chains';
import { db } from '@/server/db';
import * as designs from '@/server/designs';
import * as email from '@/server/email';
import * as exportsService from '@/server/exports';
import * as orders from '@/server/orders';
import * as roster from '@/server/roster';
import { getSetting, updateSetting } from '@/server/settings';
import { readAsset } from '@/server/storage';

const admin = { name: 'Test Admin', id: null as string | null };
const mail = (name: string) => `demo.${name}@techsarasolutions.com`;
let inbox: Awaited<ReturnType<typeof startMailCatcher>>;
const codeFor = (to: string) => /\b(\d{6})\b/.exec(inbox.inbox.find((m) => m.to === to)!.text)![1];
const unthrottle = () => db.rateEvent.deleteMany();
const people: Record<string, { id: string; name: string; employeeId: string }> = {};
const answers = (n: string) => ({ strength: 'Calm problem solver', example: `${n} stayed steady during the release and walked us through the fix.`, line: `${n} keeps the lights on` });
const turnOf = (name: string) => db.chainTurn.findFirstOrThrow({ where: { authorId: people[name].employeeId, status: { not: 'CANCELLED' } } });
const give = async (name: string, about: string) => {
  const turn = await turnOf(name);
  return chains.submitFeedback(people[name], { turnId: turn.id, recipientId: turn.recipientId, answers: answers(about) });
};

beforeAll(async () => {
  inbox = await startMailCatcher(11025, 18025);
  const user = await db.user.create({ data: { email: 'admin@techsarasolutions.com', name: 'Test Admin', role: 'ADMIN', canReviewFeedback: true } });
  admin.id = user.id;
});
afterAll(async () => {
  await inbox.stop();
  await db.$disconnect();
});

describe('admin setup code', () => {
  const boss = 'admin@techsarasolutions.com';
  it('lets an existing admin in before email works, and nobody else', async () => {
    await expect(auth.signInWithSetupCode(boss, 'wrong', '2.2.2.2')).rejects.toThrow(/not right/);
    const session = await auth.signInWithSetupCode(boss, 'test-code-234', '2.2.2.2');
    expect(await auth.readSession(session.token)).toMatchObject({ role: 'ADMIN' });
    await expect(auth.signInWithSetupCode(mail('someone'), 'TESTCODE234', '2.2.2.2')).rejects.toThrow(/already has an admin/);
    expect(await db.user.count()).toBe(1);
  });
  it('creates the first admin once, even when two people try together', async () => {
    await db.user.update({ where: { email: boss }, data: { active: false } });
    await expect(auth.signInWithSetupCode('x@gmail.com', 'TESTCODE234', '2.2.2.3')).rejects.toThrow(/company email/);
    const tries = await Promise.allSettled([auth.signInWithSetupCode(mail('first.person'), 'TESTCODE234', '2.2.2.3'), auth.signInWithSetupCode(mail('second.person'), 'TESTCODE234', '2.2.2.3')]);
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await db.user.count({ where: { role: 'ADMIN', active: true } })).toBe(1);
    await db.user.deleteMany({ where: { email: { not: boss } } });
    await db.user.update({ where: { email: boss }, data: { active: true } });
  });
  it('stops guessing', async () => {
    for (let i = 0; i < 10; i++) await expect(auth.signInWithSetupCode(boss, `guess${i}`, '2.2.2.4')).rejects.toThrow(/not right/);
    await expect(auth.signInWithSetupCode(boss, 'TESTCODE234', '2.2.2.4')).rejects.toThrow(/Too many/);
  });
});

describe('roster import', () => {
  it('reports row errors and duplicates, then imports clean rows', async () => {
    const csv = `Employee ID,Full Name,Company Email,Department,Team,Active
1,Asha Demo,${mail('asha')},Engineering,Sakshi Team,Yes
2,Rohan Demo, ${mail('rohan').toUpperCase()} ,Engineering,Sakshi Team,Yes
3,Nishtha Demo,${mail('nishtha')},Engineering,Sakshi Team,Yes
4,Twin,${mail('ASHA')},Engineering,,Yes
5,Outsider,x@gmail.com,Engineering,,Yes
6,,bad,,,maybe`;
    const rows = await roster.previewImport(Buffer.from(csv));
    expect(rows.map((r) => r.kind)).toEqual(['new', 'new', 'new', 'error', 'error', 'error']);
    expect(rows[3].errors).toContain('Same email as row 2');
    expect(rows[5].errors.length).toBeGreaterThanOrEqual(4);
    expect(await roster.commitImport(admin, rows)).toMatchObject({ created: 3, skipped: 3 });
    const again = await roster.previewImport(Buffer.from(csv));
    expect(again.slice(0, 3).every((r) => r.kind === 'unchanged')).toBe(true);
  });
  it('reads the XLSX template it hands out', async () => {
    const rows = await roster.previewImport(roster.templateXlsx());
    expect(rows).toHaveLength(2);
    expect(rows[0].data.fullName).toBe('Asha Patel');
  });
  it('neutralises spreadsheet formulas on export', () => {
    expect(roster.toCsv([['=HYPERLINK("x")', '+1']])).toContain(`"'=HYPERLINK(""x"")",'+1`);
  });
});

describe('registration and sign-in', () => {
  it('registers rostered employees by OTP', async () => {
    for (const [name, full] of [['asha', 'Asha Demo'], ['rohan', 'Rohan Demo'], ['nishtha', 'Nishtha Demo']]) {
      await auth.requestRegistrationCode({ fullName: full, email: mail(name), teamName: name === 'asha' ? 'sakshi  team' : 'Sakshi Team' }, '1.1.1.1');
      const session = await auth.verifyCode(mail(name), codeFor(mail(name)), '1.1.1.1');
      const user = await auth.readSession(session.token);
      people[name] = { id: user!.id, name: user!.name, employeeId: user!.employeeId! };
    }
    expect(await db.teamRequest.count()).toBe(0);
  });
  it('switches the setup code off once an emailed code has worked', async () => {
    expect(await auth.setupCodeOpen()).toBe(false);
    await expect(auth.signInWithSetupCode('admin@techsarasolutions.com', 'TESTCODE234', '2.2.2.5')).rejects.toThrow(/switched off/);
  });
  it('makes codes single-use, limits guesses and throttles requests', async () => {
    await expect(auth.verifyCode(mail('asha'), codeFor(mail('asha')), '1.1.1.1')).rejects.toThrow(/not right/);
    await unthrottle();
    await auth.requestLoginCode(mail('asha'), '1.1.1.1');
    await expect(auth.requestLoginCode(mail('asha'), '1.1.1.1')).rejects.toThrow(/Wait/);
    const code = codeFor(mail('asha'));
    const wrong = code === '000000' ? '000001' : '000000';
    const guesses = await Promise.allSettled(Array.from({ length: 12 }, () => auth.verifyCode(mail('asha'), wrong, '1.1.1.1')));
    expect(guesses.every((g) => g.status === 'rejected')).toBe(true);
    await expect(auth.verifyCode(mail('asha'), code, '1.1.1.1')).rejects.toThrow(/Too many wrong/);
  });
  it('rejects outside domains and stays silent about people not on the roster', async () => {
    await expect(auth.requestRegistrationCode({ fullName: 'Some One', email: 'a@gmail.com', teamName: 'Any' }, '1.1.1.1')).rejects.toThrow(/company email/);
    const before = inbox.inbox.length;
    await auth.requestRegistrationCode({ fullName: 'Some One', email: mail('stranger'), teamName: 'Any' }, '1.1.1.1');
    expect(inbox.inbox.length).toBe(before);
  });
  it('never records a code in activity or the delivery log', async () => {
    const codes = inbox.inbox.map((m) => /\b(\d{6})\b/.exec(m.text)?.[1]).filter(Boolean) as string[];
    const stored = JSON.stringify([await db.activity.findMany({ select: { summary: true, before: true, after: true } }), await db.emailMessage.findMany({ where: { templateKey: { endsWith: '_otp' } } })]);
    for (const code of codes) expect(stored).not.toContain(code);
  });
  it('sends new team names for approval', async () => {
    await unthrottle();
    await roster.saveEmployee(admin, null, { employeeCode: '9', fullName: 'Meera Demo', email: mail('meera'), departmentName: 'Engineering', teamName: '', active: true });
    await auth.requestRegistrationCode({ fullName: 'Meera Demo', email: mail('meera'), teamName: 'Brand New Team' }, '1.1.1.1');
    await auth.verifyCode(mail('meera'), codeFor(mail('meera')), '1.1.1.1');
    expect(await db.teamRequest.findFirst()).toMatchObject({ requestedName: 'Brand New Team', status: 'PENDING', reason: 'NEW_TEAM' });
  });
});

describe('feedback chain', () => {
  let chainId = '';
  it('rejects broken orders', async () => {
    const team = await db.team.findFirstOrThrow({ where: { name: 'Sakshi Team' } });
    const chain = await chains.createChain(admin, team.id);
    chainId = chain.id;
    const a = people.asha.employeeId;
    for (const order of [[a], [a, a], [a, people.rohan.employeeId, a]]) {
      await chains.saveDraft(admin, chainId, { order, turnDurationMinutes: 60, scheduledAt: null });
      await expect(chains.publishChain(admin, chainId)).rejects.toThrow();
    }
  });
  it('publishes A → B → C → A once even when two admins click together, and opens only A', async () => {
    const order = [people.asha, people.rohan, people.nishtha].map((p) => p.employeeId);
    await chains.saveDraft(admin, chainId, { order, turnDurationMinutes: 60, scheduledAt: null });
    const results = await Promise.allSettled([chains.publishChain(admin, chainId), chains.publishChain(admin, chainId)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const turns = await db.chainTurn.findMany({ where: { chainId }, orderBy: { position: 'asc' } });
    expect(turns.map((t) => t.status)).toEqual(['OPEN', 'PENDING', 'PENDING']);
    expect(turns[2].recipientId).toBe(order[0]);
  });
  it('blocks out-of-turn and cross-user submissions', async () => {
    await expect(give('rohan', 'Nishtha')).rejects.toThrow(/not open/);
    const turn = await turnOf('asha');
    await expect(chains.submitFeedback(people.rohan, { turnId: turn.id, recipientId: turn.recipientId, answers: answers('x') })).rejects.toThrow(/not yours/);
  });
  it('flags an overdue turn once, keeps it open, and lets an admin extend it', async () => {
    const turn = await turnOf('asha');
    await db.chainTurn.update({ where: { id: turn.id }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    await Promise.all([chains.remindOpenTurns(), chains.remindOpenTurns()]);
    await chains.remindOpenTurns();
    expect(await db.emailMessage.count({ where: { templateKey: 'overdue_admin' } })).toBe(1);
    expect(await db.activity.count({ where: { action: 'turn.overdue' } })).toBe(1);
    expect((await turnOf('asha')).status).toBe('OPEN');
    await chains.extendTurn(admin, turn.id, new Date(Date.now() + 30 * 60_000).toISOString());
    expect(await db.activity.findFirst({ where: { action: 'turn.deadline_changed' } })).toMatchObject({ actorName: 'Test Admin', employeeId: people.asha.employeeId });
    await chains.remindOpenTurns();
    await chains.remindOpenTurns();
    expect(await db.emailMessage.count({ where: { templateKey: 'feedback_reminder' } })).toBe(0); // extended deadline is closer than every reminder offset measured from opening
  });
  it('advances exactly once under simultaneous submissions', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => give('asha', 'Rohan')));
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await db.feedback.count()).toBe(1);
    expect(await db.chainTurn.count({ where: { chainId, status: 'OPEN' } })).toBe(1);
    expect((await turnOf('rohan')).status).toBe('OPEN');
    expect(await db.emailMessage.count({ where: { templateKey: 'turn_opened', employeeId: people.rohan.employeeId } })).toBe(1);
  });
  it('pauses the open turn when an earlier one is reopened, then resumes', async () => {
    await chains.reopenTurn(admin, (await turnOf('asha')).id);
    expect([(await turnOf('asha')).status, (await turnOf('rohan')).status]).toEqual(['OPEN', 'PENDING']);
    await give('asha', 'Rohan');
    expect((await turnOf('rohan')).status).toBe('OPEN');
    expect(await db.feedback.count({ where: { authorId: people.asha.employeeId } })).toBe(2);
  });
  it('protects submitted pairs when revising', async () => {
    const [a, b, c] = [people.asha, people.rohan, people.nishtha].map((p) => p.employeeId);
    await expect(chains.previewRevision(chainId, [a, c, b])).rejects.toThrow(/already written/);
    const meera = await db.employee.findUniqueOrThrow({ where: { email: mail('meera') } });
    const team = await db.team.findFirstOrThrow({ where: { name: 'Sakshi Team' } });
    await db.employee.update({ where: { id: meera.id }, data: { teamId: team.id } });
    expect((await chains.previewRevision(chainId, [a, b, meera.id, c])).impact.join()).toMatch(/switches from Nishtha Demo to Meera Demo/);
    await chains.reviseChain(admin, chainId, [a, b, meera.id, c], [a, b, c]);
    await chains.reviseChain(admin, chainId, [a, b, c], [a, b, meera.id, c]);
    expect(await db.chainTurn.count({ where: { chainId, status: { not: 'CANCELLED' } } })).toBe(3);
    await db.employee.update({ where: { id: meera.id }, data: { teamId: null } });
  });
  it('completes the circle and notifies everyone', async () => {
    await give('rohan', 'Nishtha');
    await give('nishtha', 'Asha');
    expect(await db.chain.findUnique({ where: { id: chainId } })).toMatchObject({ status: 'COMPLETE' });
    expect(await db.emailMessage.count({ where: { templateKey: 'chain_complete' } })).toBe(3);
  });
});

describe('mail server mistakes', () => {
  it('says what to change', async () => {
    const { explainMailError, cleanCredential } = await import('@/lib/mail-errors');
    expect(explainMailError('Missing credentials for "PLAIN"')).toMatch(/Enter it under Credential/);
    expect(explainMailError('20E01985FFFF0000:error:0A00010B:SSL routines:tls_validate_record_header:wrong version number:../deps/openssl')).toMatch(/STARTTLS with port 587/);
    expect(explainMailError('Mail command failed: 530-5.7.0 Must issue a STARTTLS command first. For more information, go to')).toMatch(/Set Security to STARTTLS/);
    expect(explainMailError('Invalid login: 535-5.7.8 Username and Password not accepted. For more information')).toMatch(/same account as the username/);
    expect(explainMailError('Invalid login: 534-5.7.9 Application-specific password required.')).toMatch(/not the normal password/);
    expect(explainMailError('DNS lookup for smtp.gmial.com timed out', 'EDNS', { host: 'smtp.gmial.com', port: 587 })).toMatch(/smtp\.gmial\.com could not be found/);
    expect(cleanCredential(' abcd efgh\u00a0ijkl mnop ')).toBe('abcdefghijklmnop');
    expect(cleanCredential('my pass phrase')).toBe('my pass phrase');
  });
});

describe('email queue', () => {
  it('delivers each message once with several workers running', async () => {
    const queued = await db.emailMessage.count({ where: { status: 'QUEUED' } });
    const before = inbox.inbox.length;
    await updateSetting(admin, 'smtp', { ratePerMinute: 600 });
    await Promise.all([email.deliverQueuedEmail(), email.deliverQueuedEmail(), email.deliverQueuedEmail()]);
    expect(inbox.inbox.length - before).toBe(queued);
    expect(await db.emailMessage.count({ where: { status: { in: ['QUEUED', 'SENDING'] } } })).toBe(0);
  });
  it('keeps codes flowing while event notifications are off', async () => {
    await updateSetting(admin, 'smtp', { eventEmailsEnabled: false });
    await email.queueEmail(db, 'designs_ready', { key: 'off-test', employeeId: people.asha.employeeId });
    expect(await db.emailMessage.findUnique({ where: { dedupeKey: 'off-test' } })).toMatchObject({ status: 'SKIPPED' });
    await unthrottle();
    const before = inbox.inbox.length;
    await auth.requestLoginCode(mail('rohan'), '1.1.1.1');
    expect(inbox.inbox.length).toBe(before + 1);
    await updateSetting(admin, 'smtp', { eventEmailsEnabled: true });
  });
  it('restricts {{code}} to code templates', async () => {
    await expect(email.saveTemplate(admin, { key: 'designs_ready', subject: 'x', body: '{{code}}', enabled: true })).rejects.toThrow(/only be used/);
  });
});

describe('designs, order and export', () => {
  let setId = '';
  it('creates exactly three designs from received feedback, once', async () => {
    await Promise.all([designs.generatePendingDesigns(), designs.generatePendingDesigns()]);
    const set = await db.designSet.findUniqueOrThrow({ where: { employeeId: people.nishtha.employeeId }, include: { designs: { include: { currentRevision: true, revisions: true }, orderBy: { slot: 'asc' } }, feedback: true } });
    setId = set.id;
    expect(set.designs).toHaveLength(3);
    expect(set.designs.every((d) => d.revisions.length === 1)).toBe(true);
    expect(set.feedback.authorId).toBe(people.rohan.employeeId);
    const text = JSON.stringify(set.designs.map((d) => d.currentRevision!.spec));
    expect(text).toContain('Nishtha keeps the lights on');
    expect(text).not.toContain('Asha keeps the lights on'); // what Nishtha wrote about Asha
  });
  it('blocks overflow, keeps revisions, approves and releases', async () => {
    const load = () => db.design.findMany({ where: { setId }, include: { currentRevision: true }, orderBy: { slot: 'asc' } });
    let list = await load();
    const spec = list[1].currentRevision!.spec as Record<string, never>;
    await expect(designs.approveSet(admin, setId, ['stale'])).rejects.toThrow(/changed while/);
    await designs.saveDesign(admin, list[1].id, { ...spec, text: { headline: 'W'.repeat(80) + ' ' + 'M'.repeat(79), support: '', footer: '' } }, list[1].currentRevisionId!);
    list = await load();
    await expect(designs.approveSet(admin, setId, list.map((d) => d.currentRevisionId!))).rejects.toThrow(/print problem/);
    await designs.saveDesign(admin, list[1].id, { ...spec, text: { headline: 'Keeps the lights on', support: 'Calm problem solver', footer: 'Nishtha' } }, list[1].currentRevisionId!);
    list = await load();
    expect(list[1].currentRevision!.number).toBe(3);
    await expect(orders.submitSelection(people.nishtha, { designRevisionId: list[1].currentRevisionId!, sizeId: 'size_m', colourId: 'colour_navy', typeId: 'type_round' })).rejects.toThrow(/not ready/);
    await designs.approveSet(admin, setId, list.map((d) => d.currentRevisionId!));
    await designs.releaseSets(admin, [setId]);
  });
  it('takes one order for design 2, M, Navy under a double click', async () => {
    const design = await db.design.findFirstOrThrow({ where: { setId, slot: 2 } });
    const pick = { designRevisionId: design.approvedRevisionId!, sizeId: 'size_m', colourId: 'colour_navy', typeId: 'type_round' };
    await Promise.all([orders.submitSelection(people.nishtha, pick), orders.submitSelection(people.nishtha, pick)]);
    const order = await db.shirtOrder.findFirstOrThrow({ where: { employeeId: people.nishtha.employeeId }, include: { revisions: true } });
    expect(order.revisions).toHaveLength(1);
    expect(order.revisions[0]).toMatchObject({ designSlot: 2, size: 'M', colourName: 'Navy', quantity: 1, designRevisionId: pick.designRevisionId });
    const other = await db.design.findFirstOrThrow({ where: { set: { employeeId: people.asha.employeeId }, slot: 1 } });
    await expect(orders.submitSelection(people.nishtha, { ...pick, designRevisionId: other.currentRevisionId! })).rejects.toThrow();
  });
  it('exports the exact approved artwork without personal data', async () => {
    const batch = await exportsService.requestExport(admin);
    await expect(exportsService.requestExport(admin)).rejects.toThrow(/No orders/);
    expect(await exportsService.buildNextExport()).toBe(true);
    const done = await db.exportBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(done.status).toBe('READY');
    const zip = unzipSync(new Uint8Array((await readAsset(done.assetId!)).body));
    const order = await db.shirtOrder.findFirstOrThrow({ include: { revisions: { include: { designRevision: true } } } });
    expect(order.status).toBe('EXPORTED');
    const csv = strFromU8(zip['orders.csv']);
    expect(csv).toContain(`${order.reference},1,,D2-r3,Round neck,Navy,#1b2a4a,M,1`);
    const everything = csv + strFromU8(zip['README.txt']) + Object.keys(zip).join();
    expect(everything).not.toMatch(/@techsara|Nishtha|walked us through/);
    const meta = await sharp(zip[`print/${order.reference}-R1_back.png`]).metadata();
    expect([meta.width, meta.height, meta.density]).toEqual([3600, 4800, 300]);
    const { rasterise } = await import('@/server/art/render');
    const frozen = await rasterise((await readAsset(order.revisions[0].designRevision.backDarkId)).body, 3600, 4800);
    const raw = (b: Uint8Array) => sharp(b).ensureAlpha().raw().toBuffer();
    expect((await raw(zip[`print/${order.reference}-R1_back.png`])).equals(await raw(frozen))).toBe(true);
  });
  it('closes at the cutoff, reopens by admin, and flags the revised export', async () => {
    await updateSetting(admin, 'event', { selectionDeadline: new Date(Date.now() - 1000).toISOString() });
    const design = await db.design.findFirstOrThrow({ where: { setId, slot: 3 } });
    const pick = { designRevisionId: design.approvedRevisionId!, sizeId: 'size_l', colourId: 'colour_white', typeId: 'type_round' };
    await expect(orders.submitSelection(people.nishtha, pick)).rejects.toThrow(/closed/);
    await orders.setSelectionReopened(admin, setId, true);
    await orders.submitSelection(people.nishtha, pick);
    const order = await db.shirtOrder.findFirstOrThrow({ include: { revisions: true } });
    expect(order).toMatchObject({ status: 'SUBMITTED', needsRevisedExport: true, currentRevision: 2 });
    expect(order.revisions).toHaveLength(2);
    await expect(orders.submitSelection(people.nishtha, { ...pick, sizeId: 'size_s' })).rejects.toThrow(/closed/);
    await expect(orders.setOrderStatus(admin, [order.id], 'ORDERED')).rejects.toThrow(/Export/);
    await exportsService.requestExport(admin);
    await exportsService.buildNextExport();
    expect((await db.exportItem.findFirstOrThrow({ where: { orderRevision: { number: 2 } } })).replaces).toBe(`${order.reference}-R1`);
    await orders.setOrderStatus(admin, [order.id], 'ORDERED');
    expect(await db.exportBatch.count({ where: { status: 'READY' } })).toBe(2);
  });
  it('stores the SMTP credential encrypted and out of the audit trail', async () => {
    const { encryptSecret, decryptSecret } = await import('@/server/crypto');
    await updateSetting(admin, 'smtp', { passwordEnc: encryptSecret('hunter2-secret') });
    const { passwordEnc } = await getSetting('smtp');
    expect(passwordEnc).not.toContain('hunter2');
    expect(decryptSecret(passwordEnc!)).toBe('hunter2-secret');
    expect(JSON.stringify(await db.activity.findMany({ select: { before: true, after: true } }))).not.toContain(passwordEnc);
  });
});

describe('T-shirt defaults', () => {
  const ashaSet = () => db.designSet.findUniqueOrThrow({ where: { employeeId: people.asha.employeeId }, include: { designs: { orderBy: { slot: 'asc' }, include: { currentRevision: true } } } });
  it('redraws unapproved sets from the new defaults and leaves released ones alone', async () => {
    const before = await db.design.findMany({ where: { set: { employeeId: people.nishtha.employeeId } }, orderBy: { slot: 'asc' } });
    const current = await getSetting('designDefaults');
    await expect(updateSetting(admin, 'designDefaults', { design1: { ...current.design1, headlineFrom: 'fixed', headlineText: '' } })).rejects.toThrow();
    await expect(updateSetting(admin, 'designDefaults', { design1: { ...current.design1, layout: 'artwork' } })).rejects.toThrow();
    const colours = { onDark: { ink: '#ffffff', accent: '#ffcc00' }, onLight: { ink: '#101010', accent: '#aa3300' } };
    await updateSetting(admin, 'designDefaults', { design1: { ...current.design1, layout: 'badge', font: 'serif', colours, headlineFrom: 'fixed', headlineText: 'Team Techsara', footer: '{{first_name}} 2026' } });
    expect(await designs.applyDefaults(admin)).toBe(2);
    const set = await ashaSet();
    expect(set.designs[0].currentRevision).toMatchObject({ number: 2, spec: { layout: 'badge', font: 'serif', colours, text: { headline: 'Team Techsara', footer: 'Asha 2026' } } });
    expect(await db.design.findMany({ where: { set: { employeeId: people.nishtha.employeeId } }, orderBy: { slot: 'asc' } })).toEqual(before);
    const entry = await db.activity.findFirstOrThrow({ where: { action: 'settings.designDefaults' } });
    expect(Object.keys(entry.after as object)).toEqual(['design1']);
  });
  it('draws every layout in every lettering without print problems', async () => {
    const { FONTS } = await import('@/lib/design-spec');
    const { ORIGINAL_TEMPLATES, specFromTemplate } = await import('@/lib/design-defaults');
    const words = [{ role: 'strength', value: 'Calm problem solver' }, { role: 'example', value: 'Walked everyone through the fix.' }, { role: 'headline', value: 'Stays cool when everything is on fire' }];
    const seen = new Set<string>();
    for (const t of Object.values(ORIGINAL_TEMPLATES)) {
      for (const font of Object.keys(FONTS) as (keyof typeof FONTS)[]) {
        const art = await designs.previewDesign(specFromTemplate({ ...t, font }, words, { firstName: 'Asha', team: 'Sakshi Team' }));
        expect(art.issues.filter((i) => i.level === 'error'), `${t.layout} ${font}`).toEqual([]);
        seen.add(art.backDark);
      }
    }
    expect(seen.size).toBe(12);
  });
  it('enforces fixed design, colour and type on the server, and records the type', async () => {
    await updateSetting(admin, 'event', { selectionDeadline: null });
    let set = await ashaSet();
    await designs.approveSet(admin, set.id, set.designs.map((d) => d.currentRevisionId!));
    await designs.releaseSets(admin, [set.id]);
    set = await ashaSet();
    await expect(updateSetting(admin, 'shirtChoice', { colourOpen: false })).rejects.toThrow();
    const sizes = await db.shirtSize.findMany();
    const colours = await db.shirtColour.findMany();
    await orders.saveShirtOptions(admin, { sizes, colours, types: [{ id: 'type_round', name: 'Round neck', active: true }, { name: 'Oversized', active: true }] });
    const oversized = await db.shirtType.findFirstOrThrow({ where: { name: 'Oversized' } });
    await updateSetting(admin, 'shirtChoice', { slot: 1, designOpen: false, colourId: 'colour_white', colourOpen: false, typeId: oversized.id, typeOpen: false });
    const good = { designRevisionId: set.designs[0].approvedRevisionId!, sizeId: 'size_m', colourId: 'colour_white', typeId: oversized.id };
    await expect(orders.submitSelection(people.asha, { ...good, designRevisionId: set.designs[1].approvedRevisionId! })).rejects.toThrow(/one design for everyone/);
    await expect(orders.submitSelection(people.asha, { ...good, colourId: 'colour_navy' })).rejects.toThrow(/not on offer/);
    await expect(orders.submitSelection(people.asha, { ...good, typeId: 'type_round' })).rejects.toThrow(/not on offer/);
    await orders.submitSelection(people.asha, good);
    expect(await db.orderRevision.findFirst({ where: { order: { employeeId: people.asha.employeeId } } })).toMatchObject({ shirtType: 'Oversized', colourName: 'White', designSlot: 1 });
    // Renaming or removing an option never rewrites an order.
    await orders.saveShirtOptions(admin, { sizes, colours, types: [{ id: 'type_round', name: 'Round neck', active: true }] });
    expect(await db.orderRevision.findFirst({ where: { order: { employeeId: people.asha.employeeId } } })).toMatchObject({ shirtType: 'Oversized' });
    expect((await orders.shirtChoices()).types).toMatchObject({ defaultId: 'type_round', list: [{ id: 'type_round' }] });
  });
});
