'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Brand } from '@/components/brand';
import { ShirtSlot } from '@/components/shirt/stage-host';
import { stage } from '@/components/shirt/store';
import { firstWord, greetingLines } from '@/lib/greeting';
import { Doll } from './doll';
import { House } from './house';
import { useMusic } from './music';
import { hasEntered, rememberEntered } from './entered';
import { begun, Say, spotFor, timeline, type Spot } from './say';
import { allowSound, useVoice } from './voice';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = { logo: string | null; nameWithLogo: boolean; company: string; title: string; heading: string; body: string; greeting: string; voice: string | null; name: string };
/**
 * The doll's entrance: her house waits with its door shut until everything has loaded and somebody knocks. She comes out,
 * runs to the middle, speaks, then runs to her place on the left while the page behind comes into focus.
 */
type Act = 'load' | 'knock' | 'door' | 'run' | 'speak' | 'aside' | 'done';

/**
 * Opening moment after signing in, also after a reload, until somebody enters the event. The page waits behind it; when it closes, the shirt flies to its place on the page.
 * Its button is also the interaction browsers need before music may play.
 */
export function Welcome({ logo, nameWithLogo, company, title, heading, body, greeting, voice: current, name }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const actor = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const door = useRef<SVGPathElement>(null);
  const knocked = useRef<() => void>(() => {});
  const tapped = useRef(false);
  const left = useRef(false);
  // The page may update itself while she speaks. She keeps the recording she began with.
  const [voice] = useState(current);
  const [show, setShow] = useState(false);
  const [act, setAct] = useState<Act>('load');
  // Her words beside her while she says them: how far she has got, and where the bubble sits.
  const [talk, setTalk] = useState<{ voiced: boolean; done: boolean } | null>(null);
  const [heard, setHeard] = useState(0);
  const [spot, setSpot] = useState<Spot | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { start, available } = useMusic();
  const { face, speaking, loaded, speak, stop, clock } = useVoice(show ? voice : null);
  const hello = greetingLines(greeting, { first_name: name, company_name: firstWord(company), event_title: title });
  const words = hello.join(' ');
  const paragraphs = hello.map((p) => p.split(/\s+/).filter(Boolean));
  const count = paragraphs.flat().length;
  const hasDoll = hello.length > 0;
  // The entrance reads these when it needs them, so a change never restarts it. Muting the music does not silence her.
  const now = useRef({ voice, words, paragraphs });
  useEffect(() => {
    now.current = { voice, words, paragraphs };
  });

  /** She says her greeting, with her words beside her. Without sound, they are shown for as long as they take to read. */
  const say = useCallback(async (gone: () => boolean = () => false) => {
    if (now.current.voice) {
      setTalk({ voiced: true, done: false });
      if (await speak()) {
        setTalk({ voiced: true, done: true });
        await wait(900);
        setTalk(null);
        return;
      }
    }
    if (gone()) return setTalk(null);
    setTalk({ voiced: false, done: false });
    await wait(Math.max(4500, now.current.words.split(' ').length * 340));
    setTalk(null);
  }, [speak]);

  // The bubble follows her voice, word by word, and keeps beside her when the window changes.
  useEffect(() => {
    if (!talk) return;
    const place = () => frame.current && actor.current && setSpot(spotFor(actor.current.getBoundingClientRect(), frame.current.getBoundingClientRect(), now.current.paragraphs.map((p) => p.join(' '))));
    place();
    addEventListener('resize', place);
    if (talk.done) {
      setHeard(Number.MAX_SAFE_INTEGER);
      return () => removeEventListener('resize', place);
    }
    const t0 = performance.now();
    let times: number[][] | null = null;
    let frameId = 0;
    const tick = () => {
      const { paragraphs: words } = now.current;
      if (talk.voiced) {
        const c = clock();
        if (!times && c.length > 0) times = timeline(words, c.quiet, c.length);
        setHeard(times ? begun(times, c.at) : 0);
      } else {
        times ??= timeline(words);
        setHeard(begun(times, (performance.now() - t0) / 1000));
      }
      frameId = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frameId);
      removeEventListener('resize', place);
    };
  }, [talk, clock]);

  // Before paint, so the page never flashes first.
  useLayoutEffect(() => {
    setShow(!hasEntered());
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
    const greet = () => say(() => gone);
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
      let set = false;
      const ready = Promise.all([everything(), wait(900)]).then(() => void (set = true));
      // On a slow connection people can knock already, and she comes once the rest is there.
      await Promise.race([ready, wait(6000)]);
      if (gone) return;
      // Browsers allow sound only after a tap. The knock is that tap, so she is always heard.
      setAct('knock');
      await new Promise<void>((resolve) => (knocked.current = resolve));
      if (gone) return;
      if (!set) setAct('load');
      await ready;
      if (gone) return;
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
  }, [show, hasDoll, at, loaded, say]);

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
    if (left.current) return;
    left.current = true;
    rememberEntered();
    stop();
    setTalk(null);
    if (withMusic) start();
    ref.current?.close();
    setShow(false);
  };
  /** A tap or a key anywhere will do. Asking again from inside the tap is what unlocks the sound. */
  const knock = () => {
    if (act !== 'knock' || tapped.current) return;
    tapped.current = true;
    void Promise.race([allowSound(), wait(1500)]).then(() => knocked.current());
  };
  if (!show) return null;
  const pose = act === 'run' ? 'run' : act === 'aside' ? 'left' : act === 'done' ? 'happy' : undefined;
  return (
    <dialog ref={ref} data-act={hasDoll ? act : 'done'} onClose={() => enter(false)} onClick={knock} onKeyDown={(e) => e.key !== 'Escape' && e.key !== 'Tab' && knock()} aria-labelledby="welcome-title" aria-describedby={hasDoll ? 'welcome-words' : undefined} className={`welcome m-0 h-dvh max-h-none w-screen max-w-none overflow-x-hidden bg-transparent text-ink backdrop:!bg-transparent backdrop:!backdrop-blur-none ${open ? 'overflow-y-auto' : 'overflow-y-hidden'}`}>
      <div ref={frame} className="relative min-h-full">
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
                <div ref={actor} className="doll-actor" onClick={() => open && !speaking && !talk && void say()}><Doll ref={face} speaking={speaking} pose={pose} /></div>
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
              {act === 'load' && <p role="status" className="absolute left-1/2 top-[calc(55svh+2.75rem)] -translate-x-1/2 whitespace-nowrap text-[1.05rem] text-muted">Getting ready…</p>}
              {act === 'knock' && <button type="button" autoFocus className="btn btn-primary btn-hero pulse-ring pointer-events-auto absolute left-1/2 top-[calc(55svh+2rem)] -translate-x-1/2">Knock on the door</button>}
            </div>
            {talk && spot && <Say paragraphs={paragraphs} at={heard} spot={spot} live={talk.voiced && speaking} done={talk.done} key={talk.voiced ? 'voiced' : 'quiet'} />}
          </>
        )}
      </div>
    </dialog>
  );
}
