'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Loudness readings per second of speech. */
const READINGS = 30;
const RATE = 24000;
/** A moment of silence as a sound file. */
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

let player: HTMLAudioElement | undefined;
const sound = () => (player ??= new Audio());

/**
 * Call this from the click that signs someone in. iPhones let a page play sound later, without another tap,
 * only through a player that a tap has already started.
 */
export function unlockVoice() {
  const el = sound();
  el.src = SILENCE;
  el.play().catch(() => {});
}

/** Plays the doll's recorded greeting and moves her mouth with it. Put `face` on the doll. */
export function useVoice(src: string | null) {
  const face = useRef<SVGSVGElement>(null);
  const loudness = useRef<number[]>([]);
  const loading = useRef<Promise<void>>(Promise.resolve());
  const finished = useRef<(() => void) | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!src) return;
    const el = sound();
    let url = '';
    let gone = false;
    el.onplaying = () => setSpeaking(true);
    el.onpause = el.onended = el.onerror = () => {
      setSpeaking(false);
      finished.current?.();
    };
    // Loaded in full first, so she never stops halfway to wait for the network.
    loading.current = fetch(src).then(async (r) => {
      if (!r.ok) return;
      const file = await r.arrayBuffer();
      if (gone) return;
      // Plain 16-bit sound after a 44-byte header, so its loudness can be read directly.
      const wave = new Int16Array(file.slice(44));
      const size = Math.floor(RATE / READINGS);
      loudness.current = Array.from({ length: Math.ceil(wave.length / size) }, (_, i) => wave.subarray(i * size, (i + 1) * size).reduce((top, v) => Math.max(top, Math.abs(v)), 0) / 32768);
      url = URL.createObjectURL(new Blob([file], { type: 'audio/wav' }));
      el.src = url;
    }).catch(() => {});
    return () => {
      gone = true;
      el.onplaying = el.onpause = el.onended = el.onerror = null;
      el.pause();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src]);

  useEffect(() => {
    if (!speaking || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const move = () => {
      const level = loudness.current[Math.floor(sound().currentTime * READINGS)] ?? 0;
      face.current?.style.setProperty('--talk', Math.min(1, level * 1.7).toFixed(2));
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [speaking]);

  const stop = useCallback(() => sound().pause(), []);
  /** Resolves when she has finished or was stopped: true if she was heard, false if the browser refused or there is nothing to play. */
  const speak = useCallback(async () => {
    const el = sound();
    if (!el.src.startsWith('blob:')) return false;
    finished.current?.();
    const end = new Promise<true>((resolve) => (finished.current = () => resolve(true)));
    el.currentTime = 0;
    return el.play().then(() => end, () => false as const);
  }, []);
  const loaded = useCallback(() => loading.current, []);

  return { face, speaking, loaded, speak, stop };
}
