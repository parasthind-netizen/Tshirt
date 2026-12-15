/**
 * Generates the T-shirt mesh used by the 3D reveal and the mockups. Units are inches, origin mid-torso, +z is the front.
 * The garment is a signed distance field (torso blended with two sleeves), extracted with surface nets,
 * clipped at the hem, cuffs and neckline, then given a fabric edge. Run: npm run build:shirt
 */
import fs from 'node:fs';

type V = [number, number, number];
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const HEM = -14.6;
const ANGLE = (-40 * Math.PI) / 180;
const DIR: V = [Math.cos(ANGLE), Math.sin(ANGLE), 0];
const SHOULDER: V = [8, 5.9, -0.2];
const CUFF = 7.6;

const along = (p: V) => (Math.abs(p[0]) - SHOULDER[0]) * DIR[0] + (p[1] - SHOULDER[1]) * DIR[1];
const across = (p: V) => (Math.abs(p[0]) - SHOULDER[0]) * -DIR[1] + (p[1] - SHOULDER[1]) * DIR[0];

/** Soft drape: pulls from the underarm, gathers at the waist, long verticals near the hem. Quiet under the print. */
function folds([x, y, z]: V) {
  const ax = Math.abs(x);
  const s = Math.sign(x) || 1;
  const f = smooth(-2, 2, z); // 0 on the back, 1 on the front, blended across the side seams
  const off = smooth(1.5, 6, ax); // fades anything that differs left to right before it meets the middle
  const ux = 9.6 - ax;
  const uy = y - 1.2;
  const r = Math.hypot(ux, uy);
  const turn = Math.atan2(uy, ux);
  const underarm = Math.sin(turn * 5.5 + s * 0.7 + r * 0.3 + (1 - f) * 1.7) * Math.exp(-(((r - 3.6) / 2.5) ** 2)) * off * smooth(-0.4, 1.4, ux) * 0.21;
  const hem = Math.sin(x * 0.85 + Math.sin(y * 0.2) * 1.5 + 2.4 - f * 1.8) * smooth(2, -13, y) * 0.24;
  const waist = Math.sin(y * 0.8 + ax * 0.5 + s + Math.sin(x * 0.55) * 1.1) * smooth(3.5, 8, ax) * smooth(0.3, 2.5, Math.abs(z)) * Math.exp(-(((y + 6) / 5) ** 2)) * 0.2;
  const chest = Math.sin(x * 0.42 + y * 0.3 + 3 - f * 2) * 0.09 * smooth(3, 7, Math.abs(z) + ax * 0.6);
  const t = along([x, y, z]);
  const sleeve = Math.sin(t * 1.15 + across([x, y, z]) * 0.45 + z * 0.5 + s * 0.6) * smooth(1.5, 5, t) * smooth(9.5, 11.5, ax) * 0.15;
  return underarm + hem + waist + chest + sleeve;
}

function body(p: V) {
  const [x, y, z] = p;
  const ax = Math.abs(x);
  const a = 9.35 + 0.15 * smooth(-4, -14, y);
  const b = 3.55 + 0.55 * Math.exp(-(((y - 5) / 5) ** 2)) * (0.8 + 0.2 * smooth(-2, 2, z)) + 0.2 * smooth(-6, -14, y);
  const n = 2.35;
  const torso = ((ax / a) ** n + (Math.abs(z) / b) ** n) ** (1 / n) - 1;
  const torsoD = torso * (b + (a - b) * smooth(0, 1, ax / a) * 0.55);
  // Shoulder slope, eased front to back so the top reads as cloth over a body.
  const roof = (y - 12.55) * 0.94 + (ax - 3) * 0.34 + z * z * 0.035;
  const trunk = smax(torsoD, roof, 3.4);
  const t = along(p);
  const ry = 3.6 - 0.02 * t;
  const rz = 2.95 + 0.02 * t;
  const u = across(p);
  const sleeve = (Math.hypot(u / ry, (z - SHOULDER[2]) / rz) - 1) * 3.2;
  const sleeveD = smax(sleeve, -t - 2.5, 2);
  return smin(trunk, sleeveD, 1.7) + folds(p);
}

// Positive = keep. Distances double as shading attributes for seams and stitching.
const hemD = (p: V) => p[1] - HEM - 0.14 * Math.sin(p[0] * 0.5) * (2 * smooth(-2, 2, p[2]) - 1);
// The second term keeps the cuff plane from reaching the torso below the sleeve.
const cuffD = (p: V) => Math.max(CUFF - along(p) - 0.06 * across(p), (10.6 - Math.abs(p[0])) * 3);
const neckD = ([x, y, z]: V) => {
  const q = Math.hypot(x / 3.75, (y - 12.6) / (2 + 1.6 * smooth(-1.5, 1.5, z)), (z - 0.2) / 4.6);
  return (q - 1) * 3.3;
};
const armD = (p: V) => Math.abs(p[0]) - 8.35 - 0.022 * (p[1] - 7.5) ** 2;

const E = 0.02;
function gradient(p: V): V {
  const g: V = [
    body([p[0] + E, p[1], p[2]]) - body([p[0] - E, p[1], p[2]]),
    body([p[0], p[1] + E, p[2]]) - body([p[0], p[1] - E, p[2]]),
    body([p[0], p[1], p[2] + E]) - body([p[0], p[1], p[2] - E]),
  ];
  const l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}
function slopeOf(p: V, n: V) {
  return (body([p[0] + n[0] * E, p[1] + n[1] * E, p[2] + n[2] * E]) - body([p[0] - n[0] * E, p[1] - n[1] * E, p[2] - n[2] * E])) / (2 * E);
}
function project(p: V): V {
  for (let i = 0; i < 6; i++) {
    const n = gradient(p);
    const step = Math.max(-0.3, Math.min(0.3, body(p) / Math.max(0.35, slopeOf(p, n))));
    p = [p[0] - n[0] * step, p[1] - n[1] * step, p[2] - n[2] * step];
  }
  return p;
}

// ── Surface nets ──
const H = 0.27;
const lo: V = [-17.6, -16, -6];
const dims = [Math.ceil(35.2 / H), Math.ceil(31 / H), Math.ceil(12 / H)];
const at = (i: number, j: number, k: number) => i + dims[0] * (j + dims[1] * k);
const grid = new Float32Array(dims[0] * dims[1] * dims[2]);
const pos = (i: number, j: number, k: number): V => [lo[0] + i * H, lo[1] + j * H, lo[2] + k * H];
for (let k = 0; k < dims[2]; k++) for (let j = 0; j < dims[1]; j++) for (let i = 0; i < dims[0]; i++) grid[at(i, j, k)] = body(pos(i, j, k));

let verts: V[] = [];
const cell = new Int32Array(grid.length).fill(-1);
for (let k = 0; k < dims[2] - 1; k++) {
  for (let j = 0; j < dims[1] - 1; j++) {
    for (let i = 0; i < dims[0] - 1; i++) {
      let n = 0;
      const sum: V = [0, 0, 0];
      for (let e = 0; e < 12; e++) {
        const axis = e >> 2;
        const c = [0, 0, 0];
        c[(axis + 1) % 3] = e & 1;
        c[(axis + 2) % 3] = (e >> 1) & 1;
        const d = [...c];
        d[axis] = 1;
        const v0 = grid[at(i + c[0], j + c[1], k + c[2])];
        const v1 = grid[at(i + d[0], j + d[1], k + d[2])];
        if (v0 < 0 === v1 < 0) continue;
        const t = v0 / (v0 - v1);
        for (let q = 0; q < 3; q++) sum[q] += c[q] + (d[q] - c[q]) * t;
        n++;
      }
      if (!n) continue;
      const o = pos(i, j, k);
      cell[at(i, j, k)] = verts.length;
      verts.push(project([o[0] + (sum[0] / n) * H, o[1] + (sum[1] / n) * H, o[2] + (sum[2] / n) * H]));
    }
  }
}
let tris: V[] = [];
for (let k = 1; k < dims[2] - 1; k++) {
  for (let j = 1; j < dims[1] - 1; j++) {
    for (let i = 1; i < dims[0] - 1; i++) {
      const inside = grid[at(i, j, k)] < 0;
      for (let axis = 0; axis < 3; axis++) {
        const step = [0, 0, 0];
        step[axis] = 1;
        if (inside === grid[at(i + step[0], j + step[1], k + step[2])] < 0) continue;
        const u = [0, 0, 0];
        const v = [0, 0, 0];
        u[(axis + 1) % 3] = 1;
        v[(axis + 2) % 3] = 1;
        const c = [
          cell[at(i - u[0] - v[0], j - u[1] - v[1], k - u[2] - v[2])],
          cell[at(i - v[0], j - v[1], k - v[2])],
          cell[at(i, j, k)],
          cell[at(i - u[0], j - u[1], k - u[2])],
        ];
        if (c.some((x) => x < 0)) continue;
        if (!inside) c.reverse();
        tris.push([c[0], c[1], c[2]], [c[0], c[2], c[3]]);
      }
    }
  }
}

// ── Clip to the hem, cuffs and neckline with exact, smooth edges ──
function clip(keep: (p: V) => number) {
  const d = verts.map(keep);
  const cut = new Map<string, number>();
  const edge = (a: number, b: number) => {
    const id = a < b ? `${a}:${b}` : `${b}:${a}`;
    let v = cut.get(id);
    if (v === undefined) {
      let [inP, outP] = d[a] > 0 ? [verts[a], verts[b]] : [verts[b], verts[a]];
      for (let i = 0; i < 12; i++) {
        const mid = project([(inP[0] + outP[0]) / 2, (inP[1] + outP[1]) / 2, (inP[2] + outP[2]) / 2]);
        if (keep(mid) > 0) inP = mid;
        else outP = mid;
      }
      v = verts.length;
      verts.push(inP);
      cut.set(id, v);
    }
    return v;
  };
  const out: V[] = [];
  for (const t of tris) {
    const poly: number[] = [];
    for (let i = 0; i < 3; i++) {
      const a = t[i];
      const b = t[(i + 1) % 3];
      if (d[a] > 0) poly.push(a);
      if (d[a] > 0 !== d[b] > 0) poly.push(edge(a, b));
    }
    for (let i = 2; i < poly.length; i++) out.push([poly[0], poly[i - 1], poly[i]]);
  }
  tris = out;
}
clip(hemD);
clip(cuffD);
clip(neckD);

// ── Compact, then shade ──
const remap = new Map<number, number>();
const kept: V[] = [];
tris = tris.map((t) => t.map((i) => {
  let n = remap.get(i);
  if (n === undefined) remap.set(i, (n = kept.push(verts[i]) - 1));
  return n;
}) as V);
verts = kept;
const normals = verts.map(gradient);
// Raise the rib collar slightly off the body.
const attrs = verts.map((p) => [Math.min(hemD(p), cuffD(p)), neckD(p), armD(p)] as V);
verts = verts.map((p, i) => {
  const lift = 0.11 * smooth(0.95, 0.7, attrs[i][1]);
  return [p[0] + normals[i][0] * lift, p[1] + normals[i][1] * lift, p[2] + normals[i][2] * lift];
});

// Fabric thickness: fold every open edge inwards.
const edges = new Map<string, [number, number]>();
for (const t of tris) {
  for (let i = 0; i < 3; i++) {
    const a = t[i];
    const b = t[(i + 1) % 3];
    if (!edges.delete(`${b}:${a}`)) edges.set(`${a}:${b}`, [a, b]);
  }
}
const inner = new Map<number, [number, number]>();
const rim = (i: number) => {
  let r = inner.get(i);
  if (!r) {
    const n = normals[i];
    const p = verts[i];
    const isNeck = attrs[i][1] < 0.05;
    const depth = isNeck ? 0.2 : 0.13;
    // Outward-facing lip, then the turned-in inside face.
    const lip: V = isNeck ? [0, 1, 0] : attrs[i][0] < 0.05 && hemD(p) < 0.4 ? [0, -1, 0] : [Math.sign(p[0]) * DIR[0], DIR[1], 0];
    r = [verts.length, verts.length + 1];
    verts.push([...p], [p[0] - n[0] * depth, p[1] - n[1] * depth, p[2] - n[2] * depth]);
    normals.push(lip, lip);
    attrs.push([...attrs[i]], [...attrs[i]]);
    inner.set(i, r);
  }
  return r;
};
for (const [a, b] of edges.values()) {
  const [a0, a1] = rim(a);
  const [b0, b1] = rim(b);
  tris.push([b0, a0, a1], [b0, a1, b1]);
}
if (verts.length > 65535) throw new Error(`Too many vertices: ${verts.length}`);

// ── Pack: header, positions (int16 /1000), normals (int8), attributes (int16 /1000), indices (uint16) ──
const out = Buffer.alloc(8 + verts.length * 16 + tris.length * 6);
out.writeUInt32LE(verts.length, 0);
out.writeUInt32LE(tris.length * 3, 4);
let o = 8;
verts.forEach((p, i) => {
  for (const c of [...p, Math.max(-30, Math.min(30, attrs[i][2]))]) o = out.writeInt16LE(Math.round(c * 1000), o);
});
for (const n of normals) for (const c of [...n, 0]) o = out.writeInt8(Math.round(c * 127), o);
for (const a of attrs) for (const c of a.slice(0, 2)) o = out.writeInt16LE(Math.round(Math.max(-30, Math.min(30, c)) * 1000), o);
for (const t of tris) for (const i of t) o = out.writeUInt16LE(i, o);
fs.writeFileSync('public/models/shirt.bin', out);
console.log(`${verts.length} vertices, ${tris.length} triangles, ${(out.length / 1024).toFixed(0)} KB`);
