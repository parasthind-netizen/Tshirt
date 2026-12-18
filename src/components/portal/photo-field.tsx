'use client';
import { ImagePlus, RefreshCw, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { toast } from '@/components/ui/toast';

const MB = 1024 * 1024;

/**
 * Choose a photo to send with feedback, see it, change it or take it away. `existing` is the address of the photo that
 * was sent before, if any; `removed` says it is to go.
 */
export function PhotoField({ file, onFile, existing = null, removed = false, onRemove, hint = 'A photo of them, or one that says something about working together.' }: {
  file: File | null; onFile: (file: File | null) => void; existing?: string | null; removed?: boolean; onRemove?: () => void; hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setLocal(null);
    const url = URL.createObjectURL(file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const shown = local ?? (!removed ? existing : null);
  const choose = (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > 20 * MB) return void toast.error('Photos can be at most 20 MB. Choose a smaller one.');
    if (!/^image\/(jpeg|png|webp)$/.test(chosen.type)) return void toast.error('Choose a JPEG, PNG or WebP photo.');
    onFile(chosen);
  };
  return (
    <div>
      <input ref={input} id={id} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { const chosen = e.currentTarget.files?.[0]; e.currentTarget.value = ''; choose(chosen); }} />
      {shown ? (
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown} alt="The photo you are sending" className="size-24 shrink-0 rounded-xl border border-line object-cover sm:size-28" />
          <div className="flex flex-col items-start gap-2">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => input.current?.click()}><RefreshCw className="size-4" aria-hidden />Change photo</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => (file ? onFile(null) : onRemove?.())}><X className="size-4" aria-hidden />Remove photo</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} className="group flex w-full items-center gap-4 rounded-2xl border-2 border-dashed border-[color-mix(in_srgb,var(--accent)_40%,transparent)] bg-[var(--glass)] p-4 text-left transition-colors hover:border-accent hover:bg-[var(--glass-strong)]">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] text-accent transition-transform group-hover:scale-110"><ImagePlus className="size-6" aria-hidden /></span>
          <span className="min-w-0"><span className="block font-bold">Add a photo</span><span className="block text-[0.9rem] text-muted">{hint}</span></span>
        </button>
      )}
    </div>
  );
}
