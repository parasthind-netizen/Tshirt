'use client';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { submitShirt } from '@/app/actions/portal';
import { Field } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Option = { id: string; name: string };
type Props = {
  designs: { slot: number; revisionId: string }[];
  sizes: Option[];
  types: Option[];
  defaults: { slot: number | null; colourId: string | null; typeId: string | null };
  colours: { id: string; name: string; hex: string }[];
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

export function Picker({ designs, sizes, colours, types, defaults, canChange, current }: Props) {
  const [slot, setSlot] = useState<number | null>([current?.slot, defaults.slot, designs.length === 1 ? designs[0].slot : null].find((x) => designs.some((d) => d.slot === x)) ?? null);
  const [sizeId, setSize] = useState(initial(sizes, current?.size, null));
  const [colourId, setColour] = useState(initial(colours, current?.colourName, defaults.colourId))
  const [typeId, setType] = useState(initial(types, current?.type, defaults.typeId));
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { act, pending } = useAction();
  const colour = colours.find((c) => c.id === colourId);
  const hex = (colour ?? colours[0]).hex;
  const design = designs.find((d) => d.slot === slot);
  const size = sizes.find((s) => s.id === sizeId);
  const type = types.find((t) => t.id === typeId);
  const ready = design && size && colour && type;

  return (
    <>
      <div className={`mt-8 grid gap-5 ${designs.length > 1 ? 'lg:grid-cols-3' : 'max-w-xl'}`} role="radiogroup" aria-label="Designs">
        {designs.map((d, i) => {
          const chosen = d.slot === slot;
          return (
            <button
              key={d.slot} type="button" role="radio" aria-checked={chosen} aria-label={`Design ${d.slot}`} disabled={!canChange} tabIndex={chosen || (slot === null && i === 0) ? 0 : -1}
              className={`glass relative overflow-hidden p-4 text-left transition-[border-color,background-color] ${chosen ? '!border-accent !bg-[var(--glass-strong)]' : 'enabled:hover:!border-accent/50'}`}
              onClick={() => setSlot(d.slot)}
              onKeyDown={(e) => {
                const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                const to = (i + step + designs.length) % designs.length;
                setSlot(designs[to].slot);
                (e.currentTarget.parentElement?.children[to] as HTMLElement).focus();
              }}
            >
              <span className="flex items-center justify-between">
                <span className="font-display text-xl font-semibold">Design {d.slot}</span>
                <span className={`grid size-7 place-items-center rounded-full border ${chosen ? 'border-accent bg-accent text-bg' : 'border-line'}`}>{chosen && <Check className="size-4" strokeWidth={3} aria-hidden />}</span>
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shot(d.revisionId, 'back', hex)} alt={`Back of design ${d.slot}`} width={1360} height={1200} className="shirt mt-2 w-full" />
              <span className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shot(d.revisionId, 'front', hex)} alt={`Front of design ${d.slot}`} width={1360} height={1200} className="shirt w-24" />
                <span className="hint">Techsara logo on the front</span>
              </span>
            </button>
          );
        })}
      </div>

      {canChange ? (
        <section className="glass mt-6 p-6 sm:p-8" aria-label="Size and colour">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
            <Choice label="Shirt type" placeholder="Choose a type" list={types} value={typeId} onChange={setType} />
            <Choice label="Size" placeholder="Choose a size" list={sizes} value={sizeId} onChange={setSize} />
            <Choice label="Colour" placeholder="Choose a colour" list={colours} value={colourId} onChange={setColour} hex={colour?.hex} />
            <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => setConfirm(true)}>Review my T-shirt</button>
          </div>
          <p className="hint mt-3" aria-live="polite">{ready ? `Design ${slot}, ${type.name}, size ${size.name}, ${colour.name}.` : !design ? 'Pick a design first, then your shirt.' : 'Complete every choice to continue.'}</p>
          {types.length > 1 && <p className="hint mt-1">The pictures show a round-neck shirt. Yours is made in the type you choose.</p>}
        </section>
      ) : current && <div className="mt-6"><Link href="/portal/reveal" className="btn btn-primary">Watch the reveal</Link></div>}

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
            <div className="grid gap-4 sm:grid-cols-2">
              {(['front', 'back'] as const).map((side) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={side} src={shot(design.revisionId, side, hex)} alt={`${side === 'front' ? 'Front' : 'Back'} of your T-shirt`} width={1360} height={1200} className="shirt w-full" />
              ))}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
              {[['Design', `Design ${slot}`], ['Shirt type', type.name], ['Size', size.name], ['Colour', colour.name], ['Quantity', '1']].map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
            </dl>
            {current && <p className="mt-4 text-muted">This replaces your current choice on order {current.reference}.</p>}
          </>
        )}
      </Dialog>
    </>
  );
}
