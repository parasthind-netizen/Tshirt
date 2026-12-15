import { Check } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChainRing } from '@/components/chain-ring';
import { Countdown } from '@/components/portal/countdown';
import { Live } from '@/components/portal/live';
import { formatWhen } from '@/lib/dates';
import { STATUS_LABEL } from '@/server/orders';
import { portalState, type PortalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';

function headline(s: PortalState): { title: string; body: ReactNode; action?: ReactNode } {
  const tz = s.event.timezone;
  const closes = s.event.selectionDeadline ? ` by ${formatWhen(s.event.selectionDeadline, tz)}` : '';
  if (s.turn?.status === 'OPEN') {
    return {
      title: `It’s your turn. Give feedback to ${s.turn.recipient.fullName}.`,
      body: <>Due {formatWhen(s.turn.deadlineAt, tz)} · <Countdown to={s.turn.deadlineAt!.toISOString()} /></>,
      action: <Link className="btn btn-primary" href="/portal/feedback">Write feedback</Link>,
    };
  }
  if (s.current && s.order) {
    return {
      title: `Design ${s.current.designSlot}, size ${s.current.size}, ${s.current.colourName}. Great pick.`,
      body: `Order ${s.order.reference} is ${STATUS_LABEL[s.order.status].toLowerCase()}.${s.window.open ? ` You can still change it${closes}.` : ''}`,
      action: <><Link className="btn btn-primary" href="/portal/reveal">Watch the reveal</Link>{s.window.open && <Link className="btn btn-quiet" href="/portal/designs">Change my choice</Link>}</>,
    };
  }
  if (s.designs) {
    return {
      title: 'Your three designs are ready.',
      body: s.window.open ? `Made from what a teammate wrote about you. Choose one${closes}.` : s.window.reason,
      action: s.window.open ? <Link className="btn btn-primary" href="/portal/designs">Choose my T-shirt</Link> : undefined,
    };
  }
  if (s.turn?.chain.status === 'COMPLETE') return { title: 'Circle complete. Your designs are being made.', body: 'We’re turning the words written about you into three T-shirts. You’ll get an email when they’re ready.' };
  if (s.turn) {
    const open = s.turn.chain.turns.find((t) => t.status === 'OPEN');
    const mine = s.turn.status === 'SUBMITTED';
    return {
      title: mine ? 'Thank you. Your feedback is in.' : `You’ll give feedback to ${s.turn.recipient.fullName}.`,
      body: open ? `${open.author.fullName} is writing now. ${mine ? 'We’ll email you when the circle is complete.' : 'We’ll email you when your turn opens.'}` : 'The next turn opens shortly.',
    };
  }
  if (s.employee.teamRequests.length) return { title: 'You’re registered. Your team is being confirmed.', body: `The event team is reviewing your request to join “${s.employee.teamRequests[0].requestedName}”.` };
  return { title: s.employee.team ? `You’re in ${s.employee.team.name}.` : 'You’re registered.', body: 'Your feedback chain hasn’t started yet. We’ll email you when it’s your turn.' };
}

export default async function PortalHome() {
  const user = await requireEmployee();
  const s = await portalState(user.employeeId);
  const { title, body, action } = headline(s);
  const steps = [
    { label: 'Registered', done: true },
    { label: 'Feedback given', done: s.turn?.status === 'SUBMITTED' },
    { label: 'Team circle complete', done: s.turn?.chain.status === 'COMPLETE' },
    { label: 'Designs ready', done: !!s.designs },
    { label: 'T-shirt chosen', done: !!s.order },
    { label: 'In your hands', done: s.order?.status === 'HANDED_OVER' },
  ];
  const next = steps.findIndex((x) => !x.done);
  return (
    <>
      <Live />
      <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
        <section className="rise">
          <h1 className="!text-[clamp(2rem,1.3rem+3vw,3.4rem)] !leading-[1.06] !tracking-[-0.025em]">{title}</h1>
          <p className="mt-5 max-w-lg text-lg text-muted">{body}</p>
          {action && <div className="mt-7 flex flex-wrap gap-3">{action}</div>}
        </section>
        {s.turn && (
          <section className="glass p-6 sm:p-8">
            <h2 className="mb-6 text-center">{s.turn.chain.team.name}</h2>
            <ChainRing
              me={user.employeeId} label={`${s.turn.chain.team.name} feedback chain`}
              turns={s.turn.chain.turns.map((t) => ({ id: t.id, authorId: t.authorId, name: t.author.fullName, status: t.status as 'PENDING' | 'OPEN' | 'SUBMITTED' }))}
            />
          </section>
        )}
      </div>
      <section className="mt-14" aria-label="Your progress">
        <ol className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
          {steps.map((step, i) => (
            <li key={step.label} aria-current={i === next ? 'step' : undefined} className={`border-t-2 pt-3 ${step.done ? 'border-accent' : i === next ? 'border-accent/50' : 'border-line text-muted'}`}>
              <span className="flex items-center gap-2 font-medium">{step.done && <Check className="size-4 text-ok" strokeWidth={3} aria-hidden />}{step.label}</span>
              <span className="text-[0.875rem] text-muted">{step.done ? 'Done' : i === next ? 'Next' : 'Later'}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
