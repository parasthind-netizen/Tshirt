'use client';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { StageBoundary } from './boundary';
import { use3d } from './use-3d';

const ShirtStage = dynamic(() => import('./stage'), { ssr: false });

/** Decorative blank shirt on the sign-in screen. */
export function AmbientShirt() {
  const support = use3d();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!support?.webgl || support.reduced || failed) return null;
  return (
    <div className={`absolute inset-0 transition-opacity duration-1000 ${ready ? 'opacity-100' : 'opacity-0'}`} aria-hidden>
      <StageBoundary fallback={null}>
        <ShirtStage mode="idle" colour="#1b2a4a" onReady={() => setReady(true)} onFail={() => setFailed(true)} />
      </StageBoundary>
    </div>
  );
}
