'use client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { createShirtMaterial, loadShirtGeometry, STUDIO_AMBIENT, STUDIO_LIGHTS, type SheetSize } from './model';

export type ShirtArt = { front: string; back: string; frontSize: SheetSize; backSize: SheetSize };
type Props = {
  colour: string;
  art?: ShirtArt;
  /** idle: slow sway. reveal: front, then one turn to the back; changing `take` replays it. */
  mode: 'idle' | 'reveal';
  take?: number;
  onReady?: () => void;
  onDone?: () => void;
  onFail: () => void;
};

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const span = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
const REVEAL = { settle: 1.1, turn: 2.7, end: 6.2 };

function Shirt({ colour, art, mode, take = 0, onReady, onDone, onFail }: Props) {
  const group = useRef<THREE.Group>(null);
  const clock = useRef({ t: 0, take, done: false });
  const drag = useRef({ active: false, x: 0, yaw: 0, speed: 0 });
  const [loaded, setLoaded] = useState<{ geometry: THREE.BufferGeometry; front?: THREE.Texture; back?: THREE.Texture } | null>(null);
  const { camera, size, gl } = useThree();
  const calls = useRef({ onReady, onDone, onFail });
  calls.current = { onReady, onDone, onFail };

  useEffect(() => {
    let live = true;
    const texture = async (url: string) => {
      const t = await new THREE.TextureLoader().loadAsync(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      return t;
    };
    Promise.all([loadShirtGeometry(), art && texture(art.front), art && texture(art.back)]).then(
      ([geometry, front, back]) => {
        if (!live) return;
        setLoaded({ geometry, front: front || undefined, back: back || undefined });
        calls.current.onReady?.();
      },
      () => live && calls.current.onFail(),
    );
    return () => {
      live = false;
    };
  }, [art?.front, art?.back, gl]); // eslint-disable-line react-hooks/exhaustive-deps

  const material = useMemo(
    () => createShirtMaterial(colour, { front: loaded?.front, back: loaded?.back, frontSize: art?.frontSize, backSize: art?.backSize }),
    [colour, loaded, art?.frontSize, art?.backSize],
  );
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => {
    loaded?.geometry.dispose();
    loaded?.front?.dispose();
    loaded?.back?.dispose();
  }, [loaded]);

  // Drag to turn the shirt once the reveal has finished.
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => {
      if (mode === 'reveal' && !clock.current.done) return;
      Object.assign(drag.current, { active: true, x: e.clientX });
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d.active) return;
      d.speed = (e.clientX - d.x) * 0.009;
      d.yaw += d.speed;
      d.x = e.clientX;
    };
    const up = () => void (drag.current.active = false);
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    const lost = () => calls.current.onFail();
    el.addEventListener('webglcontextlost', lost);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('webglcontextlost', lost);
    };
  }, [gl, mode]);

  useFrame((_, delta) => {
    if (!group.current || !loaded) return;
    const c = clock.current;
    const d = drag.current;
    if (c.take !== take) {
      Object.assign(c, { t: 0, take, done: false });
      Object.assign(d, { yaw: 0, speed: 0 });
    }
    c.t += Math.min(delta, 0.05);
    const distance = Math.max(32, 37 / (size.width / size.height)) / (2 * Math.tan((13 * Math.PI) / 180));
    if (!d.active) {
      d.yaw += d.speed;
      d.speed *= 0.93;
    }
    let yaw = Math.sin(c.t * 0.5) * 0.5;
    let zoom = 1;
    let lift = 0;
    if (mode === 'reveal') {
      const enter = 1 - (1 - span(c.t, 0, REVEAL.settle)) ** 3;
      const turn = ease(span(c.t, REVEAL.turn, REVEAL.end));
      yaw = -0.55 * (1 - enter) + Math.PI * turn;
      lift = -2.5 * (1 - enter);
      zoom = 1.12 - 0.1 * enter + 0.1 * Math.sin(Math.PI * turn) - 0.04 * turn;
      if (c.t > REVEAL.end) {
        yaw += Math.sin((c.t - REVEAL.end) * 0.6) * 0.07;
        if (!c.done) {
          c.done = true;
          calls.current.onDone?.();
        }
      }
    }
    group.current.rotation.y = yaw + d.yaw;
    group.current.position.y = lift;
    camera.position.set(0, -0.6, distance * zoom);
    camera.lookAt(0, -1.1, 0);
  });

  return <group ref={group}>{loaded && <mesh geometry={loaded.geometry} material={material} />}</group>;
}

export default function ShirtStage(props: Props) {
  return (
    <Canvas
      flat dpr={[1, 2]} camera={{ fov: 26, near: 1, far: 400, position: [0, -0.6, 74] }} gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      fallback={null} aria-hidden
    >
      <hemisphereLight args={[STUDIO_AMBIENT.sky, STUDIO_AMBIENT.ground, STUDIO_AMBIENT.intensity]} />
      {STUDIO_LIGHTS.map((l, i) => <directionalLight key={i} position={[...l.position]} intensity={l.intensity} color={l.colour} />)}
      <Shirt {...props} />
    </Canvas>
  );
}
