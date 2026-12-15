'use client';
import { Maximize, Minimize, RotateCcw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { recordReveal } from '@/app/actions/portal';
import { StageBoundary } from './boundary';
import { StagePause } from './stage-host';
import type { ShirtArt } from './store';
import { use3d } from './use-3d';

const ShirtStage = dynamic(() => import('./stage'), { ssr: false });

export function Reveal({ art, colour, colourName, mockups, label, words }: { art: ShirtArt; colour: string; colourName: string; mockups: { front: string; back: string }; label: string; words: string }) {
  const support = use3d();
  const box = useRef<HTMLDivElement>(null);
  const logged = useRef(false);
  const [take, setTake] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'playing' | 'done'>('loading');
  const [failed, setFailed] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [full, setFull] = useState(false);
  const flat = !!support && (!support.webgl || failed || (support.reduced && !optIn));

  const record = useCallback((mode: '3d' | 'static') => {
    if (logged.current) return;
    logged.current = true;
    void recordReveal(mode).catch(() => {});
  }, []);
  useEffect(() => {
    if (flat) record('static');
  }, [flat, record]);

  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    // iPhones have no element full screen, so cover the page instead.
    else if (box.current?.requestFullscreen) box.current.requestFullscreen().catch(() => setFull(true));
    else setFull((f) => !f);
  };

  return (
    <>
    <StagePause />
    <div ref={box} className={`relative flex flex-col overflow-hidden ${full ? 'fixed inset-0 z-50' : 'rounded-[28px] border border-line shadow-2xl'}`} style={{ background: 'radial-gradient(80% 70% at 50% 40%, color-mix(in srgb, var(--accent) 24%, var(--bg)), var(--bg))' }} data-testid="reveal" data-phase={flat ? 'static' : phase}>
      <div className={`relative w-full ${full ? 'flex-1' : 'h-[min(74svh,46rem)] min-h-[24rem]'}`} role="img" aria-label={label}>
        {flat ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 sm:flex-row sm:gap-6">
            {(['front', 'back'] as const).map((side) => (
              <figure key={side} className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mockups[side]} alt={`${side === 'front' ? 'Front' : 'Back'} of your ${colourName} T-shirt`} className="shirt min-h-0 max-w-full object-contain" />
                <figcaption className="hint">{side === 'front' ? 'Front' : 'Back'}</figcaption>
              </figure>
            ))}
          </div>
        ) : (
          support && (
            <StageBoundary fallback={null} onFail={() => setFailed(true)}>
              <div className={`h-full transition-opacity duration-700 ${phase === 'loading' ? 'opacity-0' : 'cursor-grab opacity-100 active:cursor-grabbing'}`}>
                <ShirtStage
                  colour={colour} art={art} words={words} take={take}
                  onReady={() => {
                    setPhase('playing');
                    record('3d');
                  }}
                  onDone={() => setPhase('done')} onFail={() => setFailed(true)}
                />
              </div>
            </StageBoundary>
          )
        )}
        {!flat && phase === 'loading' && <p className="absolute inset-0 grid place-items-center text-muted">Preparing your T-shirt…</p>}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 p-4">
        {flat ? (
          support?.webgl && !failed && (
            <button type="button" className="btn btn-quiet" onClick={() => setOptIn(true)}>Play the 3D reveal</button>
          )
        ) : (
          <button type="button" className="btn btn-quiet" disabled={phase === 'loading'} onClick={() => { setPhase('playing'); setTake((t) => t + 1); }}>
            <RotateCcw className="size-4" aria-hidden /> Replay
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={toggleFull}>
          {full ? <Minimize className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />} {full ? 'Exit full screen' : 'Full screen'}
        </button>
        {!flat && <p className="hint basis-full text-center" aria-live="polite">{phase === 'done' ? 'Drag to turn the shirt.' : ' '}</p>}
      </div>
    </div>
    </>
  );
}
