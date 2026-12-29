// The visitor's own figure in Walk mode: on foot, on a cycle, on a motorbike or in a small car.
// - the figure is jointed: legs and arms reach for the ground, the pedals or the handlebar (two-bone reach below)
// - the camera follows behind and swings back by itself after a drag; V switches to the visitor's own eyes
// - vehicles are kept off the sports grounds and out of the boundary wall, and are slow off the roads
import * as THREE from 'three';
import { trunkRadius } from './trees.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { decks, surfaceAt } from './terrain.js';
import { footprints } from './world.js';
import { fields } from './landmarks.js';
import { crosses, rails } from './rails.js';
import { pointInRing } from './geo.js';
import { buildHero } from './hero.js';
import { blobMaterial, carAt, carGeometry, tint } from './life.js';
import { buildFighter, buildTourer } from './luxury.js';
import { blocked, freeSpot, look, setDriver, walker } from './controls.js';

const clamp = THREE.MathUtils.clamp, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// speeds in m/s; `body` = circles along the vehicle that must stay clear; back/up = where the camera sits
const RIDES = {
  foot: { name: 'On foot', back: 5.4, up: 1.05, eye: 1.62 },
  cycle: { name: 'Cycle', max: 7, fast: 11, off: 4.5, acc: 3.2, brake: 7, base: 1.08, turn: 0.62, r: 0.32, body: [-0.6, 0, 0.6], back: 6.2, up: 1.0, eye: 1.68, lean: true, blob: [0.9, 2.1] },
  bike: { name: 'Motorbike', max: 14, fast: 25, off: 6, acc: 7.5, brake: 13, base: 1.38, turn: 0.55, r: 0.4, body: [-0.75, 0, 0.75], back: 6.6, up: 1.0, eye: 1.58, lean: true, blob: [1.1, 2.5] },
  car: { name: 'Car', max: 14, fast: 25, off: 5, acc: 6, brake: 13, base: 2.38, turn: 0.55, r: 0.8, body: [-1.2, 0, 1.2], back: 8.4, up: 1.1, eye: 1.28, blob: [2.6, 5], car: true, seat: [0.1, -0.35], nose: 1.9 },
  superbike: { name: 'Luxury bike', like: 'Inspired by the Neiman Marcus Limited Edition Fighter', max: 18, fast: 36, off: 7, acc: 12, brake: 17, base: 1.6, turn: 0.55, r: 0.42, body: [-0.85, 0, 0.85], back: 6.6, up: 1.0, eye: 1.5, lean: true, blob: [1.2, 2.7] },
  supercar: { name: 'Luxury car', like: 'Inspired by the Rolls-Royce La Rose Noire Droptail', max: 18, fast: 36, off: 6, acc: 10, brake: 17, base: 3.1, turn: 0.62, r: 0.98, body: [-1.7, -0.6, 0.6, 1.7], back: 9, up: 1.0, eye: 1.3, blob: [3.1, 6.3], car: true, open: true, seat: [-0.42, -0.37], nose: 2.6 },
};
const me = { on: false, ride: 'foot', x: 0, z: 0, y: 0, h: 0, v: 0, steer: 0, step: 0, spin: 0, roll: 0, pitch: 0, first: false, reach: 4, off: false };
let campus, gates = [], camera, root, fig, rides = {}, blob, beam, lampMat, tailMat, onChange = () => {};

// ---------- figure ----------
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.88, ...o });
const DOWN = V(0, -1, 0), HIP = 0.9, THIGH = 0.43, SHIN = 0.43, UPPER = 0.28, FORE = 0.27;
const NECK = 1.47, WAIST = 0.93, HEAD = 1.2; // a slightly large head, like the picture the figure follows

function buildFigure() {
  const g = new THREE.Group(), torso = new THREE.Group(), head = new THREE.Group(), hero = buildHero(), t = {};
  g.add(torso);
  head.position.y = NECK - HIP; head.scale.setScalar(HEAD); torso.add(head); // turns on the neck, so a rider leaning forward still looks ahead
  const part = (k, geo, material, up) => { t[k] = new THREE.Mesh(geo.translate(0, up ? -NECK : -HIP, 0), material); (up ? head : torso).add(t[k]); };
  for (const [k, [geo, m]] of Object.entries(hero.head)) part(k, geo, m, true);
  for (const [k, [geo, m]] of Object.entries(hero.body)) part(k, geo, m, false);
  part('helmet', mergeGeometries([new THREE.SphereGeometry(0.158, 18, 12, 0, 6.3, 0, 2.0).scale(0.95, 1.08, 1.08).translate(0, 1.64, -0.012), new THREE.CylinderGeometry(0.135, 0.12, 0.09, 16, 1, true).scale(1, 1, 1.06).translate(0, 1.54, -0.012)]), mat(0x8c1d22, { roughness: 0.25 }), true);
  part('visor', new THREE.SphereGeometry(0.163, 16, 6, Math.PI * 1.5 - 1.0 + Math.PI, 2.0, 1.15, 0.62).scale(0.95, 1.08, 1.08).translate(0, 1.64, -0.008), mat(0x11161c, { roughness: 0.1 }), true);
  const limbs = { legs: [], arms: [] }, { limb, m } = hero;
  for (const s of [1, -1]) {
    const add = (geo, material, band, bandMat) => { const o = new THREE.Mesh(geo, material); if (band) o.add(new THREE.Mesh(band, bandMat)); g.add(o); return o; };
    limbs.legs.push({ s, a: add(limb.thigh, m.trousers), b: add(limb.shin, m.trousers, limb.turnup, m.wool), end: add(limb.boot, m.boot) });
    limbs.arms.push({ s, a: add(limb.upper, m.coat), b: add(limb.fore, m.coat, limb.cuff, m.lining), end: add(limb.hand, m.skin) });
  }
  const geo = t.coat.geometry;
  return { g, torso, head, t, hem: hero.hem, cloth: { geo, rest: geo.attributes.position.array.slice() }, ...limbs };
}

const dir = V(), mid = V(), bend = V(), q = new THREE.Quaternion();
/** Two-bone reach: puts limb pieces a and b between `from` and `to`, bending towards `pole`. */
function reach(l, from, to, la, lb, pole) {
  dir.subVectors(to, from);
  const d = clamp(dir.length(), 0.05, (la + lb) * 0.999);
  dir.normalize();
  const along = (la * la - lb * lb + d * d) / (2 * d), out = Math.sqrt(Math.max(0, la * la - along * along));
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  mid.copy(from).addScaledVector(dir, along).addScaledVector(bend, out);
  l.a.position.copy(from);
  l.a.quaternion.setFromUnitVectors(DOWN, bend.subVectors(mid, from).normalize());
  l.b.position.copy(mid);
  l.end.position.copy(from).addScaledVector(dir, d);
  l.b.quaternion.setFromUnitVectors(DOWN, bend.subVectors(l.end.position, mid).normalize());
}

/** On a saddle the coat is hitched up; on the motorbikes the figure wears a helmet. */
function dressUp() {
  const riding = me.ride !== 'foot', helmet = me.ride === 'bike' || me.ride === 'superbike', { t } = fig;
  t.coat.visible = t.buttons.visible = !riding; t.coatShort.visible = riding;
  t.bag.visible = t.buckles.visible = !RIDES[me.ride].car;
  t.helmet.visible = t.visor.visible = helmet; t.hair.visible = !helmet;
}

// ---------- vehicles (nose towards +Z) ----------
const flat = l => mergeGeometries(l.map(g => { const n = g.index ? g.toNonIndexed() : g; return n; }));
function tube(a, b, r, hex, n = 8) {
  const p = V(...a), d = V(...b).sub(p), L = d.length();
  return tint(new THREE.CylinderGeometry(r, r, L, n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex);
}
const ball = (r, sx, sy, sz, x, y, z, hex) => tint(new THREE.SphereGeometry(r, 16, 12).scale(sx, sy, sz).translate(x, y, z), hex);
const box = (w, h, d, x, y, z, hex) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
/** Part of a ring round an axle: mudguards. Angles from the top, positive towards the nose. */
const guard = (r, w, from, to, y, z, hex) => tint(new THREE.CylinderGeometry(r, r, w, 18, 1, true, from, to - from).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(0, y, z), hex);

function spokedWheel(r, tyre, w, spokes) {
  const g = [tint(new THREE.TorusGeometry(r - tyre, tyre, 10, 36).scale(1, 1, w).rotateY(Math.PI / 2), 0x17181a), tint(new THREE.TorusGeometry(r - tyre * 2.1, tyre * 0.35, 6, 32).scale(1, 1, w * 1.6).rotateY(Math.PI / 2), 0xc9ced3), tint(new THREE.CylinderGeometry(tyre * 1.3, tyre * 1.3, 0.09, 10).rotateZ(Math.PI / 2), 0xb9bdc1)];
  for (let i = 0; i < spokes; i++) { const a = i / spokes * 6.283, x = i % 2 ? 0.03 : -0.03; g.push(tube([x, 0, 0], [0, Math.sin(a) * (r - tyre * 2), Math.cos(a) * (r - tyre * 2)], 0.0022 + tyre * 0.02, 0xaeb4ba, 4)); }
  return flat(g);
}

function buildVehicles() {
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.3, side: THREE.DoubleSide });
  lampMat = new THREE.MeshStandardMaterial({ color: 0xfff3d0, emissive: 0xffe2a8, emissiveIntensity: 0, roughness: 0.2 });
  tailMat = new THREE.MeshStandardMaterial({ color: 0x8f1518, emissive: 0xff2014, emissiveIntensity: 0, roughness: 0.3 });
  const mesh = (geo, m = paint) => new THREE.Mesh(geo, m);
  const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
  const lamp = (r, x, y, z, m, parent) => parent.add(mesh(new THREE.SphereGeometry(r, 14, 10).scale(1, 1, 0.45).translate(x, y, z), m));
  const vehicle = () => { const g = new THREE.Group(); g.visible = false; g.wheels = []; g.fronts = []; root.add(g); return g; };

  { // the classic upright roadster: black, with a carrier, mudguards and a bell
    const g = rides.cycle = vehicle(), K = 0x16181b, C = 0xc4c9ce, bb = [0, 0.29, -0.04], st = [0, 0.8, -0.19], hub = [0, 0.33, -0.53];
    const f = [tube(bb, st, 0.017, K), tube(st, [0, 0.83, 0.37], 0.016, K), tube(bb, [0, 0.7, 0.41], 0.018, K), tube([0, 0.68, 0.415], [0, 0.88, 0.355], 0.021, K), tube(st, [0, 0.92, -0.215], 0.013, C),
      ball(0.1, 0.95, 0.42, 1.35, 0, 0.945, -0.235, 0x3b2416), guard(0.365, 0.06, -2.0, 0.75, 0.33, -0.53, K), box(0.13, 0.012, 0.36, 0, 0.73, -0.56, C), box(0.025, 0.1, 0.34, 0.045, 0.3, -0.29, K)];
    for (const s of [1, -1]) f.push(tube([s * 0.045, 0.29, -0.06], [s * 0.05, ...hub.slice(1)], 0.01, K), tube([s * 0.02, 0.79, -0.2], [s * 0.05, ...hub.slice(1)], 0.009, K), tube([s * 0.06, 0.73, -0.7], [s * 0.05, ...hub.slice(1)], 0.006, C), tube([s * 0.06, 0.73, -0.4], [s * 0.06, 0.73, -0.73], 0.007, C));
    g.add(mesh(flat(f)));
    lamp(0.028, 0, 0.66, -0.755, tailMat, g);
    const w = spokedWheel(0.33, 0.017, 1, 28);
    g.wheels.push({ o: at(mesh(w), 0, 0.33, -0.53), r: 0.33 }); g.add(g.wheels[0].o);
    const fork = new THREE.Group(); at(fork, 0, 0, 0.385); fork.rotation.order = 'YXZ';
    const h = [tube([0, 0.86, -0.03], [0, 1.0, -0.06], 0.014, C), tube([-0.12, 1.02, -0.05], [0.12, 1.02, -0.05], 0.011, C), guard(0.365, 0.055, -0.9, 0.95, 0.33, 0.165, K), ball(0.024, 1, 0.8, 1, 0.1, 1.045, -0.06, C)];
    for (const s of [1, -1]) h.push(tube([s * 0.045, 0.7, 0.02], [s * 0.05, 0.33, 0.165], 0.011, K), tube([s * 0.12, 1.02, -0.05], [s * 0.27, 1.0, -0.14], 0.011, C), tube([s * 0.27, 1.0, -0.14], [s * 0.275, 0.99, -0.27], 0.017, 0x24211f));
    fork.add(mesh(flat(h)));
    lamp(0.05, 0, 0.9, 0.05, lampMat, fork);
    const fw = at(mesh(w), 0, 0.33, 0.165); fork.add(fw); g.wheels.push({ o: fw, r: 0.33 });
    g.add(fork); g.fronts.push(fork);
    const crank = at(new THREE.Group(), ...bb), ring = [tint(new THREE.TorusGeometry(0.085, 0.009, 6, 24).rotateY(Math.PI / 2).translate(0.045, 0, 0), C)];
    for (const s of [1, -1]) ring.push(tube([s * 0.065, 0, 0], [s * 0.075, 0, s * 0.165], 0.01, C));
    crank.add(mesh(flat(ring)));
    g.pedals = [1, -1].map(s => { const p = mesh(box(0.085, 0.02, 0.07, s * 0.12, 0, 0, 0x1c1d1f)); g.add(p); return p; });
    g.add(crank); g.crank = crank;
    g.seat = V(0, 1.03, -0.2); g.leanBody = 0.16; g.grip = V(0.272, 1.03, 0.16); g.lampY = 0.9;
  }
  { // a single-cylinder motorbike
    const g = rides.bike = vehicle(), K = 0x17191c, C = 0xc9ced3, P = 0x6d1119, E = 0x8d9298;
    const f = [ball(0.2, 0.8, 0.72, 1.42, 0, 0.87, 0.16, P), tint(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12).translate(0, 1.018, 0.2), C), box(0.24, 0.09, 0.42, 0, 0.81, -0.24, 0x211a17), box(0.2, 0.08, 0.3, 0, 0.84, -0.56, 0x211a17),
      box(0.26, 0.24, 0.34, 0, 0.42, 0.02, E), tint(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 18).rotateZ(Math.PI / 2).translate(0.14, 0.4, 0.05), C), tint(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 18).rotateZ(Math.PI / 2).translate(-0.14, 0.4, -0.02), C),
      tube([0, 0.95, 0.44], [0, 0.4, 0.3], 0.022, K), tube([0, 0.76, 0.34], [0, 0.74, -0.7], 0.022, K), tube([0, 0.32, 0.28], [0, 0.32, -0.2], 0.02, K), guard(0.37, 0.15, -1.7, 0.75, 0.32, -0.68, P), box(0.16, 0.1, 0.02, 0, 0.5, -1.02, 0xf0c23a)];
    for (let i = 0; i < 6; i++) f.push(box(0.2 - i * 0.004, 0.014, 0.21, 0, 0.56 + i * 0.03, 0.1, i % 2 ? E : 0x6f757b));
    for (const s of [1, -1]) f.push(box(0.03, 0.2, 0.26, s * 0.12, 0.62, -0.26, P), tube([s * 0.1, 0.36, -0.1], [s * 0.1, 0.32, -0.68], 0.02, K), tube([s * 0.12, 0.74, -0.55], [s * 0.11, 0.34, -0.66], 0.024, C), tube([s * 0.1, 0.32, 0.14], [s * 0.26, 0.32, 0.14], 0.014, K), ball(0.03, 1, 1, 1, s * 0.15, 0.7, -0.86, 0xe07b1e));
    f.push(tube([-0.08, 0.6, 0.2], [-0.17, 0.34, 0.26], 0.02, C), tube([-0.17, 0.34, 0.26], [-0.19, 0.28, -0.25], 0.02, C), tube([-0.19, 0.28, -0.25], [-0.2, 0.36, -0.95], 0.04, C, 12));
    g.add(mesh(flat(f)));
    lamp(0.05, 0, 0.66, -1.03, tailMat, g);
    const w = spokedWheel(0.32, 0.048, 1.05, 24);
    g.wheels.push({ o: at(mesh(w), 0, 0.32, -0.68), r: 0.32 }); g.add(g.wheels[0].o);
    const fork = at(new THREE.Group(), 0, 0, 0.47), h = [guard(0.36, 0.12, -0.75, 0.8, 0.32, 0.23, P), tube([-0.13, 1.03, -0.03], [0.13, 1.03, -0.03], 0.014, C), ball(0.1, 1, 1, 0.95, 0, 0.93, 0.08, K), tint(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14).rotateX(-0.9).translate(0, 1.045, 0.03), K)];
    for (const s of [1, -1]) h.push(tube([s * 0.085, 1.0, 0.0], [s * 0.075, 0.32, 0.23], 0.022, C), tube([s * 0.13, 1.03, -0.03], [s * 0.3, 1.07, -0.1], 0.013, C), tube([s * 0.3, 1.07, -0.1], [s * 0.41, 1.05, -0.17], 0.02, 0x1c1c1c), tube([s * 0.24, 1.06, -0.07], [s * 0.31, 1.24, -0.02], 0.007, C), ball(0.055, 1.1, 0.8, 0.3, s * 0.31, 1.27, -0.02, K), ball(0.03, 1, 1, 1, s * 0.15, 0.88, 0.08, 0xe07b1e));
    fork.add(mesh(flat(h)));
    lamp(0.088, 0, 0.93, 0.155, lampMat, fork);
    const fw = at(mesh(w), 0, 0.32, 0.23); fork.add(fw); g.wheels.push({ o: fw, r: 0.32 });
    g.add(fork); g.fronts.push(fork);
    g.seat = V(0, 0.93, -0.24); g.leanBody = 0.1; g.grip = V(0.36, 1.09, 0.33); g.foot = V(0.2, 0.42, 0.14); g.lampY = 0.93;
  }
  { // a hatchback, like the ones on the campus roads, with wheels that turn
    const g = rides.car = vehicle();
    const body = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xb3262e, roughness: 0.3, metalness: 0.25 });
    g.add(mesh(carGeometry(false), body));
    for (const s of [1, -1]) { lamp(0.13, s * 0.6, 0.7, 1.87, lampMat, g); lamp(0.1, s * 0.66, 0.78, -1.89, tailMat, g); }
    const parts = [tint(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 24).rotateZ(Math.PI / 2), 0x17181a), tint(new THREE.CylinderGeometry(0.2, 0.2, 0.212, 20).rotateZ(Math.PI / 2), 0x3a3e44)];
    for (let i = 0; i < 5; i++) parts.push(tint(new THREE.BoxGeometry(0.222, 0.19, 0.055).translate(0, 0.1, 0).rotateX(i * 1.2566), 0xc9ced3));
    const w = flat(parts);
    for (const s of [1, -1]) for (const z of [-1.18, 1.2]) {
      const hub = at(new THREE.Group(), s * 0.75, 0.31, z), o = mesh(w);
      hub.add(o); g.add(hub); g.wheels.push({ o, r: 0.31 });
      if (z > 0) g.fronts.push(hub);
    }
  }
  const kit = { tube, box, ball, flat, mesh, lamp, lampMat, tailMat, at };
  buildFighter({ ...kit, g: rides.superbike = vehicle() });
  buildTourer({ ...kit, g: rides.supercar = vehicle() });
}

/** Light on the road ahead: a small sheet laid over the ground, so it follows slopes. */
function buildBeam(scene) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d'), im = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const t = 1 - y / 127, half = 0.3 + 0.62 * t, u = Math.abs(x / 31.5 - 1) / half; // y = 0 is the far end
    im.data.set([255, 226, 170, 255 * Math.max(0, 1 - u * u) * Math.min(1, t * 9) * (1 - t) ** 1.1], (y * 64 + x) * 4);
  }
  g.putImageData(im, 0, 0);
  const geo = new THREE.PlaneGeometry(8.5, 19, 8, 14).rotateX(-Math.PI / 2);
  geo.userData.flat = geo.attributes.position.array.slice();
  beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  beam.material.color.setScalar(2.2); beam.renderOrder = -5; // with the lamps' light pools
  beam.frustumCulled = false; beam.visible = false;
  scene.add(beam);
}

// ---------- where one can go ----------
const CELL = 24, ways = new Map(), trunks = new Map(), fences = new Map();
const cell = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
const put = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
function indexMap(data) {
  for (const r of data.roads) if (r.k !== 'wall' && !r.shut) for (let i = 0; i + 1 < r.p.length; i++) {
    const [a, b] = [r.p[i], r.p[i + 1]], s = { a, b, w: r.w / 2, road: r.k === 'road' && r.w >= 3.5 }, m = r.w / 2 + 1;
    for (let u = Math.floor((Math.min(a[0], b[0]) - m) / CELL); u <= Math.floor((Math.max(a[0], b[0]) + m) / CELL); u++) for (let v = Math.floor((Math.min(a[1], b[1]) - m) / CELL); v <= Math.floor((Math.max(a[1], b[1]) + m) / CELL); v++) put(ways, u + ',' + v, s);
  }
  for (const s of rails) for (const k of new Set([-1, 0, 1].flatMap(u => [-1, 0, 1].map(v => cell((s.a[0] + s.b[0]) / 2 + u * 3, (s.a[1] + s.b[1]) / 2 + v * 3))))) put(fences, k, s);
  // round obstacles: [x, z, radius]
  const posts = [...data.trees.map(([x, z, , seed]) => [x, z, trunkRadius(seed)]), ...data.props.lamps.map(([x, z]) => [x, z, 0.22])];
  for (const f of data.flags ?? []) posts.push([f.x, f.z, 1.1]);
  for (const f of data.features) if (f.type === 'fountain') posts.push([f.c[0], f.c[1], Math.max(...f.p.map(([x, z]) => Math.hypot(x - f.c[0], z - f.c[1]))) + 0.35]);
  for (const t of posts) for (const k of new Set([-1, 0, 1].flatMap(u => [-1, 0, 1].map(v => cell(t[0] + u * (t[2] + 1), t[1] + v * (t[2] + 1)))))) put(trunks, k, t);
}
function onto(s, x, z) { // nearest point of a road piece
  const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], t = clamp(((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1), px = s.a[0] + dx * t, pz = s.a[1] + dz * t;
  return { x: px, z: pz, d: Math.hypot(px - x, pz - z), h: Math.atan2(dx, dz) };
}
const onWay = (x, z, slack = 0.5) => (ways.get(cell(x, z)) ?? []).some(s => onto(s, x, z).d < s.w + slack);
const inCampus = (x, z) => pointInRing(x, z, campus);
const trunkAt = (x, z, r) => (trunks.get(cell(x, z)) ?? []).some(t => Math.hypot(t[0] - x, t[1] - z) < r + t[2]);
const onGrounds = (x, z) => fields.some(f => { // vehicles stay off the pitches and courts
  const [ox, oz] = f.fr.to(0, 0), dx = x - ox, dz = z - oz, c = Math.cos(f.fr.ang), s = Math.sin(f.fr.ang), u = Math.abs(dx * c + dz * s), v = Math.abs(-dx * s + dz * c);
  return f.kind === 'track' ? Math.hypot(Math.max(0, u - f.S), v) < f.r + f.lane * 8 : f.kind !== 'tabletennis' && u < f.L / 2 + 1.5 && v < f.W / 2 + 1.5;
});
/** Would going from (x0, z0) to (x, z) run into a railing? Moving away from one is always allowed. */
const railAt = (x, z, r, x0, z0) => (fences.get(cell(x, z)) ?? []).some(s => { const d = onto(s, x, z).d; return x0 === undefined ? d < r : crosses([x0, z0], [x, z], s.a, s.b) || (d < r && d < onto(s, x0, z0).d - 1e-6); });
/** May the visitor move from pose p to pose n? */
function clear(p, n) {
  const R = RIDES[me.ride], foot = me.ride === 'foot';
  for (const o of foot ? [0] : R.body) {
    const x = n.x + Math.sin(n.h) * o, z = n.z + Math.cos(n.h) * o, r = foot ? 0.4 : R.r;
    if (blocked(x, z, r) || trunkAt(x, z, foot ? 0.2 : r)) return false;
    if (!foot && ((onGrounds(x, z) && !onWay(x, z)) || decks.some(d => d(x, z) !== null))) return false;
    if (!p && railAt(x, z, r)) return false;
    if (p) {
      const x0 = p.x + Math.sin(p.h) * o, z0 = p.z + Math.cos(p.h) * o;
      if (inCampus(x, z) !== inCampus(x0, z0) && !gates.some(g => Math.hypot(g.x - x, g.z - z) < 5.5)) return false; // the boundary wall is open only at the Main Gate
      if (railAt(x, z, foot ? 0.3 : r, x0, z0)) return false;
      if (carAt(x, z, r) && !carAt(x0, z0, r)) return false;
    }
  }
  return true;
}

/** Puts the visitor down at (x, z): vehicles that don't fit there go to the nearest road, facing along it. */
function settle(x, z, h) {
  const R = RIDES[me.ride];
  Object.assign(me, { x, z, h, v: 0, steer: 0, roll: 0 });
  if (R.body && !(clear(null, me) && (!R.car || onWay(x, z, 0)))) {
    const near = [], inside = inCampus(x, z), seen = new Set();
    for (const l of ways.values()) for (const s of l) if (s.road && !seen.has(s)) { seen.add(s); const p = onto(s, x, z); if (p.d < 250) near.push(p); }
    near.sort((a, b) => a.d - b.d);
    for (const p of near) {
      if (inCampus(p.x, p.z) !== inside) continue;
      const a = Math.cos(p.h - h) < 0 ? p.h + Math.PI : p.h;
      const n = [1.2, 0.6, 0, -0.8].map(o => ({ x: p.x + Math.cos(a) * o, z: p.z - Math.sin(a) * o, h: a })).find(q => clear(null, q)); // keep left, as in India
      if (n) { Object.assign(me, n); break; }
    }
  }
  if (!R.body && !clear(null, me)) Object.assign(me, freeSpot(x, z)); // e.g. a route that starts inside a building
  me.y = surfaceAt(me.x, me.z) + 0.1;
  look.yaw = me.h - Math.PI;
  sync();
}
const sync = () => walker.set(me.x, me.y, me.z);

// ---------- every frame ----------
function walk(dt, k) {
  const sx = -Math.sin(look.yaw), sz = -Math.cos(look.yaw), L = Math.hypot(k.fwd, k.side) || 1;
  const want = k.fwd || k.side ? (k.fast ? 10 : 4.5) : 0;
  me.v += (want - me.v) * Math.min(1, dt * 9);
  if (want) {
    me.mx = (sx * k.fwd - sz * k.side) / L; me.mz = (sz * k.fwd + sx * k.side) / L;
    me.h += wrap(Math.atan2(me.mx, me.mz) - me.h) * Math.min(1, dt * 10);
    if (!me.first) look.yaw -= k.side * 1.15 * dt; // the view comes round, so holding a side key walks a curve
  } else if (me.first) me.h = look.yaw + Math.PI;
  if (me.v < 0.05) return;
  for (let left = me.v * dt; left > 0; left -= 0.3) {
    const s = Math.min(left, 0.3), dx = (me.mx ?? 0) * s, dz = (me.mz ?? 0) * s; // slide along walls: each axis on its own
    if (clear(me, { x: me.x + dx, z: me.z, h: me.h })) me.x += dx;
    if (clear(me, { x: me.x, z: me.z + dz, h: me.h })) me.z += dz;
  }
  me.step += dt * (3.2 + Math.min(me.v, 7) * 1.45);
}

let wayT = 0;
const GRIP = 8.5; // sideways grip, m/s2: the faster, the wider the bend
function drive(dt, k) {
  const R = RIDES[me.ride];
  if ((wayT -= dt) < 0) { wayT = 0.15; me.off = !onWay(me.x, me.z, 1); }
  const top = me.off ? R.off : k.fast ? R.fast : R.max;
  if (k.brake) me.v -= Math.sign(me.v) * Math.min(Math.abs(me.v), R.brake * dt);
  else if (k.fwd > 0) me.v += me.v < 0 ? R.brake * dt : me.v < top ? Math.min(R.acc * (1.15 - me.v / R.fast) * dt, top - me.v) : -Math.min(4 * dt, me.v - top);
  else if (k.fwd < 0) me.v = me.v > 0.05 ? Math.max(0, me.v - R.brake * dt) : Math.max(R.car ? -3 : -1, me.v - 1.5 * dt);
  else me.v -= Math.sign(me.v) * Math.min(Math.abs(me.v), (0.7 + Math.abs(me.v) * 0.12) * dt);
  me.steer += (k.side * R.turn / (1 + Math.abs(me.v) * 0.16) - me.steer) * Math.min(1, dt * 6);
  let rate = -me.v / R.base * Math.tan(me.steer);
  rate = clamp(rate, -GRIP / Math.max(1, Math.abs(me.v)), GRIP / Math.max(1, Math.abs(me.v))); // no sliding
  const n = Math.max(1, Math.ceil(Math.abs(me.v) * dt / 0.3)), h0 = me.h;
  for (let i = 0; i < n; i++) {
    const h = me.h + rate * dt / n, s = me.v * dt / n, p = { h, x: me.x + Math.sin(h) * s, z: me.z + Math.cos(h) * s };
    if (clear(me, p)) Object.assign(me, p);
    else { me.v = Math.abs(me.v) > 1.5 ? -me.v * 0.18 : 0; break; }
  }
  if (me.first) look.yaw += wrap(me.h - h0);
  else if (performance.now() > look.freeUntil) look.yaw += wrap((me.v < -0.3 ? look.yaw : me.h - Math.PI) - look.yaw) * (1 - Math.exp(-dt * Math.min(2.4, Math.abs(me.v))));
  me.roll += ((R.lean ? clamp(-Math.atan(me.v * wrap(me.h - h0) / dt / 9.8), -0.62, 0.62) : 0) - me.roll) * Math.min(1, dt * 7);
  me.spin += me.v * dt;
}

const from = V(), to = V(), pole = V(), LEG = V(0, 0.1, 1), mat4 = new THREE.Matrix4();
/** Lets the lower half of the coat swing: its front and back reach as far as the legs do (z of each foot). */
function drape(z0, z1, t) {
  const front = Math.max(0, Math.max(z0, z1) * 0.5 - 0.06), back = Math.max(0, -Math.min(z0, z1) * 0.5 - 0.06) + 0.012 * Math.min(me.v, 8), sway = Math.sin(me.step) * 0.02 * Math.min(1, me.v) + Math.sin(t * 1.3) * 0.004;
  const key = front + back * 3 + sway * 7; if (Math.abs(key - fig.last) < 1e-4) return; fig.last = key;
  const { geo, rest } = fig.cloth, p = geo.attributes.position, a = p.array;
  for (let i = 0; i < p.count; i++) {
    const y = rest[i * 3 + 1], f = Math.max(0, WAIST - HIP - y) / (WAIST - fig.hem); if (!f) continue;
    const z = rest[i * 3 + 2], k = z / 0.2, w = f * Math.max(-1, Math.min(1, k));
    a[i * 3] = rest[i * 3] + sway * f; a[i * 3 + 1] = y + (k > 0 ? front : back) * f * f * Math.abs(k) * 0.12; a[i * 3 + 2] = z + (k > 0 ? front : back) * w;
  }
  p.needsUpdate = true;
}

const feet = [0, 0];
function pose(t) {
  const R = RIDES[me.ride], g = rides[me.ride], foot = me.ride === 'foot', stride = foot ? clamp(me.v / 3.2, 0, 1.45) : 0;
  let hipY = HIP + 0.02 - 0.035 * stride + Math.abs(Math.cos(me.step)) * 0.03 * stride, hipZ = 0, tilt = 0.05 * stride;
  if (g) { hipY = g.seat.y; hipZ = g.seat.z; tilt = g.leanBody; }
  fig.torso.position.set(0, hipY, hipZ);
  fig.torso.rotation.set(tilt, foot ? Math.sin(me.step) * 0.08 * stride : 0, 0);
  fig.head.rotation.x = -tilt * 0.8;
  const breathe = Math.sin(t * 1.7) * 0.004;
  fig.legs.forEach((l, i) => {
    from.set(l.s * 0.085, hipY, hipZ);
    let tip = 0;
    if (foot) {
      const a = me.step + (i ? Math.PI : 0), up = Math.max(0, Math.cos(a));
      to.set(l.s * 0.085, 0.07 + up * 0.13 * stride, Math.sin(a) * 0.31 * stride);
      tip = Math.sin(a) < 0 ? 0.5 * stride * -Math.sin(a) : -0.15 * stride * Math.sin(a);
    } else if (g.crank) {
      const a = me.spin / 0.33 / 2.4 + (i ? Math.PI : 0), y = 0.29 - Math.sin(a) * 0.165, z = -0.04 + Math.cos(a) * 0.165;
      g.pedals[i].position.set(0, y, z);
      if (Math.abs(me.v) < 0.25 && i === 0) to.set(0.27, 0.06, -0.02); // a foot on the ground at a stop
      else to.set(l.s * 0.115, y + 0.075, z - 0.05);
    } else if (!R.car && Math.abs(me.v) < 0.25 && i === 0) to.set(0.32, 0.06, g.seat.z + 0.19);
    else to.set(l.s * g.foot.x, g.foot.y, g.foot.z);
    pole.copy(LEG); if (!foot) pole.x = l.s * 0.25; if (R.car) pole.y = 1;
    feet[i] = to.z;
    reach(l, from, to, THIGH, SHIN, pole);
    l.end.rotation.set(tip, l.s * 0.08, 0);
  });
  if (fig.t.coat.visible) drape(feet[0], feet[1], t);
  if (g?.crank) g.crank.rotation.x = me.spin / 0.33 / 2.4;
  mat4.makeRotationFromEuler(fig.torso.rotation).setPosition(fig.torso.position);
  fig.arms.forEach((l, i) => {
    from.set(l.s * 0.196, 1.36 - HIP + breathe, 0).applyMatrix4(mat4);
    if (foot) {
      const a = Math.sin(me.step + (i ? 0 : Math.PI)) * stride, run = me.v > 4.5 ? 1 : 0;
      to.set(l.s * (0.29 + 0.02 * stride), from.y - 0.52 + (0.06 + run * 0.2) * stride + Math.max(0, a) * 0.06, from.z + 0.04 + a * 0.26 + run * 0.12);
      pole.set(l.s * 0.3, 0, -1);
    } else if (g.hold) { // hands on the steering wheel
      const a = -me.steer * 1.6 + (i ? Math.PI : 0), r = g.hold.x;
      to.set(Math.cos(a) * r, g.hold.y - Math.sin(-a) * r * 0.9, g.hold.z + Math.sin(-a) * r * 0.35);
      pole.set(l.s * 0.8, -1, -0.2);
    } else { // hands follow the handlebar as it turns
      const f = g.fronts[0].position, c = Math.cos(-me.steer), s = Math.sin(-me.steer), x = l.s * g.grip.x, z = g.grip.z - f.z;
      to.set(x * c + z * s, g.grip.y, f.z - x * s + z * c);
      pole.set(l.s * 0.9, -0.5, -0.4);
    }
    reach(l, from, to, UPPER, FORE, pole);
    l.end.quaternion.copy(l.b.quaternion);
  });
}

function place(dt, t) {
  const R = RIDES[me.ride], g = rides[me.ride], y = surfaceAt(me.x, me.z) + 0.1;
  me.y += (y - me.y) * Math.min(1, dt * 14);
  if (g) {
    const f = R.base / 2, fx = Math.sin(me.h) * f, fz = Math.cos(me.h) * f;
    me.pitch += (Math.atan2(surfaceAt(me.x - fx, me.z - fz) - surfaceAt(me.x + fx, me.z + fz), 2 * f) - me.pitch) * Math.min(1, dt * 8);
    for (const w of g.wheels) w.o.rotation.x = me.spin / w.r;
    for (const w of g.fronts) w.rotation.y = -me.steer;
  } else me.pitch = 0;
  root.position.set(me.x, me.y, me.z);
  root.rotation.set(me.pitch, me.h, me.roll, 'YXZ');
  for (const k in rides) rides[k].visible = k === me.ride && !(me.first && R.car && !R.open);
  fig.g.visible = !(R.car && !R.open) && !me.first && !(me.ride === 'foot' && me.reach < 1.25); // in a tight corner the camera would only see the coat
  fig.g.position.x = g?.side ?? 0;
  if (fig.g.visible) pose(t);
  const [w, l] = R.blob ?? [0.95, 0.95];
  blob.position.set(me.x, me.y + 0.02, me.z); blob.rotation.set(me.pitch, me.h, 0, 'YXZ'); blob.scale.set(w, 1, l);
  if (beam.visible = !!g && beam.material.opacity > 0.02) {
    const a = beam.geometry.attributes.position, o = beam.geometry.userData.flat, s = Math.sin(me.h), c = Math.cos(me.h), nose = (R.nose ?? 0.7) + 9.5;
    for (let i = 0; i < a.count; i++) {
      const u = -o[i * 3], v = nose - o[i * 3 + 2], x = me.x + u * c + v * s, z = me.z - u * s + v * c;
      a.setXYZ(i, x, surfaceAt(x, z) + 0.3, z);
    }
    a.needsUpdate = true;
  }
}

/** Is the camera spot inside a building or under its roof? */
const inWall = p => footprints.some(f => p.y < f.top + 0.4 && p.x > f.b[0] - 0.4 && p.x < f.b[2] + 0.4 && p.z > f.b[1] - 0.4 && p.z < f.b[3] + 0.4 &&
  (pointInRing(p.x, p.z, f.p) || pointInRing(p.x + 0.4, p.z, f.p) || pointInRing(p.x - 0.4, p.z, f.p) || pointInRing(p.x, p.z + 0.4, f.p) || pointInRing(p.x, p.z - 0.4, f.p)));
const pivot = V(), back = V(), spot = V(), eul = new THREE.Euler();
function film(dt) {
  const R = RIDES[me.ride];
  look.pitch = clamp(look.pitch, me.first ? -1.4 : -1.2, me.first ? 1.4 : 0.45);
  camera.quaternion.setFromEuler(eul.set(look.pitch, look.yaw, 0, 'YXZ'));
  if (me.first) {
    const [f, side] = R.seat ?? [me.ride === 'foot' ? 0 : -0.12, 0]; // right-hand drive in the cars
    const bob = me.ride === 'foot' ? Math.abs(Math.cos(me.step)) * 0.03 * Math.min(1, me.v) : 0;
    camera.position.set(me.x + Math.sin(me.h) * f + Math.cos(me.h) * side, me.y + R.eye + bob, me.z + Math.cos(me.h) * f - Math.sin(me.h) * side);
    return;
  }
  pivot.set(me.x, me.y + R.up, me.z);
  back.set(0, 0, 1).applyQuaternion(camera.quaternion);
  let far = R.back * look.zoom;
  for (let d = 0.8; d < far; d += 0.35) if (inWall(spot.copy(pivot).addScaledVector(back, d))) { far = Math.max(0.8, d - 0.35); break; }
  me.reach = far < me.reach ? far : me.reach + (far - me.reach) * Math.min(1, dt * 3);
  camera.position.copy(pivot).addScaledVector(back, me.reach);
  camera.position.y = Math.max(camera.position.y, surfaceAt(camera.position.x, camera.position.z) + 0.4);
}

// ---------- outside world ----------
export function initAvatar(data, scene, cam) {
  campus = data.campus; camera = cam;
  gates = (data.gates ?? []).filter(g => g.main); // Gate 1 is kept locked
  indexMap(data);
  root = new THREE.Group(); root.visible = false; scene.add(root);
  fig = buildFigure(); root.add(fig.g);
  buildVehicles();
  buildBeam(scene);
  blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMaterial()); blob.visible = false; scene.add(blob);
  dressUp();
  setDriver({
    enter(x, z, yaw) { me.on = root.visible = blob.visible = true; settle(x, z, yaw + Math.PI); if (!me.first) look.pitch = -0.14; me.reach = RIDES[me.ride].back; place(1, 0); film(1); onChange(me); },
    leave() { me.on = root.visible = blob.visible = beam.visible = false; },
    update(dt, keys) {
      if (me.ride === 'foot') walk(dt, keys); else if (dt > 0) drive(dt, keys);
      place(dt, performance.now() / 1000); sync(); film(dt);
    },
  });
}

export const avatar = {
  get state() { return me; },
  onChange(f) { onChange = f; },
  ride(kind) {
    if (!RIDES[kind] || kind === me.ride) return;
    const wasCar = RIDES[me.ride].car;
    me.ride = kind;
    dressUp();
    if (!me.on) return onChange(me);
    const x0 = me.x, z0 = me.z;
    if (kind === 'foot' && wasCar) { // step out beside the car
      const side = [[1.5, 0], [-1.5, 0], [0, 0]].map(([o]) => ({ x: me.x + Math.cos(me.h) * o, z: me.z - Math.sin(me.h) * o, h: me.h })).find(p => clear(null, p));
      if (side) Object.assign(me, side);
    }
    settle(me.x, me.z, me.h);
    onChange(me, Math.hypot(me.x - x0, me.z - z0) > 6);
  },
  view() { me.first = !me.first; look.pitch = me.first ? 0 : -0.14; look.yaw = me.h - Math.PI; onChange(me); },
  /** What others on the paths and roads need to know, or null when nobody is about. */
  get visitor() { return me.on ? { x: me.x, z: me.z, vx: Math.sin(me.h) * me.v, vz: Math.cos(me.h) * me.v, r: me.ride === 'foot' ? 0.75 : RIDES[me.ride].car ? 2.1 : 1.3 } : null; },
};
export const RIDE_INFO = RIDES;
export function setAvatarNight(n) {
  if (!beam) return;
  beam.material.opacity = n * 0.55; lampMat.emissiveIntensity = n * 2.2; tailMat.emissiveIntensity = 0.1 + n * 1.2;
}
