'use client';
import Lenis from 'lenis';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/** Eases mouse-wheel scrolling. Phones already scroll smoothly, and people who asked for less motion keep the plain kind. */
export function SmoothScroll() {
  const lenis = useRef<Lenis | null>(null);
  const path = usePathname();
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce), (pointer: coarse)').matches) return;
    const instance = new Lenis({ autoRaf: true, lerp: 0.1, anchors: true, prevent: (node) => !!node.closest('dialog, textarea, select') });
    lenis.current = instance;
    return () => {
      instance.destroy();
      lenis.current = null;
    };
  }, []);
  useEffect(() => {
    // A glide still running from the last page must not drag the new one down.
    lenis.current?.stop();
    lenis.current?.start();
  }, [path]);
  return null;
}
