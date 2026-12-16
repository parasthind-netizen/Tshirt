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
import { readAsset, store } from '@/server/storage';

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

describe('a whole company signing in together', () => {
  const crowd = (n: number, name: string) => Promise.all(Array.from({ length: n }, (_, i) => db.user.create({ data: { email: mail(`${name}${i}`), name: `Crowd ${i}`, role: 'ADMIN' } })));
  const codesTo = (name: string) => inbox.inbox.filter((m) => m.to.startsWith(`demo.${name}`)).map((m) => m.to);
  it('gets every code over a few shared connections', async () => {
    const users = await crowd(60, 'crowd');
    let most = 0;
    inbox.smtp.onConnect = (_session, done) => {
      most = Math.max(most, inbox.smtp.connections.size);
      done();
    };
    await Promise.all(users.map((u) => auth.requestLoginCode(u.email, '4.4.4.4')));
    expect(new Set(codesTo('crowd')).size).toBe(60);
    expect(codesTo('crowd')).toHaveLength(60);
    expect(most).toBeLessThanOrEqual(5);
  });
  it('gets them too when the mail server is busy for a moment, and hears about it when it stays busy', async () => {
    const users = await crowd(6, 'busy');
    const busy = (times: number) => {
      inbox.smtp.onMailFrom = (_address, _session, done) => done(times-- > 0 ? Object.assign(new Error('4.7.0 Try again later'), { responseCode: 421 }) : undefined);
    };
    busy(3);
    await Promise.all(users.map((u) => auth.requestLoginCode(u.email, '4.4.4.4')));
    expect(codesTo('busy')).toHaveLength(6);
    await unthrottle();
    busy(Infinity);
    await expect(auth.requestLoginCode(users[0].email, '4.4.4.4')).rejects.toThrow(/could not send the email just now/);
    busy(0);
    await db.user.deleteMany({ where: { name: { startsWith: 'Crowd ' } } });
    await unthrottle();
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
    expect(set.feedback!.authorId).toBe(people.rohan.employeeId);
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
    const { ORIGINAL_FRONT, ORIGINAL_TEMPLATES, specFromTemplate } = await import('@/lib/design-defaults');
    const words = [{ role: 'strength', value: 'Calm problem solver' }, { role: 'example', value: 'Walked everyone through the fix.' }, { role: 'headline', value: 'Stays cool when everything is on fire' }];
    const seen = new Set<string>();
    for (const t of Object.values(ORIGINAL_TEMPLATES)) {
      for (const font of Object.keys(FONTS) as (keyof typeof FONTS)[]) {
        const art = await designs.previewDesign(specFromTemplate({ ...t, font }, words, { firstName: 'Asha', team: 'Sakshi Team' }, ORIGINAL_FRONT));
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

describe('automatic release and the print list', () => {
  const rohanSet = () => db.designSet.findUniqueOrThrow({ where: { employeeId: people.rohan.employeeId }, include: { designs: { orderBy: { slot: 'asc' }, include: { currentRevision: true, approvedRevision: true } } } });
  type Spec = { layout: string; text: { headline: string }; frontText: { text: string } | null };
  it('sends printable sets without an admin, and holds back the ones with a problem', async () => {
    let set = await rohanSet();
    expect(set.status).toBe('DRAFT');
    await updateSetting(admin, 'release', { auto: false });
    expect(await designs.releaseAutomatically()).toBe(0);
    const good = set.designs[1].currentRevision!.spec as Spec;
    await designs.saveDesign(admin, set.designs[1].id, { ...good, text: { ...good.text, headline: 'W'.repeat(80) + ' ' + 'M'.repeat(79) } }, set.designs[1].currentRevisionId!);
    await updateSetting(admin, 'release', { auto: true });
    expect(await designs.releaseAutomatically()).toBe(0);
    set = await rohanSet();
    expect(set.status).toBe('DRAFT');
    await designs.saveDesign(admin, set.designs[1].id, good, set.designs[1].currentRevisionId!);
    expect(await designs.releaseAutomatically()).toBe(1);
    expect(await designs.releaseAutomatically()).toBe(0);
    expect((await rohanSet()).status).toBe('RELEASED');
    const message = await db.emailMessage.findFirstOrThrow({ where: { templateKey: 'designs_ready', employeeId: people.rohan.employeeId } });
    expect(message.subject).toBe('Your T-shirt has been released: submit your final design');
    expect(message.body).toContain('Submit for Printing');
  });
  it('gives everyone who has not ordered the new front, and leaves backs and orders alone', async () => {
    const { front } = await getSetting('designDefaults');
    await expect(updateSetting(admin, 'designDefaults', { front: { ...front, kind: 'text', text: ' ' } })).rejects.toThrow(/Type the text/);
    await expect(updateSetting(admin, 'designDefaults', { front: { ...front, kind: 'artwork' } })).rejects.toThrow(/Upload the front/);
    await updateSetting(admin, 'designDefaults', { front: { ...front, kind: 'text', text: 'Techsara\n2026' } });
    const before = await rohanSet();
    const ordered = await db.orderRevision.findMany({ orderBy: { id: 'asc' } });
    expect(await designs.applyDefaults(admin, 'front')).toBe(1);
    const after = await rohanSet();
    for (const [i, d] of after.designs.entries()) {
      expect(d.approvedRevisionId).toBe(d.currentRevisionId);
      expect(d.approvedRevision!.frontDarkId).not.toBe(before.designs[i].approvedRevision!.frontDarkId);
      expect(d.approvedRevision!.backDarkId).toBe(before.designs[i].approvedRevision!.backDarkId);
      expect((d.approvedRevision!.spec as Spec).frontText).toMatchObject({ text: 'Techsara\n2026' });
    }
    expect(await db.orderRevision.findMany({ orderBy: { id: 'asc' } })).toEqual(ordered);
  });
  it('lists every final choice with totals, for admins', async () => {
    const { printList, printListCsv, printTotals } = await import('@/server/print-list');
    const list = await printList();
    expect(list.map((o) => o.name).sort()).toEqual(['Asha Demo', 'Nishtha Demo']);
    expect((await printTotals()).reduce((sum, g) => sum + g.total, 0)).toBe(2);
    expect(await printListCsv()).toContain('Asha Demo');
  });
});

describe('emails by event time', () => {
  it('invites unregistered people once, after the start, and only when switched on', async () => {
    const count = () => db.emailMessage.count({ where: { templateKey: 'invitation' } });
    await roster.saveEmployee(admin, null, { employeeCode: '77', fullName: 'New Joiner', email: mail('joiner'), departmentName: 'Engineering', teamName: '', active: true });
    await updateSetting(admin, 'event', { startsAt: new Date(Date.now() - 60_000).toISOString() });
    await roster.inviteEmployees();
    expect(await count()).toBe(0);
    const { TEMPLATES } = await import('@/lib/email-templates');
    const { subject, body } = TEMPLATES.invitation;
    await email.saveTemplate(admin, { key: 'invitation', subject, body, enabled: true });
    await updateSetting(admin, 'event', { startsAt: new Date(Date.now() + 3_600_000).toISOString() });
    await roster.inviteEmployees();
    expect(await count()).toBe(0);
    await updateSetting(admin, 'event', { startsAt: new Date(Date.now() - 60_000).toISOString() });
    await roster.inviteEmployees();
    await roster.inviteEmployees();
    const sent = await db.emailMessage.findMany({ where: { templateKey: 'invitation' }, include: { employee: true } });
    expect(sent.map((m) => m.employee!.fullName)).toEqual(['New Joiner']);
  });
  it('tells people when their shirt arrives', async () => {
    const order = await db.shirtOrder.findFirstOrThrow({ where: { status: 'ORDERED' } });
    await orders.setOrderStatus(admin, [order.id], 'RECEIVED');
    expect(await db.emailMessage.count({ where: { templateKey: 'shirt_received', employeeId: order.employeeId } })).toBe(1);
  });
});

describe('re-enroll, disable and delete', () => {
  const idOf = (name: string) => people[name].employeeId;
  const exists = (id: string) => db.employee.findUnique({ where: { id } });
  it('starts one person over without touching teammates', async () => {
    const { resetImpact, resetPeople } = await import('@/server/people');
    const ashaSet = await db.designSet.findUniqueOrThrow({ where: { employeeId: idOf('asha') } });
    const ashaOrder = await db.shirtOrder.findUniqueOrThrow({ where: { employeeId: idOf('asha') }, include: { revisions: true } });
    const token = (await auth.createSession(db, { id: people.nishtha.id, role: 'EMPLOYEE' })).token;
    const notes = (await resetImpact([idOf('nishtha')], 'reenroll')).join(' ');
    expect(notes).toMatch(/register again/);
    expect(notes).toMatch(/Tell them not to print/);
    expect(await resetPeople(admin, [idOf('nishtha')], 'reenroll')).toBe(1);
    expect(await auth.readSession(token)).toBeNull();
    expect(await exists(idOf('nishtha'))).toMatchObject({ registeredAt: null, active: true, fullName: 'Nishtha Demo' });
    expect(await db.shirtOrder.count({ where: { employeeId: idOf('nishtha') } })).toBe(0);
    expect(await db.designSet.count({ where: { employeeId: idOf('nishtha') } })).toBe(0);
    // Asha's designs come from what Nishtha wrote.
    expect(await db.designSet.findUnique({ where: { employeeId: idOf('asha') } })).toEqual(ashaSet);
    expect(await db.shirtOrder.findUnique({ where: { employeeId: idOf('asha') }, include: { revisions: true } })).toEqual(ashaOrder);
    await designs.generateDesigns(ashaSet.chainId!);
    expect(await db.designSet.count({ where: { employeeId: idOf('nishtha') } })).toBe(0);
  });
  it('lets them register again and take part in a new chain', async () => {
    await unthrottle();
    await auth.requestRegistrationCode({ fullName: 'Nishtha Demo', email: mail('nishtha'), teamName: 'Sakshi Team' }, '3.3.3.3');
    const user = await auth.readSession((await auth.verifyCode(mail('nishtha'), codeFor(mail('nishtha')), '3.3.3.3')).token);
    expect(user!.employeeId).toBe(idOf('nishtha'));
    people.nishtha = { id: user!.id, name: user!.name, employeeId: user!.employeeId! };
    expect(await db.emailMessage.count({ where: { employeeId: idOf('nishtha'), templateKey: 'registration_confirmed' } })).toBe(2);
    const { portalState } = await import('@/server/portal');
    expect((await portalState(idOf('nishtha'))).turn).toBeNull();
    const team = await db.team.findFirstOrThrow({ where: { name: 'Sakshi Team' } });
    const chain = await chains.createChain(admin, team.id);
    expect(chain.memberOrder).toHaveLength(3);
    await chains.saveDraft(admin, chain.id, { order: [idOf('nishtha'), idOf('rohan')], turnDurationMinutes: 60, scheduledAt: null });
    await chains.publishChain(admin, chain.id);
    expect((await portalState(idOf('nishtha'))).turn).toMatchObject({ status: 'OPEN' });
  });
  it('cancels a running chain when someone in it is deleted, and keeps a shell only while it is needed', async () => {
    const { resetImpact, resetPeople } = await import('@/server/people');
    expect((await resetImpact([idOf('nishtha')], 'delete')).join(' ')).toMatch(/running Sakshi Team chain is cancelled/);
    await resetPeople(admin, [idOf('nishtha')], 'delete');
    expect(await db.chain.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(await exists(idOf('nishtha'))).toMatchObject({ fullName: 'Deleted employee', active: false, employeeCode: null });
    expect(await roster.exportRoster()).not.toMatch(/Nishtha|Deleted employee/);
    expect((await roster.previewImport(Buffer.from(`Full Name,Company Email,Department\nNishtha Demo,${mail('nishtha')},Engineering`)))[0].kind).toBe('new');
    // Once the others go too, nothing of the test round is left.
    await resetPeople(admin, [idOf('asha'), idOf('rohan')], 'delete');
    expect([await exists(idOf('nishtha')), await exists(idOf('asha')), await exists(idOf('rohan'))]).toEqual([null, null, null]);
    expect([await db.chain.count(), await db.feedback.count(), await db.designSet.count(), await db.shirtOrder.count(), await db.exportItem.count()]).toEqual([0, 0, 0, 0, 0]);
    expect(await db.activity.count({ where: { action: 'employee.deleted' } })).toBe(3);
  });
  it('disables and enables sign-in', async () => {
    const { setPeopleActive } = await import('@/server/people');
    const meera = await db.user.findUniqueOrThrow({ where: { email: mail('meera') } });
    const { token } = await auth.createSession(db, meera);
    expect(await setPeopleActive(admin, [meera.employeeId!], false)).toBe(1);
    expect(await auth.readSession(token)).toBeNull();
    await unthrottle();
    const before = inbox.inbox.length;
    await auth.requestLoginCode(mail('meera'), '3.3.3.4');
    expect(inbox.inbox.length).toBe(before);
    expect(await setPeopleActive(admin, [meera.employeeId!], true)).toBe(1);
    await unthrottle();
    await auth.requestLoginCode(mail('meera'), '3.3.3.4');
    expect(inbox.inbox.length).toBe(before + 1);
  });
});

describe('logo on the shirt', () => {
  it('stays visible on light shirts when only a light logo exists, with the company name under it', async () => {
    const { saveAsset } = await import('@/server/storage');
    const white = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><path d="M50 250L850 50 550 850z" fill="#fff"/></svg>')).png().toBuffer();
    const logo = await saveAsset({ kind: 'LOGO', body: white, mime: 'image/png', ext: 'png', width: 900, height: 900 });
    await updateSetting(admin, 'branding', { portalLogoId: logo.id });
    const { ORIGINAL_FRONT, ORIGINAL_TEMPLATES, specFromTemplate } = await import('@/lib/design-defaults');
    const art = await designs.previewDesign(specFromTemplate(ORIGINAL_TEMPLATES.design1, [{ role: 'headline', value: 'Always there' }], { firstName: 'Asha', team: 'Sakshi Team' }, ORIGINAL_FRONT));
    expect(art.issues.filter((i) => i.level === 'error')).toEqual([]);
    const { rasterise } = await import('@/server/art/render');
    const ink = async (svg: string) => {
      const raw = await sharp(await rasterise(svg, 1200)).ensureAlpha().raw().toBuffer();
      let [sum, n, low] = [0, 0, 0];
      for (let i = 0; i < raw.length; i += 4) if (raw[i + 3] > 200) { sum += (raw[i] + raw[i + 1] + raw[i + 2]) / 3; n++; low = Math.floor(i / 4 / 1200); }
      return { brightness: sum / n, bottom: low };
    };
    const [onDark, onLight] = [await ink(art.frontDark), await ink(art.frontLight)];
    expect(onDark.brightness).toBeGreaterThan(220);
    expect(onLight.brightness).toBeLessThan(60);
    // Taller than the logo alone: the name is there too.
    expect(onDark.bottom).toBeGreaterThan(150 + 200);
  });
});

describe('the doll’s voice', () => {
  it('reads names the Indian way, and spells out initials', async () => {
    const { nameSounds } = await import('@/server/name-sounds');
    const said = Object.fromEntries(['Nishtha', 'NISHANT', 'Manish', 'Priya', 'Siddharth', 'Omdevsinh', 'John', 'AJ', 'निष्ठा', ''].map((n) => [n, nameSounds(n)]));
    expect(said).toEqual({ Nishtha: '{nˈɪʃtɑː}', NISHANT: '{nɪʃˈɑːnt}', Manish: '{mʌnˈiːʃ}', Priya: '{pɹˈiːjɑː}', Siddharth: '{sɪdˈɑːɹt}', Omdevsinh: '{ˈoʊmdɛvsɪŋ}', John: 'John', AJ: 'A J', निष्ठा: null, '': null });
  });

  it('rests after the name, says nothing twice, and leaves the name out where it is unknown', async () => {
    const { spokenLines } = await import('@/server/voice');
    const event = await getSetting('event');
    const text = (name: string | null) => spokenLines(event, name).map((l) => l.text);
    expect(text('Nishtha Demo')).toEqual(['Hey! Welcome {nˈɪʃtɑː}, to {tˌɛksˈɑːɹə} Feedback Chain and T-Shirt Reveal Event!', 'Click on the Enter event button to participate.']);
    expect(text(null)[0]).toBe('Hey! Welcome to {tˌɛksˈɑːɹə} Feedback Chain and T-Shirt Reveal Event!');
    expect(spokenLines({ ...event, greeting: '{{first_name}}, hello {bad} & welcome' }, null).map((l) => l.text)).toEqual(['hello bad and welcome!']);
    expect(spokenLines({ ...event, greeting: '' }, 'Nishtha')).toEqual([]);
  });

  it('plays the named greeting once recorded, the general one until then, and clears out old recordings', async () => {
    const voice = await import('@/server/voice');
    const { store } = await import('@/server/storage');
    const event = await getSetting('event');
    const put = async (key: string, samples: number) => {
      const body = Buffer.alloc(44 + samples * 2, 1);
      await store().put(key, body, 'audio/wav');
      await db.asset.create({ data: { kind: 'VOICE', key, mime: 'audio/wav', size: body.length, sha256: key } });
    };
    await db.asset.deleteMany({ where: { kind: 'VOICE' } });
    expect(await voice.greetingFor('Meera Demo')).toBeNull();
    const general = voice.spokenLines(event, null);
    for (const line of general) await put(line.key, 1000);
    expect((await voice.greetingFor('Meera Demo'))!.lines).toEqual(general);
    const named = voice.spokenLines(event, 'Meera Demo');
    await put(named[0].key, 2000);
    const greeting = (await voice.greetingFor('Meera Demo'))!;
    expect(greeting.lines).toEqual(named);
    const sound = await voice.joinLines(greeting.lines);
    expect(sound.length).toBe(44 + (2000 + 24000 * 0.65 + 1000) * 2);
    expect(sound.readUInt32LE(40)).toBe(sound.length - 44);
    // Switched off, nothing plays and the worker removes every recording.
    await updateSetting(admin, 'event', { greetingAloud: false });
    expect(await voice.greetingFor('Meera Demo')).toBeNull();
    await (await import('@/server/voice-recorder')).recordGreetings();
    expect(await db.asset.count({ where: { kind: 'VOICE' } })).toBe(0);
    expect(await store().exists(named[0].key)).toBe(false);
    await updateSetting(admin, 'event', { greetingAloud: true });
  });

  it('starts with the recordings that came with the image, and says what is missing', async () => {
    const voice = await import('@/server/voice');
    const { recordGreetings } = await import('@/server/voice-recorder');
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const dir = await fs.mkdtemp(path.join((await import('node:os')).tmpdir(), 'starter-'));
    await fs.mkdir(path.join(dir, 'starter'));
    for (const { key } of voice.spokenLines(await getSetting('event'), null)) await fs.writeFile(path.join(dir, 'starter', path.basename(key)), Buffer.alloc(2044));
    process.env.VOICE_MODEL = path.join(dir, 'kokoro.onnx');
    expect(await recordGreetings()).toBe(0);
    const state = await voice.voiceState();
    expect(state).toMatchObject({ ready: 2, problem: 'The speech model is missing on this server.' });
    expect(state.total).toBeGreaterThan(2);
    expect((await voice.greetingFor('Meera Demo'))!.lines).toHaveLength(2);
    delete process.env.VOICE_MODEL;
    await fs.rm(dir, { recursive: true });
  });
});

describe('one broken record', () => {
  it('keeps no one else from getting designs', async () => {
    const finished = async (name: string, answers: object[]) => {
      const team = await db.team.create({ data: { name, nameKey: name.toLowerCase(), department: { connectOrCreate: { where: { nameKey: 'repairs' }, create: { name: 'Repairs', nameKey: 'repairs' } } } } });
      const [a, b] = await Promise.all(['one', 'two'].map((n) => db.employee.create({ data: { fullName: `${name} ${n}`, email: `${name}.${n}@techsarasolutions.com`.toLowerCase().replace(' ', ''), teamId: team.id, enrolledAt: new Date(Date.now() - 60_000) } })));
      const chain = await db.chain.create({ data: { teamId: team.id, status: 'COMPLETE', memberOrder: [a.id, b.id], turnDurationMinutes: 60, publishedAt: new Date(), completedAt: new Date() } });
      for (const [i, [author, recipient]] of [[a, b], [b, a]].entries()) {
        const turn = await db.chainTurn.create({ data: { chainId: chain.id, position: i, authorId: author.id, recipientId: recipient.id, status: 'SUBMITTED' } });
        await db.feedback.create({ data: { turnId: turn.id, authorId: author.id, recipientId: recipient.id, answers: answers[i] } });
      }
      return { chain: chain.id, people: [a.id, b.id] };
    };
    const good = [{ id: 'line', prompt: 'Line', role: 'headline', value: 'Always there' }];
    const broken = await finished('Broken', [{ not: 'a list' }, good]);
    const fine = await finished('Fine', [good, good]);
    await designs.generatePendingDesigns();
    expect(await db.designSet.count({ where: { employeeId: { in: fine.people } } })).toBe(2);
    expect(await db.designSet.count({ where: { employeeId: { in: broken.people } } })).toBe(1);
    expect((await db.chain.findUniqueOrThrow({ where: { id: broken.chain } })).designsGeneratedAt).toBeNull();
    expect((await db.chain.findUniqueOrThrow({ where: { id: fine.chain } })).designsGeneratedAt).not.toBeNull();
  });
});

describe('pictures of the designs', () => {
  it('are drawn before the designs are released, and in every colour soon after', async () => {
    const { drawAhead } = await import('@/server/pictures');
    const { sheetPicture, shirtPicture } = await import('@/server/art/mockup');
    const set = await db.designSet.findFirstOrThrow({ where: { status: 'DRAFT' } });
    await updateSetting(admin, 'shirtChoice', { colourOpen: true });
    await updateSetting(admin, 'release', { auto: true });
    await designs.releaseAutomatically();
    expect((await db.designSet.findUniqueOrThrow({ where: { id: set.id } })).status).toBe('RELEASED');
    const { colours } = await orders.shirtChoices();
    const first = colours.list.find((c) => c.id === colours.defaultId) ?? colours.list[0];
    const made = await db.design.findMany({ where: { setId: set.id }, orderBy: { slot: 'asc' }, include: { approvedRevision: { include: { frontDark: true, frontLight: true, backDark: true, backLight: true } } } });
    const ready = async (hex: string, tone: string) => (await Promise.all(made.flatMap(({ approvedRevision: r }) => {
      const [front, back] = tone === 'DARK' ? [r!.frontDark, r!.backDark] : [r!.frontLight, r!.backLight];
      return [shirtPicture(front, 'front', hex), shirtPicture(back, 'back', hex)].map(({ key }) => store().exists(key));
    }))).every(Boolean);
    expect(await ready(first.hex, first.tone)).toBe(true);
    expect(await store().exists(sheetPicture(made[0].approvedRevision!.backDark).key)).toBe(true);
    const other = colours.list.find((c) => c.tone !== first.tone)!;
    expect(await ready(other.hex, other.tone)).toBe(false);
    while (await drawAhead(60));
    for (const c of colours.list) expect(await ready(c.hex, c.tone)).toBe(true);
  });
  it('are drawn once when many people ask together, a few at a time', async () => {
    const { picture } = await import('@/server/art/mockup');
    let [drawing, most, total] = [0, 0, 0];
    const ask = (n: number) => picture({
      key: `cache/test/${n}.txt`, mime: 'text/plain',
      draw: async () => {
        most = Math.max(most, ++drawing);
        total++;
        await new Promise((r) => setTimeout(r, 20));
        drawing--;
        if (n === 3) throw new Error('cannot be drawn');
        return Buffer.from(`${n}`);
      },
    });
    const got = await Promise.allSettled(Array.from({ length: 60 }, (_, i) => ask(i % 12)));
    expect({ most, total }).toEqual({ most: 3, total: 12 });
    got.forEach((g, i) => (i % 12 === 3 ? expect(g.status).toBe('rejected') : expect(g).toMatchObject({ value: Buffer.from(`${i % 12}`) })));
    // The one that failed is tried again, and nobody is left waiting in line.
    await expect(ask(3)).rejects.toThrow(/cannot be drawn/);
    await ask(5);
    expect(total).toBe(13);
  });
});

describe('chains that start by themselves', () => {
  let n = 0;
  /** A team of unregistered people. */
  const squad = async (...names: string[]) => {
    const name = `Auto ${++n}`;
    const team = await db.team.create({ data: { name, nameKey: name.toLowerCase(), department: { connectOrCreate: { where: { nameKey: 'auto' }, create: { name: 'Auto', nameKey: 'auto' } } } } });
    const add = async (who: string) => (await db.employee.create({ data: { fullName: `${who} Auto`, email: `${who}.${n}@techsarasolutions.com`.toLowerCase(), teamId: team.id, departmentId: team.departmentId } })).id;
    const ids: string[] = [];
    for (const who of names) ids.push(await add(who));
    return { id: team.id, ids, add };
  };
  const register = (...ids: string[]) => db.employee.updateMany({ where: { id: { in: ids } }, data: { registeredAt: new Date() } });
  const chainsOf = (teamId: string) => db.chain.findMany({ where: { teamId }, orderBy: { createdAt: 'asc' }, include: { turns: { orderBy: { position: 'asc' } } } });
  const finish = async (chainId: string) => {
    for (;;) {
      const turn = await db.chainTurn.findFirst({ where: { chainId, status: 'OPEN' }, include: { author: true, recipient: true } });
      if (!turn) break;
      await chains.submitFeedback({ id: admin.id!, name: turn.author.fullName, employeeId: turn.authorId }, { turnId: turn.id, recipientId: turn.recipientId, answers: answers(turn.recipient.fullName) });
    }
    await designs.generateDesigns(chainId);
  };
  const rules = (input: { auto?: boolean; startBy?: string | null }) => updateSetting(admin, 'chains', input);
  let go: typeof import('@/server/chain-start');
  beforeAll(async () => void (go = await import('@/server/chain-start')));

  it('wait for the last person, then start once, with everybody', async () => {
    const team = await squad('Ada', 'Ben', 'Cleo');
    await register(team.ids[0], team.ids[1]);
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(0);
    await register(team.ids[2]);
    await Promise.all([go.startChains(), go.startChains(), go.startChains()]);
    const [chain, ...more] = await chainsOf(team.id);
    expect(more).toHaveLength(0);
    expect(chain.status).toBe('ACTIVE');
    expect([...chain.memberOrder].sort()).toEqual([...team.ids].sort());
    expect(chain.turns.map((t) => t.status)).toEqual(['OPEN', 'PENDING', 'PENDING']);
    expect(await db.emailMessage.count({ where: { templateKey: 'turn_opened', employeeId: chain.memberOrder[0] } })).toBe(1);
    expect(await db.activity.findFirst({ where: { action: 'chain.published', entityId: chain.id } })).toMatchObject({ actorName: 'System' });
    // Someone new gets a partner once the others are done, and the rest are not asked again.
    await finish(chain.id);
    const dev = await team.add('Dev');
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(1);
    await register(dev);
    await go.startChains();
    const second = (await chainsOf(team.id))[1];
    expect(second).toMatchObject({ status: 'ACTIVE' });
    expect(second.memberOrder).toHaveLength(2);
    expect(second.memberOrder).toContain(dev);
    await finish(second.id);
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(2);
    expect(await db.designSet.count({ where: { employeeId: { in: [...team.ids, dev] } } })).toBe(4);
  });
  it('show those who wait who is still missing, and that they are done themselves', async () => {
    const { portalState } = await import('@/server/portal');
    const team = await squad('Olga', 'Pia', 'Qadir');
    const seen = async (id: string) => (await portalState(id)).gathering!;
    await register(team.ids[0]);
    expect(await seen(team.ids[0])).toMatchObject({ lead: 'Waiting for Pia Auto and Qadir Auto to register.', words: 'Waiting for 2 more', people: [{ id: team.ids[0], registered: true }, { registered: false }, { registered: false }] });
    expect((await seen(team.ids[0])).body).toMatch(/You’re done. 1 of 3 in Auto \d+ has registered/);
    const solo = await squad('Uma');
    await register(solo.ids[0]);
    expect((await seen(solo.ids[0])).body).toMatch(/first one here/);
    await register(team.ids[2]);
    await rules({ startBy: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await seen(team.ids[2])).lead).toBe('Waiting for Pia Auto to register.');
    expect((await seen(team.ids[2])).body).toMatch(/at the latest/);
    await rules({ startBy: null, auto: false });
    await register(team.ids[1]);
    expect((await seen(team.ids[1])).body).toMatch(/event team starts/);
    await rules({ auto: true });
    expect(await seen(team.ids[1])).toMatchObject({ lead: expect.stringMatching(/^Everyone in/), body: expect.stringMatching(/in a moment/) });
    await go.startChains();
    expect((await portalState(team.ids[1])).gathering).toBeNull();
    const late = await team.add('Rhea');
    await register(late);
    expect((await seen(late)).body).toMatch(/already under way/);
  });
  it('start a draft in its saved order when the last person in it registers, but leave a finished draft to the admin', async () => {
    const team = await squad('Eva', 'Finn', 'Gita');
    const draft = await chains.createChain(admin, team.id);
    const order = [team.ids[2], team.ids[0], team.ids[1]];
    await chains.saveDraft(admin, draft.id, { order, turnDurationMinutes: 90, scheduledAt: null });
    await go.startChains();
    expect((await chainsOf(team.id))[0].status).toBe('DRAFT');
    await register(...team.ids);
    await go.startChains();
    expect(await chainsOf(team.id)).toMatchObject([{ id: draft.id, status: 'ACTIVE', memberOrder: order, turnDurationMinutes: 90 }]);

    const ready = await squad('Hari', 'Ila');
    await register(...ready.ids);
    const mine = await chains.createChain(admin, ready.id);
    await go.startChains();
    expect(await chainsOf(ready.id)).toMatchObject([{ id: mine.id, status: 'DRAFT' }]);
  });
  it('stay away from a team whose chain was cancelled, until the admin or a fresh start says otherwise', async () => {
    const { resetPeople } = await import('@/server/people');
    const team = await squad('Jai', 'Kim');
    await register(...team.ids);
    await go.startChains();
    await chains.cancelChain(admin, (await chainsOf(team.id))[0].id);
    await go.startChains();
    expect((await chainsOf(team.id)).map((c) => c.status)).toEqual(['CANCELLED']);
    await go.releaseTeam(admin, team.id);
    await go.startChains();
    expect((await chainsOf(team.id)).map((c) => c.status)).toEqual(['CANCELLED', 'ACTIVE']);
    await chains.cancelChain(admin, (await chainsOf(team.id))[1].id);
    await resetPeople(admin, [team.ids[0]], 'reenroll');
    await go.startChains();
    expect(await db.chain.count({ where: { teamId: team.id, status: 'ACTIVE' } })).toBe(0);
    await register(team.ids[0]);
    await go.startChains();
    const running = (await chainsOf(team.id)).filter((c) => c.status === 'ACTIVE');
    expect(running).toHaveLength(1);
    expect(running[0].memberOrder).toHaveLength(2);
  });
  it('stop waiting on the chosen date, and respect the switch and the dates of the event', async () => {
    const team = await squad('Lina', 'Moe', 'Nia');
    await register(team.ids[0], team.ids[1]);
    const hour = (by: number) => new Date(Date.now() + by * 3_600_000).toISOString();
    await rules({ startBy: hour(1) });
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(0);
    await rules({ auto: false, startBy: hour(-1) });
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(0);
    await rules({ auto: true });
    await updateSetting(admin, 'event', { startsAt: hour(2) });
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(0);
    await updateSetting(admin, 'event', { startsAt: null });
    await go.startChains();
    const [chain] = await chainsOf(team.id);
    expect([...chain.memberOrder].sort()).toEqual([team.ids[0], team.ids[1]].sort());
    // The late one waits for the running chain, then gets a round with a partner.
    await register(team.ids[2]);
    await go.startChains();
    expect(await chainsOf(team.id)).toHaveLength(1);
    await finish(chain.id);
    await go.startChains();
    expect((await chainsOf(team.id))[1].memberOrder).toContain(team.ids[2]);
    await rules({ startBy: null });
  });
});

describe('open pages', () => {
  it('hear at once about what concerns them, and never what it was', async () => {
    const { liveStream } = await import('@/server/live');
    const { log } = await import('@/server/activity');
    const department = await db.department.create({ data: { name: 'Live', nameKey: 'live' } });
    const [mine, other] = await Promise.all(['One', 'Two'].map((n) => db.team.create({ data: { name: `Live ${n}`, nameKey: `live ${n.toLowerCase()}`, departmentId: department.id } })));
    const person = (name: string, teamId: string) => db.employee.create({ data: { fullName: `${name} Live`, email: `${name}.live@techsarasolutions.com`.toLowerCase(), teamId } });
    const [me, mate, stranger] = [await person('Mia', mine.id), await person('Max', mine.id), await person('Sam', other.id)];
    const closing = new AbortController();
    const open = (viewer: Parameters<typeof liveStream>[0]) => {
      const heard: string[] = [];
      void (async () => {
        for await (const chunk of liveStream(viewer, closing.signal) as unknown as AsyncIterable<Uint8Array>) {
          const text = new TextDecoder().decode(chunk);
          if (text.includes('retry')) heard.push('open');
          for (const m of text.matchAll(/data: (\w+)/g)) heard.push(m[1]);
        }
      })().catch(() => {});
      return heard;
    };
    const pages = {
      admin: open({ admin: true, employeeId: null, teamId: null }), me: open({ admin: false, employeeId: me.id, teamId: mine.id }),
      mate: open({ admin: false, employeeId: mate.id, teamId: mine.id }), stranger: open({ admin: false, employeeId: stranger.id, teamId: other.id }),
    };
    const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 40 && Object.values(pages).some((p) => !p.includes('open')); i++) await settle(50);
    const after = async (act: () => Promise<unknown>) => {
      Object.values(pages).forEach((p) => p.splice(0));
      await act().catch(() => {});
      await settle();
      return Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, v.join()]));
    };
    const note = (action: string, rest: object = {}) => () => log(db, admin, { action, summary: 'x', ...rest });
    expect(await after(note('employee.registered', { employeeId: me.id }))).toEqual({ admin: 'now', me: 'now', mate: 'now', stranger: '' });
    expect(await after(note('design.released', { employeeId: me.id }))).toEqual({ admin: 'now', me: 'now', mate: '', stranger: '' });
    expect(await after(note('email.sent', { employeeId: me.id }))).toEqual({ admin: 'now', me: '', mate: '', stranger: '' });
    expect(await after(note('feedback.received', { employeeId: me.id }))).toEqual({ admin: 'now', me: '', mate: '', stranger: '' });
    expect(await after(note('settings.event'))).toEqual({ admin: 'now', me: 'all', mate: 'all', stranger: 'all' });
    // Nothing is announced before it is final.
    expect(await after(() => db.$transaction(async (tx) => {
      await log(tx, admin, { action: 'employee.registered', summary: 'x', employeeId: me.id });
      throw new Error('undone');
    }))).toEqual({ admin: '', me: '', mate: '', stranger: '' });
    // Someone who changes teams hears from the new one.
    await db.employee.update({ where: { id: me.id }, data: { teamId: other.id } });
    expect(await after(note('team.changed', { employeeId: me.id }))).toEqual({ admin: 'now', me: 'now', mate: '', stranger: 'now' });
    expect(await after(note('employee.registered', { employeeId: stranger.id }))).toEqual({ admin: 'now', me: 'now', mate: '', stranger: 'now' });
    closing.abort();
    expect(await after(note('settings.event'))).toEqual({ admin: '', me: '', mate: '', stranger: '' });
  });
});

describe('a worker that stops halfway', () => {
  it('builds an interrupted vendor file once more, and then asks for help', async () => {
    const batch = await db.exportBatch.create({ data: { status: 'BUILDING', startedAt: new Date(), printSpec: {}, createdByName: 'Test Admin' } });
    const state = async () => (await db.exportBatch.findUniqueOrThrow({ where: { id: batch.id } })).status;
    await exportsService.requeueExports();
    expect(await state()).toBe('QUEUED');
    await db.exportBatch.update({ where: { id: batch.id }, data: { status: 'BUILDING' } });
    await exportsService.requeueExports();
    expect(await state()).toBe('FAILED');
    await db.exportBatch.delete({ where: { id: batch.id } });
  });
});
