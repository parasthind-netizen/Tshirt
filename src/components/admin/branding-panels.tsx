'use client';
import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { previewDesign, refreshDrafts, saveBranding, saveMusic, setNameWithLogo, uploadLogo, uploadMusic } from '@/app/actions/admin';
import { FileInput } from '@/components/admin/file-input';
import { Field, Notice } from '@/components/ui/bits';
import { useAction } from '@/components/ui/use-action';
import { DEFAULT_COLOURS, type DesignSpec, type Issue } from '@/lib/design-spec';

export type Asset = { id: string; name: string; width: number | null; height: number | null } | null;
const IMAGES = '.png,.jpg,.jpeg,.webp,.svg';

export function LogoSlotField({ slot, label, hint, asset, backdrop }: { slot: 'portalLogoId' | 'printLogoOnDarkId' | 'printLogoOnLightId'; label: string; hint: string; asset: Asset; backdrop: string }) {
  const { act, pending } = useAction();
  return (
    <div>
      <div className="mb-3 grid h-32 place-items-center rounded-xl border border-line p-4" style={{ background: backdrop }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {asset ? <img src={`/api/admin/asset/${asset.id}`} alt={`Current ${label.toLowerCase()}`} className="max-h-full max-w-full object-contain" /> : <span style={{ color: backdrop.startsWith('#f') ? '#44566b' : undefined }}>No logo yet</span>}
      </div>
      <Field label={label} hint={asset ? `${asset.name}${asset.width ? `, ${asset.width} × ${asset.height} px` : ''}` : hint}>
        {(p) => <FileInput {...p} accept={IMAGES} disabled={pending} onFile={(form) => act(() => uploadLogo(slot, form), { success: 'Logo saved.' })} />}
      </Field>
      {asset && <button type="button" className="btn btn-quiet btn-sm mt-3" disabled={pending} onClick={() => act(() => uploadLogo(slot, null), { success: 'Logo removed.' })}>Remove</button>}
    </div>
  );
}

export function LogoPanel({ logo, nameWithLogo, company }: { logo: Asset; nameWithLogo: boolean; company: string }) {
  const { act, pending } = useAction();
  return (
    <section className="glass p-5 sm:p-6">
      <h2 className="mb-4">Site logo</h2>
      <LogoSlotField slot="portalLogoId" label="Logo for the website" hint="Shown on the sign-in page and employee dashboard. A light logo on a transparent background works best." asset={logo} backdrop="var(--bg)" />
      <label className="mt-5 flex items-start gap-3 border-t border-line pt-5">
        <input type="checkbox" className="check mt-0.5" checked={nameWithLogo} disabled={pending} onChange={(e) => act(() => setNameWithLogo(e.target.checked), { success: e.target.checked ? 'The name now shows beside the logo.' : 'Only the logo shows now.' })} />
        <span>Show “{company}” beside the logo<span className="hint block">On the site and in emails. Turn it off if your logo already includes the name.</span></span>
      </label>
    </section>
  );
}

export function MusicPanel({ track, initial }: { track: Asset; initial: { enabled: boolean; playOn: 'portal' | 'reveal' | 'both'; volume: number } }) {
  const [form, setForm] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const { act, pending } = useAction();
  useEffect(() => {
    if (audio.current) audio.current.volume = form.volume / 100;
  }, [form.volume, track]);
  return (
    <section className="glass p-5 sm:p-6" data-testid="music-panel">
      <h2 className="mb-4">Background music</h2>
      <Field label={track ? 'Replace track' : 'Upload track'} hint={track ? `Current track: ${track.name}` : 'MP3, M4A, OGG or WAV, up to 25 MB. Use music you have the rights to play.'}>
        {(p) => <FileInput {...p} accept=".mp3,.m4a,.ogg,.wav,audio/*" disabled={pending} onFile={(data) => act(() => uploadMusic(data), { success: 'Music saved.' })} />}
      </Field>
      <form className="mt-5 space-y-5" onSubmit={(e) => { e.preventDefault(); void act(() => saveMusic(form), { success: 'Music settings saved.' }); }}>
        <label className="flex items-center gap-3"><input type="checkbox" className="check" checked={form.enabled} disabled={!track} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />Play music for employees</label>
        <Field label="Where it plays">{(p) => <select {...p} className="input" value={form.playOn} onChange={(e) => setForm({ ...form, playOn: e.target.value as typeof form.playOn })}><option value="both">Employee portal and 3D reveal</option><option value="portal">Employee portal only</option><option value="reveal">3D reveal only</option></select>}</Field>
        <Field label="Default volume" hint="iPhones ignore this and use the phone’s own volume.">
          {(p) => <span className="flex items-center gap-3"><input {...p} type="range" className="range" min={0} max={100} value={form.volume} onChange={(e) => setForm({ ...form, volume: Number(e.target.value) })} /><output className="tabular w-10 text-right">{form.volume}</output></span>}
        </Field>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-primary" disabled={pending}>Save music settings</button>
          {track && (
            <>
              <button type="button" className="btn btn-quiet" onClick={() => { const a = audio.current!; a.volume = form.volume / 100; if (a.paused) a.play().catch(() => {}); else a.pause(); }}>{playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}{playing ? 'Stop preview' : 'Preview at this volume'}</button>
              <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => act(() => uploadMusic(null), { success: 'Music removed.' })}>Remove track</button>
              <audio ref={audio} src={`/api/music?v=${track.id}`} loop preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
            </>
          )}
        </div>
      </form>
    </section>
  );
}

type Placement = { logoWidthIn: number; logoOffsetXIn: number; logoTopIn: number };
type PrintProps = { dark: Asset; light: Asset; colours: { id: string; name: string; hex: string; tone: 'DARK' | 'LIGHT' }[]; print: { frontWidthIn: number; frontHeightIn: number }; drafts: number; released: number; initial: Placement };

export function PrintLogoPanel({ dark, light, colours, print, drafts, released, initial }: PrintProps) {
  const [form, setForm] = useState(initial);
  const [colourId, setColour] = useState(colours[0]?.id ?? '');
  const [shot, setShot] = useState<{ front: string; issues: Issue[] } | null>(null);
  const request = useRef(0);
  const { act, pending } = useAction();
  useEffect(() => {
    const id = ++request.current;
    const spec: DesignSpec = {
      layout: 'quote', font: 'display', symbol: null, text: { headline: 'Preview', support: '', footer: '' }, frontText: null, colours: DEFAULT_COLOURS, placement: { xIn: 0, yIn: 0, scale: 1 },
      logo: { widthIn: form.logoWidthIn, offsetXIn: form.logoOffsetXIn, topIn: form.logoTopIn }, backArtwork: null, frontArtwork: null, photoBy: null, wordsBy: null,
    };
    const timer = setTimeout(async () => {
      const r = await previewDesign(spec, colourId).catch(() => null);
      if (r?.ok && id === request.current) setShot(r.data);
    }, 350);
    return () => clearTimeout(timer);
  }, [form, colourId, dark?.id, light?.id]);
  const slider = (label: string, key: keyof Placement, min: number, max: number) => (
    <Field label={label}>{(p) => <span className="flex items-center gap-3"><input {...p} type="range" className="range" min={min} max={max} step={0.1} value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} /><output className="tabular w-16 shrink-0 text-right text-[0.9rem]">{form[key]} in</output></span>}</Field>
  );
  return (
    <section className="glass p-5 sm:p-6">
      <h2>Print logo</h2>
      <p className="hint mt-1">Used when the front design under T-shirt Defaults is the company logo, inside a {print.frontWidthIn} × {print.frontHeightIn} in area.</p>
      <div className="mt-5 grid gap-7 lg:grid-cols-[1fr_1fr_1.15fr]">
        <div className="space-y-6">
          <LogoSlotField slot="printLogoOnDarkId" label="For dark shirts" hint="A light logo. Use SVG or a PNG at least 2,000 px wide." asset={dark} backdrop="#1b2a4a" />
          <LogoSlotField slot="printLogoOnLightId" label="For light shirts" hint="A dark logo. Without one, the shape of your other logo is printed in a dark colour." asset={light} backdrop="#f7f8fa" />
        </div>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void act(() => saveBranding(form), { success: 'Logo placement saved.' }); }}>
          {slider('Width', 'logoWidthIn', 1, 14)}{slider('Left to right', 'logoOffsetXIn', -7, 7)}{slider('From the top of the print area', 'logoTopIn', 0, 18)}
          <button className="btn btn-primary" disabled={pending}>Save placement</button>
          <div className="border-t border-line pt-5">
            <p className="text-[0.95rem]">Changes here apply to new designs. {released > 0 && `${released} approved or released ${released === 1 ? 'set keeps' : 'sets keep'} the logo they were approved with.`}</p>
            {drafts > 0 && <button type="button" className="btn btn-quiet mt-3" disabled={pending} onClick={() => act(() => refreshDrafts(), { success: 'Drafts updated.' })}>Apply to {drafts} draft {drafts === 1 ? 'set' : 'sets'}</button>}
          </div>
        </form>
        <div>
          <div className="mb-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Preview shirt colour">{colours.map((c) => <button key={c.id} type="button" role="radio" aria-checked={c.id === colourId} aria-label={c.name} title={c.name} className={`size-8 rounded-full border-2 ${c.id === colourId ? 'border-accent' : 'border-white/25'}`} style={{ background: c.hex }} onClick={() => setColour(c.id)} />)}</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shot ? <img src={shot.front} alt="Front of the T-shirt with the logo in place" width={1360} height={1200} className="shirt w-full" /> : <div className="grid aspect-[1360/1200] place-items-center text-muted">Drawing preview…</div>}
          <div className="mt-3 space-y-2">{shot?.issues.filter((i) => i.code !== 'contrast').map((i) => <Notice key={i.message} tone={i.level === 'error' ? 'bad' : 'warn'}><p>{i.message}</p></Notice>)}</div>
        </div>
      </div>
    </section>
  );
}
