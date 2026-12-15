'use client';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { submitShirt } from '@/app/actions/portal';
import { Field } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Props = {
  designs: { slot: number; revisionId: string }[];
  sizes: { id: string; label: string }[];
  colours: { id: string; name: string; hex: string }[];
  canChange: boolean;
  current: { slot: number; size: string; colourName: string; colourHex: string; reference: string } | null;
};
const shot = (revision: string, side: 'front' | 'back', hex: string) => `/api/mockup/${revision}/${side}?colour=${hex.slice(1).toLowerCase()}`;

export function Picker({ designs, sizes, colours, canChange, current }: Props) {
  const [slot, setSlot] = useState<number | null>(current?.slot ?? null);
  const [sizeId, setSize] = useState(sizes.find((s) => s.label === current?.size)?.id ?? '');
  const [colourId, setColour] = useState(colours.find((c) => c.name === current?.colourName)?.id ?? '');
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { act, pending } = useAction();
  const colour = colours.find((c) => c.id === colourId);
  const hex = (colour ?? colours[0]).hex;
  const design = designs.find((d) => d.slot === slot);
  const size = sizes.find((s) => s.id === sizeId);
  const ready = design && size && colour;

  return (
    <>
      <div className="mt-8 grid gap-5 lg:grid-cols-3" role="radiogroup" aria-label="Designs">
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
                <span className="hint">Techsara logo on the front, your words on the back</span>
              </span>
            </button>
          );
        })}
      </div>

      {canChange ? (
        <section className="glass mt-6 p-6 sm:p-8" aria-label="Size and colour">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
            <Field label="Size">
              {(p) => <select {...p} className="input" value={sizeId} onChange={(e) => setSize(e.target.value)}><option value="" disabled>Choose a size</option>{sizes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>}
            </Field>
            <Field label="Colour">
              {(p) => (
                <div className="relative">
                  <select {...p} className={`input ${colour ? '!pl-11' : ''}`} value={colourId} onChange={(e) => setColour(e.target.value)}><option value="" disabled>Choose a colour</option>{colours.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  {colour && <span className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 rounded-full border border-white/40" style={{ background: colour.hex }} aria-hidden />}
                </div>
              )}
            </Field>
            <button type="button" className="btn btn-primary sm:col-span-2 lg:col-span-1" disabled={!ready} onClick={() => setConfirm(true)}>Review my T-shirt</button>
          </div>
          <p className="hint mt-3" aria-live="polite">{ready ? `Design ${slot}, size ${size.label}, ${colour.name}.` : !design ? 'Pick a design first, then a size and colour.' : 'Choose a size and colour to continue.'}</p>
        </section>
      ) : current && <div className="mt-6"><Link href="/portal/reveal" className="btn btn-primary">Watch the reveal</Link></div>}

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Check your T-shirt" wide footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={() => setConfirm(false)}>Go back</button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={async () => {
            if (await act(() => submitShirt({ designRevisionId: design!.revisionId, sizeId, colourId }), { refresh: false })) router.push('/portal/reveal');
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
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[['Design', `Design ${slot}`], ['Size', size.label], ['Colour', colour.name], ['Quantity', '1']].map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
            </dl>
            {current && <p className="mt-4 text-muted">This replaces your current choice on order {current.reference}.</p>}
          </>
        )}
      </Dialog>
    </>
  );
}
