'use client';
import { ArrowLeft, ImagePlus, LoaderCircle, Lock, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { previewOwnDesign, saveOwnDesign, uploadOwnDesignImage } from '@/app/actions/portal';
import { Notice } from '@/components/ui/bits';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/components/ui/use-action';

type Style = 'quote' | 'stack' | 'badge';
type Draft = { style: Style; headline: string; support: string; imageId: string | null; token: string | null };
type Colour = { id: string; name: string; hex: string };
const STYLES: [Style, string, string][] = [['quote', 'Bold quote', 'Large words with a quotation mark'], ['stack', 'Stacked', 'Words stacked big and small'], ['badge', 'Badge', 'Words around a round badge']];
const MB = 1024 * 1024;

/** Their own words, an image if they like, and a live picture of the shirt. The logo and colours are not theirs to change. */
export function OwnDesigner({ draft, colours, colourId: firstColour, title }: { draft: Draft | null; colours: Colour[]; colourId: string; title: string }) {
  const [design, setDesign] = useState<Draft>(draft ?? { style: 'quote', headline: '', support: '', imageId: null, token: null });
  const [colourId, setColourId] = useState(firstColour);
  const [local, setLocal] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<{ front: string; back: string; problems: string[]; notes: string[]; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const router = useRouter();
  const { act, pending } = useAction();
  const set = (patch: Partial<Draft>) => setDesign((d) => ({ ...d, ...patch }));
  const key = JSON.stringify([design, colourId]);
  const empty = !design.headline.trim() && !design.imageId;

  // Drawn by the same renderer as the print file, a moment after the last change.
  useEffect(() => {
    if (empty) return setPreview(null);
    const id = ++request.current;
    const timer = setTimeout(async () => {
      const r = await previewOwnDesign(design, colourId).catch(() => null);
      if (id !== request.current) return;
      if (r?.ok) {
        setPreview({ ...r.data, key });
        setError(null);
      } else setError(r && !r.ok ? r.error : 'We could not reach the server. Check your connection.');
    }, 450);
    return () => clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => void (local && URL.revokeObjectURL(local)), [local]);

  const upload = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > 20 * MB) return void toast.error('Images can be at most 20 MB. Choose a smaller one.');
    if (!/^image\/(jpeg|png|webp)$/.test(chosen.type)) return void toast.error('Choose a JPEG, PNG or WebP image.');
    const form = new FormData();
    form.set('file', chosen);
    setUploading(true);
    try {
      const r = await act(() => uploadOwnDesignImage(form), { refresh: false });
      if (!r) return;
      setLocal(URL.createObjectURL(chosen));
      set({ imageId: r.data.imageId, token: r.data.token });
      if (r.data.warning) toast.error(r.data.warning);
    } finally {
      setUploading(false);
    }
  };
  const save = async () => {
    if (await act(() => saveOwnDesign(design), { refresh: false, success: 'Your design is ready to choose.' })) {
      router.push('/portal/designs?pick=98');
      router.refresh();
    }
  };
  const fresh = preview?.key === key;
  const problems = fresh ? preview.problems : [];
  const size = (s: string) => [...s].length;

  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <div className="lg:col-start-2">
        <h1 className={title}>Make your own</h1>
        <p className="mt-3 max-w-xl text-muted">Write your own words, and add a picture if you like. It is printed on the back.</p>
        <p className="mt-3 flex max-w-xl items-start gap-2 text-[0.95rem] text-muted"><Lock className="mt-1 size-4 shrink-0 text-accent" aria-hidden />The logo on the front and the print colours stay as the event team set them, the same as on your other designs.</p>
      </div>

      <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="lg:sticky lg:top-24">
          <div className="relative">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.back} alt="The back of your design" width={1020} height={900} className={`shirt w-full transition-opacity duration-300 ${fresh ? '' : 'opacity-60'}`} />
            ) : (
              <div className="shirt grid aspect-[1360/1200] w-full place-items-center rounded-3xl text-center text-muted"><span className="max-w-xs">{empty ? 'Write a main line or add an image to see your shirt.' : 'Drawing your shirt…'}</span></div>
            )}
            {!fresh && !empty && <LoaderCircle className="absolute right-4 top-4 size-6 animate-spin text-accent" aria-label="Updating the picture" />}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview && <img src={preview.front} alt="The front, with the logo" width={1020} height={900} className="shirt w-24" />}
            <div role="radiogroup" aria-label="Shirt colour to look at" className="flex flex-wrap gap-2">
              {colours.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={c.id === colourId} aria-label={c.name} title={c.name} onClick={() => setColourId(c.id)}
                  className={`size-8 rounded-full border-2 transition-transform ${c.id === colourId ? 'scale-110 border-accent' : 'border-white/30 hover:scale-105'}`} style={{ background: c.hex }} />
              ))}
            </div>
          </div>
          <p className="hint mt-2 text-center">The front keeps the logo. Choose the shirt colour and size when you order.</p>
        </div>
      </div>

      <form className="glass p-5 sm:p-7 lg:col-start-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="label !text-[1.05rem]" htmlFor="own-headline">Main line</label>
        <input id="own-headline" className="input" value={design.headline} maxLength={60} onChange={(e) => set({ headline: e.target.value })} placeholder="Say it big" autoComplete="off" />
        <p className="mt-1.5 flex justify-between text-[0.9rem] text-muted"><span>{design.imageId ? 'Optional with an image.' : 'Printed large.'}</span><span className="tabular">{size(design.headline)} / 60</span></p>

        <label className="label mt-5 !text-[1.05rem]" htmlFor="own-support">Smaller line <span className="font-normal text-muted">(optional)</span></label>
        <textarea id="own-support" className="input" rows={3} value={design.support} maxLength={140} onChange={(e) => set({ support: e.target.value })} placeholder="A few more words" />
        <p className="mt-1.5 text-right text-[0.9rem] text-muted"><span className="tabular">{size(design.support)} / 140</span></p>

        <p className="label mt-4 !text-[1.05rem]">Image <span className="font-normal text-muted">(optional)</span></p>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { const chosen = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void upload(chosen); }} />
        {design.imageId ? (
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={local ?? `/api/own-image?v=${design.imageId}`} alt="Your image" className="size-24 shrink-0 rounded-xl border border-line object-cover" />
            <div className="flex flex-col items-start gap-2">
              <button type="button" className="btn btn-quiet btn-sm" disabled={uploading} onClick={() => file.current?.click()}>{uploading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}Change image</button>
              <button type="button" className="btn btn-quiet btn-sm" disabled={uploading} onClick={() => { set({ imageId: null, token: null }); setLocal(null); }}><X className="size-4" aria-hidden />Remove image</button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={uploading} onClick={() => file.current?.click()} className="group flex w-full items-center gap-4 rounded-2xl border-2 border-dashed border-[color-mix(in_srgb,var(--accent)_40%,transparent)] bg-[var(--glass)] p-4 text-left transition-colors enabled:hover:border-accent enabled:hover:bg-[var(--glass-strong)]">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] text-accent">{uploading ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : <ImagePlus className="size-6" aria-hidden />}</span>
            <span><span className="block font-bold">{uploading ? 'Uploading…' : 'Add an image'}</span><span className="block text-[0.9rem] text-muted">It goes on top, with your words under it.</span></span>
          </button>
        )}

        {!design.imageId && (
          <fieldset className="mt-5">
            <legend className="label !text-[1.05rem]">Style</legend>
            <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Style">
              {STYLES.map(([id, name, hint]) => (
                <button key={id} type="button" role="radio" aria-checked={design.style === id} onClick={() => set({ style: id })}
                  className={`rounded-xl border p-3 text-left transition-colors ${design.style === id ? 'border-accent bg-[color-mix(in_srgb,var(--accent)_13%,transparent)]' : 'border-line hover:bg-[var(--glass-strong)]'}`}>
                  <span className="block font-bold">{name}</span><span className="mt-0.5 block text-[0.85rem] leading-snug text-muted">{hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <div className="mt-5 space-y-3" aria-live="polite">
          {error && <Notice tone="bad"><p>{error}</p></Notice>}
          {problems.length > 0 && <Notice tone="bad"><ul className="space-y-1">{problems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>}
          {fresh && preview.notes.length > 0 && <Notice><ul className="space-y-1">{preview.notes.map((p) => <li key={p}>{p}</li>)}</ul></Notice>}
        </div>
        <button className="btn btn-primary btn-hero mt-6 w-full" disabled={pending || uploading || empty || !fresh || problems.length > 0}>{pending ? 'Saving…' : 'Use this design'}</button>
        <p className="hint mt-3 text-center">It joins your other designs. You can change it until you submit your T-shirt.</p>
        <div className="mt-4 flex justify-center"><Link href="/portal/designs" className="btn btn-quiet btn-sm !rounded-full"><ArrowLeft className="size-4" aria-hidden />Back to my designs</Link></div>
      </form>
    </div>
  );
}
