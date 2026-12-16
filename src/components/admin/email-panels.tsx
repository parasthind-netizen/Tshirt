'use client';
import { useMemo, useRef, useState } from 'react';
import { retryEmail, saveSmtp, saveTemplate, sendTest, setEventEmails, type SmtpForm } from '@/app/actions/admin';
import { Field, Notice } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';
import { bannersFit, isOtp, renderEmail, templateProblems, TEMPLATES, VARIABLES, type EmailImages, type TemplateKey, type Variable } from '@/lib/email-templates';

export function RetryEmail({ id }: { id: string }) {
  const { act, pending } = useAction();
  return <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={() => act(() => retryEmail(id), { success: 'Queued again.' })}>Retry</button>;
}

type Saved = Omit<SmtpForm, 'password' | 'clearPassword'>;

export function SmtpPanel({ initial, hasPassword, eventsOn, testTo }: { initial: Saved; hasPassword: boolean; eventsOn: boolean; testTo: string }) {
  const [form, setForm] = useState(initial);
  const [password, setPassword] = useState('');
  const [to, setTo] = useState(testTo);
  const { act, pending } = useAction();
  const set = <K extends keyof Saved>(k: K, v: Saved[K]) => setForm((f) => ({ ...f, [k]: v }));
  const unsaved = !!password || JSON.stringify(form) !== JSON.stringify(initial);
  const save = async () => {
    const r = await act(() => saveSmtp({ ...form, password, clearPassword: false }), { success: 'Email server saved.' });
    if (r) setPassword('');
    return !!r;
  };
  // The usual pairs. Typing a different port afterwards still works.
  const secure = (tls: Saved['tls']) => setForm((f) => ({ ...f, tls, port: tls === 'tls' ? 465 : tls === 'starttls' ? 587 : f.port }));
  const mismatch = (form.port === 587 && form.tls === 'tls') || (form.port === 465 && form.tls !== 'tls');
  const text = (k: 'host' | 'username' | 'fromName' | 'fromAddress') => ({ className: 'input', value: form[k], onChange: (e: { target: { value: string } }) => set(k, e.target.value) });
  return (
    <section className="glass p-5 sm:p-6" aria-labelledby="smtp-title">
      <h2 id="smtp-title">Email server</h2>
      <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setForm((f) => ({ ...f, host: 'smtp.gmail.com', port: 587, tls: 'starttls', fromAddress: f.fromAddress || f.username }))}>Fill in Google’s settings</button>
        <Field label="SMTP host">{(p) => <input {...p} {...text('host')} placeholder="smtp.example.com" autoComplete="off" />}</Field>
        <div className="grid grid-cols-[6.5rem_1fr] gap-3">
          <Field label="Port">{(p) => <input {...p} className="input" type="number" min={1} max={65535} value={form.port} onChange={(e) => set('port', Number(e.target.value))} required />}</Field>
          <Field label="Security">{(p) => <select {...p} className="input" value={form.tls} onChange={(e) => secure(e.target.value as Saved['tls'])}><option value="starttls">STARTTLS (587)</option><option value="tls">TLS (465)</option><option value="none">None</option></select>}</Field>
        </div>
        {(mismatch || form.tls === 'none') && <Notice><p>{mismatch ? 'Port 587 goes with STARTTLS, and port 465 goes with TLS.' : 'Without encryption most servers, including Google, refuse to send.'}</p></Notice>}
        <Field label="Username">{(p) => <input {...p} {...text('username')} autoComplete="off" />}</Field>
        <Field label="Credential" hint={hasPassword ? 'Saved and encrypted. Type a new one to replace it. Changing the host clears it.' : 'Encrypted when saved. It can’t be viewed again.'}>
          {(p) => <input {...p} className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={hasPassword ? '••••••••••••' : ''} autoComplete="new-password" />}
        </Field>
        {hasPassword && <button type="button" className="link -mt-2 block text-[0.9rem]" disabled={pending} onClick={() => act(() => saveSmtp({ ...initial, password: '', clearPassword: true }), { success: 'Credential removed.' })}>Remove saved credential</button>}
        <Field label="From name">{(p) => <input {...p} {...text('fromName')} />}</Field>
        <Field label="From address">{(p) => <input {...p} {...text('fromAddress')} type="email" placeholder="events@techsarasolutions.com" />}</Field>
        <Field label="Emails per minute" hint="Stay below your provider’s limit.">{(p) => <input {...p} className="input" type="number" min={1} max={600} value={form.ratePerMinute} onChange={(e) => set('ratePerMinute', Number(e.target.value))} required />}</Field>
        <button className="btn btn-primary w-full" disabled={pending}>Save email server</button>
      </form>
      <form className="mt-6 border-t border-line pt-5" onSubmit={async (e) => {
        e.preventDefault();
        // The test uses what is saved, so anything typed above has to be saved first.
        if (unsaved && !(await save())) return;
        await act(() => sendTest(to), { success: `Test email sent to ${to}.` });
      }}>
        <Field label="Send a test to">{(p) => <input {...p} className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} required />}</Field>
        <button className="btn btn-quiet mt-3 w-full" disabled={pending}>{pending ? 'Working…' : unsaved ? 'Save and Send Test Email' : 'Send Test Email'}</button>
      </form>
      <label className="mt-6 flex items-start gap-3 border-t border-line pt-5">
        <input type="checkbox" className="check mt-0.5" checked={eventsOn} disabled={pending} onChange={(e) => act(() => setEventEmails(e.target.checked), { success: e.target.checked ? 'Event notifications are on.' : 'Event notifications are off.' })} />
        <span>Send event notifications<span className="hint block">Codes still send when this is off.</span></span>
      </label>
    </section>
  );
}

type Saveable = { key: TemplateKey; subject: string; body: string; enabled: boolean };

export function TemplatePanel({ templates, theme, eventTitle, logo }: { templates: Saveable[]; logo: EmailImages['logo']; theme: { background: string; accent: string; companyName: string }; eventTitle: string }) {
  const [key, setKey] = useState<TemplateKey>('turn_opened');
  const [drafts, setDrafts] = useState<Partial<Record<TemplateKey, Saveable>>>({});
  const last = useRef<{ field: 'subject' | 'body'; at: number }>({ field: 'body', at: -1 });
  const subject = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const { act, pending } = useAction();
  const saved = templates.find((t) => t.key === key)!;
  const value = drafts[key] ?? saved;
  const meta = TEMPLATES[key];
  const problems = templateProblems(key, value.subject, value.body);
  const dirty = JSON.stringify(value) !== JSON.stringify(saved);
  const set = (patch: Partial<Saveable>) => setDrafts((d) => ({ ...d, [key]: { ...value, ...patch } }));
  const banner = bannersFit(theme) ? meta.banner : undefined;
  const preview = useMemo(
    () => renderEmail(value, { ...VARIABLES, event_title: eventTitle }, theme, { logo, banner: banner ? { src: `/email/${banner}.jpg`, alt: '' } : null }),
    [value, eventTitle, theme, logo, banner],
  );
  const insert = (v: Variable) => {
    const { field, at } = last.current;
    const text = value[field];
    const pos = at < 0 ? text.length : at;
    const token = `{{${v}}}`;
    set({ [field]: text.slice(0, pos) + token + text.slice(pos) });
    last.current = { field, at: pos + token.length };
    requestAnimationFrame(() => {
      const el = field === 'subject' ? subject.current : body.current;
      el?.focus();
      el?.setSelectionRange(pos + token.length, pos + token.length);
    });
  };
  const track = (field: 'subject' | 'body') => (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => { last.current = { field, at: e.currentTarget.selectionStart ?? -1 }; };
  return (
    <section className="glass p-5 sm:p-6" aria-labelledby="template-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-56 flex-1">
          <h2 id="template-title" className="mb-3">Templates</h2>
          <select className="input" aria-label="Template" value={key} onChange={(e) => { setKey(e.target.value as TemplateKey); last.current = { field: 'body', at: -1 }; }}>
            {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => <option key={k} value={k}>{TEMPLATES[k].label}{drafts[k] && JSON.stringify(drafts[k]) !== JSON.stringify(templates.find((t) => t.key === k)) ? ' (unsaved)' : ''}</option>)}
          </select>
        </div>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="check" checked={value.enabled} disabled={isOtp(key)} onChange={(e) => set({ enabled: e.target.checked })} />{isOtp(key) ? 'Always on' : 'Send this email'}</label>
      </div>
      <p className="hint mt-2">Sent automatically when: {meta.when[0].toLowerCase() + meta.when.slice(1)}.{meta.off && !value.enabled && ' Off for now. Tick “Send this email” and save to switch it on.'}</p>
      <div className="mt-5 grid gap-6 2xl:grid-cols-2">
        <div className="space-y-4">
          <Field label="Subject">{(p) => <input {...p} ref={subject} className="input" maxLength={200} value={value.subject} onChange={(e) => set({ subject: e.target.value })} onSelect={track('subject')} />}</Field>
          <Field label="Body" hint="Start the first line with # for the big title. Leave a blank line between paragraphs. **Bold** and [Button label](link) on its own line also work.">{(p) => <textarea {...p} ref={body} className="input font-mono !text-[0.9rem]" rows={13} value={value.body} onChange={(e) => set({ body: e.target.value })} onSelect={track('body')} />}</Field>
          <div>
            <p className="label">Insert a variable</p>
            <div className="flex flex-wrap gap-2">{meta.variables.map((v) => <button key={v} type="button" className="btn btn-quiet btn-sm font-mono" onClick={() => insert(v)}>{`{{${v}}}`}</button>)}</div>
          </div>
          {problems.length > 0 && <Notice tone="bad">{problems.map((t) => <p key={t}>{t}</p>)}</Notice>}
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" disabled={!dirty || pending || problems.length > 0} onClick={() => act(() => saveTemplate(value), { success: 'Template saved.' })}>Save template</button>
            <button type="button" className="btn btn-quiet" onClick={() => set({ subject: meta.subject, body: meta.body })}>Use the original wording</button>
          </div>
        </div>
        <div>
          <p className="label">Preview with sample details</p>
          <p className="hint mb-2">{logo ? 'Uses the site logo from Branding & Music.' : 'Upload a site logo under Branding & Music to show it here.'}{(key === 'designs_ready' || key === 'shirt_submitted') && ' The real email pictures the person’s own shirts.'}</p>
          <div className="overflow-hidden rounded-xl border border-line bg-[#e9f0f7] text-[#1a2b40]">
            <p className="border-b border-black/10 bg-white px-4 py-3 font-semibold" data-testid="subject-preview">{preview.subject}</p>
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[46rem] w-full" />
          </div>
        </div>
      </div>
    </section>
  );
}
