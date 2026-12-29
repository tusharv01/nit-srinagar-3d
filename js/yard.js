// The open yard between Gasha Canteen and the shops behind Indus Hostel, where students sit with food and tea.
// The paved ground is read off the satellite image; an alumnus says it is open, with tables and chairs.
// Table positions come from overrides.json -> yard; their number, the chairs and the food are assumed.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.js';
import { footprints } from './world.js';
import { hash } from './geo.js';

const CHAIRS = [0xb3262b, 0xf0efe9, 0x1f5fa8, 0x2c7a4b], TOP = 0.75;

const tint = (g, hex) => {
  if (g.index) g = g.toNonIndexed();
  const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
};
const box = (w, h, d, x, y, z, hex) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const can = (r0, r1, h, x, y, z, hex, n = 12) => tint(new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y + h / 2, z), hex); // r0 = top
const dome = (r, k, x, y, z, hex) => tint(new THREE.SphereGeometry(r, 12, 6, 0, 6.2832, 0, Math.PI / 2).scale(1, k, 1).translate(x, y, z), hex);

/** A moulded plastic chair with its back towards -Z. */
function chair(hex) {
  const p = [box(0.44, 0.035, 0.42, 0, 0.44, 0, hex), box(0.42, 0.4, 0.03, 0, 0.68, -0.21, hex)];
  for (const s of [-1, 1]) { p.push(box(0.04, 0.03, 0.36, s * 0.22, 0.64, -0.03, hex), box(0.035, 0.2, 0.035, s * 0.22, 0.54, 0.14, hex)); for (const f of [-1, 1]) p.push(box(0.04, 0.44, 0.04, s * 0.19, 0.22, f * 0.18, hex)); }
  return mergeGeometries(p);
}
/** One person's food: rice with curry, round Kashmiri bread, or samosas. */
function plate(kind, x, z) {
  const p = [can(0.12, 0.085, 0.018, x, TOP, z, 0xdfe3e6, 18)], y = TOP + 0.016;
  if (kind === 0) p.push(dome(0.085, 0.55, x, y, z, 0xf6f0de), dome(0.045, 0.7, x + 0.02, y + 0.025, z + 0.01, 0xa8321f));
  if (kind === 1) p.push(can(0.09, 0.09, 0.018, x, y, z, 0xc98d47, 16), can(0.06, 0.07, 0.012, x, y + 0.018, z, 0xdca863, 16));
  if (kind === 2) for (const [a, b] of [[-0.045, 0.01], [0.045, 0.02]]) p.push(tint(new THREE.ConeGeometry(0.048, 0.07, 3).rotateY(a * 30).translate(x + a, y + 0.035, z + b), 0xc88a3c));
  return p;
}

/** Fills `seats` with places for life.js. */
export function buildYard(yard, scene, { seats, night, selfLit }) {
  const solid = [];
  yard.tables.forEach(({ x, z }, n) => {
    const y = heightAt(x, z), turn = hash('table' + n) * 1.57, top = [];
    top.push(can(0.46, 0.46, 0.03, 0, TOP - 0.03, 0, 0xe9e6dc, 24), can(0.035, 0.035, TOP, 0, 0, 0, 0x50545a, 8), can(0.24, 0.27, 0.035, 0, 0, 0, 0x50545a, 16));
    if (n % 2) top.push(can(0.05, 0.075, 0.13, 0, TOP, 0, 0xb87a3a), dome(0.05, 0.8, 0, TOP + 0.13, 0, 0xc98d47), can(0.012, 0.018, 0.09, 0.085, TOP + 0.04, 0, 0xb87a3a, 6)); // brass teapot
    else top.push(can(0.03, 0.035, 0.19, 0.02, TOP, 0, 0x8fc3dc, 10), can(0.013, 0.013, 0.03, 0.02, TOP + 0.19, 0, 0x2f6fb0, 8), box(0.09, 0.07, 0.05, -0.08, TOP + 0.035, 0.02, 0xf4f1ea)); // water, napkins
    for (let k = 0; k < 4; k++) {
      const a = turn + k * Math.PI / 2, s = Math.sin(a), c = Math.cos(a), cx = x + s * 0.82, cz = z + c * 0.82, cy = heightAt(cx, cz), h = a + Math.PI;
      solid.push(chair(CHAIRS[(n + (k >> 1)) % 4]).rotateY(h).translate(cx, cy, cz));
      seats.push({ x: cx, z: cz, y: cy + 0.46, h, leg: -1.08, yard: true });
      if ((n + k) % 4) top.push(...plate((n * 3 + k) % 3, s * 0.29, c * 0.29));
      const u = s * 0.27 + c * 0.17, v = c * 0.27 - s * 0.17;
      top.push(can(0.034, 0.026, 0.075, u, TOP, v, 0xf6f1e6, 10), can(0.03, 0.03, 0.004, u, TOP + 0.072, v, (n + k) % 2 ? 0xd98f86 : 0xb98a4e, 10)); // salty pink tea or milk tea
    }
    solid.push(mergeGeometries(top).translate(x, y, z));
    const r = 0.62;
    footprints.push({ p: [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]], b: [x - r, z - r, x + r, z + r], top: 0 });
  });
  const mat = selfLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  mat.emissive.set(0xffd9a0); night.floodLit.push([mat, 0.4]); // light spilling out of the shops after dark
  const m = new THREE.Mesh(mergeGeometries(solid), mat);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
}
