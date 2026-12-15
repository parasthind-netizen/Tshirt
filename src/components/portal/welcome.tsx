'use client';
import { useEffect, useRef, useState } from 'react';
import { useMusic } from './music';

/** Opening moment, once per visit. Its button is the interaction browsers need before music may play. */
export function Welcome({ title, heading, body, name }: { title: string; heading: string; body: string; name: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [show, setShow] = useState(false);
  const { start, available } = useMusic();
  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem('techsara-entered') === '1';
    } catch {
      seen = false;
    }
    if (!seen) setShow(true);
  }, []);
  useEffect(() => {
    if (show && !ref.current?.open) ref.current?.showModal();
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
    <dialog ref={ref} onClose={() => enter(false)} aria-labelledby="welcome-title" className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-bg text-ink" style={{ backgroundImage: 'radial-gradient(70% 60% at 50% 0%, color-mix(in srgb, var(--accent) 30%, transparent), transparent)' }}>
      <div className="grid min-h-full place-items-center px-6 py-12 text-center">
        <div className="rise max-w-2xl">
          <p className="text-muted">{title}</p>
          <p id="welcome-title" className="mt-5 font-display text-[clamp(2.4rem,1.4rem+5vw,4.75rem)] font-bold leading-[1.02] tracking-[-0.03em]">{heading}</p>
          <p className="mx-auto mt-6 max-w-lg text-lg text-muted">Welcome, {name}. {body}</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-primary !min-h-13 px-8 !text-lg" onClick={() => enter(true)} autoFocus>Enter event</button>
            {available && <button type="button" className="btn btn-quiet !min-h-13" onClick={() => enter(false)}>Enter without music</button>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
