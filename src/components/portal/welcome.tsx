'use client';
import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Brand } from '@/components/brand';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { Doll } from './doll';
import { useMusic } from './music';
import { useVoice } from './voice';

const seen = () => {
  try {
    return sessionStorage.getItem('techsara-entered') === '1';
  } catch {
    return false;
  }
};

/** Fills in the names. "Techsara" + "Techsara T-Shirt Day" and "Launch Event" + "Event" should not say the word twice. */
const say = (text: string, vars: Record<string, string>) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '').replace(/(^|\s)(\S+)[^\S\n]+\2(?=[\s.!?]|$)/gi, '$1$2').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

type Props = { logo: string | null; nameWithLogo: boolean; company: string; title: string; heading: string; body: string; greeting: string; aloud: boolean; name: string };

/**
 * Opening moment, once per visit. The page waits behind it; when it closes, the shirt flies to its place on the page.
 * Its button is also the interaction browsers need before music may play.
 */
export function Welcome({ logo, nameWithLogo, company, title, heading, body, greeting, aloud, name }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [show, setShow] = useState(false);
  const { start, available, muted } = useMusic();
  const { ready, speaking, heard, speak, stop } = useVoice();
  const entered = useRef(false);
  const hello = say(greeting, { first_name: name, company_name: company.split(' ')[0], event_title: title });
  const words = hello.join(' ');
  const talks = aloud && ready && !!words;
  // She speaks as her bubble appears. After a reload the browser keeps her silent until the first click, handled below.
  useEffect(() => {
    if (!show || !talks || muted || heard.current || !(navigator.userActivation?.hasBeenActive ?? true)) return;
    const timer = setTimeout(() => speak(words), 1000);
    return () => clearTimeout(timer);
  }, [show, talks, muted, words, speak, heard]);
  // Before paint, so the page never flashes first.
  useLayoutEffect(() => {
    if (!seen()) setShow(true);
  }, []);
  useLayoutEffect(() => {
    if (!show) return;
    document.documentElement.dataset.welcome = '';
    if (!ref.current?.open) ref.current?.showModal();
    // Ready for the Enter key, without scrolling a small screen past the greeting.
    ref.current?.querySelector<HTMLElement>('.btn-primary')?.focus({ preventScroll: true });
    ref.current?.scrollTo(0, 0);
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
    if (entered.current) return;
    entered.current = true;
    // Someone who goes straight in still gets her greeting, without the part about the button.
    if (withMusic && talks && !muted && !heard.current) speak(hello[0]);
    else stop();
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
    <dialog ref={ref} onClose={() => enter(false)} onClick={(e) => talks && !speaking && !(e.target as Element).closest('button') && (!heard.current || (e.target as Element).closest('.doll')) && speak(words)} aria-labelledby="welcome-title" className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overflow-x-hidden bg-transparent text-ink backdrop:!bg-transparent backdrop:!backdrop-blur-none">
      <div className="mx-auto flex min-h-full max-w-[112rem] flex-col px-5 py-4 sm:px-8 lg:py-6">
        <Brand full logo={logo} name={nameWithLogo} company={company} className="h-9" />
        <div className={`grid flex-1 content-center items-end gap-x-8 ${hello.length ? 'wide:grid-cols-[minmax(0,1fr)_19rem]' : ''}`}>
          <div className="@container flex min-w-0 flex-col items-center text-center">
            <ShirtSlot priority={2} words={`Welcome ${name}`} className="h-[min(27svh,18rem)] w-full max-w-2xl shrink-0 max-sm:[@media(max-height:600px)]:h-[21svh] wide:h-[clamp(7rem,calc(60svh-6.5rem),30rem)]" />
            <p id="welcome-title" className="poster words-in mt-3 max-w-[16ch] text-[clamp(2.75rem,min(14cqw,13.5svh),8.25rem)] sm:max-w-none sm:mt-4 wide:text-[clamp(2.75rem,min(10cqw,13.5svh),8.25rem)]">{heading}</p>
            <p className="rise mt-4 max-w-xl text-[1.05rem] text-muted [animation-delay:0.25s] max-lg:[@media(max-height:760px)]:hidden">{body}</p>
          </div>
          {hello.length > 0 && (
            <div className="mx-auto mt-4 flex w-full max-w-md items-end gap-3 sm:gap-4 wide:col-start-2 wide:row-span-2 wide:row-start-1 wide:mt-0 wide:flex-col wide:items-center wide:gap-5 wide:self-center">
              <div className="bubble min-w-0 flex-1 wide:w-full wide:flex-none">
                {talks && <button type="button" onClick={() => (speaking ? stop() : speak(words))} aria-label={speaking ? 'Stop the greeting' : 'Hear the greeting'} className="absolute -right-2 -top-6 z-10 grid size-9 place-items-center rounded-full border-2 border-bg bg-accent text-bg transition-transform hover:scale-110">{speaking ? <VolumeX className="size-[1.15rem]" aria-hidden /> : <Volume2 className="size-[1.15rem]" aria-hidden />}</button>}
                {hello.map((p, i) => <p key={i} className={i ? 'mt-1 text-[0.9rem] font-medium leading-snug lg:mt-1.5 lg:text-base' : 'text-[0.975rem] font-bold leading-snug sm:text-[1.1rem] lg:text-[1.3rem]'}>{p.split(/(\S+-\S+)/).map((w, j) => (j % 2 ? <span key={j} className="whitespace-nowrap">{w}</span> : w))}</p>)}
              </div>
              <Doll speaking={speaking} className="h-32 w-auto shrink-0 min-[360px]:h-40 sm:h-48 wide:h-[clamp(8rem,calc(80svh-11.5rem),25rem)]" />
            </div>
          )}
          <div className="rise mt-4 flex flex-wrap justify-center gap-2 [animation-delay:0.4s] max-sm:[&>.btn]:min-h-12 max-sm:[&>.btn]:px-4 max-sm:[&>.btn]:text-base sm:mt-6 sm:gap-3">
            <button type="button" className="btn btn-primary btn-hero" onClick={() => enter(true)}>Enter event</button>
            {available && <button type="button" className="btn btn-quiet btn-hero" onClick={() => enter(false)}>Enter without music</button>}
          </div>
        </div>
      </div>
    </dialog>
  );
}
