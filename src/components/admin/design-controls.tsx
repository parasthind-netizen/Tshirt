'use client';
import { Field } from '@/components/ui/bits';

export function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      {(p) => <span className="flex items-center gap-3"><input {...p} type="range" className="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /><output className="tabular w-16 shrink-0 text-right text-[0.9rem]">{value}{unit}</output></span>}
    </Field>
  );
}

export function Swatches({ colours, value, onChange }: { colours: { id: string; name: string; hex: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Preview shirt colour">
      {colours.map((c) => <button key={c.id} type="button" role="radio" aria-checked={c.id === value} aria-label={c.name} title={c.name} className={`size-8 rounded-full border-2 ${c.id === value ? 'border-accent' : 'border-white/25'}`} style={{ background: c.hex }} onClick={() => onChange(c.id)} />)}
    </div>
  );
}
