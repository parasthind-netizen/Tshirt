'use client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { createShirtMaterial, shirtGeometry, STUDIO_AMBIENT, STUDIO_LIGHTS } from './model';
import { printFaceReady } from './front-sheet';
import { Cloth, Ribbon, type Glow } from './pieces';
import type { ShirtArt } from './store';

type Props = {
  colour: string;
  art: ShirtArt;
  /** Shown on the ribbon once the back is revealed. */
  words: string;
  /** Changing it plays the reveal again. */
  take: number;
  onReady: () => void;
  onDone: () => void;
  onFail: () => void;
};

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const span = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
/** Lights up, front, one turn, back, ribbon. In seconds. */
const REVEAL = { settle: 1.6, turn: 3, end: 6.4, ribbon: 5.6 };

type Loaded = { geometry: THREE.BufferGeometry; front: THREE.Texture; back: THREE.Texture };

function Shirt({ colour, art, words, take, onReady, onDone, onFail, glow }: Props & { glow: React.RefObject<Glow> }) {
  const group = useRef<THREE.Group>(null);
  const lights = useRef<(THREE.Light | null)[]>([]);
  const clock = useRef({ t: 0, take, done: false });
  const drag = useRef({ active: false, x: 0, yaw: 0, speed: 0 });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [ribbon, setRibbon] = useState(false);
  const { camera, size, gl } = useThree();
  const calls = useRef({ onReady, onDone, onFail });
  calls.current = { onReady, onDone, onFail };

  useEffect(() => {
    let live = true;
    let mine: Loaded | undefined;
    const texture = async (url: string) => {
      const t = await new THREE.TextureLoader().loadAsync(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      return t;
    };
    Promise.all([shirtGeometry(), texture(art.front), texture(art.back), printFaceReady()]).then(
      ([geometry, front, back]) => {
        if (!live) return;
        mine = { geometry, front, back };
        setLoaded(mine);
        calls.current.onReady();
      },
      () => live && calls.current.onFail(),
    );
    return () => {
      live = false;
      mine?.front.dispose();
      mine?.back.dispose();
    };
  }, [art.front, art.back, gl]);

  const material = useMemo(
    () => createShirtMaterial(colour, { front: loaded?.front, back: loaded?.back, frontSize: art.frontSize, backSize: art.backSize }),
    [colour, loaded, art.frontSize, art.backSize],
  );
  useEffect(() => () => material.dispose(), [material]);

  // Drag to turn the shirt once the reveal has finished.
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => {
      if (!clock.current.done) return;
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
    const lost = () => calls.current.onFail();
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('webglcontextlost', lost);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('webglcontextlost', lost);
    };
  }, [gl]);

  useFrame((_, delta) => {
    if (!group.current || !loaded) return;
    const c = clock.current;
    const d = drag.current;
    if (c.take !== take) {
      Object.assign(c, { t: 0, take, done: false });
      Object.assign(d, { yaw: 0, speed: 0 });
      setRibbon(false);
    }
    const dt = Math.min(delta, 0.05);
    c.t += dt;
    if (!d.active) {
      d.yaw += d.speed;
      d.speed *= 0.93;
    }
    const enter = 1 - (1 - span(c.t, 0, REVEAL.settle)) ** 3;
    const turn = ease(span(c.t, REVEAL.turn, REVEAL.end));
    let yaw = -0.7 * (1 - enter) + Math.PI * turn;
    if (c.t > REVEAL.ribbon && !ribbon) setRibbon(true);
    if (c.t > REVEAL.end) {
      yaw += Math.sin((c.t - REVEAL.end) * 0.6) * 0.12;
      if (!c.done) {
        c.done = true;
        calls.current.onDone();
      }
    }
    // Starts close and dark, pulls back through the turn, and settles on the words.
    const zoom = 1 - 0.2 * (1 - enter) + 0.12 * Math.sin(Math.PI * turn) - 0.03 * turn;
    const distance = Math.max(33, 37 / (size.width / size.height)) / (2 * Math.tan((13 * Math.PI) / 180));
    group.current.rotation.y = yaw + d.yaw;
    group.current.position.y = -3 * (1 - enter);
    camera.position.set(0, -0.6, distance * zoom);
    camera.lookAt(0, -1.1, 0);

    const light = 0.04 + 0.96 * enter ** 2;
    const base = [STUDIO_AMBIENT.intensity, ...STUDIO_LIGHTS.map((l) => l.intensity)];
    lights.current.forEach((l, i) => l && (l.intensity = base[i] * light));
    material.userData.uniforms.time.value = c.t;
    material.userData.uniforms.breeze.value = 0.5 + 1.4 * Math.sin(Math.PI * turn);
    glow.current.power = light * (0.85 + 0.35 * Math.sin(Math.PI * turn));
  });

  return (
    <>
      <hemisphereLight ref={(l) => void (lights.current[0] = l)} args={[STUDIO_AMBIENT.sky, STUDIO_AMBIENT.ground, 0]} />
      {STUDIO_LIGHTS.map((l, i) => <directionalLight key={i} ref={(x) => void (lights.current[i + 1] = x)} position={[...l.position]} intensity={0} color={l.colour} />)}
      <group ref={group}>{loaded && <mesh geometry={loaded.geometry} material={material} />}</group>
      {loaded && <Ribbon words={words} shown={ribbon} still={false} />}
    </>
  );
}

/** The reveal: a short film of the ordered shirt in its own spotlight. */
export default function ShirtStage(props: Props) {
  const glow = useRef<Glow>({ x: 0, y: 0, power: 0 });
  return (
    <Canvas flat dpr={[1, 1.8]} camera={{ fov: 26, near: 1, far: 400, position: [0, -0.6, 74] }} gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }} fallback={null} aria-hidden>
      <Cloth glow={glow} still={false} />
      <Shirt {...props} glow={glow} />
    </Canvas>
  );
}
