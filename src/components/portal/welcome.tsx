'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { useMusic } from './music';

const seen = () => {
  try {
    return sessionStorage.getItem('techsara-entered') === '1';
  } catch {
    return false;
  }
};

/**
 * Opening moment, once per visit. The page waits behind it; when it closes, the shirt flies to its place on the page.
 * Its button is also the interaction browsers need before music may play.
 */
export function Welcome({ title, heading, body, name }: { title: string; heading: string; body: string; name: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [show, setShow] = useState(false);
  const { start, available } = useMusic();
  // Before paint, so the page never flashes first.
  useLayoutEffect(() => {
    if (!seen()) setShow(true);
  }, []);
  useLayoutEffect(() => {
    if (!show) return;
    document.documentElement.dataset.welcome = '';
    if (!ref.current?.open) ref.current?.showModal();
    return () => void delete document.documentElement.dataset.welcome;
  }, [show]);
  // The page behind must not scroll away under the welcome screen.
  useEffect(() => {
    if (!show) return;
    const stay = (e: Event) => e.preventDefault();
    const el = ref.current;
    el?.addEventListener('wheel', stay, { passive: false });
    return () => el?.removeEventListener('wheel', stay);
  }, [show]);
  const enter = (withMusic: boolean) => {
    try {
      sessionStorage.setItem('techsara-entered', '1');
    } catch {
      // Without storage the welcome appears again next time.
    }
    if (withMusic) start();
    ref.current?.close();
    setShow(false);
  };
  if (!show) return null;
  return (
    <dialog ref={ref} onClose={() => enter(false)} aria-labelledby="welcome-title" className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overflow-x-hidden bg-transparent text-ink backdrop:!bg-transparent backdrop:!backdrop-blur-none">
      <div className="flex min-h-full flex-col items-center justify-center px-5 py-6 text-center">
        <ShirtSlot priority={2} words={`Welcome ${name}`} className="h-[min(44svh,30rem)] w-full max-w-2xl shrink-0" />
        <p id="welcome-title" className="poster words-in mt-5 max-w-[16ch] text-[clamp(2.9rem,min(13vw,13.5svh),8.25rem)] sm:max-w-none">{heading}</p>
        <p className="rise mt-5 max-w-xl text-[1.05rem] text-muted [animation-delay:0.25s]"><span className="sr-only">{title}. </span>Welcome, {name}. {body}</p>
        <div className="rise mt-7 flex flex-wrap justify-center gap-3 [animation-delay:0.4s]">
          <button type="button" className="btn btn-primary btn-hero" onClick={() => enter(true)} autoFocus>Enter event</button>
          {available && <button type="button" className="btn btn-quiet btn-hero" onClick={() => enter(false)}>Enter without music</button>}
        </div>
      </div>
    </dialog>
  );
}
