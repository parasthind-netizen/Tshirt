'use client';
import { useEffect, useRef, useState } from 'react';
import { saveSiteShirt } from '@/app/actions/admin';
import { H, W, inks, paintFront, printFaceReady, silhouette, type SitePrint } from '@/components/shirt/front-sheet';
import { Field } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';
import { luminance } from '@/lib/colour';
import { FRONT_TOP, PLATE, SITE_SHIRT } from '@/lib/garment';

const percent = (inches: number, of: number) => `${(inches / of) * 100}%`;
/** Where the print sheet lies on the flat picture of the blank shirt. */
const SHEET = { left: percent((PLATE.widthIn - W / 100) / 2, PLATE.widthIn), top: percent(PLATE.topIn - FRONT_TOP, PLATE.heightIn), width: percent(W / 100, PLATE.widthIn), height: percent(H / 100, PLATE.heightIn) };

/** Placement of the logo and name on the 3D shirt that people see on the site. It changes nothing that is printed. */
type Colour = { id: string; name: string; hex: string };
type Form = SitePrint & { colourIds: string[] | null };

export function SiteShirtPanel({ logoId, company, colours, initial }: { logoId: string | null; company: string; colours: Colour[]; initial: Form }) {
  const [form, setForm] = useState(initial);
  const chosen = colours.filter((c) => !form.colourIds || form.colourIds.includes(c.id));
  const [shownId, setShown] = useState(chosen.find((c) => luminance(c.hex) > 0.22)?.id ?? chosen[0]?.id);
  const shade = colours.find((c) => c.id === shownId)?.hex ?? '#ffffff';
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mark, setMark] = useState<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const { act, pending } = useAction();
  const { ink } = inks(shade);
  useEffect(() => {
    let current = true;
    void Promise.all([printFaceReady(), logoId ? silhouette(`/api/admin/asset/${logoId}`, ink).catch(() => null) : null]).then(([, m]) => {
      if (!current) return;
      setMark(m);
      setReady(true);
    });
    return () => void (current = false);
  }, [logoId, ink]);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx && ready) paintFront(ctx, mark, ink, company, form);
  }, [form, mark, ready, ink, company]);

  const sideways = Math.round(((W / 100 - form.widthIn) / 2) * 10) / 10;
  const slider = (label: string, key: keyof SitePrint, min: number, max: number, step = 0.1) => (
    <Field label={label}>{(p) => <span className="flex items-center gap-3"><input {...p} type="range" className="range" min={min} max={max} step={step} value={form[key]} onChange={(e) => {
      const next = { ...form, [key]: Number(e.target.value) };
      // A wider print leaves less room to move sideways.
      const room = (W / 100 - next.widthIn) / 2;
      setForm({ ...next, xIn: Math.round(Math.min(room, Math.max(-room, next.xIn)) * 10) / 10 });
    }} /><output className="tabular w-16 shrink-0 text-right text-[0.9rem]">{form[key]} in</output></span>}</Field>
  );
  return (
    <section className="glass p-5 sm:p-6" data-testid="site-shirt">
      <h2>T-shirt on the website</h2>
      <p className="hint mt-1">The 3D shirt on the sign-in and employee pages. This does not change what is printed; that is under T-shirt Defaults.</p>
      <div className="mt-5 grid items-center gap-7 md:grid-cols-2">
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/shirt.webp" alt="Front of the website T-shirt with the logo and name in place" width={PLATE.width} height={PLATE.height} className="shirt w-full" />
          <div className="absolute inset-0 mix-blend-multiply" style={{ background: shade, maskImage: 'url(/shirt.webp)', maskSize: '100% 100%' }} aria-hidden />
          <canvas ref={canvas} width={W} height={H} className="absolute" style={SHEET} aria-hidden />
        </div>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void act(() => saveSiteShirt(form), { success: 'Website T-shirt saved.' }); }}>
          {slider('Up and down', 'topIn', 0, 12)}
          {slider('Left to right', 'xIn', -sideways, sideways)}
          {slider('Size', 'widthIn', 2, 10)}
          {mark && slider('Space between logo and name', 'gapIn', 0, 3, 0.05)}
          <fieldset>
            <legend className="label">Colours it changes through</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2.5">
              {colours.map((c) => (
                <label key={c.id} className="flex items-center gap-2">
                  <input type="checkbox" className="check" checked={chosen.includes(c)} onChange={(e) => {
                    const ids = colours.filter((o) => (o === c ? e.target.checked : chosen.includes(o))).map((o) => o.id);
                    setForm({ ...form, colourIds: ids.length === colours.length ? null : ids });
                    setShown(e.target.checked ? c.id : ids[0]);
                  }} />
                  <span className="size-5 rounded-full border border-white/30" style={{ background: c.hex }} aria-hidden />{c.name}
                </label>
              ))}
            </div>
            <p className="hint mt-2">With none ticked the shirt stays white. Add more colours under T-shirt Defaults.</p>
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-primary" disabled={pending}>Save website T-shirt</button>
            <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => setForm({ ...SITE_SHIRT })}>Reset</button>
          </div>
        </form>
      </div>
    </section>
  );
}
