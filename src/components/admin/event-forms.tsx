'use client';
import { Check, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { saveAdminAccess, saveEvent, saveFeedbackRules, savePrint, saveShirtOptions } from '@/app/actions/admin';
import { VoiceStatus } from '@/components/admin/voice-status';
import { Field, Notice } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';
import { contrast, HEX, luminance, TEXT_COLOUR } from '@/lib/colour';
import { accentReadable, THEMES, themeColours, type Theme } from '@/lib/theme';
import { duration, fromLocalInput, toLocalInput } from '@/lib/dates';
import type { Question, Settings } from '@/lib/settings-schema';
import type { VoiceState } from '@/server/voice';

const Panel = ({ title, hint, children, onSave, button = 'Save', pending }: { title: string; hint?: ReactNode; children: ReactNode; onSave: () => void; button?: string; pending: boolean }) => (
  <form className="glass p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
    <h2>{title}</h2>
    {hint && <div className="hint mt-1">{hint}</div>}
    <div className="mt-5 space-y-5">{children}</div>
    <button className="btn btn-primary mt-6" disabled={pending}>{button}</button>
  </form>
);
const numbers = (text: string) => text.split(/[,\s]+/).filter(Boolean).map(Number);

const same = (a: Theme, b: Theme) => a.background.toLowerCase() === b.background.toLowerCase() && a.accent.toLowerCase() === b.accent.toLowerCase();

/** A small copy of the site in these colours: a card, some text and a button. */
function ThemePreview({ theme }: { theme: Theme }) {
  const { ink, muted } = themeColours(theme);
  return (
    <div className="relative overflow-hidden rounded-2xl border p-4" style={{ background: theme.background, borderColor: `color-mix(in srgb, ${theme.accent} 25%, transparent)` }} aria-hidden>
      <div className="pointer-events-none absolute inset-x-0 -top-16 h-32 rounded-full blur-2xl" style={{ background: `color-mix(in srgb, ${theme.accent} 30%, transparent)` }} />
      <div className="relative rounded-xl border p-3.5" style={{ background: `color-mix(in srgb, ${theme.accent} 7%, transparent)`, borderColor: `color-mix(in srgb, ${theme.accent} 20%, transparent)` }}>
        <p className="poster text-[1.35rem] leading-none" style={{ color: ink }}>Choose your <span style={{ color: theme.accent }}>T-shirt</span></p>
        <p className="mt-1.5 text-[0.8rem]" style={{ color: muted }}>Three designs, made for you.</p>
        <div className="mt-3 flex items-center gap-2">
          <span className="rounded-full px-3.5 py-1.5 text-[0.78rem] font-bold" style={{ background: theme.accent, color: theme.background }}>Enter event</span>
          <span className="rounded-full border px-3 py-1.5 text-[0.78rem] font-semibold" style={{ color: ink, borderColor: `color-mix(in srgb, ${theme.accent} 30%, transparent)` }}>Later</span>
        </div>
      </div>
    </div>
  );
}

/** Ready-made colour pairs, one taken from the logo when it has a clear colour, and the colours themselves. */
function ThemePicker({ value, onChange, fromLogo }: { value: Theme; onChange: (t: Theme) => void; fromLogo: Theme | null }) {
  const choices = [...(fromLogo ? [{ id: 'logo', name: 'From your logo', ...fromLogo }] : []), ...THEMES];
  const valid = HEX.test(value.background) && HEX.test(value.accent);
  return (
    <div className="space-y-4">
      <div>
        <p className="label">Site colours</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Site colours">
          {choices.map((t) => {
            const on = valid && same(t, value);
            return (
              <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => onChange({ background: t.background, accent: t.accent })}
                className={`relative flex items-center gap-3 rounded-xl border p-2.5 text-left text-[0.9rem] font-semibold transition-colors ${on ? 'border-accent bg-[color-mix(in_srgb,var(--accent)_13%,transparent)]' : 'border-line hover:bg-[var(--glass-strong)]'}`}>
                <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-white/20" style={{ background: t.background }}>
                  <span className="size-4 rounded-full" style={{ background: t.accent, boxShadow: `0 0 12px ${t.accent}` }} />
                </span>
                <span className="min-w-0 leading-tight">{t.id === 'logo' && <Sparkles className="mr-1 inline size-3.5 text-accent" aria-hidden />}{t.name}</span>
                {on && <Check className="absolute right-2 top-2 size-3.5 text-accent" strokeWidth={3} aria-hidden />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-6">
        <Field label="Background">{(p) => <input {...p} type="color" className="input" value={value.background} onChange={(e) => onChange({ ...value, background: e.target.value })} />}</Field>
        <Field label="Accent">{(p) => <input {...p} type="color" className="input" value={value.accent} onChange={(e) => onChange({ ...value, accent: e.target.value })} />}</Field>
        <p className="hint mb-2 min-w-40 flex-1">Or pick your own. Text colours follow automatically.</p>
      </div>
      {valid && <ThemePreview theme={value} />}
      {valid && contrast(value.background, TEXT_COLOUR) < 10 && <Notice tone="warn"><p>Choose a darker background so text stays readable.</p></Notice>}
      {valid && contrast(value.background, TEXT_COLOUR) >= 10 && !accentReadable(value) && <Notice tone="warn"><p>Choose a lighter accent. Buttons print the background colour on it, so the two must stand apart.</p></Notice>}
    </div>
  );
}

export function EventIdentity({ event, voice, fromLogo = null }: { event: Settings['event']; voice: VoiceState; fromLogo?: Theme | null }) {
  const [form, setForm] = useState({ companyName: event.companyName, title: event.title, welcomeHeading: event.welcomeHeading, welcomeBody: event.welcomeBody, greeting: event.greeting, greetingAloud: event.greetingAloud, background: event.background, accent: event.accent });
  const { act, pending } = useAction();
  return (
    <Panel title="Event" pending={pending} button="Save event" onSave={() => act(() => saveEvent(form), { success: 'Event saved.' })}>
      <Field label="Company name" hint="Shown on the site, in the footer of every email, and on vendor files.">{(p) => <input {...p} className="input" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} maxLength={80} required />}</Field>
      <Field label="Event name">{(p) => <input {...p} className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} required />}</Field>
      <Field label="Welcome headline">{(p) => <input {...p} className="input" value={form.welcomeHeading} onChange={(e) => setForm({ ...form, welcomeHeading: e.target.value })} maxLength={100} required />}</Field>
      <Field label="Welcome text">{(p) => <textarea {...p} className="input" rows={4} value={form.welcomeBody} onChange={(e) => setForm({ ...form, welcomeBody: e.target.value })} maxLength={600} />}</Field>
      <Field label="What the welcome doll says" hint="{{first_name}}, {{company_name}} and {{event_title}} are filled in. A blank line starts a new, smaller paragraph. Leave it empty to hide the doll.">{(p) => <textarea {...p} className="input" rows={4} value={form.greeting} onChange={(e) => setForm({ ...form, greeting: e.target.value })} maxLength={300} />}</Field>
      <label className="!mt-3 flex items-start gap-3"><input type="checkbox" className="check mt-0.5" checked={form.greetingAloud} onChange={(e) => setForm({ ...form, greetingAloud: e.target.checked })} /><span>She says it aloud<span className="hint block">Once, after each person signs in.</span></span></label>
      {event.greetingAloud && event.greeting && <VoiceStatus voice={voice} className="!mt-3" />}
      <ThemePicker value={{ background: form.background, accent: form.accent }} onChange={(t) => setForm({ ...form, ...t })} fromLogo={fromLogo} />
    </Panel>
  );
}

export function DatesForm({ event, orders }: { event: Settings['event']; orders: number }) {
  const [tz, setTz] = useState(event.timezone);
  const [form, setForm] = useState({ startsAt: toLocalInput(event.startsAt, tz), endsAt: toLocalInput(event.endsAt, tz), selectionDeadline: toLocalInput(event.selectionDeadline, tz) });
  const { act, pending } = useAction();
  const zones = [...new Set(['Asia/Kolkata', ...Intl.supportedValuesOf('timeZone')])];
  const date = (key: keyof typeof form, label: string, hint?: string) => <Field label={label} hint={hint}>{(p) => <input {...p} type="datetime-local" className="input" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}</Field>;
  return (
    <Panel title="Dates" pending={pending} button="Save dates" onSave={() => act(() => saveEvent({ timezone: tz, startsAt: fromLocalInput(form.startsAt, tz), endsAt: fromLocalInput(form.endsAt, tz), selectionDeadline: fromLocalInput(form.selectionDeadline, tz) }), { success: 'Dates saved.' })}>
      <div className="grid gap-5 sm:grid-cols-2">{date('startsAt', 'Event starts', 'Invitation emails go out then, if you switch them on under Email & Templates.')}{date('endsAt', 'Event ends')}</div>
      {date('selectionDeadline', 'T-shirt order cutoff', `Employees can change their shirt until then.${orders ? ` ${orders} submitted ${orders === 1 ? 'order is' : 'orders are'} kept either way.` : ''}`)}
      <Field label="Time zone">{(p) => <select {...p} className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</select>}</Field>
    </Panel>
  );
}

export function DomainsForm({ domains }: { domains: string[] }) {
  const [text, setText] = useState(domains.join('\n'));
  const { act, pending } = useAction();
  return (
    <Panel title="Allowed email domains" hint="Only these addresses can be imported or registered." pending={pending} button="Save domains" onSave={() => act(() => saveEvent({ allowedDomains: text.split(/[\s,]+/).map((d) => d.replace(/^@/, '').toLowerCase()).filter(Boolean) }), { success: 'Domains saved.' })}>
      <Field label="One domain per line" hint="Removing a domain stops new registrations. People already registered can still sign in.">{(p) => <textarea {...p} className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
    </Panel>
  );
}

const ROLES = { headline: 'Main line on the shirt', strength: 'Strength', example: 'Supporting excerpt', none: 'Not used on the shirt' } as const;

export function FeedbackRules({ initial, activeChains, chains }: { initial: Settings['feedback']; activeChains: number; chains: boolean }) {
  const [questions, setQuestions] = useState(initial.questions);
  const [hours, setHours] = useState(String(initial.turnDurationMinutes / 60));
  const [turnReminders, setTurnReminders] = useState(initial.reminderMinutesBefore.map((m) => m / 60).join(', '));
  const [shirtReminders, setShirtReminders] = useState(initial.selectionReminderHoursBefore.join(', '));
  const { act, pending } = useAction();
  const edit = (i: number, patch: Partial<Question>) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const save = () => act(() => saveFeedbackRules({
    questions, turnDurationMinutes: Math.round(Number(hours) * 60), reminderMinutesBefore: numbers(turnReminders).map((h) => Math.round(h * 60)), selectionReminderHoursBefore: numbers(shirtReminders),
  }), { success: 'Feedback rules saved.' });
  return (
    <Panel title="Feedback questions and timing" pending={pending} button="Save feedback rules" onSave={save}>
      {!chains && <Notice tone="accent"><p>These questions and turns are for feedback chains, which are not in use now. The shirt selection reminders always apply.</p></Notice>}
      {activeChains > 0 && <Notice tone="accent"><p>{activeChains} running {activeChains === 1 ? 'chain keeps' : 'chains keep'} the questions and turn length they were published with. Changes apply to new chains. Reminder times apply to every open turn.</p></Notice>}
      <ol className="space-y-4">
        {questions.map((q, i) => (
          <li key={q.id} className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_6rem_6rem_auto] lg:items-end">
            <Field label={`Question ${i + 1}`} className="sm:col-span-2 lg:col-span-1">{(p) => <input {...p} className="input" value={q.prompt} onChange={(e) => edit(i, { prompt: e.target.value })} required />}</Field>
            <Field label="Use on the shirt">{(p) => <select {...p} className="input" value={q.role} onChange={(e) => edit(i, { role: e.target.value as Question['role'] })}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
            <Field label="Min">{(p) => <input {...p} className="input" type="number" min={1} value={q.minChars} onChange={(e) => edit(i, { minChars: Number(e.target.value) })} required />}</Field>
            <Field label="Max">{(p) => <input {...p} className="input" type="number" min={10} max={2000} value={q.maxChars} onChange={(e) => edit(i, { maxChars: Number(e.target.value) })} required />}</Field>
            <button type="button" className="btn btn-quiet btn-icon" disabled={questions.length === 1} onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} aria-label={`Remove question ${i + 1}`}><Trash2 className="size-4" aria-hidden /></button>
            <Field label="Help text" className="sm:col-span-2 lg:col-span-5">{(p) => <input {...p} className="input" value={q.help} maxLength={200} onChange={(e) => edit(i, { help: e.target.value })} />}</Field>
          </li>
        ))}
      </ol>
      {questions.length < 8 && <button type="button" className="btn btn-quiet btn-sm" onClick={() => setQuestions((qs) => [...qs, { id: `q${Date.now().toString(36)}`, prompt: '', help: '', role: 'none', minChars: 3, maxChars: 200 }])}><Plus className="size-4" aria-hidden />Add question</button>}
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Turn length (hours)" hint={Number(hours) > 0 ? duration(Number(hours) * 60) : undefined}>{(p) => <input {...p} className="input" type="number" step="any" min={0.1} value={hours} onChange={(e) => setHours(e.target.value)} required />}</Field>
        <Field label="Turn reminders" hint="Hours before the deadline, such as 4, 1">{(p) => <input {...p} className="input" value={turnReminders} onChange={(e) => setTurnReminders(e.target.value)} />}</Field>
        <Field label="Shirt selection reminders" hint="Hours before the order cutoff">{(p) => <input {...p} className="input" value={shirtReminders} onChange={(e) => setShirtReminders(e.target.value)} />}</Field>
      </div>
    </Panel>
  );
}

type Size = { id?: string; label: string; active: boolean };
type ShirtType = { id?: string; name: string; active: boolean };
type Colour = { id?: string; name: string; hex: string; tone: 'DARK' | 'LIGHT'; active: boolean };

export function ShirtOptionsForm({ sizes: s0, colours: c0, types: t0, orders }: { sizes: Size[]; colours: Colour[]; types: ShirtType[]; orders: number }) {
  const [sizes, setSizes] = useState(s0);
  const [colours, setColours] = useState(c0);
  const [types, setTypes] = useState(t0);
  const { act, pending } = useAction();
  const size = (i: number, patch: Partial<Size>) => setSizes((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const type = (i: number, patch: Partial<ShirtType>) => setTypes((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const colour = (i: number, patch: Partial<Colour>) => setColours((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Panel title="Shirt types, sizes and colours" hint={orders ? `${orders} submitted ${orders === 1 ? 'order keeps' : 'orders keep'} what was chosen at the time.` : 'Match these to what your vendor stocks.'} pending={pending} button="Save options" onSave={() => act(() => saveShirtOptions({ sizes, colours, types }), { success: 'Shirt options saved.' })}>
      {/* Locked until the saved rows come back, so an edit made in between cannot be lost. */}
      <fieldset disabled={pending} className="min-w-0 space-y-5">
      <div className="max-w-xl"><h3 className="mb-3">Shirt types</h3>
        <ul className="space-y-2">{types.map((t, i) => (
          <li key={t.id ?? `new-${i}`} className="flex items-center gap-3">
            <input className="input" aria-label={`Shirt type ${i + 1}`} value={t.name} onChange={(e) => type(i, { name: e.target.value })} maxLength={40} placeholder="Oversized, Polo, Women’s fit" required />
            <label className="flex items-center gap-2 text-[0.9rem]"><input type="checkbox" className="check" checked={t.active} onChange={(e) => type(i, { active: e.target.checked })} />On</label>
            <button type="button" className="btn btn-quiet btn-sm btn-icon shrink-0" aria-label={`Remove ${t.name || 'shirt type'}`} onClick={() => setTypes((all) => all.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></button>
          </li>))}</ul>
        <button type="button" className="btn btn-quiet btn-sm mt-3" onClick={() => setTypes((all) => [...all, { name: '', active: true }])}><Plus className="size-4" aria-hidden />Add shirt type</button>
        <p className="hint mt-3">The type goes on the order and the vendor sheet. Pictures and the 3D reveal always show a round-neck shirt.</p>
      </div>
      <div className="grid gap-8 lg:grid-cols-[1fr_1.7fr]">
        <div><h3 className="mb-3">Sizes</h3>
          <ul className="space-y-2">{sizes.map((s, i) => (
            <li key={s.id ?? `new-${i}`} className="flex items-center gap-3">
              <input className="input" aria-label={`Size ${i + 1}`} value={s.label} onChange={(e) => size(i, { label: e.target.value })} maxLength={20} required />
              <label className="flex items-center gap-2 text-[0.9rem]"><input type="checkbox" className="check" checked={s.active} onChange={(e) => size(i, { active: e.target.checked })} />On</label>
              <button type="button" className="btn btn-quiet btn-sm btn-icon shrink-0" aria-label={`Remove ${s.label || 'size'}`} onClick={() => setSizes((all) => all.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></button>
            </li>))}</ul>
          <button type="button" className="btn btn-quiet btn-sm mt-3" onClick={() => setSizes((all) => [...all, { label: '', active: true }])}><Plus className="size-4" aria-hidden />Add size</button>
        </div>
        <div><h3 className="mb-3">Colours</h3>
          <ul className="space-y-2">{colours.map((c, i) => (
            <li key={c.id ?? `new-${i}`} className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
              <input type="color" className="input shrink-0" aria-label={`Shade of ${c.name || 'new colour'}`} value={c.hex} onChange={(e) => colour(i, { hex: e.target.value, tone: luminance(e.target.value) > 0.22 ? 'LIGHT' : 'DARK' })} />
              <input className="input min-w-32 flex-1" aria-label={`Colour ${i + 1} name`} value={c.name} onChange={(e) => colour(i, { name: e.target.value })} maxLength={40} required />
              <select className="input !w-auto" aria-label={`Artwork for ${c.name || 'new colour'}`} value={c.tone} onChange={(e) => colour(i, { tone: e.target.value as Colour['tone'] })}><option value="DARK">Light artwork</option><option value="LIGHT">Dark artwork</option></select>
              <label className="flex items-center gap-2 text-[0.9rem]"><input type="checkbox" className="check" checked={c.active} onChange={(e) => colour(i, { active: e.target.checked })} />On</label>
              <button type="button" className="btn btn-quiet btn-sm btn-icon shrink-0" aria-label={`Remove ${c.name || 'colour'}`} onClick={() => setColours((all) => all.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></button>
            </li>))}</ul>
          <button type="button" className="btn btn-quiet btn-sm mt-3" onClick={() => setColours((all) => [...all, { name: '', hex: '#7a8794', tone: 'DARK', active: true }])}><Plus className="size-4" aria-hidden />Add colour</button>
        </div>
      </div>
      </fieldset>
    </Panel>
  );
}

export function PrintForm({ initial, approved }: { initial: Settings['print']; approved: number }) {
  const [form, setForm] = useState(initial);
  const { act, pending } = useAction();
  const field = (key: keyof typeof form, label: string, min: number, max: number, step: number | 'any' = 'any') => <Field label={label}>{(p) => <input {...p} className="input" type="number" min={min} max={max} step={step} value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} required />}</Field>;
  return (
    <Panel title="Print files" hint="Ask your vendor for these before you approve designs." pending={pending} button="Save print settings" onSave={() => act(() => savePrint(form), { success: 'Print settings saved.' })}>
      {approved > 0 && <Notice><p>{approved} approved {approved === 1 ? 'set keeps its' : 'sets keep their'} layout. On export, existing artwork is fitted inside the new size without stretching.</p></Notice>}
      <div className="grid grid-cols-2 gap-4">{field('frontWidthIn', 'Front width (in)', 4, 20)}{field('frontHeightIn', 'Front height (in)', 4, 24)}{field('backWidthIn', 'Back width (in)', 4, 20)}{field('backHeightIn', 'Back height (in)', 4, 24)}{field('marginIn', 'Safe margin (in)', 0, 2)}{field('dpi', 'Resolution (DPI)', 72, 600, 1)}</div>
      <p className="hint">Back files will be {Math.round(form.backWidthIn * form.dpi).toLocaleString('en')} × {Math.round(form.backHeightIn * form.dpi).toLocaleString('en')} px.</p>
    </Panel>
  );
}

export function AdminAccess({ admins, me }: { admins: { id: string; name: string; email: string; canReviewFeedback: boolean }[]; me: string }) {
  const [form, setForm] = useState({ name: '', email: '', canReviewFeedback: false });
  const { act, pending } = useAction();
  return (
    <section className="glass p-5 sm:p-6">
      <h2>Admins</h2>
      <p className="hint mt-1">Reading raw feedback is a separate permission, and every opening is recorded.</p>
      <ul className="mt-4 divide-y divide-line">
        {admins.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0"><p className="font-medium">{a.name}{a.id === me && ' (you)'}</p><p className="truncate text-[0.9rem] text-muted">{a.email}</p></div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-[0.9rem]"><input type="checkbox" className="check" checked={a.canReviewFeedback} disabled={pending} onChange={(e) => act(() => saveAdminAccess({ ...a, canReviewFeedback: e.target.checked, active: true }), { success: 'Access updated.' })} />Can read feedback</label>
              {a.id !== me && <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => act(() => saveAdminAccess({ ...a, canReviewFeedback: false, active: false }), { success: `${a.name} is no longer an admin.` })}>Remove</button>}
            </div>
          </li>
        ))}
      </ul>
      <form className="mt-4 space-y-4 border-t border-line pt-5" onSubmit={async (e) => { e.preventDefault(); if (await act(() => saveAdminAccess({ ...form, active: true }), { success: 'Admin added. They sign in with an email code.' })) setForm({ name: '', email: '', canReviewFeedback: false }); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">{(p) => <input {...p} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />}</Field>
          <Field label="Company email">{(p) => <input {...p} className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />}</Field>
        </div>
        <label className="flex items-center gap-3"><input type="checkbox" className="check" checked={form.canReviewFeedback} onChange={(e) => setForm({ ...form, canReviewFeedback: e.target.checked })} />Can read raw feedback</label>
        <button className="btn btn-quiet" disabled={pending}>Add admin</button>
      </form>
    </section>
  );
}
