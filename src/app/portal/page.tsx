import { ArrowDown, ArrowRight, Check } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Countdown } from '@/components/portal/countdown';
import { Orbit } from '@/components/portal/orbit';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { formatWhen } from '@/lib/dates';
import { shirtChoices, STATUS_LABEL } from '@/server/orders';
import { portalState, shirtArt, type PortalState } from '@/server/portal';
import { requireEmployee } from '@/server/session';

type Hero = { title: string; lead: string; body: ReactNode; action?: ReactNode; words: string };
const Go = ({ href, children }: { href: string; children: ReactNode }) => <Link className="btn btn-primary btn-hero" href={href}>{children}<ArrowRight className="size-5" aria-hidden /></Link>;

function hero(s: PortalState, first: string): Hero {
  const tz = s.event.timezone;
  const closes = s.event.selectionDeadline ? ` by ${formatWhen(s.event.selectionDeadline, tz)}` : '';
  if (s.turn?.status === 'OPEN') {
    const to = s.turn.recipient.fullName;
    return {
      title: 'Your turn', lead: `Give feedback to ${to}.`, words: `Say something good about ${to.split(' ')[0]}`,
      body: <>Due {formatWhen(s.turn.deadlineAt, tz)} · <Countdown to={s.turn.deadlineAt!.toISOString()} /></>, action: <Go href="/portal/feedback">Write feedback</Go>,
    };
  }
  if (s.current && s.order) {
    return {
      title: 'Great pick', lead: `Design ${s.current.designSlot}, size ${s.current.size}, ${s.current.colourName}.`, words: `Made for ${first}`,
      body: `Order ${s.order.reference} is ${STATUS_LABEL[s.order.status].toLowerCase()}.${s.window.open ? ` You can still change it${closes}.` : ''}`,
      action: <><Go href="/portal/reveal">Watch the reveal</Go>{s.window.open && <Link className="btn btn-quiet btn-hero" href="/portal/designs">Change my choice</Link>}</>,
    };
  }
  if (s.designs) {
    return {
      title: 'Pick your shirt', lead: 'Your three designs are ready.', words: 'Pick one of three', body: s.window.open ? `Choose one${closes || ' when you’re ready'}.` : s.window.reason,
      action: s.window.open ? <Go href="/portal/designs">See my designs</Go> : undefined,
    };
  }
  if (s.turn?.chain.status === 'COMPLETE') return { title: 'Circle complete', lead: 'Your designs are being made.', words: 'Good words are on their way', body: 'We’re turning the words written about you into three T-shirts. You’ll get an email when they’re ready.' };
  if (s.turn) {
    const open = s.turn.chain.turns.find((t) => t.status === 'OPEN');
    const mine = s.turn.status === 'SUBMITTED';
    return {
      title: mine ? 'Thank you' : 'You’re in line', lead: mine ? 'Your feedback is in.' : `You’ll give feedback to ${s.turn.recipient.fullName}.`, words: open ? `${open.author.fullName.split(' ')[0]} is writing now` : 'Next turn opens soon',
      body: open ? `${open.author.fullName} is writing now. ${mine ? 'We’ll email you when the circle is complete.' : 'We’ll email you when your turn opens.'}` : 'The next turn opens shortly.',
    };
  }
  if (s.employee.teamRequests.length) return { title: 'You’re in', lead: 'Your team is being confirmed.', words: `Welcome ${first}`, body: `The event team is reviewing your request to join “${s.employee.teamRequests[0].requestedName}”.` };
  if (s.gathering) return { title: 'You’re in', lead: s.gathering.lead, words: s.gathering.words ?? `Welcome ${first}`, body: s.gathering.body };
  return { title: 'You’re in', lead: 'You’re registered.', words: `Welcome ${first}`, body: 'Your feedback chain hasn’t started yet. We’ll email you when it’s your turn.' };
}

/** Until they choose, show designs on a light shirt, which stands out best here. */
async function showColour() {
  const { colours } = await shirtChoices();
  return colours.list.find((c) => c.tone === 'LIGHT') ?? colours.list[0];
}

const STATUS = { PENDING: 'Waiting', OPEN: 'Writing now', SUBMITTED: 'Done', CANCELLED: '' } as const;

export default async function PortalHome() {
  const user = await requireEmployee();
  const s = await portalState(user.employeeId);
  const first = user.name.split(' ')[0];
  const { title, lead, body, action, words } = hero(s, first);
  const tz = s.event.timezone;
  const when = (at: Date | null | undefined) => (at ? formatWhen(at, tz, false) : null);
  const complete = s.turn?.chain.status === 'COMPLETE';
  const steps = [
    { label: 'Registered', done: true, at: when(s.employee.registeredAt) },
    { label: 'Feedback given', done: s.turn?.status === 'SUBMITTED', at: when(s.turn?.submittedAt) },
    { label: 'Circle complete', done: complete, at: when(complete ? s.turn?.chain.completedAt : null) },
    { label: 'Designs ready', done: !!s.designs, at: when(s.designs && s.employee.designSet?.releasedAt) },
    { label: 'T-shirt chosen', done: !!s.order, at: when(s.current?.submittedAt) },
    { label: 'In your hands', done: s.order?.status === 'HANDED_OVER', at: null },
  ];
  const next = steps.findIndex((x) => !x.done);

  // Their own shirt once there is one, otherwise a blank with room for the words.
  const mine = s.current
    ? await shirtArt(s.current.designRevisionId, { hex: s.current.colourHex, tone: s.current.tone })
    : s.designs?.length ? await shirtArt(s.designs[0].revisionId, await showColour()) : null;
  const shirt = mine ? { art: mine.art, colour: mine.colour } : {};

  return (
    <>
      <section className="grid items-center gap-x-8 md:min-h-[calc(100svh-12rem)] md:grid-cols-[1.02fr_1fr]">
        <ShirtSlot {...shirt} words={words} flat={mine?.mockups.front} className="h-[42svh] min-h-52 md:order-last md:h-[min(74svh,48rem)]" />
        <div className="drift relative">
          <h1 className="!font-normal !tracking-normal">
            <span className="poster words-in block !text-[clamp(3.9rem,min(17.5vw,21svh),6.5rem)] md:!text-[clamp(5rem,min(9.6vw,21svh),10.5rem)]">{title}</span>
            <span className="rise mt-4 block !text-[clamp(1.35rem,1rem+1.5vw,2.1rem)] !font-bold !leading-tight !tracking-tight [animation-delay:0.15s]">{lead}</span>
          </h1>
          <p className="rise mt-3 max-w-lg text-[1.075rem] text-muted [animation-delay:0.25s]">{body}</p>
          {action && <div className="rise mt-7 flex flex-wrap gap-3 [animation-delay:0.35s]">{action}</div>}
          <p className="rise mt-10 hidden items-center gap-2 text-[0.95rem] text-muted [animation-delay:0.6s] md:flex"><ArrowDown className="size-4" aria-hidden />Scroll to follow the words</p>
        </div>
      </section>

      {s.turn && (
        <section className="mt-24 grid items-center gap-x-12 gap-y-10 md:mt-40 lg:grid-cols-[1.25fr_1fr]" aria-labelledby="circle-title">
          <div className="lg:order-last">
            <h2 id="circle-title" className="poster !text-[clamp(2.9rem,1.6rem+4.4vw,5.25rem)] !font-normal">{s.turn.chain.team.name}</h2>
            <p className="mt-3 max-w-md text-muted">Everyone writes to one teammate and hears from another, so the words go all the way round.</p>
            <ol className="mt-6" aria-label={`${s.turn.chain.team.name} feedback chain`}>
              {s.turn.chain.turns.map((t, i, all) => {
                const to = all[(i + 1) % all.length].author;
                const you = t.authorId === user.employeeId;
                return (
                  <li key={t.id} className="flex items-center justify-between gap-4 border-t border-line py-3.5">
                    <span className="min-w-0"><span className="font-bold">{you ? 'You' : t.author.fullName}</span> <span className="text-muted">to</span> {to.id === user.employeeId ? 'you' : to.fullName}</span>
                    <span className={`flex shrink-0 items-center gap-1.5 text-[0.95rem] font-semibold ${t.status === 'SUBMITTED' ? 'text-ok' : t.status === 'OPEN' ? 'text-accent' : 'text-muted'}`}>{t.status === 'SUBMITTED' && <Check className="size-4" strokeWidth={3} aria-hidden />}{STATUS[t.status]}</span>
                  </li>
                );
              })}
            </ol>
          </div>
          <Orbit me={user.employeeId} turns={s.turn.chain.turns.map((t) => ({ id: t.id, authorId: t.authorId, name: t.author.fullName, status: t.status as 'PENDING' | 'OPEN' | 'SUBMITTED' }))} />
        </section>
      )}

      {s.gathering && s.gathering.people.length > 1 && (
        <section className="mt-24 grid items-center gap-x-12 gap-y-10 md:mt-40 lg:grid-cols-[1.25fr_1fr]" aria-labelledby="team-title">
          <div className="lg:order-last">
            <h2 id="team-title" className="poster !text-[clamp(2.9rem,1.6rem+4.4vw,5.25rem)] !font-normal">{s.gathering.team}</h2>
            <p className="mt-3 max-w-md text-muted">This is your circle. Everyone in it will write to one teammate and hear from another.</p>
            <ol className="mt-6" aria-label={`Who has registered in ${s.gathering.team}`}>
              {s.gathering.people.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-4 border-t border-line py-3.5">
                  <span className="min-w-0 font-bold">{p.id === user.employeeId ? 'You' : p.name}</span>
                  <span className={`flex shrink-0 items-center gap-1.5 text-[0.95rem] font-semibold ${p.registered ? 'text-ok' : 'text-muted'}`}>{p.registered && <Check className="size-4" strokeWidth={3} aria-hidden />}{p.registered ? 'Registered' : 'Not registered yet'}</span>
                </li>
              ))}
            </ol>
          </div>
          <Orbit me={user.employeeId} turns={s.gathering.people.map((p) => ({ id: p.id, authorId: p.id, name: p.name, status: p.registered ? 'SUBMITTED' : 'PENDING' }))} captions={['have registered', 'everyone is here']} />
        </section>
      )}

      <section className="mt-28 md:mt-44" aria-label="Your progress">
        <ol>
          {steps.map((step, i) => (
            <li key={step.label} aria-current={i === next ? 'step' : undefined} className="overflow-hidden border-t border-line py-4 md:py-5">
              <div className="from-left flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <span className={`poster text-[clamp(2.35rem,1.1rem+5.4vw,5.75rem)] ${step.done ? 'text-accent' : i === next ? 'text-ink' : 'text-[color-mix(in_srgb,var(--muted)_42%,var(--bg))]'}`}>{step.label}</span>
                <span className={`text-[1.02rem] font-semibold ${step.done ? 'text-ink' : 'text-muted'}`}>{step.done ? (step.at ?? 'Done') : i === next ? 'Next' : 'Later'}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-24 grid items-center gap-x-10 md:mt-40 md:min-h-[84svh] md:grid-cols-2" aria-labelledby="back-title">
        <ShirtSlot {...shirt} view="back" flat={mine?.mockups.back} className="h-[46svh] min-h-72 md:h-[min(80svh,52rem)]" />
        <div className="lift">
          <h2 id="back-title" className="poster !text-[clamp(3.3rem,1.8rem+5.6vw,7rem)] !font-normal">{s.order ? 'Worn well' : s.designs ? 'Turn it round' : 'Good words go here'}</h2>
          <p className="mt-4 max-w-md text-[1.075rem] text-muted">
            {s.order ? 'A teammate’s words, on your back. Play the full reveal as often as you like.' : s.designs ? 'This is design 1. There are two more to compare before you decide.' : 'What a teammate writes about you is printed across the back. You’ll choose from three designs, then your size and colour.'}
          </p>
          {s.order ? <div className="mt-7"><Go href="/portal/reveal">Play my reveal</Go></div> : s.designs && s.window.open ? <div className="mt-7"><Go href="/portal/designs">Compare all three</Go></div> : s.turn?.status === 'OPEN' ? <div className="mt-7"><Go href="/portal/feedback">Write feedback</Go></div> : null}
        </div>
      </section>
    </>
  );
}
