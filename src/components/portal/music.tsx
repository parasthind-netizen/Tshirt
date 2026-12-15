'use client';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Config = { src: string; volume: number; playOn: 'portal' | 'reveal' | 'both' } | null;
type Music = { available: boolean; playing: boolean; muted: boolean; start: () => void; toggle: () => void; toggleMute: () => void };
const Context = createContext<Music>({ available: false, playing: false, muted: false, start: () => {}, toggle: () => {}, toggleMute: () => {} });
export const useMusic = () => useContext(Context);

const MUTE_KEY = 'techsara-muted';
const remember = (muted: boolean) => {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Private browsing: the choice simply lasts for this visit.
  }
};

/**
 * Lives in the portal layout, which stays mounted between pages, so one audio element keeps playing
 * through navigation. Nothing plays until the employee clicks something that asks for it.
 */
export function MusicProvider({ config, children }: { config: Config; children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const fade = useRef(0);
  const path = usePathname();
  const [wanted, setWanted] = useState(false);
  const [muted, setMuted] = useState(false);
  const onReveal = path.startsWith('/portal/reveal');
  const available = !!config && (config.playOn === 'both' || (config.playOn === 'reveal') === onReveal);
  const playing = available && wanted;

  useEffect(() => {
    try {
      setMuted(localStorage.getItem(MUTE_KEY) === '1');
    } catch {
      // Storage is unavailable; start unmuted.
    }
  }, []);

  useEffect(() => {
    const el = audio.current;
    if (!el || !config) return;
    cancelAnimationFrame(fade.current);
    const target = playing ? config.volume / 100 : 0;
    if (playing && el.paused) {
      el.volume = 0;
      el.play().catch(() => setWanted(false));
    }
    const step = () => {
      const gap = target - el.volume;
      if (Math.abs(gap) < 0.01) {
        el.volume = target;
        if (!playing) el.pause();
        return;
      }
      const before = el.volume;
      el.volume = Math.min(1, Math.max(0, before + gap * 0.08));
      // iPhones ignore volume set by a page. Stop fading there and just play or pause.
      if (el.volume === before) {
        if (!playing) el.pause();
        return;
      }
      fade.current = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(fade.current);
  }, [playing, config]);

  const start = useCallback(() => setWanted(true), []);
  const toggle = useCallback(() => setWanted((w) => !w), []);
  const toggleMute = useCallback(() => setMuted((m) => (remember(!m), !m)), []);

  return (
    <Context.Provider value={{ available, playing, muted, start, toggle, toggleMute }}>
      {config && <audio ref={audio} src={config.src} loop preload="none" muted={muted} data-testid="music" />}
      {children}
    </Context.Provider>
  );
}

export function MusicControls() {
  const { available, playing, muted, toggle, toggleMute } = useMusic();
  if (!available) return null;
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Background music">
      <button type="button" className="btn btn-quiet btn-sm" onClick={toggle} aria-label={playing ? 'Pause music' : 'Play music'}>
        {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        <span className="hidden sm:inline">{playing ? 'Pause music' : 'Play music'}</span>
      </button>
      <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={toggleMute} aria-pressed={muted} aria-label={muted ? 'Unmute music' : 'Mute music'}>
        {muted ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
      </button>
    </div>
  );
}
