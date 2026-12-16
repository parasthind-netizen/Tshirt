'use client';
import dynamic from 'next/dynamic';
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { StageBoundary } from './boundary';
import type { SitePrint } from './front-sheet';
import { stage, useStage, type ShirtArt, type Slot } from './store';
import { use3d } from './use-3d';

const StageCanvas = dynamic(() => import('./stage-canvas'), { ssr: false });

/** One 3D scene behind every employee page. It stays mounted between pages, so the shirt travels with them. */
export function StageHost() {
  const { wanted, off } = useStage();
  const support = use3d();
  useEffect(() => {
    if (support && !support.webgl) stage.fail();
  }, [support]);
  if (!wanted || off || !support?.webgl) return null;
  return (
    <div className="stage" aria-hidden>
      <StageBoundary fallback={null} onFail={stage.fail}><StageCanvas reduced={support.reduced} /></StageBoundary>
    </div>
  );
}

/** Put this on a page to get the moving background. */
export function Backdrop({ logo, company, shirt: { widthIn, xIn, topIn, gapIn, colours } }: { logo: string | null; company: string; shirt: SitePrint & { colours: string[] } }) {
  const palette = colours.join();
  useLayoutEffect(() => stage.addBackdrop(logo ? `/api/logo?v=${logo}` : null, company, { widthIn, xIn, topIn, gapIn, colours: palette ? palette.split(',') : [] }), [logo, company, widthIn, xIn, topIn, gapIn, palette]);
  return null;
}

/** For pages with their own 3D view. */
export function StagePause() {
  useLayoutEffect(() => stage.pause(), []);
  return null;
}

type Props = {
  className?: string;
  view?: Slot['view'];
  colour?: string;
  art?: ShirtArt;
  line?: string;
  words?: string;
  priority?: number;
  /** Let people turn the shirt by dragging. */
  turnable?: boolean;
  /** Shown when 3D is not available. */
  flat?: string;
  label?: string;
};

export function ShirtSlot({ className = '', view = 'front', colour = '#dde6f0', art, line, words, priority = 0, turnable, flat = '/shirt.webp', label }: Props) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const slot = useRef<Slot | null>(null);
  const { off } = useStage();

  useLayoutEffect(() => {
    slot.current = { el: ref.current!, view: 'front', colour: '#dde6f0', priority: 0, yaw: 0, spin: 0 };
    stage.set(id, slot.current);
    return () => stage.set(id, null);
  }, [id]);
  useLayoutEffect(() => {
    if (!slot.current) return;
    // Turning to another side starts from a clean angle.
    if (slot.current.view !== view) slot.current.yaw = 0;
    Object.assign(slot.current, { view, colour, art, line, words, priority });
    stage.wake();
  }, [view, colour, art, line, words, priority]);

  useEffect(() => {
    const el = ref.current;
    if (!turnable || !el) return;
    let last: number | null = null;
    let speed = 0;
    let frame = 0;
    const coast = () => {
      if (last !== null || Math.abs(speed) < 0.0005 || !slot.current) return;
      slot.current.yaw += speed;
      speed *= 0.94;
      stage.wake();
      frame = requestAnimationFrame(coast);
    };
    const down = (e: PointerEvent) => {
      last = e.clientX;
      speed = 0;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (last === null || !slot.current) return;
      speed = (e.clientX - last) * 0.011;
      slot.current.yaw += speed;
      last = e.clientX;
      stage.wake();
    };
    const up = () => {
      last = null;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(coast);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [turnable]);

  return (
    <div ref={ref} className={`${className} ${turnable && !off ? 'cursor-grab touch-pan-y select-none active:cursor-grabbing' : ''}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {off && <img src={flat} alt="" className="shirt size-full object-contain" />}
    </div>
  );
}
