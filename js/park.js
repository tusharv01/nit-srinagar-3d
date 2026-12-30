// The students' parks in front of the Common Hall and Chenab Hostel: an iron railing on a low kerb with gateways, shrubs
// along the inside, benches, and friends on the lawn. Outlines, shrubs and the round white seat follow the satellite
// image; the style of the railing, the gateways and the number of benches are assumed. Also the gates across the streets
// to Indus and Jhelum Hostel and on the path between the parks (overrides.json -> hostel_gates).
// Data: overrides.json -> areas -> park {gates: sides with a gateway (0 = first side of the outline;
// [3, 0.6] = side 3, 60% of the way along), round: [x, z]}.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.js';
import { addSnow, footprints } from './world.js';
import { hash } from './geo.js';
import { rails } from './rails.js';

const HIGH = 1.15, PANEL = 2.1, GATE = 2.8, RING = 1.75; // metres; RING: radius of the round seat
export const plans = [];

/** Works out sides, gateways and benches. Runs before buildWorld, which draws every bench on campus. */
export function planParks(data) {
  for (const a of data.areas) {
    if (!a.park) continue;
    const n = a.p.length, mid = [0, 1].map(k => a.p.reduce((s, p) => s + p[k], 0) / n), clearOf = (x, z, r) => !data.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < r);
    const sides = a.p.map((p, i) => {
      const q = a.p[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      let v = [-u[1], u[0]]; if ((mid[0] - p[0]) * v[0] + (mid[1] - p[1]) * v[1] < 0) v = [-v[0], -v[1]]; // v points into the park
      return { L, gate: a.park.gates.some(g => (g[0] ?? g) === i), part: a.park.gates.find(g => g[0] === i)?.[1] ?? 0.5, at: (s, d = 0) => [p[0] + u[0] * s + v[0] * d, p[1] + u[1] * s + v[1] * d], h: Math.atan2(v[0], v[1]), u };
    });
    const benches = [];
    for (const e of sides) {
      // gateways sit halfway along their side (or at `part` of it), or as near to that as the trees allow
      e.mid = e.L * e.part + ([0, 3, -3, 6, -6, 9, -9].find(o => [1, 3, 5].every(d => clearOf(...e.at(e.L * e.part + o, d), 2))) ?? 0);
      const k = Math.max(2, Math.round(e.L / 13));
      for (let i = 0; i < k; i++) {
        const s = e.L * (i + 0.5) / k, [x, z] = e.at(s, 2.1);
        if ((e.gate && Math.abs(s - e.mid) < GATE) || !clearOf(x, z, 1.3)) continue;
        benches.push({ x, z, y: heightAt(x, z), h: e.h, u: e.u });
      }
    }
    data.props.benches.push(...benches.map(b => [b.x, b.z, b.y, b.h]));
    plans.push({ sides, benches, mid, clearOf, round: a.park.round, id: a.n });
  }
}

const bar = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** One length of railing, 1 unit long towards +X; stretched and sheared to fit the ground. */
function panelGeometry() {
  const g = [bar(1, 0.035, 0.03, 0.5, 0.3, 0), bar(1, 0.035, 0.03, 0.5, 0.98, 0), bar(0.028, HIGH + 0.08, 0.06, 0, (HIGH + 0.08) / 2, 0)];
  for (let i = 1; i < 14; i++) g.push(new THREE.CylinderGeometry(0.009, 0.009, 0.86, 4, 1, true).scale(0.5, 1, 1).translate(i / 14, 0.61, 0), new THREE.ConeGeometry(0.02, 0.1, 4, 1, true).scale(0.5, 1, 1).translate(i / 14, 1.09, 0));
  return mergeGeometries(g.map(q => q.toNonIndexed()));
}
function shrubGeometry() {
  const ball = new THREE.IcosahedronGeometry(0.42, 3); ball.deleteAttribute('uv'); ball.deleteAttribute('normal');
  const g = mergeVertices(ball, 1e-3), p = g.attributes.position, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const k = 1 + 0.1 * Math.sin(v.x * 13 + v.y * 7) * Math.cos(v.z * 12 - v.y * 9) + 0.13 * (hash(v.x.toFixed(3) + v.y.toFixed(3) + v.z.toFixed(3)) - 0.5); // lumpy, with leaves
    p.setXYZ(i, v.x * k, Math.max(0, v.y * k * 0.95 + 0.34), v.z * k);
    const s = 0.4 + 0.5 * Math.min(1, Math.max(0, v.y / 0.42 + 0.6)) + (k - 1) * 3.2; c.set([s, s, s], i * 3); // darker low down and in the hollows
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals();
  return g;
}

/** The board over a hostel gate. */
function signTexture(text) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 144;
  const g = c.getContext('2d');
  g.fillStyle = '#1d3f7a'; g.fillRect(0, 0, 1024, 144); g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(9, 9, 1006, 126);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 84px "Helvetica Neue", Arial, sans-serif'; g.fillText(text, 512, 77, 940);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** A gate across a street: two pillars, a board on a beam (if it has a name), and a pair of steel leaves swung open to the inside. */
function hostelGate({ sign, p: [l, r], wings }, scene, stone, dark, fence, night) {
  const w = Math.hypot(r[0] - l[0], r[1] - l[1]), u = [(r[0] - l[0]) / w, (r[1] - l[1]) / w], inward = [u[1], -u[0]]; // you enter with l on your left
  const mid = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2], y = heightAt(...mid), turn = Math.atan2(-u[1], u[0]), H = 3.5;
  const put = (g, x, yy, z) => g.rotateY(turn).translate(x, y + yy, z);
  for (const [x, z] of [l, r]) stone.push(put(new THREE.BoxGeometry(0.56, H + 0.4, 0.56), x, H / 2 - 0.2, z), put(new THREE.BoxGeometry(0.72, 0.14, 0.72), x, H + 0.07, z));
  if (sign) {
    dark.push(put(new THREE.BoxGeometry(w + 0.5, 0.14, 0.14), mid[0], H + 0.2, mid[1]), put(new THREE.BoxGeometry(5.16, 0.78, 0.07), mid[0], H + 0.68, mid[1]));
    const map = signTexture(sign), face = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5 }); night.floodLit.push([face, 1.1]); // lit after dark
    for (const s of [1, -1]) scene.add(new THREE.Mesh(new THREE.PlaneGeometry(5.06, 0.71).rotateY(Math.atan2(inward[0] * s, inward[1] * s)).translate(mid[0] + inward[0] * 0.045 * s, y + H + 0.68, mid[1] + inward[1] * 0.045 * s), face)); // readable from both sides
  }
  const W = w / 2 - 0.34;
  for (const [q, s] of [[l, 1], [r, -1]]) {
    const hx = q[0] + u[0] * s * 0.32, hz = q[1] + u[1] * s * 0.32, a = 1.45, dx = u[0] * s * Math.cos(a) + inward[0] * Math.sin(a), dz = u[1] * s * Math.cos(a) + inward[1] * Math.sin(a), t = Math.atan2(-dz, dx); // hinge, and the way the open leaf points
    const leaf = [bar(W, 0.07, 0.05, W / 2, 0.16, 0), bar(W, 0.07, 0.05, W / 2, 2.1, 0), bar(W, 0.05, 0.04, W / 2, 0.95, 0), bar(W - 0.1, 0.72, 0.02, W / 2, 0.56, 0), bar(0.07, 2.1, 0.05, 0.035, 1.12, 0), bar(0.07, 2.1, 0.05, W - 0.035, 1.12, 0)];
    for (let i = 1; i < 18; i++) leaf.push(bar(0.022, 1.36, 0.022, W * i / 18, 1.58, 0));
    dark.push(...leaf.map(g => g.rotateY(t).translate(hx, y, hz)));
    rails.push({ a: [hx, hz], b: [hx + dx * W, hz + dz * W] }, { a: [q[0] - u[0] * 0.28, q[1] - u[1] * 0.28], b: [q[0] + u[0] * 0.28, q[1] + u[1] * 0.28] });
  }
  [l, r].forEach((q, i) => wings[i] && fence(q, wings[i]));
}

/** Draws the parks and hostel gates, and fills `seats` with places for life.js. */
export function buildParks(data, scene, seats, night) {
  if (!plans.length && !data.hostelGates?.length) return;
  const panels = [], shrubs = [], stone = [], M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3();
  const dark = [], fence = (from, to) => { // a straight run of railing on its kerb
    const n = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / PANEL)), at = k => [from[0] + (to[0] - from[0]) * k / n, from[1] + (to[1] - from[1]) * k / n];
    for (let i = 0; i < n; i++) {
      const a = at(i), b = at(i + 1), ya = heightAt(...a), yb = heightAt(...b);
      X.set(b[0] - a[0], yb - ya, b[1] - a[1]); Z.set(-X.z, 0, X.x).normalize();
      M.makeBasis(X, Y, Z).setPosition(a[0], ya + 0.06, a[1]); panels.push(M.clone());
      stone.push(bar(1, 0.42, 0.2, 0.5, -0.04, 0).applyMatrix4(M)); // kerb
      rails.push({ a, b });
    }
  };
  for (const g of data.hostelGates ?? []) hostelGate(g, scene, stone, dark, fence, night);
  for (const { sides, benches, mid, clearOf, round, id } of plans) {
    for (const e of sides) {
      const runs = e.gate ? [[0, e.mid - GATE / 2], [e.mid + GATE / 2, e.L]] : [[0, e.L]];
      for (const [s0, s1] of runs) {
        fence(e.at(s0), e.at(s1));
      }
      if (e.gate) for (const s of [-1, 1]) { // gateway: two pillars with capstones
        const [x, z] = e.at(e.mid + s * GATE / 2), y = heightAt(x, z), t = Math.atan2(-e.u[1], e.u[0]);
        stone.push(new THREE.BoxGeometry(0.42, 1.9, 0.42).rotateY(t).translate(x, y + 0.75, z), new THREE.BoxGeometry(0.54, 0.1, 0.54).rotateY(t).translate(x, y + 1.72, z), new THREE.SphereGeometry(0.15, 14, 10).translate(x, y + 1.88, z));
      }
      const k = Math.floor(e.L / 1.7);
      for (let i = 0; i < k; i++) {
        const s = e.L * (i + 0.5) / k, [x, z] = e.at(s, 0.75), r = hash(id + e.h.toFixed(2) + i);
        if ((e.gate && Math.abs(s - e.mid) < GATE / 2 + 0.7) || !clearOf(x, z, 0.9) || r < 0.06) continue;
        shrubs.push({ x, z, y: heightAt(x, z), r });
      }
    }
    for (const b of benches) for (const s of [-0.42, 0.42]) seats.push({ x: b.x + b.u[0] * s, z: b.z + b.u[1] * s, y: b.y + 0.49, h: b.h, leg: -1.08 });
    if (round) {
      const [x, z] = round, y = heightAt(x, z), pt = (r, h) => new THREE.Vector2(r, h);
      stone.push(new THREE.LatheGeometry([pt(RING - 0.5, 0), pt(RING - 0.5, 0.46), pt(RING, 0.46), pt(RING, 0.38), pt(RING - 0.06, 0.38), pt(RING - 0.06, -0.3)].reverse(), 40).translate(x, y, z));
      for (let i = 0; i < 9; i++) shrubs.push({ x: x + Math.cos(i * 2.4) * 0.25 * Math.sqrt(i), z: z + Math.sin(i * 2.4) * 0.25 * Math.sqrt(i), y: y + 0.15, r: 0.3 + i * 0.07 });
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + (i % 2) * 0.25; seats.push({ x: x + Math.sin(a) * (RING - 0.2), z: z + Math.cos(a) * (RING - 0.2), y: y + 0.46, h: a, leg: -1.08 }); }
      const ring = Array.from({ length: 12 }, (_, i) => [x + Math.cos(i / 12 * 6.283) * RING, z + Math.sin(i / 12 * 6.283) * RING]);
      footprints.push({ p: ring, b: [x - RING, z - RING, x + RING, z + RING], top: 0 });
    }
    // friends: circles sitting on the grass, and a few who stand and chat, in winter too
    for (let i = 0; i < 9; i++) {
      const s = sides[0].L, [x, z] = [mid[0] + (hash(id + 'x' + i) - 0.5) * (s - 13), mid[1] + ((i + 0.5) / 9 - 0.5) * (sides[1].L - 13)], stand = i % 3 === 1, n = 3 + Math.floor(hash(id + 'n' + i) * 3);
      if (!clearOf(x, z, 2.6) || (round && Math.hypot(x - round[0], z - round[1]) < 4)) continue;
      for (let k = 0; k < n; k++) {
        const a = k / n * 6.283 + i, r = stand ? 0.75 : 1.15, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
        seats.push(stand ? { x: px, z: pz, h: a + Math.PI, sit: false } : { x: px, z: pz, y: heightAt(px, pz) + 0.06, h: a + Math.PI });
      }
    }
  }
  const add = (m, cast = true) => { m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
  const black = addSnow(new THREE.MeshStandardMaterial({ color: 0x15191c, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide }), 0.75, 0.97);
  if (dark.length) add(new THREE.Mesh(mergeGeometries(dark), black));
  const iron = new THREE.InstancedMesh(panelGeometry(), black, panels.length);
  panels.forEach((m, i) => iron.setMatrixAt(i, m)); iron.computeBoundingSphere(); add(iron).userData.fine = 230;
  add(new THREE.Mesh(mergeGeometries(stone.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; })), addSnow(new THREE.MeshStandardMaterial({ color: 0xe4dfd3, roughness: 0.85 }), 0.6, 0.9)));
  const bush = new THREE.InstancedMesh(shrubGeometry(), addSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 0.35, 0.95), shrubs.length), q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color();
  shrubs.forEach(({ x, z, y, r }, i) => { const k = 0.85 + r * 0.4; bush.setMatrixAt(i, M.compose(P.set(x, y - 0.03, z), q.setFromAxisAngle(Y, r * 40), S.set(k, k * (0.9 + (r * 7 % 1) * 0.25), k))); bush.setColorAt(i, C.setHSL(0.27 + (r * 5 % 1) * 0.05, 0.62, 0.13 + (r * 11 % 1) * 0.05)); });
  bush.computeBoundingSphere(); add(bush).userData.fine = 120;
}
