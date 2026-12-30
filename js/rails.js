// Chain-link railing round every block of courts, in the style of the athletics ground: one railing per block, so courts
// painted side by side (all six badminton courts, for example) share it. Entrances face the nearest path.
// `rails` holds every length of railing on campus, so that visitors can't walk through it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.js';

export const rails = []; // [{a: [x, z], b: [x, z]}]
const HIGH = 2.6, PANEL = 3, GATE = 2.6;

const nearest = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z); };
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export const crosses = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

function pieces(data) {
  const out = [];
  for (const r of data.roads) if (r.k !== 'wall') for (let i = 0; i + 1 < r.p.length; i++) out.push([r.p[i], r.p[i + 1]]);
  return out;
}
/** Does a path or road run through the line from a to b? */
export function onPath(data, a, b) { return (data.pathPieces ??= pieces(data)).some(([c, d]) => crosses(a, b, c, d)); }

/** Moves the sides of a convex ring outwards by e metres. */
function grow(ring, e) {
  const n = ring.length, turn = Math.sign(ring.reduce((s, p, i) => { const q = ring[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0));
  const out = ring.map((p, i) => { const q = ring[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / l * turn, -(q[0] - p[0]) / l * turn]; });
  return ring.map((p, i) => { const a = out[(i + n - 1) % n], b = out[i], k = e / (1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]; });
}

/** blocks: [{p: outline, out: metres outside it}] */
export function buildRails(data, scene, blocks, { fenceMat, postMat }) {
  const pos = [], uv = [], id = [], steel = [];
  const bar = (a, b, r) => { // thin tube between two points
    const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), L = d.length();
    steel.push(new THREE.CylinderGeometry(r, r, L, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2));
  };
  const post = (x, z, h = HIGH + 0.08, r = 0.045) => { const y = heightAt(x, z); bar([x, y - 0.3, z], [x, y + h, z], r); };
  for (const { p, out } of blocks) {
    const ring = grow(p, out), sides = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      onPath(data, a, b);
      return { a, b, L: Math.hypot(b[0] - a[0], b[1] - a[1]), way: Math.min(...data.pathPieces.map(([c, d]) => nearest(m[0], m[1], c, d))) };
    });
    const round = sides.reduce((s, e) => s + e.L, 0);
    const open = new Set([...sides].sort((u, v) => u.way - v.way).slice(0, round > 105 ? 2 : 1));
    for (const e of sides) {
      const at = s => [e.a[0] + (e.b[0] - e.a[0]) * s / e.L, e.a[1] + (e.b[1] - e.a[1]) * s / e.L];
      const runs = open.has(e) ? [[0, e.L / 2 - GATE / 2], [e.L / 2 + GATE / 2, e.L]] : [[0, e.L]];
      if (open.has(e)) { // entrance: two stouter posts and a bar across
        const g0 = at(runs[0][1]), g1 = at(runs[1][0]), y = Math.max(heightAt(...g0), heightAt(...g1)) + HIGH + 0.02;
        post(...g0, HIGH + 0.1, 0.065); post(...g1, HIGH + 0.1, 0.065);
        bar([g0[0], y, g0[1]], [g1[0], y, g1[1]], 0.05);
      }
      for (const [s0, s1] of runs) {
        const n = Math.max(1, Math.round((s1 - s0) / PANEL));
        for (let i = 0; i < n; i++) {
          const a = at(s0 + (s1 - s0) * i / n), b = at(s0 + (s1 - s0) * (i + 1) / n), l = (s1 - s0) / n;
          post(...a); if (i === n - 1) post(...b);
          if (onPath(data, a, b)) continue;
          const ya = heightAt(...a), yb = heightAt(...b), k = pos.length / 3;
          pos.push(a[0], ya, a[1], b[0], yb, b[1], a[0], ya + HIGH, a[1], b[0], yb + HIGH, b[1]);
          uv.push(0, 0, l / 0.6, 0, 0, HIGH / 0.6, l / 0.6, HIGH / 0.6);
          id.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
          for (const [h, r] of [[HIGH, 0.032], [1.1, 0.024], [0.08, 0.024]]) bar([a[0], ya + h, a[1]], [b[0], yb + h, b[1]], r);
          rails.push({ a, b });
        }
      }
    }
  }
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(id); g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, fenceMat));
  const s = new THREE.Mesh(mergeGeometries(steel), postMat);
  s.castShadow = true; s.userData.fine = 320;
  scene.add(s);
}
