'use client';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ribbonTexture } from './paper';

export const cssColour = (name: string, fallback: string) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
};
/** Colours straight from the stylesheet, without conversion, for shaders that write screen colours. */
const raw = (hex: string) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

/** Where the light falls on the cloth, in screen units from the middle. The shirt carries it around. */
export type Glow = { x: number; y: number; power: number };

/**
 * Midnight satin filling the screen, moving as if something is breathing under it.
 * Kept dark away from the shirt so text stays easy to read.
 */
export function Cloth({ glow, still }: { glow: React.RefObject<Glow>; still: boolean }) {
  const { size, viewport } = useThree();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        uniforms: {
          time: { value: 20 }, res: { value: new THREE.Vector2(1, 1) }, lamp: { value: new THREE.Vector3(0, 0, 1) },
          bg: { value: raw(cssColour('--bg', '#071426')) }, accent: { value: raw(cssColour('--accent', '#a9dcff')) },
        },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
          uniform float time; uniform vec2 res; uniform vec3 lamp; uniform vec3 bg; uniform vec3 accent;
          float drape(vec2 p) {
            p += 0.38 * vec2(sin(p.y * 1.25 + time * 0.13), cos(p.x * 1.05 - time * 0.1));
            float a = sin(p.x * 1.9 + p.y * 1.15 + time * 0.17 + 1.5 * sin(p.y * 0.95 - time * 0.08));
            float b = sin(p.y * 2.5 - p.x * 1.25 - time * 0.13 + 1.3 * sin(p.x * 1.35 + time * 0.05));
            float c = sin((p.x * 0.8 + p.y) * 4.4 + a * 1.7 + b);
            float d = sin(p.x * 3.1 - p.y * 1.7 + 2.2 * a - time * 0.06);
            return a * 0.5 + b * 0.4 + c * 0.17 + (1.0 - abs(d)) * 0.3;
          }
          void main() {
            float unit = min(res.x, res.y);
            vec2 p = (gl_FragCoord.xy - 0.5 * res) / unit;
            vec2 q = p * 1.9;
            float e = 0.012;
            float h = drape(q);
            vec2 slope = vec2(drape(q + vec2(e, 0.0)) - h, drape(q + vec2(0.0, e)) - h) / e;
            vec3 n = normalize(vec3(-slope * 0.46, 1.0));
            vec2 d = lamp.xy - p;
            float near = exp(-dot(d, d) * 3.2) * lamp.z;
            vec3 l = normalize(vec3(d + vec2(-0.25, 0.5), 0.75));
            float diffuse = max(dot(n, l), 0.0);
            float shine = pow(max(dot(n, normalize(l + vec3(0.0, 0.0, 1.0))), 0.0), 30.0);
            vec3 colour = bg * (0.5 + 0.75 * diffuse);
            colour += accent * (shine * (0.1 + 0.3 * near) + diffuse * (0.02 + 0.17 * near));
            colour *= 1.0 - 0.35 * smoothstep(0.45, 1.15, length(p * vec2(0.8, 1.0)));
            // A grain of noise hides the steps between dark blues.
            colour += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
            gl_FragColor = vec4(colour, 1.0);
          }`,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, dt) => {
    const u = material.uniforms;
    if (!still) u.time.value += Math.min(dt, 0.1);
    u.res.value.set(size.width * viewport.dpr, size.height * viewport.dpr);
    const unit = Math.min(size.width, size.height);
    u.lamp.value.set(glow.current.x / unit, glow.current.y / unit, glow.current.power);
  });
  return (
    <mesh frustumCulled={false} renderOrder={-10} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

const RADIUS = 14.6;
const BAND = 3.1;

/** A woven label that circles the shirt and carries a message. Text outside, plain inside. */
export function Ribbon({ words, shown, still }: { words: string | undefined; shown: boolean; still: boolean }) {
  const spin = useRef<THREE.Group>(null);
  const scale = useRef<THREE.Group>(null);
  const kept = useRef(words);
  if (words) kept.current = words;
  const text = kept.current;
  const accent = useMemo(() => cssColour('--accent', '#a9dcff'), []);
  const ink = useMemo(() => cssColour('--bg', '#071426'), []);

  const time = useMemo(() => ({ value: 0 }), []);
  const { outside, inside, geometry } = useMemo(() => {
    const wavy = (m: THREE.MeshStandardMaterial) => {
      m.onBeforeCompile = (shader) => {
        shader.uniforms.time = time;
        shader.vertexShader = `uniform float time;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float turn = atan(position.x, position.z);
          transformed.y += sin(turn * 3.0 + time * 1.1) * 0.85 + sin(turn * 2.0 - time * 0.7) * 0.5;
          transformed.xz *= 1.0 + 0.035 * sin(turn * 4.0 - time * 0.9) + 0.012 * position.y * sin(turn * 2.0 + time * 0.6);`,
        );
      };
      return m;
    };
    return {
      geometry: new THREE.CylinderGeometry(RADIUS, RADIUS, BAND, 180, 2, true),
      outside: wavy(new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.FrontSide })),
      inside: wavy(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.BackSide, color: new THREE.Color(accent).multiplyScalar(0.3) })),
    };
  }, [accent, time]);
  useEffect(() => () => {
    geometry.dispose();
    outside.dispose();
    inside.dispose();
  }, [geometry, outside, inside]);

  useEffect(() => {
    if (!text) return;
    const { texture, aspect } = ribbonTexture(text, accent, ink);
    texture.repeat.set(Math.max(1, Math.round((2 * Math.PI * RADIUS) / BAND / aspect)), 1);
    outside.map = texture;
    // The lights are bright enough to bleach the ribbon, so hold its colour back a little.
    outside.color.setScalar(0.78);
    outside.needsUpdate = true;
    return () => texture.dispose();
  }, [text, accent, ink, outside]);

  const size = useRef(0);
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const target = shown && text ? 1 : 0;
    size.current = still ? target : size.current + (target - size.current) * (1 - Math.exp(-3.2 * dt));
    if (scale.current) {
      scale.current.visible = size.current > 0.02;
      // Opens outwards from the waist.
      scale.current.scale.set(0.7 + 0.3 * size.current, size.current, 0.7 + 0.3 * size.current);
    }
    if (!still && spin.current) {
      time.value += dt;
      spin.current.rotation.y -= dt * 0.22;
    }
  });
  return (
    <group position={[0, -8.4, 0]} rotation={[0.2, 0, 0.17]}>
      <group ref={scale} scale={0.001}>
        <group ref={spin}>
          <mesh geometry={geometry} material={outside} />
          <mesh geometry={geometry} material={inside} />
        </group>
      </group>
    </group>
  );
}
