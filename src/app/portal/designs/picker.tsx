'use client';
import { Camera, Check, ImagePlus, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { removeShirtPhoto, submitShirt, uploadShirtPhoto } from '@/app/actions/portal';
import type { SheetSize } from '@/components/shirt/model';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { Field } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/components/ui/use-action';
import { PHOTO_SLOT } from '@/lib/design-spec';

type Option = { id: string; name: string };
type Props = {
  heading: ReactNode;
  designs: { slot: number; revisionId: string; frontSize: SheetSize; backSize: SheetSize }[];
  sizes: Option[];
  types: Option[];
  defaults: { slot: number | null; colourId: string | null; typeId: string | null };
  colours: { id: string; name: string; hex: string; tone: 'DARK' | 'LIGHT' }[];
  canChange: boolean;
  /** Whether they may put a photo of their own on the back. */
  photo: boolean;
  current: { slot: number; revisionId: string; size: string; type: string; colourName: string; reference: string } | null;
};
const shot = (revision: string, side: 'front' | 'back', hex: string) => `/api/mockup/${revision}/${side}?colour=${hex.slice(1).toLowerCase()}`;
const nameOf = (slot: number) => (slot === PHOTO_SLOT ? 'Your photo' : `Design ${slot}`);
const MB = 1024 * 1024;

/** Their current choice, then the admin's default, then the only option there is. */
const initial = (list: Option[], current: string | undefined, fallback: string | null) =>
  list.find((o) => o.name === current)?.id ?? list.find((o) => o.id === fallback)?.id ?? (list.length === 1 ? list[0].id : '');

function Choice({ label, placeholder, list, value, onChange, hex }: { label: string; placeholder: string; list: Option[]; value: string; onChange: (id: string) => void; hex?: string }) {
  const dot = hex && <span className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 rounded-full border border-white/40" style={{ background: hex }} aria-hidden />;
  if (list.length === 1) return <div><p className="label">{label}</p><p className={`relative flex min-h-11 items-center ${hex ? 'pl-11' : ''}`}>{dot}{list[0].name}</p></div>;
  return (
    <Field label={label}>
      {(p) => <div className="relative"><select {...p} className={`input ${hex ? '!pl-11' : ''}`} value={value} onChange={(e) => onChange(e.target.value)}><option value="" disabled>{placeholder}</option>{list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>{dot}</div>}
    </Field>
  );
}

export function Picker({ heading, designs, sizes, colours, types, defaults, canChange, photo, current }: Props) {
  const [slot, setSlot] = useState<number | null>([current?.slot, defaults.slot, designs.length === 1 ? designs[0].slot : null].find((x) => designs.some((d) => d.slot === x)) ?? null);
  const [sizeId, setSize] = useState(initial(sizes, current?.size, null));
  const [colourId, setColour] = useState(initial(colours, current?.colourName, defaults.colourId));
  const [typeId, setType] = useState(initial(types, current?.type, defaults.typeId));
  const [side, setSide] = useState<'front' | 'back'>('back');
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { act, pending } = useAction();
  const photoAction = useAction();
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const own = designs.find((d) => d.slot === PHOTO_SLOT);
  const colour = colours.find((c) => c.id === colourId);
  const { hex, tone } = colour ?? colours[0];
  const design = designs.find((d) => d.slot === slot);
  const size = sizes.find((s) => s.id === sizeId);
  const type = types.find((t) => t.id === typeId);
  const ready = design && size && colour && type;
  // Before anything is picked the big shirt wears the first design.
  const worn = design ?? designs[0];
  const art = useMemo(
    () => ({ front: `/api/art/${worn.revisionId}/front?tone=${tone}`, back: `/api/art/${worn.revisionId}/back?tone=${tone}`, frontSize: worn.frontSize, backSize: worn.backSize }),
    [worn, tone],
  );
  const pick = (next: number) => {
    setSlot(next);
    setSide('back');
  };
  const upload = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > 20 * MB) return void toast.error('Photos can be at most 20 MB. Choose a smaller one.');
    const form = new FormData();
    form.set('file', chosen);
    setUploading(true);
    try {
      const done = await photoAction.act(() => uploadShirtPhoto(form));
      if (!done) return;
      pick(PHOTO_SLOT);
      for (const warning of done.data.warnings) toast.error(warning);
    } finally {
      setUploading(false);
    }
  };
  const busy = uploading || photoAction.pending;
  const tiles = designs.length + (photo && canChange && !own ? 1 : 0);

  return (
    <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <div className="lg:col-start-2">{heading}</div>

      <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="lg:sticky lg:top-24">
          <ShirtSlot turnable view={side} colour={hex} art={art} flat={shot(worn.revisionId, side, hex)} label={`${nameOf(worn.slot)} in ${(colour ?? colours[0]).name}, ${side} view`} className="h-[46svh] min-h-72 lg:h-[min(74svh,46rem)]" />
          <div className="mt-1 flex flex-col items-center gap-2">
            <button type="button" className="btn btn-quiet !rounded-full" onClick={() => setSide((v) => (v === 'back' ? 'front' : 'back'))}><RefreshCw className="size-4" aria-hidden />{side === 'back' ? 'See the front' : 'See the back'}</button>
            <p className="hint">Drag the shirt to turn it.{types.length > 1 && ' Pictures show a round neck.'}</p>
          </div>
        </div>
      </div>

      <div className="lg:col-start-2">
        {/* The empty photo tile sits beside the designs, but is a button rather than one of the choices. */}
        <div className={`grid gap-3 sm:gap-4 ${tiles > 3 ? 'grid-cols-2 sm:grid-cols-4' : tiles > 1 ? 'grid-cols-3' : 'max-w-48'}`} role="radiogroup" aria-label="Designs">
          {designs.map((d, i) => {
            const chosen = d.slot === slot;
            const mine = d.slot === PHOTO_SLOT;
            return (
              <div key={d.slot} className="relative">
                <button
                  type="button" role="radio" aria-checked={chosen} aria-label={nameOf(d.slot)} disabled={!canChange} tabIndex={chosen || (slot === null && i === 0) ? 0 : -1}
                  className={`glass relative w-full p-2 text-left transition-[border-color,background-color,transform] duration-200 sm:p-3 ${chosen ? '!border-accent !bg-[var(--glass-strong)]' : 'enabled:hover:-translate-y-1 enabled:hover:!border-accent/50'}`}
                  onClick={() => pick(d.slot)}
                  onKeyDown={(e) => {
                    const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const to = (i + step + designs.length) % designs.length;
                    pick(designs[to].slot);
                    (e.currentTarget.closest('[role=radiogroup]')?.querySelectorAll('[role=radio]')[to] as HTMLElement | undefined)?.focus();
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shot(d.revisionId, 'back', hex)} alt={`Back of ${mine ? 'your photo T-shirt' : `design ${d.slot}`}`} width={1360} height={1200} className="shirt w-full" />
                  <span className="mt-1 flex items-center justify-between gap-1">
                    <span className="text-[0.92rem] font-bold sm:text-base">{nameOf(d.slot)}</span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shot(d.revisionId, 'front', hex)} alt={`Front of ${mine ? 'your photo T-shirt' : `design ${d.slot}`}`} width={1360} height={1200} className="shirt w-9 max-sm:hidden" />
                  </span>
                  {chosen && <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-accent text-bg sm:size-7"><Check className="size-4" strokeWidth={3} aria-hidden /></span>}
                </button>
                {mine && canChange && photo && (
                  <span className="absolute left-2 top-2 flex gap-1.5">
                    <button type="button" className="btn btn-quiet btn-sm btn-icon !size-8 !min-h-8 !rounded-full !bg-[color-mix(in_srgb,var(--bg)_70%,transparent)] backdrop-blur" aria-label="Change your photo" title="Change photo" disabled={busy} onClick={() => file.current?.click()}>
                      {uploading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
                    </button>
                    <button type="button" className="btn btn-quiet btn-sm btn-icon !size-8 !min-h-8 !rounded-full !bg-[color-mix(in_srgb,var(--bg)_70%,transparent)] backdrop-blur" aria-label="Remove your photo" title="Remove photo" disabled={busy} onClick={() => setRemoving(true)}>
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </span>
                )}
              </div>
            );
          })}
          {photo && canChange && !own && (
            <button
              type="button" disabled={busy} onClick={() => file.current?.click()}
              className="group relative grid min-h-36 w-full place-items-center rounded-[18px] border-2 border-dashed border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--glass)] p-3 text-center transition-[border-color,background-color,transform] duration-200 enabled:hover:-translate-y-1 enabled:hover:border-accent enabled:hover:bg-[var(--glass-strong)]"
            >
              <span className="flex flex-col items-center gap-2">
                <span className="grid size-12 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] text-accent transition-transform duration-300 group-enabled:group-hover:scale-110 sm:size-14">
                  {uploading ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : <ImagePlus className="size-6" aria-hidden />}
                </span>
                <span className="text-[0.92rem] font-bold sm:text-base">{uploading ? 'Uploading…' : 'Your photo'}</span>
                <span className="hint !text-[0.8rem] leading-snug">{uploading ? 'Fitting it to the back' : 'Print a photo of your own on the back'}</span>
              </span>
            </button>
          )}
        </div>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { const chosen = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void upload(chosen); }} />
        {photo && canChange && (
          <p className="hint mt-3 text-[0.85rem]">{own ? 'Your photo is fitted to the back automatically. The front stays the same as the other designs.' : 'Prefer a photo? Upload one and it is fitted to the back of your shirt automatically.'}</p>
        )}

        {canChange ? (
          <section className="glass mt-5 p-5 sm:p-7" aria-label="Your shirt">
            <div className="grid gap-5 sm:grid-cols-2">
              <Choice label="Size" placeholder="Choose a size" list={sizes} value={sizeId} onChange={setSize} />
              <Choice label="Colour" placeholder="Choose a colour" list={colours} value={colourId} onChange={setColour} hex={colour?.hex} />
              <Choice label="Shirt type" placeholder="Choose a type" list={types} value={typeId} onChange={setType} />
            </div>
            <button type="button" className="btn btn-primary btn-hero mt-6 w-full" disabled={!ready} onClick={() => setConfirm(true)}>Review my T-shirt</button>
            <p className="hint mt-3 text-center" aria-live="polite">{ready ? `${nameOf(design.slot)}, ${type.name}, size ${size.name}, ${colour.name}.` : !design ? 'Pick a design first, then your shirt.' : 'Complete every choice to continue.'}</p>
            {design?.slot === PHOTO_SLOT && current?.slot === PHOTO_SLOT && current.revisionId !== design.revisionId && <p className="hint mt-1 text-center">Your order still has your earlier photo. Submit again to print this one.</p>}
          </section>
        ) : current && <div className="mt-6"><Link href="/portal/reveal" className="btn btn-primary btn-hero">Watch the reveal</Link></div>}
      </div>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Check your T-shirt" wide footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Go back</button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={async () => {
            if (await act(() => submitShirt({ designRevisionId: design!.revisionId, sizeId, colourId, typeId }), { refresh: false })) router.push('/portal/reveal');
          }}>{pending ? 'Submitting…' : 'Submit for Printing'}</button>
        </>
      }>
        {ready && (
          <>
            <div className="grid grid-cols-2 gap-4">
              {(['front', 'back'] as const).map((view) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={view} src={shot(design.revisionId, view, hex)} alt={`${view === 'front' ? 'Front' : 'Back'} of your T-shirt`} width={1360} height={1200} className="shirt w-full" />
              ))}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
              {[['Design', nameOf(design.slot)], ['Shirt type', type.name], ['Size', size.name], ['Colour', colour.name], ['Quantity', '1']].map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
            </dl>
            {current && <p className="mt-4 text-muted">This replaces your current choice on order {current.reference}.</p>}
          </>
        )}
      </Dialog>
      <Dialog open={removing} onClose={() => setRemoving(false)} title="Remove your photo?" footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={() => setRemoving(false)}>Keep it</button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={async () => {
            if (await photoAction.act(() => removeShirtPhoto(), { success: 'Your photo was removed.' })) {
              setRemoving(false);
              if (slot === PHOTO_SLOT) setSlot(null);
            }
          }}>{photoAction.pending ? 'Removing…' : 'Remove photo'}</button>
        </>
      }>
        <p>The photo is deleted from the event site. You can upload another one at any time before the order cutoff.</p>
      </Dialog>
    </div>
  );
}
