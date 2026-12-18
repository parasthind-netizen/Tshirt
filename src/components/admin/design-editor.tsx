'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { previewDesign, saveDesign, uploadArtwork } from '@/app/actions/admin';
import { Slider, Swatches } from '@/components/admin/design-controls';
import { FileInput } from '@/components/admin/file-input';
import { Field, Notice, Pill } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';
import { SymbolMark } from '@/components/symbol';
import { SYMBOL_NAMES, symbolMeans } from '@/lib/symbols';
import { FONTS, LAYOUTS, designName, type DesignSpec, type Issue, type Layout } from '@/lib/design-spec';

type Revision = { id: string; number: number; by: string; at: string; note: string | null; approved: boolean; spec: DesignSpec };
type Design = { id: string; slot: number; revisionId: string; number: number; spec: DesignSpec; issues: Issue[]; revisions: Revision[] };
type Colour = { id: string; name: string; hex: string; tone: 'DARK' | 'LIGHT' };
type Logo = NonNullable<DesignSpec['logo']>;
type Props = { designs: Design[]; colours: Colour[]; defaultLogo: Logo; print: { frontWidthIn: number; frontHeightIn: number; backWidthIn: number; backHeightIn: number } };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const Group = ({ title, children, hint }: { title: string; hint?: string; children: ReactNode }) => (
  <fieldset className="border-t border-line pt-5"><legend className="float-left mb-3 w-full font-display text-[1.05rem] font-semibold">{title}</legend><div className="clear-both space-y-4">{hint && <p className="hint">{hint}</p>}{children}</div></fieldset>
);

export function DesignEditor({ designs, colours, defaultLogo, print }: Props) {
  const [slot, setSlot] = useState(designs[0].slot);
  const [drafts, setDrafts] = useState<Record<number, { spec: DesignSpec; base: string }>>({});
  const [colourId, setColour] = useState(colours[0]?.id ?? '');
  const [live, setLive] = useState<{ front: string; back: string; issues: Issue[]; key: string } | null>(null);
  const [note, setNote] = useState('');
  const request = useRef(0);
  const { act, pending } = useAction();
  const design = designs.find((d) => d.slot === slot)!;
  const draft = drafts[slot];
  const spec = draft?.spec ?? design.spec;
  const dirty = !same(spec, design.spec);
  const colour = colours.find((c) => c.id === colourId);
  const key = JSON.stringify([spec, colourId]);
  const set = (patch: Partial<DesignSpec>) => setDrafts((d) => ({ ...d, [slot]: { spec: { ...spec, ...patch }, base: draft?.base ?? design.revisionId } }));
  const inkKey = colour?.tone === 'LIGHT' ? 'onLight' : 'onDark';

  // Unsaved edits are drawn by the same renderer as the final print file.
  useEffect(() => {
    if (!dirty) return setLive(null);
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const r = await previewDesign(spec, colourId).catch(() => null);
      if (r?.ok && id === request.current) setLive({ ...r.data, key });
    }, 450);
    return () => clearTimeout(timer);
  }, [key, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = (side: 'front' | 'back') => `/api/mockup/${design.revisionId}/${side}?colour=${(colour?.hex ?? '#1b2a4a').slice(1).toLowerCase()}`;
  const issues = dirty ? (live?.issues ?? []) : design.issues;
  const upload = (field: 'backArtwork' | 'frontArtwork', tone: 'onDarkId' | 'onLightId') => async (form: FormData) => {
    const r = await act(() => uploadArtwork(form), { refresh: false });
    if (r) set({ [field]: { onDarkId: null, onLightId: null, ...spec[field], [tone]: r.data.id } });
  };
  const uploads = (field: 'backArtwork' | 'frontArtwork', what: string) => (
    <div className="space-y-3">
      {([['onDarkId', 'dark'], ['onLightId', 'light']] as const).map(([tone, label]) => (
        <Field key={tone} label={`${what} for ${label} shirts`} hint={spec[field]?.[tone] ? 'Uploaded. Choose a file to replace it.' : `Transparent PNG or SVG. If you skip this, the ${label === 'dark' ? 'light' : 'dark'} version is used.`}>
          {(p) => <FileInput {...p} accept=".png,.jpg,.jpeg,.webp,.svg" disabled={pending} onFile={upload(field, tone)} />}
        </Field>
      ))}
    </div>
  );

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Design">
        {designs.map((d) => (
          <button key={d.slot} type="button" role="tab" aria-selected={d.slot === slot} className={`btn ${d.slot === slot ? 'btn-primary' : 'btn-quiet'}`} onClick={() => { setSlot(d.slot); setLive(null); setNote(''); }}>
            {designName(d.slot)}{drafts[d.slot] && !same(drafts[d.slot].spec, d.spec) ? ' (unsaved)' : ''}
          </button>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0 xl:sticky xl:top-5 xl:self-start">
          <div className="glass p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted">{dirty ? (live?.key === key ? 'Unsaved preview' : 'Updating preview…') : `Revision ${design.number}`}</p>
              <Swatches colours={colours} value={colourId} onChange={setColour} />
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(['back', 'front'] as const).map((side) => (
                <figure key={side}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={dirty && live ? live[side] : saved(side)} alt={`${side === 'back' ? 'Back' : 'Front'} preview`} width={1360} height={1200} className={`shirt w-full transition-opacity ${dirty && live?.key !== key ? 'opacity-60' : ''}`} />
                  <figcaption className="hint text-center">{side === 'back' ? `Back, ${print.backWidthIn} × ${print.backHeightIn} in` : `Front, ${print.frontWidthIn} × ${print.frontHeightIn} in`}</figcaption>
                </figure>
              ))}
            </div>
          </div>
          <div className="mt-4 space-y-3" aria-live="polite">
            {issues.map((i) => <Notice key={i.code + i.message} tone={i.level === 'error' ? 'bad' : 'warn'}><p>{i.message}</p></Notice>)}
          </div>
          <details className="glass mt-4 p-5">
            <summary className="font-medium">Revision history ({design.revisions.length})</summary>
            <ul className="mt-3 divide-y divide-line">
              {design.revisions.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-[0.925rem]">
                  <span>Revision {r.number}, {LAYOUTS[r.spec.layout].toLowerCase()}{r.approved && <> <Pill tone="ok">Approved</Pill></>}<span className="block text-muted">{r.at} by {r.by}{r.note && `. ${r.note}`}</span></span>
                  {r.id !== design.revisionId && <button type="button" className="btn btn-quiet btn-sm" onClick={() => { set(r.spec); setNote(`Restored from revision ${r.number}`); }}>Load into editor</button>}
                </li>
              ))}
            </ul>
          </details>
        </div>

        <form className="glass h-fit space-y-6 p-5 sm:p-6" onSubmit={async (e) => {
          e.preventDefault();
          const done = await act(() => saveDesign(design.id, spec, draft?.base ?? design.revisionId, note), { success: `Saved design ${slot} as revision ${design.number + 1}.` });
          if (done) { setDrafts(({ [slot]: _, ...rest }) => rest); setNote(''); }
        }}>
          <Field label="Back layout">{(p) => <select {...p} className="input" value={spec.layout} onChange={(e) => set({ layout: e.target.value as Layout })}>{Object.entries(LAYOUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
          {spec.layout === 'artwork' ? uploads('backArtwork', 'Back artwork') : (
            <>
              <Field label="Lettering">{(p) => <select {...p} className="input" value={spec.font} onChange={(e) => set({ font: e.target.value as DesignSpec['font'] })}>{Object.entries(FONTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
              <details className="rounded-xl border border-line px-4 py-3">
                <summary className="flex items-center gap-3 font-medium">{spec.symbol ? <SymbolMark name={spec.symbol} className="size-8" /> : null}{spec.symbol ? 'Change the symbol' : 'Add a symbol'}</summary>
                <div className="mt-3 grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Symbol">
                  {SYMBOL_NAMES.map((name) => <button key={name} type="button" role="radio" aria-checked={spec.symbol === name} aria-label={name} title={`${name}: ${symbolMeans(name)}`} className={`grid aspect-square place-items-center rounded-lg border ${spec.symbol === name ? 'border-accent bg-[var(--glass-strong)]' : 'border-transparent hover:bg-[var(--glass-strong)]'}`} onClick={() => set({ symbol: name })}><SymbolMark name={name} className="size-8" /></button>)}
                </div>
                {spec.symbol && <button type="button" className="btn btn-quiet btn-sm mt-3" onClick={() => set({ symbol: null })}>No symbol</button>}
              </details>
              <Field label="Headline">{(p) => <textarea {...p} className="input" rows={2} maxLength={160} value={spec.text.headline} onChange={(e) => set({ text: { ...spec.text, headline: e.target.value } })} />}</Field>
              <Field label={spec.layout === 'badge' ? 'Top arc' : 'Supporting text'}>{(p) => <textarea {...p} className="input" rows={2} maxLength={160} value={spec.text.support} onChange={(e) => set({ text: { ...spec.text, support: e.target.value } })} />}</Field>
              <Field label={spec.layout === 'badge' ? 'Bottom arc' : 'Footer'}>{(p) => <input {...p} className="input" maxLength={60} value={spec.text.footer} onChange={(e) => set({ text: { ...spec.text, footer: e.target.value } })} />}</Field>
              <Group title={`Print colours on ${inkKey === 'onLight' ? 'light' : 'dark'} shirts`} hint={`Choose a ${inkKey === 'onLight' ? 'dark' : 'light'} shirt in the preview to edit the other pair.`}>
                <div className="flex gap-6">
                  {(['ink', 'accent'] as const).map((k) => <Field key={k} label={k === 'ink' ? 'Main' : 'Accent'}>{(p) => <input {...p} type="color" className="input" value={spec.colours[inkKey][k]} onChange={(e) => set({ colours: { ...spec.colours, [inkKey]: { ...spec.colours[inkKey], [k]: e.target.value } } })} />}</Field>)}
                </div>
              </Group>
            </>
          )}
          <Group title="Back placement">
            <Slider label="Size" value={Math.round(spec.placement.scale * 100)} min={30} max={130} step={1} unit="%" onChange={(v) => set({ placement: { ...spec.placement, scale: v / 100 } })} />
            <Slider label="Left to right" value={spec.placement.xIn} min={-6} max={6} step={0.1} unit=" in" onChange={(xIn) => set({ placement: { ...spec.placement, xIn } })} />
            <Slider label="Top to bottom" value={spec.placement.yIn} min={-8} max={8} step={0.1} unit=" in" onChange={(yIn) => set({ placement: { ...spec.placement, yIn } })} />
          </Group>
          <Group title="Front">
            {spec.frontText && (
              <>
                <Field label="Front text" hint="Up to three lines.">{(p) => <textarea {...p} className="input" rows={2} maxLength={80} value={spec.frontText!.text} onChange={(e) => set({ frontText: { ...spec.frontText!, text: e.target.value } })} />}</Field>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => set({ frontText: null })}>Use the logo instead</button>
              </>
            )}
            <label className="flex items-center gap-3"><input type="checkbox" className="check" checked={!!spec.logo} onChange={(e) => set({ logo: e.target.checked ? defaultLogo : null })} />Set the size and position for this design</label>
            {spec.logo && (
              <>
                <Slider label="Front width" value={spec.logo.widthIn} min={1} max={14} step={0.1} unit=" in" onChange={(widthIn) => set({ logo: { ...spec.logo!, widthIn } })} />
                <Slider label="Left to right" value={spec.logo.offsetXIn} min={-7} max={7} step={0.1} unit=" in" onChange={(offsetXIn) => set({ logo: { ...spec.logo!, offsetXIn } })} />
                <Slider label="From the top" value={spec.logo.topIn} min={0} max={18} step={0.1} unit=" in" onChange={(topIn) => set({ logo: { ...spec.logo!, topIn } })} />
              </>
            )}
            <details><summary className="link w-fit">Replace the front artwork</summary><div className="mt-3">{uploads('frontArtwork', 'Front artwork')}{spec.frontArtwork && <button type="button" className="btn btn-quiet btn-sm mt-3" onClick={() => set({ frontArtwork: null })}>Use the logo again</button>}</div></details>
          </Group>
          <Field label="Note for the history (optional)">{(p) => <input {...p} className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-primary" disabled={!dirty || pending}>{pending ? 'Saving…' : 'Save new revision'}</button>
            <button type="button" className="btn btn-quiet" disabled={!dirty} onClick={() => setDrafts(({ [slot]: _, ...rest }) => rest)}>Discard</button>
          </div>
        </form>
      </div>
    </div>
  );
}
