'use client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { luminance } from '@/lib/colour';
import { createShirtMaterial, shirtGeometry, STUDIO_AMBIENT, STUDIO_LIGHTS } from './model';
import { printFaceReady } from './front-sheet';
import { createPaper, type Paper } from './paper';
import { Cloth, Ribbon, type Glow } from './pieces';
import { brand, stage, useStage } from './store';

const FOV = 26;
const DISTANCE = 110;
/** Room the shirt and its ribbon need, in inches. */
const ROOM = { w: 36, h: 30.5 };
const MIDDLE = 1.1;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** Seconds between two colours. */
const CHANGE = 5;
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

type Ready = { geometry: THREE.BufferGeometry; paper: Paper };

function Traveller({ still, ready, glow }: { still: boolean; ready: Ready; glow: React.RefObject<Glow> }) {
  const body = useRef<THREE.Group>(null);
  const turner = useRef<THREE.Group>(null);
  const { size, gl, invalidate } = useThree();
  const [words, setWords] = useState<string | undefined>();
  const [ribbonOn, setRibbonOn] = useState(false);

  const material = useMemo(() => createShirtMaterial('#dde6f0', { front: ready.paper.front, back: ready.paper.back }), [ready]);
  const colour = useMemo(() => new THREE.Color('#dde6f0'), []);
  useEffect(() => () => material.dispose(), [material]);

  // Artwork is fetched once and kept, so going back to a design is instant.
  const shelf = useRef(new Map<string, THREE.Texture | 'loading' | 'failed'>());
  useEffect(() => {
    const kept = shelf.current;
    return () => {
      kept.forEach((t) => typeof t !== 'string' && t.dispose());
      kept.clear();
    };
  }, []);
  const fetchArt = (url: string) => {
    const found = shelf.current.get(url);
    if (found) return typeof found === 'string' ? null : found;
    shelf.current.set(url, 'loading');
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
        shelf.current.set(url, t);
        invalidate();
      },
      undefined,
      () => shelf.current.set(url, 'failed'),
    );
    return null;
  };

  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') pointer.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 };
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, []);

  const m = useRef({
    t: 0, slot: '', from: { x: 0, y: 0, k: 1 }, blend: 1, x: 0, y: 0, k: 0, px: 0, py: 0, yaw: -2.4, look: 0, tip: 0,
    roll: 0, rollV: 0, pitch: 0, pitchV: 0, spins: 0, shownArt: '', wantedArt: '', wantedAt: 0, dyed: false, dye: 0, dyeShown: 0, dyeAt: 0,
  });

  useFrame((_, raw) => {
    if (!body.current || !turner.current) return;
    const s = m.current;
    const dt = Math.min(raw, 0.05);
    s.t += dt;
    const picked = stage.pick();
    body.current.visible = !!picked;
    if (!picked) {
      glow.current.power *= still ? 0 : 0.95;
      return;
    }
    const [id, slot, rect] = picked;

    // ── Where the page wants the shirt, in world units ──
    const perPixel = (2 * DISTANCE * Math.tan((FOV * Math.PI) / 360)) / size.height;
    const tx = (rect.left + rect.width / 2 - size.width / 2) * perPixel;
    const ty = (size.height / 2 - rect.top - rect.height / 2) * perPixel;
    const tk = Math.min(rect.width / ROOM.w, rect.height / ROOM.h) * perPixel;
    const edge = (size.height / 2) * perPixel + 16 * tk;
    if (s.slot !== id) {
      const first = !s.slot;
      const bothAway = Math.abs(s.y) > edge && Math.abs(ty) > edge;
      s.from = first ? { x: tx, y: ty - 9 * tk, k: tk * 0.72 } : { x: s.x, y: s.y, k: s.k };
      s.blend = bothAway ? 1 : 0;
      s.slot = id;
    }
    s.blend = still ? 1 : Math.min(1, s.blend + dt / 1.25);
    const e = ease(s.blend);
    s.x = s.from.x + (tx - s.from.x) * e;
    s.y = s.from.y + (ty - s.from.y) * e;
    s.k = s.from.k + (tk - s.from.k) * e;

    // ── It hangs, so it swings when moved ──
    const vx = dt ? (s.x - s.px) / dt : 0;
    const vy = dt ? (s.y - s.py) / dt : 0;
    s.px = s.x;
    s.py = s.y;
    if (still) s.roll = s.pitch = 0;
    else {
      s.rollV += (-46 * s.roll - 5.5 * s.rollV - clamp(vx, 90) * 0.09) * dt;
      s.roll = clamp(s.roll + s.rollV * dt, 0.4);
      s.pitchV += (-46 * s.pitch - 5.5 * s.pitchV + clamp(vy, 110) * 0.055) * dt;
      s.pitch = clamp(s.pitch + s.pitchV * dt, 0.35);
    }

    // ── Artwork: swap each side while it faces away ──
    const artKey = slot.art ? slot.art.back : 'paper';
    if (s.wantedArt !== artKey) {
      if (s.wantedArt && !still) s.spins += 1;
      s.wantedArt = artKey;
      s.wantedAt = s.t;
    }
    const uniforms = material.userData.uniforms;
    const front = slot.art ? fetchArt(slot.art.front) : ready.paper.front;
    const back = slot.art ? fetchArt(slot.art.back) : ready.paper.back;
    const facing = Math.cos(s.yaw);
    const rush = still || !s.shownArt || s.t - s.wantedAt > 2.2;
    if (front && uniforms.artFront.value !== front && (rush || facing < 0.1)) {
      uniforms.artFront.value = front;
      uniforms.frontSize.value.set(slot.art?.frontSize.width ?? 12, slot.art?.frontSize.height ?? 16);
    }
    if (back && uniforms.artBack.value !== back && (rush || facing > -0.1)) {
      uniforms.artBack.value = back;
      uniforms.backSize.value.set(slot.art?.backSize.width ?? 12, slot.art?.backSize.height ?? 16);
      s.shownArt = artKey;
    }
    // ── A shirt that is nobody's yet shows off the colours on offer, changing during a turn ──
    const hues = brand.colours;
    if (!slot.art && hues.length > 1 && !still && slot.view === 'front' && !slot.line && s.blend === 1 && s.t - s.dyeAt > CHANGE) {
      s.dye += 1;
      s.dyeAt = s.t;
      s.spins += 1;
    }
    if (s.dyeShown !== s.dye && (facing < 0 || s.t - s.dyeAt > 1.5)) s.dyeShown = s.dye;
    const shade = slot.art || !hues.length ? slot.colour : hues[s.dyeShown % hues.length];
    if (!slot.art) {
      ready.paper.drawFront(shade, brand.logo, brand.company, brand.print);
      ready.paper.drawBack(shade, slot.line);
    }
    colour.set(shade);
    // Pure white burns out under these lights and loses its folds.
    if (luminance(shade) > 0.8) colour.multiplyScalar(0.84);
    // The first colour is simply its colour. Later ones change as if dyed.
    if (still || !s.dyed) material.color.copy(colour);
    else material.color.lerp(colour, 1 - Math.exp(-5 * dt));
    s.dyed = true;

    // ── Turn towards the side the page asks for ──
    if (slot.spin) {
      s.spins += slot.spin;
      slot.spin = 0;
    }
    const goal = (slot.view === 'back' ? Math.PI : 0) + s.spins * Math.PI * 2 + slot.yaw;
    s.yaw = still ? goal : s.yaw + (goal - s.yaw) * (1 - Math.exp(-3.4 * dt));
    const soft = 1 - Math.exp(-4 * dt);
    s.look += (pointer.current.x - s.look) * soft;
    s.tip += (pointer.current.y - s.tip) * soft;
    const sway = still ? 0 : Math.sin(s.t * 0.55) * 0.2;

    body.current.position.set(s.x, s.y, 0);
    body.current.scale.setScalar(s.k);
    body.current.rotation.set(s.pitch + (still ? 0 : s.tip * 0.09), 0, s.roll + (still ? 0 : Math.sin(s.t * 0.8) * 0.018));
    turner.current.rotation.y = s.yaw + sway + (still ? 0 : s.look * 0.3);
    turner.current.position.y = MIDDLE;
    uniforms.time.value = s.t;
    uniforms.breeze.value = still ? 0 : 0.55 + Math.min(1.5, Math.hypot(vx, vy) * 0.025);

    glow.current.x = (s.x / perPixel) * 1;
    glow.current.y = s.y / perPixel;
    glow.current.power += ((Math.abs(s.y) < edge ? 1 : 0) - glow.current.power) * (still ? 1 : 1 - Math.exp(-3 * dt));
    if (slot.words !== words && slot.words) setWords(slot.words);
    if (!!slot.words !== ribbonOn) setRibbonOn(!!slot.words);
  });

  return (
    <group ref={body}>
      <group ref={turner}>
        <mesh geometry={ready.geometry} material={material} />
      </group>
      <group position={[0, MIDDLE, 0]}>
        <Ribbon words={words} shown={ribbonOn} still={still} />
      </group>
    </group>
  );
}

/**
 * Lowers the resolution, then stops the motion, on devices that cannot keep up. Judges by the typical frame and
 * only after two slow spells in a row, so a busy moment while a page loads does not count.
 */
function Governor({ onGiveUp }: { onGiveUp: () => void }) {
  const { viewport, setDpr } = useThree();
  const s = useRef({ frames: [] as number[], spell: 0, skip: 60, slow: 0, dpr: viewport.dpr });
  useFrame((_, dt) => {
    const g = s.current;
    if (dt > 0.6 || g.skip-- > 0) return;
    g.frames.push(dt);
    g.spell += dt;
    if (g.frames.length < 50 && g.spell < 2.5) return;
    const typical = g.frames.sort((x, y) => x - y)[g.frames.length >> 1];
    g.frames = [];
    g.spell = 0;
    if (typical < 1 / 42) return void (g.slow = 0);
    if (++g.slow < 2) return;
    g.slow = 0;
    g.skip = 10;
    if (g.dpr > 0.8) setDpr((g.dpr = Math.max(0.75, g.dpr * 0.75)));
    else if (typical > 1 / 16) onGiveUp();
  });
  return null;
}

/** When drawing only on request, ask for a frame whenever something that matters moves. */
function OnRequest() {
  const { invalidate } = useThree();
  useEffect(() => {
    const draw = () => invalidate();
    stage.onWake(draw);
    window.addEventListener('scroll', draw, { passive: true });
    window.addEventListener('resize', draw);
    const settle = [0, 120, 500, 1500].map((ms) => setTimeout(draw, ms));
    return () => {
      stage.onWake(null);
      window.removeEventListener('scroll', draw);
      window.removeEventListener('resize', draw);
      settle.forEach(clearTimeout);
    };
  }, [invalidate]);
  return null;
}

export default function StageCanvas({ reduced }: { reduced: boolean }) {
  const [ready, setReady] = useState<Ready | null>(null);
  const [tired, setTired] = useState(false);
  const glow = useRef<Glow>({ x: 0, y: 0, power: 0 });
  const still = reduced || tired;
  const { resting } = useStage();

  useEffect(() => {
    let live = true;
    let paper: Paper | undefined;
    Promise.all([shirtGeometry(), printFaceReady()]).then(([geometry]) => {
      if (!live) return;
      paper = createPaper();
      setReady({ geometry, paper });
      stage.live(true);
    }, () => live && stage.fail());
    return () => {
      live = false;
      paper?.dispose();
      stage.live(false);
    };
  }, []);

  return (
    <Canvas
      flat frameloop={still || resting ? 'demand' : 'always'} dpr={[1.25, window.matchMedia('(pointer: coarse)').matches ? 1.6 : 1.8]}
      camera={{ fov: FOV, near: 10, far: 300, position: [0, 0, DISTANCE] }} gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }} fallback={null}
      onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', () => stage.fail())}
    >
      <Cloth glow={glow} still={still} />
      <hemisphereLight args={[STUDIO_AMBIENT.sky, STUDIO_AMBIENT.ground, STUDIO_AMBIENT.intensity]} />
      {STUDIO_LIGHTS.map((l, i) => <directionalLight key={i} position={[...l.position]} intensity={l.intensity} color={l.colour} />)}
      {ready && <Traveller ready={ready} still={still} glow={glow} />}
      {still || resting ? <OnRequest /> : <Governor onGiveUp={() => setTired(true)} />}
    </Canvas>
  );
}
