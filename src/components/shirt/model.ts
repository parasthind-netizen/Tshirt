import * as THREE from 'three';
import { BACK_TOP, FRONT_TOP } from '@/lib/garment';

export async function loadShirtGeometry(url = '/models/shirt.bin') {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The shirt model could not be loaded');
  const data = await response.arrayBuffer();
  const [vertices, indices] = new Uint32Array(data, 0, 2);
  const position = new Float32Array(vertices * 3);
  const raw = new Int16Array(data, 8, vertices * 4);
  for (let i = 0; i < vertices; i++) for (let c = 0; c < 3; c++) position[i * 3 + c] = raw[i * 4 + c] / 1000;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(data, 8 + vertices * 8, vertices * 4), 4, true));
  // Distance in inches to the hem or cuff, the neckline, and the armhole seam.
  const edge = new Float32Array(vertices * 3);
  const rawEdge = new Int16Array(data, 8 + vertices * 12, vertices * 2);
  for (let i = 0; i < vertices; i++) edge.set([rawEdge[i * 2] / 1000, rawEdge[i * 2 + 1] / 1000, raw[i * 4 + 3] / 1000], i * 3);
  geometry.setAttribute('edge', new THREE.BufferAttribute(edge, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(data, 8 + vertices * 16, indices), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

let shared: Promise<THREE.BufferGeometry> | null = null;
/** The mesh never changes, so every 3D view uses one copy. A failed download can be tried again. */
export const shirtGeometry = () =>
  (shared ??= loadShirtGeometry().catch((error) => {
    shared = null;
    throw error;
  }));

export type SheetSize = { width: number; height: number };
const blank = () => {
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
};

/** Cotton with the two print sheets projected straight on, so artwork keeps its true proportions. */
export function createShirtMaterial(colour: string, art?: { front?: THREE.Texture; back?: THREE.Texture; frontSize?: SheetSize; backSize?: SheetSize }) {
  const material = new THREE.MeshPhysicalMaterial({
    color: colour, roughness: 0.92, metalness: 0, side: THREE.DoubleSide,
    // Cotton barely reflects. More than this and dark shirts drift away from their real colour.
    specularIntensity: 0.22, sheen: 0.1, sheenRoughness: 0.6, sheenColor: new THREE.Color(colour).lerp(new THREE.Color('#ffffff'), 0.4),
  });
  const size = (s: SheetSize | undefined) => new THREE.Vector2(s?.width ?? 12, s?.height ?? 16);
  const uniforms = {
    artFront: { value: art?.front ?? blank() }, artBack: { value: art?.back ?? blank() },
    frontSize: { value: size(art?.frontSize) }, backSize: { value: size(art?.backSize) },
    time: { value: 0 }, breeze: { value: 0 },
  };
  material.userData.uniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 edge; varying vec3 vEdge; varying vec3 vLocal; varying vec3 vLocalNormal; uniform float time; uniform float breeze;')
      // The cloth hangs from the shoulders, so it moves more towards the hem. Normals lean with it, which is what the eye sees.
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float hang = smoothstep(9.0, -15.0, position.y) * breeze;
        float w1 = position.x * 0.42 + time * 1.7;
        float w2 = position.x * 0.2 - position.y * 0.34 + time * 1.25;
        objectNormal.x -= (cos(w1) * 0.42 + cos(w2) * 0.2) * hang * 0.34 * sign(objectNormal.z + 0.0001);
        objectNormal.y += cos(w2) * 0.34 * hang * 0.3 * sign(objectNormal.z + 0.0001);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vEdge = edge; vLocal = position; vLocalNormal = normal;
        transformed.z += (sin(w1) + sin(w2)) * hang * 0.42;
        transformed.x += sin(position.y * 0.3 + time * 1.4) * hang * 0.3;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D artFront; uniform sampler2D artBack; uniform vec2 frontSize; uniform vec2 backSize;
        varying vec3 vEdge; varying vec3 vLocal; varying vec3 vLocalNormal;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float line(float d, float at, float w) { return 1.0 - smoothstep(w, w + max(fwidth(d), 0.015), abs(d - at)); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (gl_FrontFacing) {
          bool isFront = vLocalNormal.z > 0.0;
          vec2 sheet = isFront ? frontSize : backSize;
          float top = isFront ? ${FRONT_TOP.toFixed(2)} : ${BACK_TOP.toFixed(2)};
          vec2 uv = vec2((isFront ? vLocal.x : -vLocal.x) / sheet.x + 0.5, 1.0 - (top - vLocal.y) / sheet.y);
          vec4 ink = isFront ? texture2D(artFront, uv) : texture2D(artBack, uv);
          float within = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0) * step(0.15, abs(vLocalNormal.z));
          float stitch = line(vEdge.x, 0.85, 0.018) + line(vEdge.x, 0.62, 0.018);
          float rib = smoothstep(0.86, 0.8, vEdge.y);
          float angle = atan(vLocal.x, vLocal.z);
          float ribbing = rib * (0.5 + 0.5 * sin(angle * 190.0)) * 0.07;
          float seam = line(vEdge.y, 0.88, 0.02) * 0.3 + line(vEdge.z, 0.0, 0.02) * step(1.2, vLocal.y) * 0.28;
          float grain = (hash(floor(vLocal.xy * 60.0)) - 0.5) * 0.035 * smoothstep(0.06, 0.01, fwidth(vLocal.x));
          diffuseColor.rgb *= 1.0 - stitch * 0.2 - ribbing - seam + grain;
          diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a * within);
        } else {
          diffuseColor.rgb *= 0.62;
        }`,
      );
  };
  return material;
}

/** Studio: broad key, cool rim and low fill. The same rig lights the live scene and the mockup plates. */
export const STUDIO_LIGHTS = [
  { position: [-6, 10, 40] as const, intensity: 1.25, colour: '#ffffff' },
  { position: [6, 10, -40] as const, intensity: 1.25, colour: '#ffffff' },
  { position: [-26, 18, 17] as const, intensity: 1.7, colour: '#ffffff' },
  { position: [26, 6, 16] as const, intensity: 0.8, colour: '#d6e7ff' },
  { position: [26, 18, -17] as const, intensity: 1.7, colour: '#ffffff' },
  { position: [-26, 6, -16] as const, intensity: 0.8, colour: '#d6e7ff' },
];
export const STUDIO_AMBIENT = { sky: '#eef5ff', ground: '#5d6f88', intensity: 1.35 };
