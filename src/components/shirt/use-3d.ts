'use client';
import { useEffect, useState } from 'react';

/** Whether this device can, and this person wants to, see motion in 3D. Null until checked. */
export function use3d() {
  const [state, setState] = useState<{ webgl: boolean; reduced: boolean } | null>(null);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    let webgl = false;
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      webgl = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl = false;
    }
    const update = () => setState({ webgl, reduced: query.matches });
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return state;
}
