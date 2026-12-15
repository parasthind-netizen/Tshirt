import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Timeline } from '@/components/admin/timeline';
import { Live } from '@/components/portal/live';
import { Notice, PageHead } from '@/components/ui/bits';
import { duration, formatWhen } from '@/lib/dates';
import { setupCodeOpen } from '@/server/auth';
import { db } from '@/server/db';
import { mailMode } from '@/server/email';
import { overview } from '@/server/overview';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Overview' };

const Row = ({ href, title, detail }: { href: string; title: string; detail: string }) => (
  <li>
    <Link href={href} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-[var(--glass-strong)]">
      <span><span className="block font-medium">{title}</span><span className="text-[0.9rem] text-muted">{detail}</span></span>
      <ArrowRight className="size-5 shrink-0 text-muted" aria-hidden />
    </Link>
  </li>
);

export default async function Overview() {
  await requireAdmin();
  const [o, event, smtp, branding, setupOpen, recent] = await Promise.all([
    overview(), getSetting('event'), getSetting('smtp'), getSetting('branding'), setupCodeOpen(), db.activity.findMany({ orderBy: { id: 'desc' }, take: 8, include: { employee: { select: { id: true, fullName: true } } } }),
  ]);
  const stats: [label: string, value: string | number, detail: string, href: string, attention?: boolean][] = [
    ['Registered', `${o.registered} of ${o.rostered}`, 'active employees', '/admin/employees?show=unregistered'],
    ['Feedback still to come', o.pendingTurns, o.overdue.length ? `${o.overdue.length} overdue` : 'none overdue', '/admin/chains', o.overdue.length > 0],
    ['Designs awaiting review', o.review, o.approved ? `${o.approved} approved, not released` : 'sets of three', '/admin/designs', o.review > 0],
    ['Yet to choose a shirt', o.waiting, 'designs released', '/admin/employees?show=unselected'],
    ['Orders ready to export', o.ready, o.revised ? `${o.revised} need a revised export` : `${o.orders} orders in total`, '/admin/orders', o.ready > 0],
  ];
  const mode = mailMode(smtp);
  const setup = [
    mode === 'none' && ['Set up email', 'Nobody else can sign in until an email server is saved. The admin setup code stays on until then.', '/admin/email'],
    setupOpen && mode !== 'none' && ['Sign in once with an emailed code', 'That switches off the admin setup code, which still works until then.', '/admin/email'],
    !branding.printLogoOnDarkId && !branding.printLogoOnLightId && ['Upload the print logo', 'Shirt fronts use a placeholder wordmark.', '/admin/branding'],
    !event.selectionDeadline && ['Set the order cutoff', 'Selections stay open until you choose a date.', '/admin/settings'],
    !o.rostered && ['Import your roster', 'Only people on the roster can register.', '/admin/employees'],
  ].filter(Boolean) as [string, string, string][];
  return (
    <>
      <Live seconds={30} />
      <PageHead title="Overview">{event.title}.{event.selectionDeadline && ` Selections close ${formatWhen(event.selectionDeadline, event.timezone)}.`}</PageHead>
      {mode === 'catcher' && <div className="mb-6"><Notice tone="accent" title="Test mode: no real email leaves this server"><p className="text-muted">Messages go to the local mail catcher because MAIL_CATCHER_URL is set.</p></Notice></div>}
      <ul className="glass grid divide-line max-sm:divide-y sm:grid-cols-2 lg:grid-cols-5 lg:divide-x">
        {stats.map(([label, value, detail, href, attention]) => (
          <li key={label}>
            <Link href={href} className="block h-full rounded-[18px] p-5 hover:bg-[var(--glass-strong)]">
              <span className="block text-[0.925rem] text-muted">{label}</span>
              <span className="tabular mt-1 block font-display text-3xl font-bold">{value}</span>
              <span className={`text-[0.875rem] ${attention ? 'text-warn' : 'text-muted'}`}>{detail}</span>
            </Link>
          </li>
        ))}
      </ul>
      {(o.overdue.length > 0 || o.requests > 0 || o.failedEmail > 0 || setup.length > 0) && (
        <section className="mt-9">
          <h2 className="mb-3">Needs attention</h2>
          <ul className="glass divide-y divide-line overflow-hidden">
            {o.overdue.map((t) => (
              <Row key={t.id} href={`/admin/chains/${t.chainId}`} title={`${t.author.fullName} is ${duration((Date.now() - t.deadlineAt!.getTime()) / 60_000)} overdue`} detail={`Feedback for ${t.recipient.fullName} in ${t.chain.team.name}. The chain is paused.`} />
            ))}
            {o.requests > 0 && <Row href="/admin/teams" title={`${o.requests} team request${o.requests > 1 ? 's' : ''} to review`} detail="New team names or changes to an assigned team." />}
            {o.failedEmail > 0 && <Row href="/admin/email#log" title={`${o.failedEmail} email${o.failedEmail > 1 ? 's' : ''} failed this week`} detail="Open the delivery log to see why and retry." />}
            {setup.map(([title, detail, href]) => <Row key={title} href={href} title={title} detail={detail} />)}
          </ul>
        </section>
      )}
      <section className="mt-9">
        <div className="mb-3 flex items-baseline justify-between"><h2>Latest activity</h2><Link className="link text-[0.925rem]" href="/admin/activity">See all</Link></div>
        <div className="glass"><Timeline entries={recent} tz={event.timezone} withPerson /></div>
      </section>
    </>
  );
}
