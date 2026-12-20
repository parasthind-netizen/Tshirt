'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Loudness readings per second of speech. */
const READINGS = 30;
const RATE = 24000;

let player: HTMLAudioElement | undefined;
const sound = () => (player ??= new Audio());

/** A tenth of a second of silence as a sound file. */
let silence = '';
function quiet() {
  if (silence) return silence;
  const file = new DataView(new ArrayBuffer(44 + 1600));
  const text = (at: number, value: string) => [...value].forEach((c, i) => file.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); file.setUint32(4, 36 + 1600, true); text(8, 'WAVEfmt '); file.setUint32(16, 16, true); file.setUint16(20, 1, true); file.setUint16(22, 1, true);
  file.setUint32(24, 8000, true); file.setUint32(28, 16000, true); file.setUint16(32, 2, true); file.setUint16(34, 16, true); text(36, 'data'); file.setUint32(40, 1600, true);
  return (silence = URL.createObjectURL(new Blob([file.buffer], { type: 'audio/wav' })));
}

/**
 * Plays a moment of silence. Browsers keep a page quiet until a tap, except where someone has allowed the site, and trying
 * is the only sure way to know. Called from a tap it also unlocks the player: iPhones let it play later only after that.
 */
export async function allowSound() {
  const el = sound();
  const before = el.src;
  el.src = quiet();
  const allowed = await el.play().then(() => true, () => false);
  el.pause();
  if (before) el.src = before;
  return allowed;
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
    // The moment of silence used to ask for permission is not speech.
    el.onplaying = () => el.src === url && setSpeaking(true);
    el.onpause = el.onended = el.onerror = () => {
      if (el.src !== url) return;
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
    if (!el.src || el.src === silence) return false;
    finished.current?.();
    const end = new Promise<true>((resolve) => (finished.current = () => resolve(true)));
    el.currentTime = 0;
    return el.play().then(() => end, () => false as const);
  }, []);
  const loaded = useCallback(() => loading.current, []);
  /** How far she is into the greeting, in seconds, and how long it is. Captions follow it. */
  const clock = useCallback(() => {
    const el = sound();
    return { at: el.currentTime, length: Number.isFinite(el.duration) ? el.duration : 0, quiet: loudness.current };
  }, []);

  return { face, speaking, loaded, speak, stop, clock };
}
