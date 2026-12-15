'use client';
import { useEffect, useRef, useState } from 'react';
import { applyDesignDefaults, previewDesign, saveDesignDefaults, saveShirtChoice, uploadArtwork } from '@/app/actions/admin';
import { Slider, Swatches } from '@/components/admin/design-controls';
import { FileInput } from '@/components/admin/file-input';
import { Field, Notice } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import { ORIGINAL_TEMPLATES, specFromTemplate, TEXT_SOURCES, type DesignTemplate } from '@/lib/design-defaults';
import { FONTS, LAYOUTS, type Issue } from '@/lib/design-spec';
import type { Settings } from '@/lib/settings-schema';

type Key = 'design1' | 'design2' | 'design3';
type Colour = { id: string; name: string; hex: string; tone: 'DARK' | 'LIGHT' };
const KEYS: Key[] = ['design1', 'design2', 'design3'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SAMPLE = [
  { role: 'strength', value: 'Calm problem solver' },
  { role: 'example', value: 'When the Friday release broke, they traced the fault and talked everyone through the fix.' },
  { role: 'headline', value: 'Stays cool when everything is on fire' },
];

export function DesignDefaults({ saved, colours, drafts, locked }: { saved: Settings['designDefaults']; colours: Colour[]; drafts: number; locked: number }) {
  const [form, setForm] = useState(saved);
  const [key, setKey] = useState<Key>('design1');
  const [colourId, setColour] = useState(colours[0]?.id ?? '');
  const [shot, setShot] = useState<{ back: string; issues: Issue[]; for: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const request = useRef(0);
  const { act, pending } = useAction();
  const t = form[key];
  const dirty = !same(form, saved);
  const set = (patch: Partial<DesignTemplate>) => setForm((f) => ({ ...f, [key]: { ...f[key], ...patch } }));
  const tone = colours.find((c) => c.id === colourId)?.tone === 'LIGHT' ? 'onLight' : 'onDark';
  const wanted = JSON.stringify([t, colourId]);

  useEffect(() => {
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const r = await previewDesign(specFromTemplate(t, SAMPLE, { firstName: 'Asha', team: 'Sakshi Team' }), colourId).catch(() => null);
      if (r?.ok && id === request.current) setShot({ back: r.data.back, issues: r.data.issues, for: wanted });
    }, 350);
    return () => clearTimeout(timer);
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = (slot: 'onDarkId' | 'onLightId') => async (data: FormData) => {
    const r = await act(() => uploadArtwork(data), { refresh: false });
    if (r) set({ backArtwork: { onDarkId: null, onLightId: null, ...t.backArtwork, [slot]: r.data.id } });
  };
  const words = (label: string, from: 'headlineFrom' | 'supportFrom', text: 'headlineText' | 'supportText') => (
    <div className="space-y-3">
      <Field label={label}>{(p) => <select {...p} className="input" value={t[from]} onChange={(e) => set({ [from]: e.target.value })}>{Object.entries(TEXT_SOURCES).filter(([k]) => k !== 'none' || from === 'supportFrom').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
      {t[from] === 'fixed' && <input className="input" aria-label={`${label} text`} maxLength={160} value={t[text]} onChange={(e) => set({ [text]: e.target.value })} placeholder="Type the text everyone gets" />}
    </div>
  );

  return (
    <section className="glass p-5 sm:p-6" aria-labelledby="defaults-title">
      <h2 id="defaults-title">Default designs</h2>
      <p className="hint mt-1">Everyone’s three designs start from these, filled with their own feedback. You can still edit any one person’s design under Designs.</p>
      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Design to edit">
        {KEYS.map((k, i) => <button key={k} type="button" role="tab" aria-selected={k === key} className={`btn ${k === key ? 'btn-primary' : 'btn-quiet'}`} onClick={() => setKey(k)}>Design {i + 1}{same(form[k], saved[k]) ? '' : ' (unsaved)'}</button>)}
      </div>
      <div className="mt-6 grid gap-7 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="hint">Back, with sample feedback</p><Swatches colours={colours} value={colourId} onChange={setColour} /></div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shot ? <img src={shot.back} alt="Preview of this default design" width={1360} height={1200} className={`shirt mt-2 w-full transition-opacity ${shot.for === wanted ? '' : 'opacity-60'}`} /> : <div className="grid aspect-[1360/1200] place-items-center text-muted">Drawing preview…</div>}
          <div className="mt-3 space-y-2" aria-live="polite">{shot?.issues.filter((i) => !['placeholder-logo', 'one-logo'].includes(i.code)).map((i) => <Notice key={i.code + i.message} tone={i.level === 'error' ? 'bad' : 'warn'}><p>{i.message}</p></Notice>)}</div>
        </div>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void act(() => saveDesignDefaults(form), { success: 'Default designs saved.' }); }}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Design style">{(p) => <select {...p} className="input" value={t.layout} onChange={(e) => set({ layout: e.target.value as DesignTemplate['layout'] })}>{Object.entries(LAYOUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
            {t.layout !== 'artwork' && <Field label="Lettering">{(p) => <select {...p} className="input" value={t.font} onChange={(e) => set({ font: e.target.value as DesignTemplate['font'] })}>{Object.entries(FONTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>}
          </div>
          {t.layout === 'artwork' ? (
            <>
              <Notice tone="accent"><p>Everyone gets this same picture for design {KEYS.indexOf(key) + 1}. It will not include their feedback.</p></Notice>
              {([['onDarkId', 'dark'], ['onLightId', 'light']] as const).map(([slot, name]) => (
                <Field key={slot} label={`Artwork for ${name} shirts`} hint={t.backArtwork?.[slot] ? 'Uploaded. Choose a file to replace it.' : 'Transparent PNG or SVG. One file is enough if it reads on every colour.'}>{(p) => <FileInput {...p} accept=".png,.jpg,.jpeg,.webp,.svg" disabled={pending} onFile={upload(slot)} />}</Field>
              ))}
            </>
          ) : (
            <>
              {words('Headline', 'headlineFrom', 'headlineText')}
              {words(t.layout === 'badge' ? 'Top arc' : 'Supporting text', 'supportFrom', 'supportText')}
              <Field label={t.layout === 'badge' ? 'Bottom arc' : 'Footer'} hint="{{first_name}} and {{team_name}} are filled in for each person.">{(p) => <input {...p} className="input" maxLength={60} value={t.footer} onChange={(e) => set({ footer: e.target.value })} />}</Field>
              <div>
                <p className="label">Print colours on {tone === 'onLight' ? 'light' : 'dark'} shirts</p>
                <div className="flex gap-6">{(['ink', 'accent'] as const).map((k) => <Field key={k} label={k === 'ink' ? 'Main' : 'Accent'}>{(p) => <input {...p} type="color" className="input" value={t.colours[tone][k]} onChange={(e) => set({ colours: { ...t.colours, [tone]: { ...t.colours[tone], [k]: e.target.value } } })} />}</Field>)}</div>
                <p className="hint mt-1.5">Choose a {tone === 'onLight' ? 'dark' : 'light'} shirt in the preview to set the other pair.</p>
              </div>
            </>
          )}
          <Slider label="Size" value={Math.round(t.placement.scale * 100)} min={30} max={130} step={1} unit="%" onChange={(v) => set({ placement: { ...t.placement, scale: v / 100 } })} />
          <Slider label="Left to right" value={t.placement.xIn} min={-6} max={6} step={0.1} unit=" in" onChange={(xIn) => set({ placement: { ...t.placement, xIn } })} />
          <Slider label="Top to bottom" value={t.placement.yIn} min={-8} max={8} step={0.1} unit=" in" onChange={(yIn) => set({ placement: { ...t.placement, yIn } })} />
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-primary" disabled={!dirty || pending}>Save default designs</button>
            <button type="button" className="btn btn-quiet" onClick={() => set(ORIGINAL_TEMPLATES[key])}>Reset this design</button>
          </div>
          <div className="border-t border-line pt-5">
            <p className="text-[0.95rem]">New designs use these automatically.{locked > 0 && ` ${locked} approved or released ${locked === 1 ? 'set stays' : 'sets stay'} as ${locked === 1 ? 'it is' : 'they are'}.`}</p>
            {drafts > 0 && <button type="button" className="btn btn-quiet mt-3" disabled={dirty || pending} onClick={() => setConfirm(true)}>Apply to {drafts} existing draft {drafts === 1 ? 'set' : 'sets'}</button>}
            {drafts > 0 && dirty && <p className="hint mt-2">Save first, then apply.</p>}
          </div>
        </form>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Apply to existing drafts?" footer={<><button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => applyDesignDefaults(), { success: 'Drafts now use the default designs.' })) setConfirm(false); }}>{pending ? 'Applying…' : 'Apply to drafts'}</button></>}>
        <p>All three designs in {drafts} unapproved {drafts === 1 ? 'set are' : 'sets are'} redrawn from these defaults and the latest feedback. Changes you made by hand stay in each design’s revision history.</p>
      </Dialog>
    </section>
  );
}

type Option = { id: string; name: string };

export function ChoiceForm({ saved, colours, types, orders }: { saved: Settings['shirtChoice']; colours: Option[]; types: Option[]; orders: number }) {
  const [draft, setForm] = useState(saved);
  // Checked on every render: the options can change underneath, and that must not reset unsaved choices.
  const known = (list: Option[], id: string | null) => (list.some((o) => o.id === id) ? id : null);
  const form = { ...draft, colourId: known(colours, draft.colourId), typeId: known(types, draft.typeId) };
  const { act, pending } = useAction();
  const row = (label: string, value: string, options: [string, string][], pick: (v: string) => void, open: boolean, toggle: (v: boolean) => void, what: string) => (
    <div className="grid items-end gap-4 sm:grid-cols-2">
      <Field label={label}>{(p) => <select {...p} className="input" value={value} onChange={(e) => pick(e.target.value)}><option value="">No default</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}</Field>
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="check" checked={open} onChange={(e) => toggle(e.target.checked)} />Employees can change the {what}</label>
    </div>
  );
  return (
    <form className="glass p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); void act(() => saveShirtChoice(form), { success: 'Employee choices saved.' }); }}>
      <h2>What employees can change</h2>
      <p className="hint mt-1">A default is chosen for them in advance. Untick a box to fix it for everyone. Size is always their own choice.</p>
      <div className="mt-5 space-y-5">
        {row('Default design', form.slot ? String(form.slot) : '', [['1', 'Design 1'], ['2', 'Design 2'], ['3', 'Design 3']], (v) => setForm({ ...form, slot: v ? Number(v) : null }), form.designOpen, (designOpen) => setForm({ ...form, designOpen }), 'design')}
        {row('Default colour', form.colourId ?? '', colours.map((c) => [c.id, c.name]), (v) => setForm({ ...form, colourId: v || null }), form.colourOpen, (colourOpen) => setForm({ ...form, colourOpen }), 'colour')}
        {row('Default shirt type', form.typeId ?? '', types.map((c) => [c.id, c.name]), (v) => setForm({ ...form, typeId: v || null }), form.typeOpen, (typeOpen) => setForm({ ...form, typeOpen }), 'shirt type')}
        {orders > 0 && <Notice tone="accent"><p>{orders} submitted {orders === 1 ? 'order keeps its' : 'orders keep their'} choices. New rules apply when someone submits or changes a shirt.</p></Notice>}
      </div>
      <button className="btn btn-primary mt-6" disabled={pending}>Save employee choices</button>
    </form>
  );
}
