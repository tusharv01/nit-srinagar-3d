// Shikaras: the canopied wooden boats of Dal Lake, drifting off the campus shore. Decoration, like the people.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { waterAt } from './terrain.js';
import { bbox } from './geo.js';
import { tint } from './life.js';

const boats = [];
let hull, cloth, paddle;

/** Slim flat-bottomed hull along Z, both ends drawn up to a point. */
function hullGeometry() {
  const N = 22, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N * 2 - 1, z = t * 4.6, w = 0.74 * Math.pow(Math.max(0, 1 - Math.abs(t) ** 2.6), 0.75) + 0.02, a = Math.abs(t);
    const y0 = -0.14 + 0.72 * a ** 5, y1 = 0.34 + 0.62 * a ** 3.4, yd = Math.max(0.1, y0 + 0.04); // keel, gunwale, floor
    pos.push(-w, y1, z, -w * 0.72, y0, z, w * 0.72, y0, z, w, y1, z, -w * 0.8, yd, z, w * 0.8, yd, z);
    if (i < N) for (const [a1, b1] of [[0, 1], [1, 2], [2, 3], [4, 5]]) { const k = i * 6; idx.push(k + a1, k + b1, k + 6 + a1, k + b1, k + 6 + b1, k + 6 + a1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed(); flat.computeVertexNormals();
  return flat;
}

function geometries() {
  const box = (w, h, d, x, y, z, c) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
  const WOOD = 0x8a5a30, DARK = 0x5c3a1e, SKIN = 0xc99873;
  const person = (x, y, z, garment, cap) => [
    tint(new THREE.CylinderGeometry(0.17, 0.32, 0.62, 12).scale(1, 1, 0.8).translate(x, y + 0.31, z), garment),
    tint(new THREE.SphereGeometry(0.108, 10, 8).scale(0.92, 1.16, 1).translate(x, y + 0.79, z), SKIN),
    tint(new THREE.SphereGeometry(0.122, 10, 6, 0, 6.3, 0, 1.7).rotateX(-0.35).translate(x, y + 0.815, z - 0.01), cap)];
  const wood = [tint(hullGeometry(), WOOD), box(1.02, 0.05, 0.3, 0, 0.36, -2.6, DARK), box(0.86, 0.05, 0.3, 0, 0.38, 3.0, DARK)];
  for (const s of [-1, 1]) for (const z of [-1.25, 1.25]) wood.push(tint(new THREE.CylinderGeometry(0.028, 0.028, 1.45, 8).translate(s * 0.62, 1.03, z), 0xc79a55));
  // seat with cushions, two passengers facing forward, the boatman at the stern
  wood.push(box(1.05, 0.2, 1.5, 0, 0.24, -0.2, 0xa32632), box(1.05, 0.5, 0.14, 0, 0.55, -1.0, 0xa32632), box(0.3, 0.26, 0.1, -0.3, 0.56, -0.9, 0xe0ac3b), box(0.3, 0.26, 0.1, 0.3, 0.56, -0.9, 0xe0ac3b));
  wood.push(...person(-0.27, 0.34, -0.55, 0x1f4b5c, 0xd9b8a0), ...person(0.27, 0.34, -0.55, 0x4d4038, 0x17120f), ...person(0, 0.38, -2.65, 0x5a4a3a, 0xefece4));

  // canopy: shallow pitched roof with a scalloped frill and side curtains, white so each boat's colour tints it
  const top = [];
  for (const s of [-1, 1]) {
    top.push(tint(new THREE.BoxGeometry(0.82, 0.035, 3.1).rotateZ(-s * 0.32).translate(s * 0.37, 1.87, 0), 0xffffff));
    for (let i = 0; i < 12; i++) top.push(tint(new THREE.CircleGeometry(0.13, 8, Math.PI, Math.PI).rotateY(Math.PI / 2).translate(s * 0.765, 1.75, -1.42 + i * 0.258), i % 2 ? 0xffe9b0 : 0xffffff));
    for (const z of [-1.2, 1.2]) top.push(tint(new THREE.CylinderGeometry(0.06, 0.11, 1.05, 8).scale(0.6, 1, 1).translate(s * 0.63, 1.2, z * 0.96), 0xfff1cf));
  }
  for (const z of [-1.55, 1.55]) top.push(tint(new THREE.ShapeGeometry(new THREE.Shape([[-0.76, 1.74], [0.76, 1.74], [0, 2.0]].map(p => new THREE.Vector2(...p)))).translate(0, 0, z), 0xffe9b0));

  // paddle with the heart-shaped blade; pivots at the boatman's hands
  const heart = new THREE.Shape();
  heart.moveTo(0, -0.34); heart.bezierCurveTo(0.26, -0.12, 0.2, 0.1, 0, 0.02); heart.bezierCurveTo(-0.2, 0.1, -0.26, -0.12, 0, -0.34);
  const oar = [tint(new THREE.CylinderGeometry(0.018, 0.018, 1.15, 6).translate(0, -0.35, 0), DARK), tint(new THREE.ExtrudeGeometry(heart, { depth: 0.03, bevelEnabled: false }).rotateY(Math.PI / 2).translate(0, -0.92, 0), 0xa87440)];
  return [wood, top, oar].map(l => mergeGeometries(l.map(g => { g.deleteAttribute('uv'); return g; })));
}

export function buildShikaras(data, scene, scale = 1) {
  const n = Math.round(9 * scale), b = bbox(data.campus);
  // loops on open water off the campus: every point of a slightly larger loop has to be on the lake
  let seed = 77; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1500 && boats.length < n; i++) {
    const rx = 22 + R() * 45, rz = 30 + R() * 70, turn = R() * Math.PI;
    const x = b[2] - 40 + R() * 420, z = b[1] - 160 + R() * (b[3] - b[1] + 260);
    const at = (a, k) => { const u = Math.cos(a) * rx * k, v = Math.sin(a) * rz * k; return [x + u * Math.cos(turn) - v * Math.sin(turn), z + u * Math.sin(turn) + v * Math.cos(turn)]; };
    if (boats.some(o => Math.hypot(o.x - x, o.z - z) < 85)) continue;
    let ok = true;
    for (let k = 0; ok && k < 24; k++) ok = waterAt(...at(k / 24 * 6.283, 1.35)) !== null;
    if (ok) boats.push({ x, z, at, r: (rx + rz) / 2, a: R() * 6.28, dir: R() < 0.5 ? 1 : -1, v: 0.8 + R() * 0.5, y: waterAt(x, z), ph: R() * 6.28 });
  }
  if (!boats.length) return;
  const [w, c, p] = geometries(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  [hull, cloth, paddle] = [w, c, p].map(g => {
    const m = new THREE.InstancedMesh(g, mat, boats.length);
    m.frustumCulled = false; m.name = 'shikara';
    scene.add(m);
    return m;
  });
  const colours = [0xc62f36, 0xe0a52c, 0x2c7a74, 0xb8417a, 0x3565a5];
  boats.forEach((_, i) => cloth.setColorAt(i, new THREE.Color(colours[i % colours.length])));
}

const M = new THREE.Matrix4(), K = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1);
export function updateShikaras(dt, t) {
  boats.forEach((b, i) => {
    b.a += b.dir * b.v / b.r * dt;
    const [x, z] = b.at(b.a, 1), [x1, z1] = b.at(b.a + b.dir * 0.02, 1);
    M.compose(P.set(x, b.y + 0.1 + Math.sin(t * 0.9 + b.ph) * 0.025, z), Q.setFromEuler(E.set(Math.sin(t * 0.7 + b.ph) * 0.008, Math.atan2(x1 - x, z1 - z), Math.sin(t * 0.8 + b.ph) * 0.02, 'YXZ')), ONE);
    hull.setMatrixAt(i, M); cloth.setMatrixAt(i, M);
    paddle.setMatrixAt(i, K.makeRotationFromEuler(E.set(Math.sin(t * 1.9 + b.ph) * 0.5, 0, 0.62, 'XYZ')).setPosition(0.3, 0.98, -2.45).premultiply(M));
  });
  if (hull) for (const m of [hull, cloth, paddle]) m.instanceMatrix.needsUpdate = true;
}
export const shikaraStats = () => boats.map(b => [Math.round(b.x), Math.round(b.z)]);
