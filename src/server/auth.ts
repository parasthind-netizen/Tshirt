import { z } from 'zod';
import type { OtpPurpose } from '@/generated/prisma/client';
import { log, type Actor } from './activity';
import { keyedHash, randomOtp, randomToken, safeEqual } from './crypto';
import { asJson, db, type Db, type Tx } from './db';
import { sendOtpEmail, queueEmail } from './email';
import { env } from './env';
import { AppError } from './errors';
import { writesNow } from './notes';
import { getSetting } from './settings';
import { hashSetupCode, setupCodeHash } from './setup-code';
import { claimTeam, employeeSnapshot } from './teams';

export const OTP_MINUTES = 10;
const EMAIL_SIGN_IN = 'Signed in with an email code';
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 45;

export const normalizeEmail = (value: string) => value.trim().toLowerCase();
const emailInput = z.email('Enter a valid email address').transform(normalizeEmail);

/** Sliding-window limit. Returns silently when allowed and throws a readable error when not. */
export async function rateLimit(key: string, max: number, windowMinutes: number, message = 'Too many attempts. Wait a few minutes and try again.') {
  const since = new Date(Date.now() - windowMinutes * 60_000);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'rate:' + key}))`;
    if ((await tx.rateEvent.count({ where: { key, createdAt: { gt: since } } })) >= max) throw new AppError(message);
    await tx.rateEvent.create({ data: { key } });
  });
}

// Everyone in the office shares one public address, so IP limits are generous and per-email limits do the real work.
/** A whole office shares one address, and registering takes three or four requests. Guessing is stopped by the limits per code and per email. */
const limitByIp = (ip: string) => rateLimit(`ip:${ip}`, 2000, 10);

async function issueOtp(email: string, purpose: 'REGISTRATION' | 'LOGIN', name: string, payload?: unknown) {
  const code = randomOtp();
  const row = await db.$transaction(async (tx) => {
    await tx.otpCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
    return tx.otpCode.create({
      data: {
        email, purpose, codeHash: keyedHash('otp', `${purpose}:${email}:${code}`),
        expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000), payload: payload === undefined ? undefined : asJson(payload),
      },
    });
  });
  const sent = await sendOtpEmail(purpose, email, { code, name, minutes: OTP_MINUTES, otpId: row.id });
  if (!sent) throw new AppError('We could not send the email just now. Try again in a minute, or ask the event team for help.');
}

async function limitCodes(email: string, ip: string) {
  await limitByIp(ip);
  await rateLimit(`otp-gap:${email}`, 1, RESEND_SECONDS / 60, `A code was just requested. Wait ${RESEND_SECONDS} seconds before asking for another.`);
  await rateLimit(`otp:${email}`, 6, 30, 'Too many codes requested for this email. Try again in 30 minutes.');
}

/** Always resolves the same way for unknown addresses, so the form cannot be used to list who is registered. */
export async function requestLoginCode(rawEmail: string, ip: string) {
  const email = emailInput.parse(rawEmail);
  await limitCodes(email, ip);
  const user = await db.user.findUnique({ where: { email }, include: { employee: true } });
  if (!user?.active || (user.employee && !user.employee.active && user.role !== 'ADMIN')) return;
  await issueOtp(email, 'LOGIN', user.name);
}

const registrationInput = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(100),
  email: emailInput,
  teamName: z.string().trim().min(2, 'Enter your team name').max(80),
});

async function assertAllowedDomain(email: string) {
  const { allowedDomains } = await getSetting('event');
  if (!allowedDomains.includes(email.split('@')[1])) {
    throw new AppError(`Use your company email address (${allowedDomains.map((d) => '@' + d).join(', ')}).`);
  }
}

export async function requestRegistrationCode(raw: unknown, ip: string) {
  const input = registrationInput.parse(raw);
  await assertAllowedDomain(input.email);
  await limitCodes(input.email, ip);
  const employee = await db.employee.findUnique({ where: { email: input.email } });
  if (!employee?.active) return;
  if (employee.registeredAt) return issueOtp(input.email, 'LOGIN', employee.fullName);
  await issueOtp(input.email, 'REGISTRATION', input.fullName, input);
}

/** Team suggestions for the form. Discloses team names only, and only for rostered, unregistered addresses. */
export async function registrationHints(rawEmail: string, ip: string) {
  const parsed = emailInput.safeParse(rawEmail);
  if (!parsed.success) return { assigned: null, teams: [] as string[] };
  await limitByIp(ip);
  const employee = await db.employee.findUnique({
    where: { email: parsed.data },
    include: { team: true, department: { include: { teams: { where: { archived: false }, orderBy: { name: 'asc' } } } } },
  });
  if (!employee?.active || employee.registeredAt) return { assigned: null, teams: [] as string[] };
  return { assigned: employee.team?.name ?? null, teams: employee.department?.teams.map((t) => t.name) ?? [] };
}

async function consumeOtp(email: string, purposes: OtpPurpose[], code: string) {
  const wrong = new AppError('That code is not right, or it has expired. Check the latest email or request a new code.');
  const row = await db.otpCode.findFirst({
    where: { email, purpose: { in: purposes }, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
  });
  if (!row) throw wrong;
  // Count the attempt first, atomically, so parallel guesses cannot exceed the limit.
  const counted = await db.otpCode.updateMany({
    where: { id: row.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } },
  });
  if (!counted.count) throw new AppError('Too many wrong attempts for this code. Request a new one.');
  if (!safeEqual(row.codeHash, keyedHash('otp', `${row.purpose}:${email}:${code}`))) throw wrong;
  const used = await db.otpCode.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (!used.count) throw wrong;
  return row;
}

export type SessionUser = { id: string; name: string; role: 'ADMIN' | 'EMPLOYEE'; canReviewFeedback: boolean; employeeId: string | null };

export async function createSession(client: Db, user: { id: string; role: string }) {
  const token = randomToken();
  const hours = user.role === 'ADMIN' ? 12 : 24 * 7;
  const expiresAt = new Date(Date.now() + hours * 3_600_000);
  await client.session.create({ data: { tokenHash: keyedHash('session', token), userId: user.id, expiresAt } });
  await client.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return { token, expiresAt };
}

export async function verifyCode(rawEmail: string, code: string, ip: string) {
  const email = emailInput.parse(rawEmail);
  await limitByIp(ip);
  if (!/^\d{6}$/.test(code.trim())) throw new AppError('Enter the 6-digit code from the email.');
  const otp = await consumeOtp(email, ['LOGIN', 'REGISTRATION'], code.trim());
  return db.$transaction(async (tx) => {
    const user = otp.purpose === 'REGISTRATION' ? await completeRegistration(tx, registrationInput.parse(otp.payload)) : await tx.user.findUnique({ where: { email }, include: { employee: true } });
    if (!user?.active || (user.role !== 'ADMIN' && !user.employee?.active)) throw new AppError('This account is not active. Ask the event team for help.');
    await log(tx, { id: user.id, name: user.name }, { action: 'auth.signed_in', summary: EMAIL_SIGN_IN, employeeId: user.employeeId, entity: ['User', user.id] });
    return { ...(await createSession(tx, user)), role: user.role };
  });
}

async function completeRegistration(tx: Tx, input: z.infer<typeof registrationInput>) {
  await tx.$queryRaw`SELECT id FROM "Employee" WHERE email = ${input.email} FOR UPDATE`;
  const employee = await tx.employee.findUnique({ where: { email: input.email } });
  if (!employee?.active) throw new AppError('This email is not on the event roster. Ask the event team to add you.');
  const before = await employeeSnapshot(tx, employee.id);
  await tx.employee.update({ where: { id: employee.id }, data: { fullName: input.fullName, registeredAt: employee.registeredAt ?? new Date() } });
  // An admin who is also on the roster keeps their role.
  const user = await tx.user.upsert({
    where: { email: input.email },
    update: { employeeId: employee.id, name: input.fullName, active: true },
    create: { email: input.email, name: input.fullName, employeeId: employee.id },
    include: { employee: true },
  });
  const actor: Actor = { id: user.id, name: user.name };
  const team = await claimTeam(tx, actor, employee.id, input.teamName);
  await log(tx, actor, {
    action: 'employee.registered', summary: team.pending ? `Registered and asked to join “${input.teamName}”` : `Registered in ${team.name}`,
    employeeId: employee.id, entity: ['Employee', employee.id], before, after: await employeeSnapshot(tx, employee.id),
  });
  if (!(await writesNow(tx, employee.id))) await queueEmail(tx, 'registration_confirmed', { key: `registered:${employee.id}`, employeeId: employee.id });
  return user;
}

export async function readSession(token: string): Promise<SessionUser | null> {
  const session = await db.session.findUnique({ where: { tokenHash: keyedHash('session', token) }, include: { user: { include: { employee: true } } } });
  if (!session || session.expiresAt < new Date()) return null;
  const { user } = session;
  if (!user.active || (user.role !== 'ADMIN' && !user.employee?.active)) return null;
  return {
    id: user.id, name: user.name, role: user.role, canReviewFeedback: user.role === 'ADMIN' && user.canReviewFeedback,
    employeeId: user.employee?.active ? user.employeeId : null,
  };
}

export const endSession = (token: string) => db.session.deleteMany({ where: { tokenHash: keyedHash('session', token) } });

// ── Admin access ──

/** Give someone admin access, linking their roster entry if they have registered. */
async function grantAdmin(tx: Tx, email: string, name: string) {
  const employee = await tx.employee.findUnique({ where: { email } });
  return tx.user.upsert({
    where: { email },
    update: { role: 'ADMIN', canReviewFeedback: true, active: true },
    create: { email, name, role: 'ADMIN', canReviewFeedback: true, employeeId: employee?.registeredAt ? employee.id : null },
  });
}

/** One-time sign-in link, created only from the server's own shell. Lets the first admin in before SMTP exists. */
export async function createAdminLink(rawEmail: string, name: string) {
  const email = emailInput.parse(rawEmail);
  const token = randomToken();
  await db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email } });
    const user = await grantAdmin(tx, email, name);
    await tx.otpCode.updateMany({ where: { email, purpose: 'ADMIN_LINK', consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.otpCode.create({ data: { email, purpose: 'ADMIN_LINK', codeHash: keyedHash('admin-link', token), expiresAt: new Date(Date.now() + 15 * 60_000) } });
    await log(tx, { name: 'Server console' }, {
      action: 'admin.bootstrap', summary: existing?.role === 'ADMIN' ? `Created a one-time admin link for ${user.name}` : `Made ${user.name} an admin`, entity: ['User', user.id],
    });
  });
  return `${env.appUrl}/admin-link#${token}`;
}

export async function redeemAdminLink(token: string, ip: string) {
  await limitByIp(ip);
  const used = await db.otpCode.updateManyAndReturn({
    where: { purpose: 'ADMIN_LINK', codeHash: keyedHash('admin-link', token), consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() },
  });
  if (!used.length) throw new AppError('This link has expired or was already used. Run npm run admin:bootstrap again for a new one.');
  const user = await db.user.findUniqueOrThrow({ where: { email: used[0].email } });
  if (!user.active || user.role !== 'ADMIN') throw new AppError('This account is not an active admin.');
  await log(db, { id: user.id, name: user.name }, { action: 'auth.signed_in', summary: 'Signed in with a one-time admin link', employeeId: user.employeeId, entity: ['User', user.id] });
  return createSession(db, user);
}

/** Open until someone, anyone, signs in with an emailed code. That proves email works, so nobody needs another way in. */
export async function setupCodeOpen() {
  if (!setupCodeHash()) return false;
  return !(await db.activity.findFirst({ where: { action: 'auth.signed_in', summary: EMAIL_SIGN_IN }, select: { id: true } }));
}

/** "anushka.rao@…" becomes "Anushka Rao". */
const nameFromEmail = (email: string) => email.split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(' ') || 'Admin';

/** Sign in as admin before email is set up. The first use creates the first admin; after that only existing admins can use it. */
export async function signInWithSetupCode(rawEmail: string, code: string, ip: string) {
  const email = emailInput.parse(rawEmail);
  await rateLimit(`setup-code:${ip}`, 10, 15);
  const expected = setupCodeHash();
  if (!expected || !safeEqual(hashSetupCode(code), expected)) throw new AppError('That setup code is not right. Check it and try again.');
  if (!(await setupCodeOpen())) throw new AppError('The setup code is switched off because email works now. Sign in with an emailed code.');
  await assertAllowedDomain(email);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admins'))`;
    const existing = await tx.user.findUnique({ where: { email } });
    const isAdmin = existing?.role === 'ADMIN' && existing.active;
    if (!isAdmin && (await tx.user.count({ where: { role: 'ADMIN', active: true } }))) {
      throw new AppError('This site already has an admin. Use that admin’s email, or ask them to add you under Event Settings.');
    }
    const user = isAdmin ? existing : await grantAdmin(tx, email, nameFromEmail(email));
    if (!isAdmin) await log(tx, { name: 'Setup code' }, { action: 'admin.bootstrap', summary: `Made ${user.name} the first admin`, entity: ['User', user.id] });
    await log(tx, { id: user.id, name: user.name }, { action: 'auth.signed_in', summary: 'Signed in with the admin setup code', employeeId: user.employeeId, entity: ['User', user.id] });
    return createSession(tx, user);
  });
}

export async function saveAdmin(actor: Actor, raw: { email: string; name: string; canReviewFeedback: boolean; active: boolean }) {
  const email = emailInput.parse(raw.email);
  await assertAllowedDomain(email);
  const name = z.string().trim().min(2, 'Enter a name').max(100).parse(raw.name);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admins'))`;
    const before = await tx.user.findUnique({ where: { email }, include: { employee: true } });
    const role = raw.active ? 'ADMIN' : 'EMPLOYEE';
    if (!raw.active) {
      if (before?.id === actor.id) throw new AppError('You cannot remove your own admin access.');
      const others = await tx.user.count({ where: { role: 'ADMIN', active: true, email: { not: email } } });
      if (!others) throw new AppError('Keep at least one active admin.');
    }
    const user = await tx.user.upsert({
      where: { email },
      // Someone without a roster entry has nothing left to sign in to once admin access ends.
      update: { role, canReviewFeedback: raw.active && raw.canReviewFeedback, name, active: raw.active || !!before?.employeeId },
      create: { email, name, role, canReviewFeedback: raw.canReviewFeedback },
    });
    if (!raw.active) await tx.session.deleteMany({ where: { userId: user.id } });
    await log(tx, actor, {
      action: 'admin.access', summary: raw.active ? `Saved admin access for ${name}` : `Removed admin access for ${name}`, employeeId: user.employeeId, entity: ['User', user.id],
      before: before && { role: before.role, canReviewFeedback: before.canReviewFeedback }, after: { role: user.role, canReviewFeedback: user.canReviewFeedback },
    });
  });
}
