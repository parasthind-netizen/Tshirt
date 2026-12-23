'use client';
import { useEffect, useRef, useState } from 'react';
import { applyDesignDefaults, previewDesign, saveDesignDefaults, saveShirtChoice, uploadArtwork } from '@/app/actions/admin';
import { LogoSlotField, type Asset } from '@/components/admin/branding-panels';
import { Slider, Swatches } from '@/components/admin/design-controls';
import { FileInput } from '@/components/admin/file-input';
import { Field, Notice } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import { FRONT_KINDS, ORIGINAL_FRONT, ORIGINAL_TEMPLATES, specFromTemplate, TEXT_SOURCES, type DesignTemplate, type FrontTemplate } from '@/lib/design-defaults';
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

type Logos = { dark: Asset; light: Asset; placement: NonNullable<FrontTemplate['placement']> };

function FrontFields({ front, set, logos, tone, pending, act }: { front: FrontTemplate; set: (patch: Partial<FrontTemplate>) => void; logos: Logos; tone: 'onDark' | 'onLight'; pending: boolean; act: ReturnType<typeof useAction>['act'] }) {
  const place = front.placement ?? logos.placement;
  const fills = front.kind === 'artwork' && !front.placement;
  const move = (patch: Partial<typeof place>) => set({ placement: { ...place, ...patch } });
  const upload = (slot: 'onDarkId' | 'onLightId') => async (data: FormData) => {
    const r = await act(() => uploadArtwork(data), { refresh: false });
    if (r) set({ artwork: { onDarkId: null, onLightId: null, ...front.artwork, [slot]: r.data.id } });
  };
  return (
    <>
      <p className="text-muted">This front goes on all three designs, for everyone.</p>
      <Field label="Front design">{(p) => <select {...p} className="input" value={front.kind} onChange={(e) => set({ kind: e.target.value as FrontTemplate['kind'] })}>{Object.entries(FRONT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
      {(front.kind === 'logo' || front.kind === 'logoText') && (
        <div className="grid gap-5 sm:grid-cols-2">
          <LogoSlotField slot="printLogoOnDarkId" label="Logo for dark shirts" hint="A light logo. Transparent PNG at least 2,000 px wide, or SVG." asset={logos.dark} backdrop="#1b2a4a" />
          <LogoSlotField slot="printLogoOnLightId" label="Logo for light shirts" hint="A dark logo. Without one, the shape of your other logo is printed in a dark colour." asset={logos.light} backdrop="#f7f8fa" />
        </div>
      )}
      {(front.kind === 'text' || front.kind === 'logoText') && (
        <>
          <Field label={front.kind === 'logoText' ? 'Company name' : 'Front text'} hint="Up to three lines. Press Enter for a new line.">{(p) => <textarea {...p} className="input" rows={3} maxLength={80} value={front.text} onChange={(e) => set({ text: e.target.value })} placeholder="TECHSARA" />}</Field>
          <div className="grid gap-5 sm:grid-cols-[1fr_auto]">
            <Field label="Front lettering">{(p) => <select {...p} className="input" value={front.font} onChange={(e) => set({ font: e.target.value as FrontTemplate['font'] })}>{Object.entries(FONTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
            <Field label={`Colour on ${tone === 'onLight' ? 'light' : 'dark'} shirts`}>{(p) => <input {...p} type="color" className="input" value={front[tone]} onChange={(e) => set({ [tone]: e.target.value })} />}</Field>
          </div>
          <p className="hint">Choose a {tone === 'onLight' ? 'dark' : 'light'} shirt in the preview to set the other colour.</p>
        </>
      )}
      {front.kind === 'artwork' && ([['onDarkId', 'dark'], ['onLightId', 'light']] as const).map(([slot, name]) => (
        <Field key={slot} label={`Front artwork for ${name} shirts`} hint={front.artwork?.[slot] ? 'Uploaded. Choose a file to replace it.' : 'Transparent PNG or SVG. One file is enough if it reads on every colour.'}>{(p) => <FileInput {...p} accept=".png,.jpg,.jpeg,.webp,.svg" disabled={pending} onFile={upload(slot)} />}</Field>
      ))}
      {fills ? (
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => move({})}>Set the size and position</button>
      ) : (
        <>
          <Slider label="Width" value={place.widthIn} min={1} max={14} step={0.1} unit=" in" onChange={(widthIn) => move({ widthIn })} />
          <Slider label="Left to right" value={place.offsetXIn} min={-7} max={7} step={0.1} unit=" in" onChange={(offsetXIn) => move({ offsetXIn })} />
          <Slider label="From the top" value={place.topIn} min={0} max={18} step={0.1} unit=" in" onChange={(topIn) => move({ topIn })} />
        </>
      )}
    </>
  );
}

type Tab = 'front' | Key;

export function DesignDefaults({ saved, colours, waiting, ordered, logos, symbols }: { /** Whether new designs come with a symbol: they do when everyone picks teammates. */ symbols: boolean; saved: Settings['designDefaults']; colours: Colour[]; waiting: number; ordered: number; logos: Logos }) {
  const [form, setForm] = useState(saved);
  const [tab, setTab] = useState<Tab>('front');
  const [colourId, setColour] = useState(colours[0]?.id ?? '');
  const [shot, setShot] = useState<{ front: string; back: string; issues: Issue[]; for: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const request = useRef(0);
  const { act, pending } = useAction();
  const onFront = tab === 'front';
  const key: Key = onFront ? 'design1' : tab;
  const t = form[key];
  const dirty = !same(form, saved);
  const set = (patch: Partial<DesignTemplate>) => setForm((f) => ({ ...f, [key]: { ...f[key], ...patch } }));
  const setFront = (patch: Partial<FrontTemplate>) => setForm((f) => ({ ...f, front: { ...f.front, ...patch } }));
  const tone = colours.find((c) => c.id === colourId)?.tone === 'LIGHT' ? 'onLight' : 'onDark';
  const wanted = JSON.stringify([t, form.front, colourId, logos]);

  useEffect(() => {
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const r = await previewDesign(specFromTemplate(t, SAMPLE, { firstName: 'Asha', team: 'Sakshi Team' }, form.front, symbols ? 'lighthouse' : null), colourId).catch(() => null);
      if (r?.ok && id === request.current) setShot({ ...r.data, for: wanted });
    }, 350);
    return () => clearTimeout(timer);
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => act(() => saveDesignDefaults(form), { success: onFront ? 'Front design saved.' : 'Default designs saved.' });
  const apply = async () => {
    // Applying uses what is saved, so save whatever is on screen first.
    if (dirty && !(await save())) return;
    if (await act(() => applyDesignDefaults(onFront ? 'front' : 'all'), { success: onFront ? 'Everyone who has not ordered now has this front.' : 'Everyone who has not ordered now has these designs.' })) setConfirm(false);
  };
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
  // Front and back problems are listed on the tab where they can be fixed.
  const issues = shot?.issues.filter((i) => /front|logo/.test(i.code) === onFront && (onFront || i.code !== 'one-logo')) ?? [];
  const people = `${waiting} ${waiting === 1 ? 'person' : 'people'}`;

  return (
    <section className="glass p-5 sm:p-6" aria-labelledby="defaults-title">
      <h2 id="defaults-title">Default designs</h2>
      <p className="hint mt-1">One front for everybody, and three backs filled with each person’s own feedback. You can still edit any one person’s design under Designs.</p>
      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Design to edit">
        <button type="button" role="tab" aria-selected={onFront} className={`btn ${onFront ? 'btn-primary' : 'btn-quiet'}`} onClick={() => setTab('front')}>Front{same(form.front, saved.front) ? '' : ' (unsaved)'}</button>
        {KEYS.map((k, i) => <button key={k} type="button" role="tab" aria-selected={k === tab} className={`btn ${k === tab ? 'btn-primary' : 'btn-quiet'}`} onClick={() => setTab(k)}>Back: Design {i + 1}{same(form[k], saved[k]) ? '' : ' (unsaved)'}</button>)}
      </div>
      <div className="mt-6 grid gap-7 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="hint">{onFront ? 'Front' : 'Back, with sample feedback'}</p><Swatches colours={colours} value={colourId} onChange={setColour} /></div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shot ? <img src={onFront ? shot.front : shot.back} alt="Preview of this default design" width={1360} height={1200} className={`shirt mt-2 w-full transition-opacity ${shot.for === wanted ? '' : 'opacity-60'}`} /> : <div className="grid aspect-[1360/1200] place-items-center text-muted">Drawing preview…</div>}
          <div className="mt-3 space-y-2" aria-live="polite">{issues.map((i) => <Notice key={i.code + i.message} tone={i.level === 'error' ? 'bad' : 'warn'}><p>{i.code === 'placeholder-logo' && form.front.kind === 'logo' ? 'This is a stand-in wordmark. Upload the company logo, or choose Text or Uploaded artwork.' : i.message}</p></Notice>)}</div>
        </div>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {onFront ? <FrontFields front={form.front} set={setFront} logos={logos} tone={tone} pending={pending} act={act} /> : (
            <>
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
                  {symbols && <label className="flex items-center gap-3"><input type="checkbox" className="check" checked={t.symbol} onChange={(e) => set({ symbol: e.target.checked })} />Print a symbol that fits the words</label>}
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
            </>
          )}
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-primary" disabled={!dirty || pending}>{onFront ? 'Save front design' : 'Save default designs'}</button>
            <button type="button" className="btn btn-quiet" onClick={() => (onFront ? setFront(ORIGINAL_FRONT) : set(ORIGINAL_TEMPLATES[key]))}>Reset this design</button>
          </div>
          <div className="border-t border-line pt-5">
            <p className="text-[0.95rem]">New designs use these automatically.{ordered > 0 && ` ${ordered} ordered ${ordered === 1 ? 'shirt stays' : 'shirts stay'} as ${ordered === 1 ? 'it is' : 'they are'}.`}</p>
            {waiting > 0 && <button type="button" className="btn btn-quiet mt-3 !whitespace-normal text-left" disabled={pending} onClick={() => setConfirm(true)}>{onFront ? 'Use this front for' : 'Use these designs for'} {people} with designs already</button>}
          </div>
        </form>
      </div>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={onFront ? 'Change the front for everyone?' : 'Redraw existing designs?'} footer={<><button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={() => void apply()}>{pending ? 'Applying…' : dirty ? 'Save and apply' : 'Apply now'}</button></>}>
        <ul className="list-disc space-y-2 pl-5">
          <li>{people} who already {waiting === 1 ? 'has' : 'have'} designs but {waiting === 1 ? 'has' : 'have'} not ordered {waiting === 1 ? 'gets' : 'get'} {onFront ? 'this front. Their backs stay the same.' : 'all three designs redrawn from these defaults. Changes made by hand move to the revision history.'}</li>
          <li>Anyone who can already see their designs sees the new version straight away.</li>
          {ordered > 0 && <li>Shirts already submitted for printing do not change.</li>}
        </ul>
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
        <label className="flex items-start gap-3">
          <input type="checkbox" className="check mt-0.5" checked={form.photo} disabled={!form.designOpen} onChange={(e) => setForm({ ...form, photo: e.target.checked })} />
          <span>Teammates can send a photo with their feedback<span className="hint block">{form.designOpen ? 'Instead of words, or as well. Each photo becomes a choice next to the three designs, fitted to the back automatically; the front stays the same.' : 'Only while employees can change the design.'}</span></span>
        </label>
        <label className="flex items-start gap-3 sm:pl-8">
          <input type="checkbox" className="check mt-0.5" checked={form.photo && form.ownPhoto} disabled={!form.designOpen || !form.photo} onChange={(e) => setForm({ ...form, ownPhoto: e.target.checked })} />
          <span>Employees can also upload a photo of their own<span className="hint block">For the back of their own T-shirt, when they choose.</span></span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="check mt-0.5" checked={form.words} disabled={!form.designOpen} onChange={(e) => setForm({ ...form, words: e.target.checked })} />
          <span>Employees can print a teammate’s words as written<span className="hint block">Where everyone picks teammates, they choose one teammate whose words are printed on the back, signed with that teammate’s first name.</span></span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="check mt-0.5" checked={form.own} disabled={!form.designOpen} onChange={(e) => setForm({ ...form, own: e.target.checked })} />
          <span>Employees can make their own design<span className="hint block">If no design suits them, they write their own words and may add an image for the back. The front logo and the print colours stay as set here.</span></span>
        </label>
        {orders > 0 && <Notice tone="accent"><p>{orders} submitted {orders === 1 ? 'order keeps its' : 'orders keep their'} choices. New rules apply when someone submits or changes a shirt.</p></Notice>}
      </div>
      <button className="btn btn-primary mt-6" disabled={pending}>Save employee choices</button>
    </form>
  );
}
