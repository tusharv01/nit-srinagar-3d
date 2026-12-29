// Two showpieces for Walk mode, modelled from scratch after the most expensive motorcycle and new car reported:
//  - an open two-seat grand tourer inspired by the Rolls-Royce La Rose Noire Droptail
//  - a bare-metal V-twin inspired by the Neiman Marcus Limited Edition Fighter
// Impressions only: proportions are read off press photos, and there are no badges, monograms or mascots.
// Noses point towards +Z. avatar.js drives them and passes in its small modelling helpers.
import * as THREE from 'three';
import { tint } from './life.js';

const CHROME = 0xd9dde0, BLACK = 0x0c0d0f;
/** Smooth curve through [z, value] pairs, z descending. */
function along(pairs) {
  return z => {
    if (z >= pairs[0][0]) return pairs[0][1];
    for (let i = 1; i < pairs.length; i++) if (z >= pairs[i][0]) { const t = (z - pairs[i][0]) / (pairs[i - 1][0] - pairs[i][0]), s = t * t * (3 - 2 * t); return pairs[i][1] + (pairs[i - 1][1] - pairs[i][1]) * s; }
    return pairs[pairs.length - 1][1];
  };
}

// ---------- the car ----------
const AXLE = [1.6, -1.5], WHEEL = 0.39, ARCH = 0.435, FRONT = 0.62, BACK = -0.98; // FRONT/BACK: ends of the cockpit
const halfW = along([[2.58, 0.84], [2.25, 0.95], [1.6, 1.0], [0.2, 0.965], [-1.4, 1.0], [-2.1, 0.92], [-2.7, 0.7]]);
const belt = along([[2.58, 0.9], [2.2, 0.955], [0.7, 1.0], [-0.4, 0.985], [-1.15, 1.04], [-2.0, 0.985], [-2.7, 0.87]]);

function sill(z) {
  let y = 0.2 + 0.1 * Math.max(0, (z - 2.2) / 0.4) + 0.2 * Math.max(0, (-z - 2.1) / 0.6);
  for (const a of AXLE) if (Math.abs(z - a) < ARCH) y = Math.max(y, WHEEL + Math.sqrt(ARCH * ARCH - (z - a) ** 2));
  return y;
}
/** Half cross-section from the centre line, over the shoulder and down to the sill. */
function section(z, open) {
  const w = halfW(z), b = belt(z), s = sill(z), crown = z > 0 ? 0.045 : 0.03;
  const top = open ? [[0, 0.4], [0.4, 0.4], [0.7, 0.44], [0.745, b - 0.005]] : [[0, b + crown], [0.4, b + crown * 0.85], [0.7, b + crown * 0.3], [0.745, b + 0.012]];
  return [...top, [0.86, b - 0.008], [0.945, b - 0.05], [0.985, b - 0.14], [1.0, 0.62], [0.99, 0.42], [0.965, s]].map(([x, y]) => [x * w, Math.max(y, s)]);
}
function shell(RED) {
  const zs = [];
  for (let z = 2.58; z > -2.7; z -= 0.06) zs.push([z, z < FRONT && z > BACK]);
  zs.push([-2.7, false]);
  for (const e of [FRONT, BACK]) { const i = zs.findIndex(([z]) => z < e); zs.splice(i, 0, [e, e !== FRONT], [e - 0.001, e === FRONT]); }
  const N = 19, pos = [], idx = [], col = [], at = (i, j) => i * N + j;
  zs.forEach(([z, open]) => { const h = section(z, open); for (let j = -9; j <= 9; j++) { const p = h[Math.abs(j)]; pos.push(Math.sign(j) * p[0], p[1], z); } });
  const paintOf = (z, open, k) => (open && k < 3 ? 0x5e0d14 : k < 3 && z > 0 ? 0x14090c : k < 2 && z < -1.2 && z > -2.4 ? 0x120a0c : RED); // k: strip from the centre
  for (let i = 0; i + 1 < zs.length; i++) for (let j = 0; j < N - 1; j++) {
    const c = paintOf(zs[i + 1][0], zs[i][1] && zs[i + 1][1], j < 9 ? 8 - j : j - 9);
    idx.push(at(i, j), at(i + 1, j), at(i, j + 1), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)); col.push(c, c);
  }
  for (const [i, f] of [[0, 1], [zs.length - 1, -1]]) for (let j = 0; j < 9; j++) { // nose and tail faces
    const a = at(i, j), b = at(i, j + 1), c = at(i, N - 1 - j), d = at(i, N - 2 - j);
    idx.push(...(f > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d])); col.push(RED, RED);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx); g.computeVertexNormals();
  const out = g.toNonIndexed(), a = new Float32Array(out.attributes.position.count * 3), c = new THREE.Color();
  col.forEach((h, t) => { c.set(h); for (let v = 0; v < 3; v++) c.toArray(a, (t * 3 + v) * 3); });
  out.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return out;
}

export function buildTourer({ g, tube, box, ball, flat, mesh, lamp, lampMat, tailMat }) {
  const RED = 0x7a0813, LEATHER = 0x8d1420;
  const body = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.4, side: THREE.DoubleSide });
  g.add(mesh(shell(RED), body));
  const p = [box(1.38, 0.56, 1.35, 0, 0.55, 1.62, BLACK), box(1.38, 0.56, 1.3, 0, 0.55, -1.5, BLACK), box(1.5, 0.16, 4.3, 0, 0.27, 0, BLACK)]; // behind the wheels, and the floor
  // upright grille: many slim vanes, bending in towards the top
  p.push(box(1.02, 0.4, 0.05, 0, 0.7, 2.575, 0x08090a), box(1.08, 0.022, 0.07, 0, 0.905, 2.58, CHROME));
  for (let i = 0; i < 23; i++) { const x = (i - 11) * 0.0445; p.push(tube([x, 0.51, 2.61], [x, 0.8, 2.625], 0.0065, CHROME, 5), tube([x, 0.8, 2.625], [x * 0.98, 0.9, 2.585], 0.0065, CHROME, 5)); }
  p.push(box(1.42, 0.13, 0.08, 0, 0.36, 2.55, 0x0a0b0c), box(1.6, 0.025, 0.2, 0, 0.285, 2.52, BLACK), tube([-0.8, 0.43, 2.53], [0.8, 0.43, 2.53], 0.008, CHROME, 6));
  p.push(box(1.25, 0.2, 0.12, 0, 0.47, -2.67, 0x0b0c0e), box(1.0, 0.02, 0.05, 0, 0.58, -2.71, CHROME)); // diffuser
  for (const s of [1, -1]) {
    p.push(tube([s * 0.978, 0.245, 1.12], [s * 0.945, 0.245, -1.02], 0.012, CHROME, 6)); // bright line along the sill
    p.push(tube([s * 0.972, 0.8, 0.42], [s * 0.966, 0.8, 0.02], 0.011, CHROME, 6)); // door handle
    p.push(ball(0.09, 1.1, 0.72, 0.8, s * 1.02, 1.1, 0.66, BLACK), tube([s * 0.86, 0.99, 0.66], [s * 0.98, 1.07, 0.66], 0.018, BLACK));
    p.push(ball(0.2, 0.8, 0.5, 3.2, s * 0.36, 1.04, -1.38, RED)); // sail cowls behind the seats
    // seats: cushion, back and headrest
    p.push(box(0.5, 0.14, 0.52, s * 0.37, 0.47, -0.36, LEATHER), box(0.5, 0.56, 0.15, s * 0.37, 0.76, -0.72, LEATHER), ball(0.12, 1.15, 0.85, 0.55, s * 0.37, 1.13, -0.76, LEATHER));
    p.push(tube([s * 0.8, 1.0, 0.72], [s * 0.64, 1.36, 0.2], 0.022, BLACK)); // screen pillars
    p.push(box(0.12, 0.035, 0.02, s * 0.5, 0.42, -2.73, CHROME));
  }
  for (let i = 0; i < 9; i++) p.push(box(0.98 - i * 0.03, 0.012, 0.035, 0, 1.068 - i * 0.012, -1.42 - i * 0.1, 0x2a1216)); // slats on the tail deck
  p.push(box(1.36, 0.16, 0.24, 0, 0.92, 0.52, 0x1a0b0e), box(1.34, 0.05, 0.02, 0, 0.9, 0.395, 0x6a3a22), box(0.2, 0.2, 0.95, 0, 0.5, -0.1, 0x1a0b0e)); // dashboard, wood band, centre console
  p.push(tint(new THREE.TorusGeometry(0.165, 0.014, 8, 26).rotateX(-0.35).translate(-0.37, 0.93, 0.2), BLACK), tube([-0.37, 0.93, 0.2], [-0.37, 0.88, 0.42], 0.02, BLACK), box(0.3, 0.03, 0.012, -0.37, 0.93, 0.2, CHROME)); // right-hand drive
  g.add(mesh(flat(p)));
  // curved windscreen
  const pos = [], idx = [], n = 12;
  for (let i = 0; i <= n; i++) { const u = i / n * 2 - 1, c = 1 - u * u; pos.push(u * 0.8, 1.0 + c * 0.025, 0.72 + c * 0.2, u * 0.64, 1.36 + c * 0.02, 0.2 + c * 0.13); if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  const glass = new THREE.BufferGeometry(); glass.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); glass.setIndex(idx); glass.computeVertexNormals();
  g.add(mesh(glass, new THREE.MeshStandardMaterial({ color: 0x9fb4c0, transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.4, side: THREE.DoubleSide, depthWrite: false })));
  const top = [];
  for (let i = 0; i < n; i++) top.push(tube([pos[i * 6 + 3], pos[i * 6 + 4], pos[i * 6 + 5]], [pos[i * 6 + 9], pos[i * 6 + 10], pos[i * 6 + 11]], 0.018, BLACK));
  g.add(mesh(flat(top)));
  for (const s of [1, -1]) { // slim lamps
    g.add(mesh(new THREE.BoxGeometry(0.25, 0.034, 0.03).translate(s * 0.675, 0.83, 2.585), lampMat));
    g.add(mesh(new THREE.BoxGeometry(0.3, 0.026, 0.03).rotateZ(s * 0.08).translate(s * 0.48, 0.76, -2.705), tailMat));
  }
  // wheels: dark, with polished twisted blades
  const w = [tint(new THREE.CylinderGeometry(WHEEL, WHEEL, 0.25, 40).rotateZ(Math.PI / 2), 0x121315), tint(new THREE.CylinderGeometry(0.315, 0.315, 0.256, 36).rotateZ(Math.PI / 2), 0x25272b), tint(new THREE.CylinderGeometry(0.05, 0.05, 0.272, 18).rotateZ(Math.PI / 2), CHROME)];
  for (let i = 0; i < 8; i++) w.push(tint(new THREE.BoxGeometry(0.264, 0.24, 0.05).translate(0, 0.175, 0.03).rotateX(i * Math.PI / 4), 0xc9ced3), tint(new THREE.BoxGeometry(0.268, 0.2, 0.02).rotateX(0.25).translate(0, 0.18, -0.005).rotateX(i * Math.PI / 4), 0x101113));
  const wheel = flat(w);
  for (const s of [1, -1]) for (const z of AXLE) {
    const hub = new THREE.Group(), o = mesh(wheel);
    hub.position.set(s * 0.865, WHEEL, z); hub.add(o); g.add(hub); g.wheels.push({ o, r: WHEEL });
    if (z > 0) g.fronts.push(hub);
  }
  Object.assign(g, { seat: new THREE.Vector3(0, 0.6, -0.42), leanBody: -0.14, foot: new THREE.Vector3(0.1, 0.5, 0.36), side: -0.37, hold: new THREE.Vector3(0.15, 0.96, 0.17) });
}

// ---------- the motorcycle ----------
export function buildFighter({ g, tube, box, ball, flat, mesh, lamp, lampMat, tailMat, at }) {
  const AL = 0x9da2a6, DK = 0x1a1c1f, FIN = 0x2b2d30, R = 0.335, Z = [-0.8, 0.8];
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.7, envMapIntensity: 0.7, side: THREE.DoubleSide });
  const ring = (r, t, w, x, y, z, c) => tint(new THREE.TorusGeometry(r, t, 10, 26).scale(1, 1, w).rotateY(Math.PI / 2).translate(x, y, z), c);
  const disc = (r, w, x, y, z, c) => tint(new THREE.CylinderGeometry(r, r, w, 26).rotateZ(Math.PI / 2).translate(x, y, z), c);
  const f = [];
  // arched backbone, thicker towards the steering head, with a dark tank plate on top
  const spine = [[0.7, -0.36], [0.78, -0.2], [0.87, 0.0], [0.94, 0.2], [0.965, 0.38]];
  for (let i = 0; i + 1 < spine.length; i++) f.push(tube([0, ...spine[i]], [0, ...spine[i + 1]], 0.062 + i * 0.012, AL, 16), ball(0.062 + i * 0.012, 1, 1, 1, 0, ...spine[i], AL));
  f.push(ball(0.2, 0.62, 0.36, 1.45, 0, 0.93, 0.08, DK));
  for (const s of [1, -1]) f.push(ring(0.095, 0.022, 1.3, s * 0.075, 0.93, 0.36, AL), ring(0.075, 0.018, 1.3, s * 0.075, 0.74, -0.24, AL), disc(0.05, 0.02, s * 0.085, 0.93, 0.36, FIN),
    tube([s * 0.085, 0.86, 0.36], [s * 0.1, 0.42, 0.34], 0.024, AL), tube([s * 0.1, 0.42, 0.34], [s * 0.11, 0.32, 0.1], 0.022, AL), tube([s * 0.08, 0.68, -0.24], [s * 0.12, 0.42, -0.3], 0.032, AL));
  // V-twin, 45 degrees between the cylinders: finned barrels, polished cases
  f.push(ball(0.19, 0.85, 0.82, 1.15, 0, 0.44, 0.0, AL), box(0.24, 0.2, 0.3, 0, 0.42, -0.24, AL), disc(0.115, 0.3, 0, 0.42, 0.02, AL), disc(0.09, 0.32, 0, 0.42, -0.26, 0x9fa5aa));
  for (const a of [0.39, -0.39]) {
    for (let i = 0; i < 8; i++) f.push(tint(new THREE.CylinderGeometry(0.095 + (i > 5 ? 0.012 : 0), 0.095 + (i > 5 ? 0.012 : 0), 0.013, 18).translate(0, 0.2 + i * 0.024, 0).rotateX(a).translate(0, 0.42, 0), i % 2 ? 0x55595e : FIN));
    f.push(tint(new THREE.CylinderGeometry(0.075, 0.08, 0.2, 14).translate(0, 0.28, 0).rotateX(a).translate(0, 0.42, 0), FIN), tint(new THREE.BoxGeometry(0.15, 0.05, 0.17).translate(0, 0.4, 0).rotateX(a).translate(0, 0.42, 0), AL));
  }
  f.push(disc(0.075, 0.07, -0.14, 0.72, 0.0, AL), disc(0.055, 0.075, -0.142, 0.72, 0.0, 0xf1efe8)); // round air cleaner
  f.push(box(0.2, 0.24, 0.05, 0, 0.56, 0.44, BLACK)); // oil cooler
  for (let i = 0; i < 6; i++) f.push(box(0.205, 0.008, 0.055, 0, 0.47 + i * 0.036, 0.442, 0x3a3d41));
  // pipes sweeping down into one long silencer under the engine
  f.push(tube([-0.09, 0.7, 0.18], [-0.17, 0.5, 0.32], 0.024, AL, 12), tube([-0.17, 0.5, 0.32], [-0.13, 0.25, 0.28], 0.024, AL, 12), tube([-0.09, 0.68, -0.14], [-0.18, 0.46, -0.06], 0.024, AL, 12), tube([-0.18, 0.46, -0.06], [-0.13, 0.25, 0.1], 0.024, AL, 12));
  f.push(tint(new THREE.CapsuleGeometry(0.085, 0.5, 6, 18).rotateX(Math.PI / 2).scale(1.35, 0.85, 1).translate(0, 0.225, 0.02), AL), ball(0.024, 1, 1, 1, -0.17, 0.5, 0.32, AL), ball(0.024, 1, 1, 1, -0.18, 0.46, -0.06, AL));
  // dark swingarm, coil-over spring, chain
  for (const s of [1, -1]) f.push(tube([s * 0.09, 0.42, -0.3], [s * 0.15, 0.36, Z[0]], 0.036, DK, 10), disc(0.05, 0.03, s * 0.165, R, Z[0], AL));
  f.push(tube([0, 0.66, -0.28], [0, 0.47, -0.52], 0.018, AL)); for (let i = 0; i < 8; i++) f.push(tint(new THREE.TorusGeometry(0.036, 0.008, 6, 16).rotateX(Math.PI / 2 - 0.9).translate(0, 0.655 - i * 0.024, -0.29 - i * 0.03), AL));
  f.push(ring(0.1, 0.012, 1, 0.135, R, Z[0], AL), tube([0.135, R + 0.1, Z[0]], [0.12, 0.48, -0.26], 0.007, 0x77706a, 5), tube([0.135, R - 0.1, Z[0]], [0.12, 0.36, -0.26], 0.007, 0x77706a, 5));
  // a slim leather seat, cantilevered over the rear wheel
  f.push(ball(0.2, 0.62, 0.2, 1.25, 0, 0.785, -0.38, 0x241712), ball(0.13, 0.75, 0.24, 1.3, 0, 0.83, -0.62, 0x241712));
  for (const s of [1, -1]) f.push(tube([s * 0.05, 0.72, -0.22], [s * 0.05, 0.8, -0.74], 0.015, AL), tube([s * 0.05, 0.8, -0.74], [s * 0.06, 0.66, -0.28], 0.012, AL), tube([s * 0.1, 0.38, -0.2], [s * 0.26, 0.38, -0.2], 0.013, AL));
  g.add(mesh(flat(f), metal));
  g.add(mesh(new THREE.BoxGeometry(0.12, 0.022, 0.03).translate(0, 0.815, -0.79), tailMat));

  const wheel = (w, discs) => { // dark five-blade wheels
    const t = w / 2, o = [tint(new THREE.TorusGeometry(R - 0.055, 0.055, 12, 44).scale(1, 1, t / 0.055).rotateY(Math.PI / 2), 0x141517), tint(new THREE.TorusGeometry(R - 0.1, 0.014, 8, 40).scale(1, 1, t / 0.02).rotateY(Math.PI / 2), 0x2c2e32), disc(0.055, w + 0.05, 0, 0, 0, AL)];
    for (let i = 0; i < 5; i++) o.push(tint(new THREE.BoxGeometry(0.035, 0.2, 0.06).translate(0, 0.14, 0).rotateX(i * 1.2566), 0x24262a));
    for (const s of discs) o.push(tint(new THREE.RingGeometry(0.085, 0.15, 30).rotateY(Math.PI / 2).translate(s * (t + 0.012), 0, 0), 0x9ba1a6));
    return flat(o);
  };
  const rear = at(mesh(wheel(0.23, [-1]), metal), 0, R, Z[0]); g.add(rear); g.wheels.push({ o: rear, r: R });
  // girder front end: two broad blades each side, joined by links, with a damper between them
  const fork = at(new THREE.Group(), 0, 0, 0.47), h = [tube([0, 0.99, 0.02], [0, 0.72, 0.13], 0.02, DK), box(0.24, 0.03, 0.1, 0, 1.0, 0.03, AL), box(0.22, 0.03, 0.09, 0, 0.8, 0.12, AL)];
  for (const s of [1, -1]) {
    h.push(tube([s * 0.115, 1.03, 0.06], [s * 0.11, R, 0.33], 0.026, AL, 10), tube([s * 0.115, 0.95, -0.0], [s * 0.115, 0.5, 0.2], 0.018, AL, 10), tube([s * 0.115, 0.5, 0.2], [s * 0.11, R, 0.33], 0.018, AL, 10), ring(0.04, 0.013, 1.2, s * 0.118, 0.72, 0.17, AL), disc(0.04, 0.035, s * 0.115, R, 0.33, AL));
    h.push(tube([s * 0.09, 1.04, 0.03], [s * 0.27, 1.03, -0.03], 0.013, AL), tube([s * 0.27, 1.03, -0.03], [s * 0.38, 1.01, -0.09], 0.019, 0x16171a), box(0.05, 0.1, 0.07, s * 0.085, 0.42, 0.24, DK));
  }
  h.push(ball(0.055, 1, 1, 0.8, 0, 1.06, 0.06, AL));
  fork.add(mesh(flat(h), metal));
  for (const y of [0.9, 0.83]) lamp(0.036, 0, y, 0.2 - (y - 0.83) * 0.5, lampMat, fork); // two small stacked lamps
  const front = at(mesh(wheel(0.13, [1, -1]), metal), 0, R, 0.33); fork.add(front); g.wheels.push({ o: front, r: R });
  g.add(fork); g.fronts.push(fork);
  Object.assign(g, { seat: new THREE.Vector3(0, 0.9, -0.32), leanBody: 0.6, grip: new THREE.Vector3(0.34, 1.05, 0.38), foot: new THREE.Vector3(0.2, 0.46, -0.18) });
}
