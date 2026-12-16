import type { Metadata } from 'next';
import Link from 'next/link';
import { RetryEmail, SmtpPanel, TemplatePanel } from '@/components/admin/email-panels';
import { Empty, Notice, PageHead, Pill } from '@/components/ui/bits';
import type { EmailStatus, Prisma } from '@/generated/prisma/client';
import { formatWhen } from '@/lib/dates';
import { TEMPLATES, type TemplateKey } from '@/lib/email-templates';
import { db } from '@/server/db';
import { getTemplate, mailMode } from '@/server/email';
import { emailLogo } from '@/server/email-images';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Email & Templates' };
const TONE = { QUEUED: ['neutral', 'Queued'], SENDING: ['accent', 'Sending'], SENT: ['ok', 'Sent'], FAILED: ['bad', 'Failed'], SKIPPED: ['neutral', 'Not sent'] } as const;

export default async function EmailPage({ searchParams }: { searchParams: Promise<{ status?: string | string[] }> }) {
  const user = await requireAdmin();
  const { status } = await searchParams;
  const filter = typeof status === 'string' && Object.hasOwn(TONE, status) ? (status as EmailStatus) : null;
  const where: Prisma.EmailMessageWhereInput = filter ? { status: filter } : {};
  const [smtp, event, templates, messages, me] = await Promise.all([
    getSetting('smtp'), getSetting('event'), Promise.all((Object.keys(TEMPLATES) as TemplateKey[]).map((k) => getTemplate(k))),
    db.emailMessage.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100, include: { employee: { select: { id: true, fullName: true } } } }), db.user.findUniqueOrThrow({ where: { id: user.id } }),
  ]);
  const { passwordEnc, eventEmailsEnabled, ...form } = smtp;
  const mode = mailMode(smtp);
  const asset = await emailLogo();
  const logo = asset && { ...asset, src: `/api/logo?v=${asset.id}` };
  return (
    <>
      <PageHead title="Email & Templates">Sign-in and registration codes always send, even when event notifications are off.</PageHead>
      {mode === 'catcher' && <div className="mb-6"><Notice tone="accent" title="Test mode is on"><p className="text-muted">Every message goes to the local mail catcher. The settings below take effect once MAIL_CATCHER_URL is removed from the server’s environment.</p></Notice></div>}
      {mode === 'none' && <div className="mb-6"><Notice tone="bad" title="No email server is configured"><p>Nobody can sign in with a code until you save one.</p></Notice></div>}
      {mode === 'environment' && <div className="mb-6"><Notice tone="accent" title="Using the server’s environment settings"><p className="text-muted">Saving a host and From address here replaces them.</p></Notice></div>}
      <div className="grid items-start gap-6 xl:grid-cols-[25rem_minmax(0,1fr)]">
        <SmtpPanel initial={form} hasPassword={!!passwordEnc} eventsOn={eventEmailsEnabled} testTo={me.email} />
        <TemplatePanel templates={templates} theme={{ background: event.background, accent: event.accent, companyName: event.companyName }} eventTitle={event.title} logo={logo} />
      </div>
      <section id="log" className="mt-9 scroll-mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2>Delivery log</h2>
          <nav className="flex flex-wrap gap-1" aria-label="Filter the log">
            {[null, 'QUEUED', 'SENT', 'FAILED', 'SKIPPED'].map((s) => <Link key={s ?? 'all'} href={`/admin/email${s ? `?status=${s}` : ''}#log`} aria-current={s === filter ? 'page' : undefined} className={`btn btn-sm ${s === filter ? 'btn-quiet' : 'text-muted'}`}>{s ? TONE[s as EmailStatus][1] : 'All'}</Link>)}
          </nav>
        </div>
        <div className="glass">
          {messages.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Queued</th><th>Email</th><th>To</th><th>Result</th><th><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {messages.map((m) => (
                    <tr key={m.id}>
                      <td className="tabular whitespace-nowrap">{formatWhen(m.createdAt, event.timezone, false)}</td>
                      <td>{TEMPLATES[m.templateKey as TemplateKey]?.label ?? m.templateKey}<span className="block text-[0.875rem] text-muted">{m.subject}</span></td>
                      <td>{m.employee ? <Link className="hover:underline" href={`/admin/employees/${m.employee.id}`}>{m.employee.fullName}</Link> : null}<span className="block text-[0.875rem] text-muted">{m.toEmail}</span></td>
                      <td><Pill tone={TONE[m.status][0]}>{TONE[m.status][1]}</Pill>{m.lastError && <span className="mt-1 block max-w-xs text-[0.85rem] text-muted">{m.lastError}</span>}{m.status === 'QUEUED' && m.attempts > 0 && <span className="block text-[0.85rem] text-muted">Tried {m.attempts}×, next {formatWhen(m.nextAttemptAt, event.timezone, false)}</span>}</td>
                      <td className="text-right">{m.status === 'FAILED' && m.body && <RetryEmail id={m.id} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty title="No messages here" />}
        </div>
      </section>
    </>
  );
}
