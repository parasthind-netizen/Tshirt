'use client';
import { Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Brand } from '@/components/brand';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { stage } from '@/components/shirt/store';
import { firstWord, greetingLines } from '@/lib/greeting';
import { Doll } from './doll';
import { House } from './house';
import { useMusic } from './music';
import { useVoice } from './voice';

const seen = () => {
  try {
    return sessionStorage.getItem('techsara-entered') === '1';
  } catch {
    return false;
  }
};
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = { logo: string | null; nameWithLogo: boolean; company: string; title: string; heading: string; body: string; greeting: string; voice: string | null; name: string };
/**
 * The doll's entrance: her house waits with its door shut until everything has loaded, she comes out, runs to the
 * middle, speaks, then runs to her place on the left while the page behind comes into focus.
 */
type Act = 'load' | 'knock' | 'door' | 'run' | 'speak' | 'aside' | 'done';

/**
 * Opening moment, once per visit. The page waits behind it; when it closes, the shirt flies to its place on the page.
 * Its button is also the interaction browsers need before music may play.
 */
export function Welcome({ logo, nameWithLogo, company, title, heading, body, greeting, voice, name }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const actor = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const door = useRef<SVGPathElement>(null);
  const knocked = useRef<() => void>(() => {});
  const entered = useRef(false);
  const [show, setShow] = useState(false);
  const [act, setAct] = useState<Act>('load');
  const [caption, setCaption] = useState(false);
  const { start, available, muted } = useMusic();
  const { face, speaking, loaded, speak, stop } = useVoice(voice);
  const hello = greetingLines(greeting, { first_name: name, company_name: firstWord(company), event_title: title });
  const words = hello.join(' ');
  const hasDoll = hello.length > 0;
  const aloud = !!voice && !muted;
  // The entrance reads these when it needs them, so a change never restarts it.
  const now = useRef({ aloud, words });
  useEffect(() => {
    now.current = { aloud, words };
  });

  // Before paint, so the page never flashes first.
  useLayoutEffect(() => {
    if (!seen()) setShow(true);
  }, []);
  useLayoutEffect(() => {
    if (!show) return;
    document.documentElement.dataset.welcome = '';
    if (!ref.current?.open) ref.current?.showModal();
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

  /** Her transform at each spot. She is laid out at her largest, the size she has in the middle of the screen. */
  const at = useCallback((spot: 'door' | 'middle' | 'place', along = 1) => {
    const { offsetWidth: w, offsetHeight: h } = actor.current!;
    const home = place.current!.getBoundingClientRect();
    const middle = { x: innerWidth / 2, foot: innerHeight / 2 + h / 2, s: 1 };
    let to = middle;
    if (spot === 'place') to = { x: home.left + home.width / 2, foot: home.bottom, s: home.height / h };
    if (spot === 'door') {
      const d = door.current!.getBoundingClientRect();
      const s0 = (d.height * 0.88) / h;
      // Steady running looks slow far away and fast close by: size goes with one over the distance.
      const s = 1 / (1 / s0 + (1 - 1 / s0) * along);
      const near = (s - s0) / (1 - s0);
      const x = d.left + d.width / 2;
      to = { x: x + (middle.x - x) * near + Math.sin(along * Math.PI * 2.5) * w * 0.16 * s * (1 - along), foot: d.bottom + (middle.foot - d.bottom) * near, s };
    }
    return `translate(${(to.x - home.left - (w * to.s) / 2).toFixed(1)}px, ${(to.foot - home.top - h * to.s).toFixed(1)}px) scale(${to.s.toFixed(4)})`;
  }, []);

  useEffect(() => {
    if (!show || !hasDoll) return;
    let gone = false;
    const el = actor.current!;
    const move = async (path: string[], duration: number, easing = 'linear') => {
      const run = el.animate(path.map((transform) => ({ transform })), { duration, easing });
      el.style.transform = path[path.length - 1];
      await run.finished.catch(() => {});
    };
    /** Without sound, her words are shown for as long as they take to read. */
    const greet = async () => {
      if (now.current.aloud && (await speak())) return;
      if (gone) return;
      setCaption(true);
      await wait(Math.max(4500, now.current.words.split(' ').length * 340));
      setCaption(false);
    };
    const everything = async () => {
      const pictures = [...(ref.current?.querySelectorAll('img') ?? [])].map((img) => img.decode().catch(() => {}));
      const page = document.readyState === 'complete' ? null : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
      await Promise.race([wait(15_000), Promise.all([page, document.fonts.ready, stage.ready(), loaded(), ...pictures])]);
    };
    const play = async () => {
      if (calm()) {
        el.style.transform = at('place');
        el.style.opacity = '1';
        setAct('done');
        await everything();
        if (!gone) await greet();
        return;
      }
      await Promise.all([everything(), wait(900)]);
      if (gone) return;
      // After signing in she may speak at once. After a reload browsers forbid sound until a tap, so people knock.
      if (now.current.aloud && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
        setAct('knock');
        await new Promise<void>((resolve) => (knocked.current = resolve));
        if (gone) return;
      }
      setAct('door');
      await wait(650);
      if (gone) return;
      el.style.transform = at('door', 0);
      el.style.opacity = '1';
      el.animate([{ opacity: 0 }, { opacity: 1 }], 260);
      await wait(750);
      if (gone) return;
      setAct('run');
      await move(Array.from({ length: 41 }, (_, i) => at('door', (i / 40) * (1.45 - (0.45 * i) / 40))), 2300);
      if (gone) return;
      el.style.transform = at('middle');
      setAct('speak');
      await wait(250);
      if (!gone) await greet();
      if (gone) return;
      await wait(350);
      if (gone) return;
      setAct('aside');
      await move([at('middle'), at('place')], 1500, 'cubic-bezier(0.5, 0.05, 0.3, 1)');
      if (gone) return;
      el.style.transform = at('place');
      setAct('done');
    };
    void play();
    return () => void (gone = true);
  }, [show, hasDoll, at, loaded, speak]);

  const blurred = show && ['knock', 'door', 'run', 'speak'].includes(act);
  useEffect(() => {
    stage.rest(blurred);
    return () => stage.rest(false);
  }, [blurred]);

  // She keeps to her spot when the window changes.
  useEffect(() => {
    if (!show || !hasDoll || (act !== 'speak' && act !== 'done')) return;
    const settle = () => void (actor.current!.style.transform = at(act === 'done' ? 'place' : 'middle'));
    const watch = new ResizeObserver(settle);
    watch.observe(ref.current!);
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, [show, hasDoll, act, at]);
  const open = act === 'done' || !hasDoll;
  useEffect(() => {
    if (show && open) ref.current?.querySelector<HTMLElement>('.btn-primary')?.focus({ preventScroll: true });
  }, [show, open]);

  const enter = (withMusic: boolean) => {
    if (entered.current) return;
    entered.current = true;
    stop();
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
  const pose = act === 'run' ? 'run' : act === 'aside' ? 'left' : act === 'done' ? 'happy' : undefined;
  return (
    <dialog ref={ref} data-act={hasDoll ? act : 'done'} onClose={() => enter(false)} onClick={() => act === 'knock' && knocked.current()} aria-labelledby="welcome-title" aria-describedby={hasDoll ? 'welcome-words' : undefined} className={`welcome m-0 h-dvh max-h-none w-screen max-w-none overflow-x-hidden bg-transparent text-ink backdrop:!bg-transparent backdrop:!backdrop-blur-none ${open ? 'overflow-y-auto' : 'overflow-y-hidden'}`}>
      <div className="relative min-h-full">
        <div className="mx-auto flex min-h-dvh max-w-[112rem] flex-col px-5 py-4 sm:px-8 lg:py-6">
          <Brand full logo={logo} name={nameWithLogo} company={company} className="h-9" />
          {hasDoll && <p id="welcome-words" className="sr-only">{words}</p>}
          <div className={`grid flex-1 content-center items-center gap-x-4 sm:gap-x-8 ${hasDoll ? 'grid-cols-[auto_minmax(0,1fr)] wide:grid-cols-[19rem_minmax(0,1fr)]' : ''}`}>
            <div className={`@container flex min-w-0 flex-col items-center text-center ${hasDoll ? 'col-span-2 wide:col-span-1 wide:col-start-2' : ''}`}>
              <ShirtSlot priority={2} words={`Welcome ${name}`} className="h-[min(31svh,20rem)] w-full max-w-2xl shrink-0 max-sm:[@media(max-height:600px)]:h-[24svh] wide:h-[clamp(7rem,calc(60svh-6.5rem),30rem)]" />
              <p id="welcome-title" className="poster mt-3 max-w-[16ch] text-[clamp(2.75rem,min(14cqw,13.5svh),8.25rem)] sm:mt-4 sm:max-w-none wide:text-[clamp(2.75rem,min(10cqw,13.5svh),8.25rem)]">{heading}</p>
              <p className="mt-4 max-w-xl text-[1.05rem] text-muted max-lg:[@media(max-height:700px)]:hidden">{body}</p>
            </div>
            {hasDoll && (
              <div ref={place} inert={!open} className="relative z-20 col-start-1 mt-4 aspect-[320/420] h-40 sm:h-56 wide:row-span-2 wide:row-start-1 wide:mt-0 wide:h-[clamp(9rem,calc(80svh-8rem),27rem)] wide:self-center wide:justify-self-center">
                <div ref={actor} className="doll-actor" onClick={() => open && !speaking && aloud && void speak()}><Doll ref={face} speaking={speaking} pose={pose} /></div>
                {open && voice && <button type="button" onClick={() => (speaking ? stop() : void speak())} aria-label={speaking ? 'Stop the greeting' : 'Hear the greeting'} className="absolute -right-2 top-0 z-10 grid size-10 place-items-center rounded-full border-2 border-bg bg-accent text-bg transition-transform hover:scale-110">{speaking ? <VolumeX className="size-[1.15rem]" aria-hidden /> : <Volume2 className="size-[1.15rem]" aria-hidden />}</button>}
              </div>
            )}
            <div inert={!open} className={`mt-4 flex justify-center gap-2 max-sm:[&>.btn]:min-h-12 max-sm:[&>.btn]:px-4 max-sm:[&>.btn]:text-base sm:mt-6 sm:gap-3 ${hasDoll ? 'col-start-2 max-sm:flex-col max-sm:[&>.btn]:whitespace-normal max-sm:[&>.btn]:leading-tight sm:flex-wrap' : 'flex-wrap'}`}>
              <button type="button" className="btn btn-primary btn-hero" onClick={() => enter(true)}>Enter event</button>
              {available && <button type="button" className="btn btn-quiet btn-hero" onClick={() => enter(false)}>Enter without music</button>}
            </div>
          </div>
        </div>
        {hasDoll && (
          <>
            <div className="veil" aria-hidden />
            <div className="doll-scene">
              <div className="doll-path" aria-hidden />
              <House door={door} />
              {act === 'knock' && <button type="button" autoFocus className="btn btn-primary btn-hero pulse-ring pointer-events-auto absolute left-1/2 top-[calc(55svh+2rem)] -translate-x-1/2">Knock on the door</button>}
            </div>
            {caption && <p className="doll-caption rise" aria-hidden>{words}</p>}
          </>
        )}
      </div>
    </dialog>
  );
}
