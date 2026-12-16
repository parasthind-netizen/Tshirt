import nodemailer from 'nodemailer';
import { formatWhen } from '@/lib/dates';
import { bannersFit, TEMPLATES, isOtp, renderEmail, templateProblems, type TemplateKey, type Vars } from '@/lib/email-templates';
import { explainMailError } from '@/lib/mail-errors';
import type { Settings } from '@/lib/settings-schema';
import { diff, log, SYSTEM, type Actor } from './activity';
import { decryptSecret } from './crypto';
import { db, type Db } from './db';
import { env } from './env';
import { AppError } from './errors';
import { emailLogo, inlineImages } from './email-images';
import { getSetting } from './settings';

type Smtp = { host: string; port: number; tls: 'none' | 'starttls' | 'tls'; username: string; password: string; from: { name: string; address: string } };
export type MailMode = 'catcher' | 'saved' | 'environment' | 'none';

export function mailMode(smtp: Settings['smtp']): MailMode {
  if (env.mailCatcherUrl) return 'catcher';
  if (smtp.host && smtp.fromAddress) return 'saved';
  return process.env.SMTP_HOST && process.env.SMTP_FROM_ADDRESS ? 'environment' : 'none';
}

function resolveSmtp(smtp: Settings['smtp']): Smtp | null {
  switch (mailMode(smtp)) {
    case 'catcher': {
      const url = new URL(env.mailCatcherUrl);
      return { host: url.hostname, port: Number(url.port || 1025), tls: 'none', username: '', password: '', from: { name: smtp.fromName, address: smtp.fromAddress || 'events@localhost.test' } };
    }
    case 'saved': {
      let password = '';
      if (smtp.passwordEnc) {
        try {
          password = decryptSecret(smtp.passwordEnc);
        } catch {
          throw new AppError('The saved SMTP credential cannot be read because APP_SECRET changed. Enter the credential again.');
        }
      }
      return { host: smtp.host, port: smtp.port, tls: smtp.tls, username: smtp.username, password, from: { name: smtp.fromName, address: smtp.fromAddress } };
    }
    case 'environment': {
      const e = process.env;
      const tls = e.SMTP_TLS === 'tls' || e.SMTP_TLS === 'none' ? e.SMTP_TLS : 'starttls';
      return { host: e.SMTP_HOST!, port: Number(e.SMTP_PORT || 587), tls, username: e.SMTP_USERNAME ?? '', password: e.SMTP_PASSWORD ?? '', from: { name: e.SMTP_FROM_NAME || 'Techsara Events', address: e.SMTP_FROM_ADDRESS! } };
    }
    default:
      return null;
  }
}

type Outgoing = { id: string; to: string; subject: string; html: string; text: string };

const connection = (config: Smtp) => ({
  // Nodemailer asks the network's DNS server about "localhost", which can time out. Use loopback directly.
  host: config.host === 'localhost' ? '127.0.0.1' : config.host, port: config.port, secure: config.tls === 'tls', requireTLS: config.tls === 'starttls', ignoreTLS: config.tls === 'none',
  auth: config.username ? { user: config.username, pass: config.password } : undefined,
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
});
const letter = async (config: Smtp, mail: Outgoing) => ({
  from: config.from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text, attachments: await inlineImages(mail.html),
  // Stable per message, so a provider can recognise a repeat of the same email.
  messageId: `<${mail.id}@${config.from.address.split('@')[1] ?? 'localhost'}>`,
});

async function transmit(config: Smtp, mail: Outgoing) {
  const transport = nodemailer.createTransport(connection(config));
  try {
    await transport.sendMail(await letter(config, mail));
  } finally {
    transport.close();
  }
}

/**
 * Codes go out over a few connections that stay open, and wait in line for them. When a whole company signs in
 * together, one connection and one login per code would make a provider such as Google turn people away.
 */
const openLine = (config: Smtp) => nodemailer.createTransport({ ...connection(config), pool: true, maxConnections: 4 });
// Kept on globalThis because the website may load this file once per page, and they must share one line.
const shared = globalThis as unknown as { __codeLine?: { config: string; transport: ReturnType<typeof openLine> } };
function codeLine(config: Smtp) {
  const key = JSON.stringify(config);
  if (shared.__codeLine?.config !== key) {
    shared.__codeLine?.transport.close();
    shared.__codeLine = { config: key, transport: openLine(config) };
  }
  return shared.__codeLine.transport;
}

/** The server is busy, or the connection was lost before it had the message. Both are worth another try. */
const passing = ({ responseCode, code, command }: { responseCode?: number; code?: string; command?: string }) =>
  responseCode ? responseCode >= 400 && responseCode < 500 : command !== 'DATA' && ['ECONNECTION', 'ESOCKET', 'ECONNRESET'].includes(code ?? '');

async function transmitCode(config: Smtp, mail: Outgoing) {
  // Cloudflare stops waiting after 100 seconds, so give up before that with an answer people can read.
  const message = { ...(await letter(config, mail)), signal: AbortSignal.timeout(80_000) };
  for (const pause of [2000, 5000, 0]) {
    try {
      return await codeLine(config).sendMail(message);
    } catch (error) {
      if (!pause || !passing(error as Parameters<typeof passing>[0])) throw error;
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}

/** Server replies can echo a login, so credentials are stripped before an error is stored or shown. */
function describe(error: unknown, config?: Smtp | null) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of [config?.password, config?.username]) {
    if (secret) for (const form of [secret, Buffer.from(secret).toString('base64')]) message = message.replaceAll(form, '••••');
  }
  return explainMailError(message, (error as { code?: string } | null)?.code, config ?? undefined);
}

export async function getTemplate(key: TemplateKey, client: Db = db) {
  const saved = await client.emailTemplate.findUnique({ where: { key } });
  const { subject, body } = TEMPLATES[key];
  return { key, subject: saved?.subject ?? subject, body: saved?.body ?? body, enabled: isOtp(key) ? true : (saved?.enabled ?? !TEMPLATES[key].off) };
}

export async function saveTemplate(actor: Actor, input: { key: TemplateKey; subject: string; body: string; enabled: boolean }) {
  if (!Object.hasOwn(TEMPLATES, input.key)) throw new AppError('Unknown template.');
  const problems = templateProblems(input.key, input.subject, input.body);
  if (problems.length) throw new AppError(problems.join(' '));
  if (input.subject.length > 200 || input.body.length > 10_000) throw new AppError('This template is too long.');
  const before = await getTemplate(input.key);
  const after = { key: input.key, subject: input.subject, body: input.body, enabled: isOtp(input.key) ? true : input.enabled };
  const { key, ...data } = after;
  await db.$transaction(async (tx) => {
    await tx.emailTemplate.upsert({ where: { key }, update: data, create: { key, ...data } });
    const change = diff(before, after);
    if (change.changed) await log(tx, actor, { action: 'settings.email_template', summary: `Edited the “${TEMPLATES[key].label}” email`, entity: ['EmailTemplate', key], before: change.before, after: change.after });
  });
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** Codes are sent while the person waits: no toggle, no place in the event email queue, and no stored copy of the code. */
export async function sendOtpEmail(purpose: 'REGISTRATION' | 'LOGIN', email: string, otp: { code: string; name: string; minutes: number; otpId: string }) {
  const key: TemplateKey = purpose === 'REGISTRATION' ? 'registration_otp' : 'login_otp';
  const [event, smtp, template] = await Promise.all([getSetting('event'), getSetting('smtp'), getTemplate(key)]);
  const vars = { first_name: firstName(otp.name), event_title: event.title, site_url: env.appUrl, code_minutes: String(otp.minutes) };
  const mail = renderEmail(template, { ...vars, code: otp.code }, event, { logo: await emailLogo() });
  let config: Smtp | null = null;
  let failure: string | null = null;
  try {
    config = resolveSmtp(smtp);
    if (!config) throw new AppError('No email server is configured.');
    await transmitCode(config, { id: otp.otpId, to: email, ...mail });
  } catch (error) {
    failure = describe(error, config).replaceAll(otp.code, '••••••');
  }
  const employee = await db.employee.findUnique({ where: { email }, select: { id: true } });
  await db.emailMessage.create({
    data: {
      dedupeKey: `otp:${otp.otpId}`, templateKey: key, toEmail: email, employeeId: employee?.id, subject: renderEmail(template, { ...vars, code: '••••••' }).subject,
      status: failure ? 'FAILED' : 'SENT', attempts: 1, lastError: failure, sentAt: failure ? null : new Date(),
    },
  });
  await log(db, SYSTEM, { action: failure ? 'email.failed' : 'email.sent', summary: `${failure ? 'Could not send' : 'Sent'} “${TEMPLATES[key].label}”`, employeeId: employee?.id });
  return !failure;
}

type QueueOptions = {
  key: string; employeeId?: string; to?: { email: string; name: string }; vars?: Vars;
  /** A banner made from this person's own shirts, instead of the stock one. See email-images.ts. */
  shirts?: `order_${string}` | `designs_${string}`;
};

/** Queue an event email inside the caller's transaction. The dedupe key makes repeats a no-op. */
export async function queueEmail(client: Db, key: Exclude<TemplateKey, 'registration_otp' | 'login_otp'>, options: QueueOptions) {
  const event = await getSetting('event', client);
  const smtp = await getSetting('smtp', client);
  const template = await getTemplate(key, client);
  const employee = options.employeeId ? await client.employee.findUnique({ where: { id: options.employeeId }, include: { team: true } }) : null;
  const stock = TEMPLATES[key].banner;
  const to = options.to ?? (employee && { email: employee.email, name: employee.fullName });
  if (!to) return;
  const mail = renderEmail(template, {
    first_name: firstName(to.name), event_title: event.title, team_name: employee?.team?.name ?? 'your team', site_url: env.appUrl,
    selection_deadline: event.selectionDeadline ? formatWhen(event.selectionDeadline, event.timezone) : 'the closing date', ...options.vars,
  }, event, {
    logo: await emailLogo(client),
    banner: options.shirts ? { src: `cid:${options.shirts}`, alt: 'Your T-shirt' } : stock && bannersFit(event) ? { src: `cid:banner_${stock}`, alt: 'A T-shirt with a ribbon of words around it' } : null,
  });
  const off = !smtp.eventEmailsEnabled ? 'Event notifications are turned off' : !template.enabled ? 'This template is turned off' : null;
  await client.emailMessage.createMany({
    skipDuplicates: true,
    data: [{ dedupeKey: options.key, templateKey: key, toEmail: to.email, employeeId: employee?.id, subject: mail.subject, body: JSON.stringify({ html: mail.html, text: mail.text }), status: off ? 'SKIPPED' : 'QUEUED', lastError: off }],
  });
}

const BACKOFF_MINUTES = [1, 5, 15, 60];

/** Deliver due messages within the configured send rate. Safe to run from several workers at once. */
export async function deliverQueuedEmail() {
  // A worker that died mid-send leaves the outcome unknown. Surface it rather than risk a duplicate.
  await db.emailMessage.updateMany({
    where: { status: 'SENDING', lockedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
    data: { status: 'FAILED', lastError: 'Delivery was interrupted, so it may or may not have arrived. Use Retry to send it again.' },
  });
  let delivered = 0;
  for (;;) {
    const smtp = await getSetting('smtp');
    const recent = await db.emailMessage.count({ where: { sentAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent >= smtp.ratePerMinute) return delivered;
    const now = new Date();
    const [claimed] = await db.$queryRaw<{ id: string }[]>`
      UPDATE "EmailMessage" SET status = 'SENDING', "lockedAt" = ${now}, attempts = attempts + 1
      WHERE id = (SELECT id FROM "EmailMessage" WHERE status = 'QUEUED' AND "nextAttemptAt" <= ${now} ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id`;
    if (!claimed) return delivered;
    const message = await db.emailMessage.findUniqueOrThrow({ where: { id: claimed.id } });
    const label = TEMPLATES[message.templateKey as TemplateKey]?.label ?? message.templateKey;
    if (!smtp.eventEmailsEnabled) {
      await db.emailMessage.update({ where: { id: message.id }, data: { status: 'SKIPPED', lastError: 'Event notifications are turned off' } });
      continue;
    }
    let config: Smtp | null = null;
    try {
      config = resolveSmtp(smtp);
      if (!config) {
        // Not the message's fault: hold it without using up an attempt.
        await db.emailMessage.update({ where: { id: message.id }, data: { status: 'QUEUED', attempts: { decrement: 1 }, nextAttemptAt: new Date(Date.now() + 2 * 60_000), lastError: 'Waiting for an email server to be configured' } });
        continue;
      }
      await transmit(config, { id: message.id, to: message.toEmail, subject: message.subject, ...(JSON.parse(message.body ?? '{}') as { html: string; text: string }) });
    } catch (error) {
      // Losing the connection after the message body was sent means it may already be delivered.
      const uncertain = (error as { command?: string }).command === 'DATA' && ['ETIMEDOUT', 'ESOCKET', 'ECONNECTION'].includes((error as { code?: string }).code ?? '');
      const final = uncertain || message.attempts > BACKOFF_MINUTES.length;
      const reason = describe(error, config);
      await db.emailMessage.update({
        where: { id: message.id },
        data: { status: final ? 'FAILED' : 'QUEUED', lastError: reason, nextAttemptAt: new Date(Date.now() + (BACKOFF_MINUTES[message.attempts - 1] ?? 60) * 60_000) },
      });
      if (final) await log(db, SYSTEM, { action: 'email.failed', summary: `Could not send “${label}”`, employeeId: message.employeeId, entity: ['EmailMessage', message.id], after: { reason } });
      continue;
    }
    await db.emailMessage.update({ where: { id: message.id }, data: { status: 'SENT', sentAt: new Date(), lastError: null } });
    await log(db, SYSTEM, { action: 'email.sent', summary: `Sent “${label}”`, employeeId: message.employeeId, entity: ['EmailMessage', message.id] });
    delivered++;
  }
}

export async function retryEmail(actor: Actor, id: string) {
  const updated = await db.emailMessage.updateMany({ where: { id, status: 'FAILED', body: { not: null } }, data: { status: 'QUEUED', attempts: 0, nextAttemptAt: new Date() } });
  if (!updated.count) throw new AppError('Only failed event emails can be retried. People request new codes themselves.');
  const message = await db.emailMessage.findUniqueOrThrow({ where: { id } });
  await log(db, actor, { action: 'email.retried', summary: `Retried “${TEMPLATES[message.templateKey as TemplateKey]?.label ?? message.templateKey}”`, employeeId: message.employeeId, entity: ['EmailMessage', id] });
}

export async function sendTestEmail(actor: Actor, to: string) {
  const [smtp, event] = await Promise.all([getSetting('smtp'), getSetting('event')]);
  const config = resolveSmtp(smtp);
  if (!config) throw new AppError('Save the SMTP host and From address first.');
  const mail = renderEmail({ subject: 'Test email from {{event_title}}', body: '# It works\n\nThis is a test. If you can read it, the email settings are right, and this is how event emails will look.' }, { event_title: event.title }, event, { logo: await emailLogo(), banner: bannersFit(event) ? { src: 'cid:banner_welcome', alt: 'A T-shirt with a ribbon of words around it' } : null });
  try {
    await transmit(config, { id: `test-${Date.now()}`, to, ...mail });
  } catch (error) {
    throw new AppError(`Test email not sent. ${describe(error, config)}`);
  }
  await log(db, actor, { action: 'email.test', summary: 'Sent a test email' });
}
