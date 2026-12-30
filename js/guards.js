// Two security guards at every gate, each with a lathi (bamboo rod). They patrol: each walks a beat along the wall or
// railing on their side of the gate, stops at either end to look round, and walks back. Beats are found automatically and
// keep clear of roads, trees and railings; a guard stops for a visitor who is close by. Pale blue shirt and navy trousers, with a navy
// jersey over the shirt in the cold months. The uniform is assumed: change SHIRT, NAVY and the badge colours here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointInRing } from './geo.js';
import { surfaceAt } from './terrain.js';
import { footprints } from './world.js';
import { rails } from './rails.js';
import { crowd } from './crowd.js';
import { selfLit } from './landmarks.js';

const SHIRT = 0x8fb4d8, NAVY = 0x18233d, JERSEY = 0x1d2a49, BLACK = 0x101113, BRASS = 0xd2a540, SKIN = 0xb98660, HAIR = 0x15110e, CANE = 0xb98a4c, RED = 0xa3262e;
const BEAT = 11, PACE = 0.95, STRIDE = 0.72, REST = 6; // longest beat (m), speed (m/s), length of a step (m), stop at each end (s)
const HIP = 0.92, KNEE = 0.42, SHOULDER = 1.395;
export const guards = []; // [{x, z: now; ax, az: post; dx, dz: along the beat; len; out: way to face when standing; s, dir, rest; h; size; ph}]
let parts = {}, mat, season = 'winter';

const V = (...a) => new THREE.Vector3(...a);
function paint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const seg = n => (crowd.reach < 1 ? Math.max(6, Math.round(n * 0.6)) : n); // rounder on computers than on phones
const ball = (r, sx, sy, sz, x, y, z, hex) => paint(new THREE.SphereGeometry(r, seg(16), seg(12)).scale(sx, sy, sz).translate(x, y, z), hex);
/** A tapering limb from a to b, with a round joint at b. */
function limb(a, b, r0, r1, hex) {
  const p = V(...a), d = V(...b).sub(p), L = d.length();
  return [paint(new THREE.CylinderGeometry(r1, r0, L, seg(14)).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex), ball(r1, 1, 1, 1, ...b, hex)];
}
const lathe = (pts, sz, hex) => paint(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg(28)).scale(1, 1, sz), hex);

/** Upper and lower leg, each hanging from its joint at (0, 0, 0). */
const thigh = () => mergeGeometries([ball(0.094, 1, 1, 1, 0, 0, 0, NAVY), ...limb([0, 0, 0], [0, -KNEE, 0.01], 0.094, 0.072, NAVY)]);
const shin = () => mergeGeometries([...limb([0, 0, 0.01], [0, -0.35, -0.005], 0.072, 0.062, NAVY), // with the boot
  paint(new THREE.CylinderGeometry(0.058, 0.055, 0.16, 14).translate(0, -0.39, -0.005), BLACK), ball(0.06, 0.85, 0.75, 1.75, 0, -0.455, 0.055, BLACK), box(0.095, 0.02, 0.23, 0, -0.49, 0.05, 0x060606)]);

/** The upper body, 1.8 m tall with legs and head, facing +Z. Arms come separately, each hanging from its shoulder. */
function body(cold) {
  const top = cold ? JERSEY : SHIRT, g = [];
  for (const s of [1, -1]) {
    g.push(box(0.05, 0.014, 0.13, s * 0.155, 1.462, -0.005, NAVY), box(0.02, 0.016, 0.03, s * 0.165, 1.468, 0.015, BRASS)); // shoulder straps
    if (!cold) g.push(box(0.1, 0.035, 0.012, s * 0.092, 1.318, 0.128, 0x7fa5ca), box(0.095, 0.1, 0.006, s * 0.092, 1.26, 0.13, 0x88adD2), ball(0.007, 1, 1, 0.6, s * 0.092, 1.31, 0.136, 0xe8e8e8)); // pockets
  }
  g.push(lathe([[0.001, 0.8], [0.14, 0.82], [0.178, 0.88], [0.18, 0.95]], 0.72, NAVY)); // hips
  g.push(lathe([[0.18, 0.93], [0.19, 1.0], [0.2, 1.12], [0.216, 1.26], [0.214, 1.35], [0.185, 1.425], [0.12, 1.475], [0.066, 1.5]], 0.62, top)); // shirt or jersey
  g.push(lathe([[0.19, 0.915], [0.197, 0.92], [0.197, 0.965], [0.19, 0.97]], 0.68, BLACK), box(0.06, 0.05, 0.014, 0, 0.943, 0.135, BRASS)); // belt and buckle
  g.push(paint(new THREE.TorusGeometry(0.066, 0.017, seg(8), seg(20)).rotateX(Math.PI / 2 + 0.25).translate(0, 1.497, 0.004), SHIRT)); // collar
  if (cold) g.push(box(0.1, 0.05, 0.02, 0, 1.462, 0.072, SHIRT), box(0.03, 0.08, 0.012, 0, 1.44, 0.088, BLACK), lathe([[0.183, 0.965], [0.195, 0.97], [0.195, 1.01], [0.188, 1.02]], 0.64, 0x15203a)); // shirt and tie at the neck, ribbed hem
  else for (let i = 0; i < 5; i++) g.push(ball(0.008, 1, 1, 0.6, 0, 1.05 + i * 0.085, 0.128 + Math.sin(i * 0.75) * 0.008, 0xf0f0f0)); // buttons
  g.push(box(0.075, 0.02, 0.008, -0.092, 1.345, 0.133, 0xf4f4f0), ball(0.022, 0.9, 1.1, 0.3, 0.092, 1.365, 0.128, BRASS)); // name tag, badge
  const cord = new THREE.CatmullRomCurve3([V(0.2, 1.44, 0.02), V(0.19, 1.34, 0.115), V(0.14, 1.27, 0.14), V(0.1, 1.31, 0.14)]);
  g.push(paint(new THREE.TubeGeometry(cord, 16, 0.007, 6), RED)); // whistle cord
  // right arm (-X): bent, the hand round the rod
  const sleeve = cold ? top : SHIRT, bare = cold ? top : SKIN;
  const R = [], F = [];
  R.push(ball(0.066, 1, 1, 1, -0.205, 1.395, 0, sleeve), ...limb([-0.205, 1.395, 0], [-0.275, 1.15, 0.03], 0.064, 0.05, sleeve), ...limb([-0.275, 1.15, 0.03], [-0.285, 1.165, 0.27], cold ? 0.05 : 0.042, 0.032, bare));
  R.push(ball(0.043, 0.95, 1.1, 1, -0.285, 1.17, 0.312, SKIN)); for (let i = 0; i < 4; i++) R.push(ball(0.013, 2.2, 0.85, 1.5, -0.298, 1.142 + i * 0.021, 0.345, SKIN));
  // left arm
  F.push(ball(0.066, 1, 1, 1, 0.205, 1.395, 0, sleeve), ...limb([0.205, 1.395, 0], [0.262, 1.13, -0.02], 0.064, 0.05, sleeve), ...limb([0.262, 1.13, -0.02], [0.262, 0.9, 0.045], cold ? 0.05 : 0.042, 0.03, bare), ball(0.04, 0.7, 1.5, 1, 0.262, 0.835, 0.06, SKIN));
  if (!cold) for (const [list, a] of [[R, [-0.276, 1.148, 0.03]], [F, [0.263, 1.128, -0.02]]]) list.push(ball(0.053, 1, 0.5, 1, ...a, 0x7fa5ca)); // cuffs of the short sleeves
  F.push(box(0.012, 0.075, 0.06, 0.262, 1.3, -0.003, NAVY), box(0.016, 0.04, 0.035, 0.263, 1.3, -0.003, BRASS)); // arm badge
  // lathi: bamboo with darker joints and an iron tip
  R.push(paint(new THREE.CylinderGeometry(0.0155, 0.0175, 1.62, 12).translate(-0.285, 0.82, 0.318), CANE), paint(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 12).translate(-0.285, 0.035, 0.318), 0x3a3d42));
  for (let i = 0; i < 6; i++) R.push(paint(new THREE.TorusGeometry(0.0165, 0.0035, seg(6), seg(14)).rotateX(Math.PI / 2).translate(-0.285, 0.24 + i * 0.26, 0.318), 0x7c5527));
  const joint = (list, x) => mergeGeometries(list).translate(-x, -SHOULDER, 0);
  return { trunk: mergeGeometries(g), right: joint(R, -0.205), left: joint(F, 0.205) };
}

/** Head, pivoting at the neck (0, 0, 0). */
function head() {
  const g = [paint(new THREE.CylinderGeometry(0.052, 0.058, 0.14, 14).translate(0, 0.02, -0.004), SKIN), ball(0.104, 0.9, 1.16, 1, 0, 0.15, 0.004, SKIN), ball(0.07, 0.95, 0.72, 0.95, 0, 0.07, 0.03, SKIN)]; // neck, skull, jaw
  g.push(ball(0.016, 0.85, 1.7, 1, 0, 0.142, 0.108, 0xb27f5a), ball(0.017, 1.15, 0.75, 0.9, 0, 0.12, 0.112, 0xb27f5a)); // nose
  for (const s of [1, -1]) {
    g.push(ball(0.024, 0.45, 1.15, 0.8, s * 0.094, 0.145, 0, SKIN), ball(0.0125, 1.25, 0.6, 0.6, s * 0.037, 0.164, 0.0945, 0xe6ddd2), ball(0.0078, 1, 0.9, 0.7, s * 0.037, 0.164, 0.1005, 0x1d120c), ball(0.0145, 1.3, 0.5, 0.75, s * 0.037, 0.172, 0.094, 0xab7a55));
    g.push(paint(new THREE.CapsuleGeometry(0.0045, 0.026, 3, 6).rotateZ(Math.PI / 2 - s * 0.12).translate(s * 0.038, 0.185, 0.099), HAIR), paint(new THREE.CapsuleGeometry(0.0085, 0.026, 3, 8).rotateZ(Math.PI / 2 + s * 0.3).translate(s * 0.02, 0.1, 0.103), HAIR)); // brow, moustache
  }
  g.push(ball(0.014, 1.7, 0.45, 0.6, 0, 0.083, 0.096, 0x8d5546)); // mouth
  g.push(paint(new THREE.SphereGeometry(0.108, 16, 12, 0, 6.3, 0, 1.75).scale(0.92, 1.05, 0.98).rotateX(-0.55).translate(0, 0.155, -0.008), HAIR));
  // peaked cap: band, wide crown, visor and badge
  g.push(paint(new THREE.CylinderGeometry(0.107, 0.104, 0.05, 28).scale(0.95, 1, 1.04).translate(0, 0.222, 0), BLACK));
  g.push(paint(new THREE.LatheGeometry([[0.107, 0], [0.142, 0.045], [0.146, 0.056], [0.135, 0.066], [0.001, 0.072]].map(p => new THREE.Vector2(...p)), 32).scale(0.95, 1, 1.02).rotateX(-0.14).translate(0, 0.244, 0.002), NAVY));
  g.push(paint(new THREE.CylinderGeometry(0.108, 0.108, 0.008, 24, 1, false, -1.15, 2.3).scale(0.95, 1, 1.25).rotateX(0.3).translate(0, 0.217, 0.028), BLACK));
  g.push(ball(0.019, 0.9, 1.1, 0.35, 0, 0.254, 0.122, BRASS));
  return mergeGeometries(g);
}

const near = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z); };
/** How far a guard can walk from (x, z) towards (dx, dz) before a road, railing, wall or tree is in the way. */
function clear(data, x, z, dx, dz) {
  const close = (p, r) => Math.hypot(p[0] - x, p[1] - z) < BEAT + r;
  const trees = [...data.trees, ...data.props.lamps, ...data.props.benches].filter(p => close(p, 2));
  const bars = rails.filter(r => near(x, z, r.a, r.b) < BEAT + 1), solid = footprints.filter(f => x > f.b[0] - BEAT - 1 && x < f.b[2] + BEAT + 1 && z > f.b[1] - BEAT - 1 && z < f.b[3] + BEAT + 1);
  const ways = data.roads.filter(r => r.k !== 'wall').flatMap(r => r.p.slice(1).map((b, i) => [r.p[i], b, r.w / 2 + 0.25])).filter(([a, b]) => near(x, z, a, b) < BEAT + 6);
  for (let s = 0.25; s <= BEAT; s += 0.25) {
    const px = x + dx * s, pz = z + dz * s, R = 0.4;
    if (trees.some(p => Math.hypot(p[0] - px, p[1] - pz) < 0.8) || bars.some(r => near(px, pz, r.a, r.b) < R) || ways.some(([a, b, w]) => near(px, pz, a, b) < w) ||
      solid.some(f => px > f.b[0] - R && px < f.b[2] + R && pz > f.b[1] - R && pz < f.b[3] + R && (pointInRing(px, pz, f.p) || f.p.some((a, i) => near(px, pz, a, f.p[(i + 1) % f.p.length]) < R)))) return s - 0.25;
  }
  return BEAT;
}

export function buildGuards(data, scene) {
  /** (dx, dz): the way they look when standing; (ax, az): away from the gate, along the wall. */
  const post = (x, z, dx, dz, ax, az, most = BEAT) => {
    let best = [0, ax, az];
    for (const turn of [0, 0.05, -0.05, 0.1, -0.1, 0.16, -0.16, 0.24, -0.24]) { // the wall may bend a little
      const c = Math.cos(turn), s = Math.sin(turn), vx = ax * c - az * s, vz = ax * s + az * c, L = clear(data, x, z, vx, vz);
      if (L > best[0] + 0.5) best = [L, vx, vz];
    }
    const i = guards.length, len = best[0] < 2 ? 0 : Math.min(best[0], most), out = Math.atan2(dx, dz), r = 0.3;
    const g = { x, z, y0: surfaceAt(x, z), ax: x, az: z, dx: best[1], dz: best[2], len, out, s: len * (i % 2 ? 0.75 : 0.1), dir: i % 2 ? -1 : 1, rest: 0, v: 0, step: i, h: out, size: 0.97 + (i * 7 % 5) * 0.012, ph: i * 2.4 };
    g.foot = { p: [[-r, -r], [r, -r], [r, r], [-r, r]].map(q => [x + q[0], z + q[1]]), b: [x - r, z - r, x + r, z + r], top: 0 }; // moves with the guard: visitors walk round them
    guards.push(g);
  };
  for (const g of data.gates ?? []) { // on the campus boundary; (c, s) points into the campus
    const c = Math.cos(g.ang), s = Math.sin(g.ang), out = g.main ? -1 : 1, v = g.main ? 5.1 : Math.max(g.w, 5) / 2 + 0.4, u = out * (g.main ? 1.25 : 0.95);
    for (const k of [-1, 1]) post(g.x + c * u - s * v * k, g.z + s * u + c * v * k, c * out, s * out, -s * k, c * k, g.main && k > 0 ? 4.6 : BEAT); // the Main Gate's right-hand wall is short. The Main Gate's look out at the road; Gate 1 is locked, so its guards stay inside
  }
  for (const { p: [l, r] } of data.hostelGates ?? []) { // in front of the pillars, looking at whoever comes in
    const w = Math.hypot(r[0] - l[0], r[1] - l[1]), ax = (r[0] - l[0]) / w, az = (r[1] - l[1]) / w;
    for (const [q, k] of [[l, -1], [r, 1]]) post(q[0] - az * 0.75, q[1] + ax * 0.75, -az, ax, ax * k, az * k);
  }
  if (!guards.length) return;
  footprints.push(...guards.map(g => g.foot));
  mat = selfLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })); mat.emissive.set(0xf4ecff); mat.emissiveIntensity = 0;
  mat.transparent = true; // drawn after the lamps' light pools, like the people in clothes.js
  const add = (geo, each = 1) => { const m = new THREE.InstancedMesh(geo, mat, guards.length * each); m.renderOrder = -4; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m; };
  const w = body(false), c = body(true);
  parts = { trunk: [add(w.trunk), add(c.trunk)], right: [add(w.right), add(c.right)], left: [add(w.left), add(c.left)], thigh: [add(thigh(), 2)], shin: [add(shin(), 2)], head: [add(head())] };
}

const turnTo = (h, to, max) => { const d = Math.atan2(Math.sin(to - h), Math.cos(to - h)); return h + Math.max(-max, Math.min(max, d)); };
/** One step in time of a guard's beat. */
function patrol(g, dt, me) {
  const ahead = Math.atan2(g.dx * g.dir, g.dz * g.dir), left = g.dir > 0 ? g.len - g.s : g.s;
  let want = 0, face = g.out;
  if (g.len) {
    if (g.rest > 0) { g.rest -= dt; if (g.rest < 1.6) face = ahead; } // at the end of the beat: look out, then turn back
    else if (left < 0.02) { g.dir *= -1; g.rest = REST + 2 * Math.sin(g.step); }
    else {
      face = ahead;
      const mx = me ? me.x - g.x : 99, mz = me ? me.z - g.z : 99, d = Math.hypot(mx, mz);
      if (d < 1.1 || (d < 2.6 && (mx * g.dx + mz * g.dz) * g.dir > 0)) face = Math.atan2(mx, mz); // a visitor in the way: stop and face them
      else if (Math.abs(Math.atan2(Math.sin(ahead - g.h), Math.cos(ahead - g.h))) < 0.5) want = Math.min(PACE, 0.12 + left * 1.6);
    }
  }
  g.v += (want - g.v) * Math.min(1, dt * 5);
  const go = Math.min(g.v * dt, left); if (want) g.s += go * g.dir;
  const h = turnTo(g.h, face, dt * 2.4); g.spin = (g.spin ?? 0) + ((h !== g.h ? 1 : 0) - (g.spin ?? 0)) * Math.min(1, dt * 8);
  g.h = h; g.step += want ? go / STRIDE * Math.PI : g.spin * dt * 7; // little steps when turning on the spot
  g.x = g.ax + g.dx * g.s; g.z = g.az + g.dz * g.s;
  const r = 0.3; g.foot.b[0] = g.x - r; g.foot.b[1] = g.z - r; g.foot.b[2] = g.x + r; g.foot.b[3] = g.z + r;
  [[-r, -r], [r, -r], [r, r], [-r, r]].forEach((q, i) => { g.foot.p[i][0] = g.x + q[0]; g.foot.p[i][1] = g.z + q[1]; });
}

const M = new THREE.Matrix4(), J = new THREE.Matrix4(), K = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = V(0, 1, 0), P = V(0, 0, 0), S = V(1, 1, 1);
/** `me`: the visitor in Walk mode, {x, z}, or null. */
export function updateGuards(t, camera, dt = 0, me = null) {
  if (!mat) return;
  const c = cold() ? 1 : 0;
  let i = 0; // only guards near the camera are drawn: from further away they are specks
  dt = Math.min(dt, 0.1);
  guards.forEach(g => {
    patrol(g, dt, me);
    if (camera && Math.hypot(g.x - camera.position.x, g.y0 - camera.position.y, g.z - camera.position.z) > (crowd.reach < 1 ? 55 : 170)) return;
    const pace = Math.min(1, g.v / PACE), a = 0.42 * pace + 0.13 * (1 - pace) * (g.spin ?? 0), sw = Math.sin(g.step), y = surfaceAt(g.x, g.z);
    // the standing leg stays on the ground, so the hips dip a little at full stride
    M.compose(P.set(g.x, y - (1 - Math.cos(a * sw)) * HIP * 0.9 * g.size, g.z), Q.setFromAxisAngle(UP, g.h), S.setScalar(g.size));
    for (const m of parts.trunk) m.setMatrixAt(i, M);
    const put = (name, n, x, h, rot) => { J.makeRotationX(rot).setPosition(x, h, 0).premultiply(M); for (const m of parts[name]) m.setMatrixAt(n, J); };
    for (const k of [0, 1]) {
      const s = k ? -1 : 1, lift = Math.max(0, s * Math.cos(g.step)) * a * 1.5; // the knee bends as the leg swings forward
      put('thigh', i * 2 + k, s * 0.098, HIP, -s * a * sw - lift * 0.35);
      K.makeRotationX(lift).setPosition(0, -KNEE, 0); parts.shin[0].setMatrixAt(i * 2 + k, J.multiply(K));
    }
    put('left', i, 0.205, SHOULDER, a * sw * 0.9); // against the left leg
    put('right', i, -0.205, SHOULDER + 0.05 * pace * (0.5 + 0.5 * Math.cos(g.step)), -a * sw * 0.3); // the lathi taps the ground like a walking stick
    K.makeRotationY(0.6 * (1 - 0.55 * pace) * Math.sin(t * 0.35 + g.ph) ** 3).setPosition(0, 1.51, 0).premultiply(M);
    parts.head[0].setMatrixAt(i, K);
    i++;
  });
  for (const k in parts) parts[k].forEach((m, j) => { m.count = k === 'thigh' || k === 'shin' ? i * 2 : i; m.visible = i > 0 && (parts[k].length < 2 || j === c); m.instanceMatrix.needsUpdate = true; });
}
const cold = () => season === 'winter' || season === 'dry' || season === 'autumn';
/** n: 0 = day … 1 = night. Light from the gate lamps falls on them after dark. */
export function setGuardsNight(n) { if (mat) mat.emissiveIntensity = n * 0.38; }
export function setGuardsSeason(s) { season = s; }
