// Life on campus: people strolling the paths, a few cars on the campus roads, parked cars in the car parks.
// All of it is decoration, not data: who walks where is random. Everything is instanced, so a crowd costs a
// couple of dozen draw calls, and moving things use a soft blob instead of a real shadow (real shadows are only redrawn
// when the sun or the buildings change).
import * as THREE from 'three';
import { Pack, sight } from './crowd.js';
import { seats, stage } from './landmarks.js';
import { counters } from './campusstyle.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceAt } from './terrain.js';
import { addSnow, footprints } from './world.js';
import { orientedBox, pointInRing } from './geo.js';
import { cast, dress, wardrobe } from './clothes.js';
import { buildGuards, setGuardsNight, setGuardsSeason, updateGuards } from './guards.js';
import { buildShikaras, updateShikaras } from './shikara.js';

const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const R = rng(20011), pickOf = a => a[Math.floor(R() * a.length)];

const PAINT = [0xf4f4f2, 0xf4f4f2, 0xd9dcdf, 0x9aa1a8, 0x3a3e44, 0xa3262b, 0x274a7d, 0xc9b48f];

export const people = [];
const cars = [];
let guitar = null, wet = false;
const wide = new Set(); // graph edges that are roads rather than footpaths
let group, blob, carMesh, carBlob, parked, adj = [], node = [], roadAdj = [], parts = {}, season = 'winter', nightness = 0, seen;

export function tint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** A hatchback, nose towards +Z. Body panels are white so each car's own colour tints them. */
export function carGeometry(wheels = true) {
  const prof = (pts, w) => {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2);
  };
  const out = [
    tint(prof([[-1.85, 0.3], [1.88, 0.3], [1.92, 0.62], [1.75, 0.8], [0.95, 0.93], [-1.8, 0.98], [-1.92, 0.7]], 1.64), 0xffffff),
    tint(prof([[-1.7, 0.94], [1.0, 0.9], [0.32, 1.4], [-1.38, 1.42]], 1.46), 0x1d252d),
    tint(prof([[-1.42, 1.4], [0.36, 1.38], [0.2, 1.47], [-1.3, 1.49]], 1.4), 0xffffff),
    tint(new THREE.BoxGeometry(1.5, 0.52, 0.09).translate(0, 1.17, -0.42), 0xffffff),
    tint(new THREE.BoxGeometry(1.66, 0.16, 0.12).translate(0, 0.38, 1.88), 0x22252a),
    tint(new THREE.BoxGeometry(1.66, 0.16, 0.12).translate(0, 0.38, -1.9), 0x22252a),
  ];
  for (const s of [-1, 1]) {
    out.push(tint(new THREE.BoxGeometry(0.34, 0.14, 0.06).translate(s * 0.6, 0.68, 1.87), 0xfff3d0));
    out.push(tint(new THREE.BoxGeometry(0.26, 0.18, 0.06).translate(s * 0.66, 0.78, -1.88), 0x8f1518));
    out.push(tint(new THREE.BoxGeometry(0.16, 0.11, 0.1).translate(s * 0.9, 0.98, 0.72), 0x2a2d31));
    if (wheels) for (const z of [-1.18, 1.2]) {
      out.push(tint(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 14).rotateZ(Math.PI / 2).translate(s * 0.75, 0.31, z), 0x17181a));
      out.push(tint(new THREE.CylinderGeometry(0.17, 0.17, 0.22, 10).rotateZ(Math.PI / 2).translate(s * 0.75, 0.31, z), 0xb9bdc1));
    }
  }
  return mergeGeometries(out);
}

function guitarGeometry() {
  const wood = new THREE.CylinderGeometry(1, 1, 0.1, 20).rotateX(Math.PI / 2), body = [[0, 0.19], [0.24, 0.145]].map(([x, r]) => tint(wood.clone().scale(r, r, 1).translate(x, 0, 0), 0xb9762f));
  const hole = tint(new THREE.CircleGeometry(0.05, 14).translate(0.15, 0, 0.053), 0x1c130c), neck = tint(new THREE.BoxGeometry(0.52, 0.05, 0.035).translate(0.6, 0, 0.045), 0x3b2516), head = tint(new THREE.BoxGeometry(0.13, 0.08, 0.03).translate(0.9, 0, 0.035), 0x2a1a10);
  return mergeGeometries([...body, hole, neck, head].map(g => { const n = g.index ? g.toNonIndexed() : g; return n; })).rotateZ(0.32).translate(-0.12, 1.08, 0.26);
}

export function blobMaterial() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), d = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  d.addColorStop(0, 'rgba(0,0,0,0.5)'); d.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = d; g.fillRect(0, 0, 64, 64);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
}

// ---------- network ----------
function network(data) {
  const n = data.graph.n, e = data.graph.e, N = n.length / 2;
  for (let i = 0; i < N; i++) { node.push([n[i * 2], n[i * 2 + 1]]); adj.push([]); roadAdj.push([]); }
  const inside = i => pointInRing(node[i][0], node[i][1], data.campus);
  const segs = [];
  for (const r of data.roads) if (r.k === 'road' && r.w >= 3.5 && !r.shut) for (let i = 0; i + 1 < r.p.length; i++) segs.push([r.p[i], r.p[i + 1]]);
  const onRoad = (x, z) => segs.some(([a, b]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < 0.6;
  });
  for (let i = 0; i < e.length; i += 2) {
    const a = e[i], b = e[i + 1];
    if (a === b || !inside(a) || !inside(b)) continue;
    if (inBuilding((node[a][0] + node[b][0]) / 2, (node[a][1] + node[b][1]) / 2)) continue; // corridors: nobody walks through walls
    adj[a].push(b); adj[b].push(a);
    if (onRoad((node[a][0] + node[b][0]) / 2, (node[a][1] + node[b][1]) / 2)) { wide.add(a + ',' + b).add(b + ',' + a); roadAdj[a].push(b); roadAdj[b].push(a); }
  }
  // cars only use loops: strip dead ends until none are left, so nobody has to turn round on the spot
  for (let again = true; again;) {
    again = false;
    roadAdj.forEach((l, i) => { if (l.length === 1) { const j = l[0]; roadAdj[j] = roadAdj[j].filter(k => k !== i); roadAdj[i] = []; again = true; } });
  }
}

const inBuilding = (x, z) => footprints.some(f => x > f.b[0] && x < f.b[2] && z > f.b[1] && z < f.b[3] && pointInRing(x, z, f.p));

/** Metres from a point to the edge of the nearest road or path (negative = on it). */
function roadGap(data, x, z) {
  let best = 99;
  for (const r of data.roads) if (r.k !== 'wall') for (let i = 0; i + 1 < r.p.length; i++) {
    const p = r.p[i], dx = r.p[i + 1][0] - p[0], dz = r.p[i + 1][1] - p[1];
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z) - r.w / 2);
  }
  return best;
}

/** Next node of a random walk: anywhere but straight back, unless it's a dead end. */
function next(A, from, at) {
  const o = A[at].filter(k => k !== from);
  return o.length ? pickOf(o) : from;
}

/** Moves a traveller along its edge; its real position trails the target a little, which rounds the corners. */
function advance(m, A, dt) {
  let left = m.v * dt;
  for (let guard = 0; guard < 8; guard++) {
    const a = node[m.a], b = node[m.b], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01;
    if (m.s + left < L) {
      m.s += left;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
      const off = m.car ? m.off + (m.aside ?? 0) : !wide.has(m.a + ',' + m.b) ? m.off : Math.sign(m.off) * (2 + Math.abs(m.off) * 0.4); // walkers keep to the road's edge
      const tx = a[0] + ux * m.s + uz * off, tz = a[1] + uz * m.s - ux * off; // +off = left-hand side, as in India
      const k = 1 - Math.exp(-dt * m.turn), px = m.x, pz = m.z;
      m.x += (tx - m.x) * k; m.z += (tz - m.z) * k;
      if (Math.hypot(m.x - px, m.z - pz) > 1e-4) {
        let d = Math.atan2(m.x - px, m.z - pz) - m.h;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        m.h += d * Math.min(1, dt * 8);
      }
      return;
    }
    left -= L - m.s; m.s = 0;
    const n = next(A, m.a, m.b);
    m.a = m.b; m.b = n;
  }
}

function start(A, off, v, turn) {
  const ok = A.map((l, i) => (l.length ? i : -1)).filter(i => i >= 0);
  if (!ok.length) return null;
  const a = pickOf(ok), b = pickOf(A[a]), [x, z] = node[a], h = Math.atan2(node[b][0] - x, node[b][1] - z);
  return { a, b, s: 0, x, z, h, off, v, turn };
}

// ---------- set-up ----------
export function buildLife(data, scene, scale = 1) {
  group = new THREE.Group();
  scene.add(group);
  network(data);

  // people: walkers, plus small groups chatting near busy places
  const nWalk = Math.round(80 * scale);
  for (let i = 0; i < nWalk; i++) {
    const m = start(adj, (R() < 0.5 ? -1 : 1) * (0.5 + R() * 1.1), 1.05 + R() * 0.5, 2.5);
    if (!m) break;
    people.push(m);
    if (R() < 0.35 && i + 1 < nWalk) { people.push({ ...m, off: m.off + (m.off > 0 ? 0.75 : -0.75), mate: m }); i++; } // friends walk side by side
  }
  for (const name of ['Fountain', 'Central Library', 'Primary Health Centre', 'Canteen', 'Shahid Shop', 'CSE and ECE Departments', 'Chenab Hostel', 'Jhelum Hostel', 'Girls Hostel', 'Cricket Ground']) {
    const p = data.pois.find(q => q.n === name);
    if (!p) continue;
    let best = -1, bd = 70;
    node.forEach(([x, z], i) => { const d = Math.hypot(x - p.x, z - p.z); if (adj[i].length && d < bd) { bd = d; best = i; } });
    if (best < 0) continue;
    for (let t = 0; t < 30; t++) {
      const a = R() * 6.28, d = 4.5 + t * 0.35, cx = node[best][0] + Math.cos(a) * d, cz = node[best][1] + Math.sin(a) * d;
      if (roadGap(data, cx, cz) < 1.4) continue; // stand beside the road, not on it
      if (inBuilding(cx, cz) || inBuilding(cx + 1.2, cz) || inBuilding(cx - 1.2, cz) || inBuilding(cx, cz + 1.2) || inBuilding(cx, cz - 1.2)) continue;
      const n = 2 + Math.floor(R() * 3);
      for (let k = 0; k < n; k++) {
        const b = a + k / n * 6.28;
        people.push({ still: true, x: cx + Math.cos(b) * 0.75, z: cz + Math.sin(b) * 0.75, h: Math.atan2(-Math.cos(b), -Math.sin(b)) });
      }
      break;
    }
  }
  // the amphitheatre: friends on the steps, one with a guitar in front of them; more over tea in the canteen yard
  if (stage.on) people.push({ still: true, guitar: true, x: stage.x, z: stage.z, h: stage.h });
  for (const s of seats) if (R() < (s.yard ? 0.2 : 0.35) + 0.5 * scale) people.push({ still: true, sit: true, ...s });
  for (const c of counters) if (R() < 0.15 + 0.35 * scale) people.push({ still: true, ...c }); // customers at the shops
  people.sort(() => R() - 0.5); // so thinning the crowd at night takes some of everyone
  const N = people.length;
  cast(people, R);
  for (const p of people) if (p.sit || p.guitar) Object.assign(p.who, { bag: false, pot: 1 }); // no rucksack on
  people.forEach(p => { p.size = (p.who.w ? 0.89 : 0.95) + R() * 0.11; p.ph = R() * 6.28; });
  parts = wardrobe(N, group);
  dress(people, parts, season);
  const flatQuad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), bm = blobMaterial();
  const bmesh = new THREE.InstancedMesh(flatQuad, bm, N); blob = new Pack(bmesh, N, false); group.add(bmesh); seen = new Uint8Array(N);

  guitar = new THREE.Mesh(guitarGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }));
  guitar.visible = false; guitar.matrixAutoUpdate = false; group.add(guitar);

  // moving cars
  const nCar = Math.round(9 * scale);
  for (let i = 0; i < nCar; i++) { const m = start(roadAdj, 1.35, 4.2 + R() * 2, 3.2); if (m) cars.push(Object.assign(m, { car: true })); }
  const carGeo = carGeometry();
  const carMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25 });
  carMesh = new THREE.InstancedMesh(carGeo, carMat(), Math.max(1, cars.length));
  carMesh.count = cars.length; carMesh.frustumCulled = false;
  cars.forEach((_, i) => carMesh.setColorAt(i, new THREE.Color(pickOf(PAINT))));
  carBlob = new THREE.InstancedMesh(flatQuad, bm, Math.max(1, cars.length));
  carBlob.count = cars.length; carBlob.frustumCulled = false;
  group.add(carMesh, carBlob);

  buildShikaras(data, scene, scale);
  buildGuards(data, group);
  parkCars(data, scene, carGeo, addSnow(carMat(), 0.75, 0.97));
}

/** Rows of parked cars in the campus car parks, some bays left empty. */
function parkCars(data, scene, geo, mat) {
  const spots = [];
  const clear = (x, z) => !inBuilding(x, z) && !data.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < 2.6) &&
    !data.props.lamps.some(l => Math.hypot(l[0] - x, l[1] - z) < 2) && roadGap(data, x, z) > 2.4;
  for (const a of data.areas) {
    if (a.k !== 'parking') continue;
    const mid = a.p.reduce((s, p) => [s[0] + p[0] / a.p.length, s[1] + p[1] / a.p.length], [0, 0]);
    if (!pointInRing(mid[0], mid[1], data.campus)) continue;
    const o = orientedBox(a.p), c = Math.cos(o.ang), s = Math.sin(o.ang), uv = a.p.map(([x, z]) => [x * c + z * s, -x * s + z * c]);
    const lo = [0, 1].map(i => Math.min(...uv.map(p => p[i]))), hi = [0, 1].map(i => Math.max(...uv.map(p => p[i])));
    for (let v = lo[1] + 3, row = 0; v < hi[1] - 2.4; v += row++ % 2 ? 5 : 11) { // two rows nose to nose, then a lane
      for (let u = lo[0] + 1.6; u < hi[0] - 1.2; u += 2.6) {
        const fits = [[-1, -2.2], [1, -2.2], [-1, 2.2], [1, 2.2]].every(([i, j]) => pointInRing((u + i) * c - (v + j) * s, (u + i) * s + (v + j) * c, a.p));
        const x = u * c - v * s, z = u * s + v * c;
        if (fits && R() < 0.62 && clear(x, z)) spots.push([x, z, Math.atan2(-s, c) + (row % 2 ? 0 : Math.PI) + (R() - 0.5) * 0.06]);
      }
    }
  }
  spots.sort(() => R() - 0.5).splice(150);
  if (!spots.length) return;
  parked = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  spots.forEach(([x, z, h], i) => {
    // sit on the slope: tilt with the ground under the wheels
    const f = 1.3, sx = Math.sin(h), cz = Math.cos(h);
    const pitch = Math.atan2(surfaceAt(x - sx * f, z - cz * f) - surfaceAt(x + sx * f, z + cz * f), 2 * f);
    const roll = Math.atan2(surfaceAt(x + cz * f, z - sx * f) - surfaceAt(x - cz * f, z + sx * f), 2 * f);
    parked.setMatrixAt(i, m.compose(new THREE.Vector3(x, surfaceAt(x, z) + 0.06, z), q.setFromEuler(e.set(pitch, h, roll, 'YXZ')), one));
    parked.setColorAt(i, new THREE.Color(pickOf(PAINT)));
    const k = [[-0.85, -1.95], [0.85, -1.95], [0.85, 1.95], [-0.85, 1.95]].map(([a, b]) => [x + a * cz + b * sx, z - a * sx + b * cz]);
    const xs = k.map(p => p[0]), zs = k.map(p => p[1]);
    footprints.push({ p: k, b: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], top: 0 });
  });
  parked.castShadow = parked.receiveShadow = true;
  parked.computeBoundingSphere();
  scene.add(parked);
}

// ---------- every frame ----------
const M = new THREE.Matrix4(), L = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WORN = ['pheran', 'needle', 'kurta', 'vest', 'shawl', 'head', 'hair', 'longHair', 'beard', 'hood', 'skullcap', 'karakul', 'bag', 'shirt', 'puffer', 'beanie', 'cap', 'muffler']; // garments that follow the body

/** Is a moving car at this spot (circle of radius r)? */
export const carAt = (x, z, r) => cars.some(c => {
  const a = x - c.x, b = z - c.z, s = Math.sin(c.h), k = Math.cos(c.h);
  return Math.abs(a * k - b * s) < 0.85 + r && Math.abs(a * s + b * k) < 1.95 + r;
});

/** People step aside for the visitor, looking a second ahead of a vehicle. */
function makeWay(p, me, dt) {
  let tx = 0, tz = 0;
  if (me && Math.abs(p.x - me.x) < 45 && Math.abs(p.z - me.z) < 45) {
    const L2 = me.vx ** 2 + me.vz ** 2, k = L2 > 0.01 ? Math.max(0, Math.min(1.1, ((p.x - me.x) * me.vx + (p.z - me.z) * me.vz) / L2)) : 0;
    let dx = p.x - me.x - me.vx * k, dz = p.z - me.z - me.vz * k, d = Math.hypot(dx, dz);
    if (d < me.r) {
      if (d < 0.05) { const v = Math.sqrt(L2) || 1; dx = me.vz / v || 1; dz = -me.vx / v; d = 1; tx = dx * me.r; tz = dz * me.r; } else { tx = dx / d * (me.r - d); tz = dz / d * (me.r - d); }
    }
  }
  const e = Math.min(1, dt * (tx || tz ? 7 : 1.5));
  p.dx = (p.dx ?? 0) + (tx - (p.dx ?? 0)) * e; p.dz = (p.dz ?? 0) + (tz - (p.dz ?? 0)) * e;
}

/** `me`: the visitor in Walk mode, {x, z, vx, vz, r}, or null. */
export function updateLife(dt, camera, me) {
  if (!group) return;
  group.visible = camera.position.y < 900; // specks from higher up: skip the work
  if (!group.visible || dt <= 0) return;
  const t = performance.now() / 1000;
  updateShikaras(dt, t);
  updateGuards(t, camera, dt, me);
  for (const p of people) if (!p.still && !p.mate) advance(p, adj, dt);
  for (const p of people) if (p.mate) Object.assign(p, { a: p.mate.a, b: p.mate.b, s: p.mate.s, h: p.mate.h, x: p.mate.x + Math.cos(p.mate.h) * 0.75, z: p.mate.z - Math.sin(p.mate.h) * 0.75 });
  const out = wet || season === 'winter'; // nobody sits in the snow or rain; hot tea keeps the canteen yard busy in winter
  guitar.visible = false;
  const sees = sight(camera, 480);
  people.forEach((p, i) => {
    const y0 = p.sit ? p.y : camera.position.y > 60 ? 0 : surfaceAt(p.x, p.z); // from high up a rough height will do
    if (!(seen[i] = sees(p.x, y0, p.z, camera.position.y > 60 ? 9 : 1.8) ? 1 : 0)) { if (!p.sit) makeWay(p, me, dt); return; }
    if ((p.yard ? wet : out) && (p.sit || p.guitar)) { for (const k in parts) parts[k].setMatrixAt(i, ZERO); blob.setMatrixAt(i, ZERO); return; }
    if (!p.sit) makeWay(p, me, dt);
    const x = p.x + (p.dx ?? 0), z = p.z + (p.dz ?? 0), y = p.sit ? p.y + 0.09 - 0.9 * p.size : surfaceAt(x, z) + 0.1, step = t * (p.v ?? 0) * 4.4 + p.ph, w = p.still ? 0 : Math.sin(step) * 0.5;
    M.compose(P.set(x, y + (p.still ? 0 : Math.abs(Math.cos(step)) * 0.025), z), Q.setFromAxisAngle(UP, p.h), S.setScalar(p.size));
    for (const k of WORN) parts[k].setMatrixAt(i, p.on.has(k) ? M : ZERO);
    const limb = (keys, x, h, a, out = 0) => { L.makeRotationFromEuler(E.set(a, 0, out)).setPosition(x, h, 0).premultiply(M); for (const k of keys) parts[k].setMatrixAt(i, p.on.has(k) ? L : ZERO); };
    const legs = p.sit ? p.leg ?? -1.5 : 0, play = p.guitar ? Math.sin(t * 9) * 0.07 : 0; // legs stretched out along the step
    limb(['legL', 'jeanL'], 0.085, 0.9, legs + w * 0.85); limb(['legR', 'jeanR'], -0.085, 0.9, legs - w * 0.85);
    const a = p.guitar ? -1.05 : p.sit ? -0.55 : p.pot ? -0.32 : -w * 0.7; // the arm with the kangri is held still, a little forward
    limb(['armL', 'handL', 'sleeveL', 'bareL'], 0.195, 1.385, a, 0.2); limb(['armR', 'handR', 'sleeveR', 'bareR'], -0.195, 1.385, p.guitar ? -0.62 + play : p.sit ? -0.55 : w * 0.7, p.guitar ? 0.25 : -0.2);
    if (p.guitar && i < people.length * (1 - 0.65 * nightness)) { guitar.visible = true; guitar.matrix.copy(M); }
    if (p.pot) L.makeTranslation(0.195 + 0.58 * Math.sin(0.2), 1.385 - 0.57 * Math.cos(a), -0.57 * Math.sin(a)).premultiply(M);
    for (const k of ['kangri', 'ember']) parts[k].setMatrixAt(i, p.pot ? L : ZERO);
    blob.setMatrixAt(i, M.compose(P.set(x, (p.sit ? p.y : y) + 0.02, z), Q, S.set(0.9, 1, 0.9)));
  });
  const n = Math.round(people.length * (1 - 0.65 * nightness));
  for (const k in parts) parts[k].flush(seen, n);
  blob.flush(seen, n);

  cars.forEach((c, i) => {
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    const near = (x, z, d, w = 1.8) => { const a = x - c.x, b = z - c.z, f = a * fx + b * fz; return f > 0 && f < d && Math.abs(a * fz - b * fx) < w; };
    const stop = cars.some((o, j) => j !== i && Math.sin(o.h) * fx + Math.cos(o.h) * fz > 0.3 && near(o.x, o.z, 8)) ||
      people.some((p, k) => k < n && near(p.x, p.z, 5.5));
    // an oncoming visitor: pull over to the left, then wait if they are still in the way
    c.aside = (c.aside ?? 0) + ((me && near(me.x, me.z, 45, 4) && me.vx * fx + me.vz * fz < 0.5 ? 0.75 : 0) - (c.aside ?? 0)) * Math.min(1, dt * 1.5);
    const yours = me && near(me.x, me.z, 9); // always waits for the visitor
    c.v0 ??= c.v; c.wait = stop ? (c.wait ?? 0) + dt : 0;
    c.v += ((yours || (stop && c.wait < 4) ? 0 : c.v0) - c.v) * Math.min(1, dt * 3); // gives way, but never blocks the road for ever
    advance(c, roadAdj, dt);
    const y = surfaceAt(c.x, c.z) + 0.12, pitch = Math.atan2(surfaceAt(c.x - fx * 1.3, c.z - fz * 1.3) - surfaceAt(c.x + fx * 1.3, c.z + fz * 1.3), 2.6);
    carMesh.setMatrixAt(i, M.compose(P.set(c.x, y, c.z), Q.setFromEuler(new THREE.Euler(pitch, c.h, 0, 'YXZ')), S.setScalar(1)));
    carBlob.setMatrixAt(i, M.compose(P.set(c.x, y + 0.03, c.z), Q, S.set(2.6, 1, 5)));
  });
  carMesh.instanceMatrix.needsUpdate = carBlob.instanceMatrix.needsUpdate = true;
}

export function setLifeSeason(s) { season = s; setGuardsSeason(s); if (people.length) dress(people, parts, s); }
/** Fewer people about after dark, and nobody sitting outside in the rain. */
export function setLifeNight(n, rain) { nightness = n; setGuardsNight(n); wet = rain; }
export const lifeStats = () => ({ people: people.length, cars: cars.length, parked: parked?.count ?? 0 });
