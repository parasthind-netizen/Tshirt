'use client';
import { Check, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { submitShirt } from '@/app/actions/portal';
import type { SheetSize } from '@/components/shirt/model';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { Field } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Option = { id: string; name: string };
type Props = {
  heading: ReactNode;
  designs: { slot: number; revisionId: string; frontSize: SheetSize; backSize: SheetSize }[];
  sizes: Option[];
  types: Option[];
  defaults: { slot: number | null; colourId: string | null; typeId: string | null };
  colours: { id: string; name: string; hex: string; tone: 'DARK' | 'LIGHT' }[];
  canChange: boolean;
  current: { slot: number; size: string; type: string; colourName: string; reference: string } | null;
};
const shot = (revision: string, side: 'front' | 'back', hex: string) => `/api/mockup/${revision}/${side}?colour=${hex.slice(1).toLowerCase()}`;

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

export function Picker({ heading, designs, sizes, colours, types, defaults, canChange, current }: Props) {
  const [slot, setSlot] = useState<number | null>([current?.slot, defaults.slot, designs.length === 1 ? designs[0].slot : null].find((x) => designs.some((d) => d.slot === x)) ?? null);
  const [sizeId, setSize] = useState(initial(sizes, current?.size, null));
  const [colourId, setColour] = useState(initial(colours, current?.colourName, defaults.colourId));
  const [typeId, setType] = useState(initial(types, current?.type, defaults.typeId));
  const [side, setSide] = useState<'front' | 'back'>('back');
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { act, pending } = useAction();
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

  return (
    <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <div className="lg:col-start-2">{heading}</div>

      <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="lg:sticky lg:top-24">
          <ShirtSlot turnable view={side} colour={hex} art={art} flat={shot(worn.revisionId, side, hex)} label={`Design ${worn.slot} in ${(colour ?? colours[0]).name}, ${side} view`} className="h-[46svh] min-h-72 lg:h-[min(74svh,46rem)]" />
          <div className="mt-1 flex flex-col items-center gap-2">
            <button type="button" className="btn btn-quiet !rounded-full" onClick={() => setSide((v) => (v === 'back' ? 'front' : 'back'))}><RefreshCw className="size-4" aria-hidden />{side === 'back' ? 'See the front' : 'See the back'}</button>
            <p className="hint">Drag the shirt to turn it.{types.length > 1 && ' Pictures show a round neck.'}</p>
          </div>
        </div>
      </div>

      <div className="lg:col-start-2">
        <div className={`grid gap-3 sm:gap-4 ${designs.length > 1 ? 'grid-cols-3' : 'max-w-48'}`} role="radiogroup" aria-label="Designs">
          {designs.map((d, i) => {
            const chosen = d.slot === slot;
            return (
              <button
                key={d.slot} type="button" role="radio" aria-checked={chosen} aria-label={`Design ${d.slot}`} disabled={!canChange} tabIndex={chosen || (slot === null && i === 0) ? 0 : -1}
                className={`glass relative p-2 text-left transition-[border-color,background-color,transform] duration-200 sm:p-3 ${chosen ? '!border-accent !bg-[var(--glass-strong)]' : 'enabled:hover:-translate-y-1 enabled:hover:!border-accent/50'}`}
                onClick={() => pick(d.slot)}
                onKeyDown={(e) => {
                  const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  const to = (i + step + designs.length) % designs.length;
                  pick(designs[to].slot);
                  (e.currentTarget.parentElement?.children[to] as HTMLElement).focus();
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shot(d.revisionId, 'back', hex)} alt={`Back of design ${d.slot}`} width={1360} height={1200} className="shirt w-full" />
                <span className="mt-1 flex items-center justify-between gap-1">
                  <span className="text-[0.92rem] font-bold sm:text-base">Design {d.slot}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shot(d.revisionId, 'front', hex)} alt={`Front of design ${d.slot}`} width={1360} height={1200} className="shirt w-9 max-sm:hidden" />
                </span>
                {chosen && <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-accent text-bg sm:size-7"><Check className="size-4" strokeWidth={3} aria-hidden /></span>}
              </button>
            );
          })}
        </div>

        {canChange ? (
          <section className="glass mt-5 p-5 sm:p-7" aria-label="Your shirt">
            <div className="grid gap-5 sm:grid-cols-2">
              <Choice label="Size" placeholder="Choose a size" list={sizes} value={sizeId} onChange={setSize} />
              <Choice label="Colour" placeholder="Choose a colour" list={colours} value={colourId} onChange={setColour} hex={colour?.hex} />
              <Choice label="Shirt type" placeholder="Choose a type" list={types} value={typeId} onChange={setType} />
            </div>
            <button type="button" className="btn btn-primary btn-hero mt-6 w-full" disabled={!ready} onClick={() => setConfirm(true)}>Review my T-shirt</button>
            <p className="hint mt-3 text-center" aria-live="polite">{ready ? `Design ${slot}, ${type.name}, size ${size.name}, ${colour.name}.` : !design ? 'Pick a design first, then your shirt.' : 'Complete every choice to continue.'}</p>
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
              {[['Design', `Design ${slot}`], ['Shirt type', type.name], ['Size', size.name], ['Colour', colour.name], ['Quantity', '1']].map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
            </dl>
            {current && <p className="mt-4 text-muted">This replaces your current choice on order {current.reference}.</p>}
          </>
        )}
      </Dialog>
    </div>
  );
}
