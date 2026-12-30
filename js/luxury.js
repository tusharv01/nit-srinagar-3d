// The luxury bike and car of Walk mode, modelled in code:
//  - an electric fastback saloon: no grille, a glass roof, slim lights and flush handles
//  - a bare-metal V-twin
// They carry no names, badges or logos.
// Noses point towards +Z. avatar.js drives them and passes in its small modelling helpers.
import * as THREE from 'three';
import { tint } from './life.js';

const CHROME = 0xd9dde0, BLACK = 0x0c0d0f;
// ---------- the car: an electric fastback saloon ----------
const AXLE = [1.46, -1.44], WHEEL = 0.345, ARCH = 0.392, COWL = 1.04, DECK = -1.92; // COWL/DECK: ends of the glasshouse
/** Smooth curve through [z, value] pairs, z descending (monotone cubic: no overshoot between the points). */
function curve(p) {
  const n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return z => {
    if (z >= p[0][0]) return p[0][1]; if (z <= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (z < p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (z - p[i][0]) / h, a = t * t, b = a * t;
    return (2 * b - 3 * a + 1) * p[i][1] + (b - 2 * a + t) * h * m[i] + (3 * a - 2 * b) * p[i + 1][1] + (b - a) * h * m[i + 1];
  };
}
const halfW = curve([[2.46, 0.3], [2.43, 0.5], [2.36, 0.68], [2.2, 0.82], [1.9, 0.915], [1.46, 0.95], [0.6, 0.93], [-0.6, 0.935], [-1.44, 0.96], [-1.95, 0.915], [-2.25, 0.83], [-2.38, 0.7], [-2.43, 0.55], [-2.45, 0.35]]);
const belt = curve([[2.46, 0.56], [2.4, 0.625], [2.25, 0.69], [1.9, 0.775], [1.46, 0.84], [1.0, 0.895], [0.2, 0.925], [-0.8, 0.955], [-1.5, 0.995], [-2.0, 1.015], [-2.3, 0.995], [-2.42, 0.93], [-2.45, 0.84]]);
const deck = curve([[2.46, 0.57], [2.4, 0.65], [2.25, 0.725], [1.9, 0.825], [1.46, 0.9], [1.04, 0.955], [-1.92, 1.075], [-2.2, 1.085], [-2.36, 1.06], [-2.42, 0.96], [-2.45, 0.86]]);
const under = curve([[2.46, 0.42], [2.4, 0.3], [2.2, 0.23], [1.9, 0.2], [-1.9, 0.2], [-2.2, 0.27], [-2.4, 0.38], [-2.45, 0.52]]);
const railX = curve([[COWL, 0.79], [0.6, 0.695], [0.1, 0.61], [-0.4, 0.585], [-1.0, 0.59], [-1.5, 0.64], [DECK, 0.745]]);
const railY = curve([[COWL, 0.9], [0.6, 1.14], [0.1, 1.335], [-0.35, 1.38], [-0.9, 1.335], [-1.4, 1.2], [DECK, 1.02]]);
const roofY = curve([[COWL, 0.958], [0.6, 1.195], [0.1, 1.395], [-0.35, 1.44], [-0.9, 1.395], [-1.4, 1.26], [DECK, 1.078]]);

function sill(z) {
  let y = under(z);
  for (const a of AXLE) if (Math.abs(z - a) < ARCH) y = Math.max(y, WHEEL + Math.sqrt(ARCH * ARCH - (z - a) ** 2));
  return y;
}
/** The body's outline at z, from the centre line (0) over the shoulder (BELT) and down the side to the sill (9). */
const BELT = 3;
function outline(z) {
  const w = halfW(z), b = belt(z), d = deck(z), lo = under(z), f = k => lo + (b - lo) * k;
  let flare = 0; for (const a of AXLE) flare = Math.max(flare, 1 - Math.abs(z - a) / 0.62);
  flare = 0.014 * Math.max(0, flare) ** 0.7;
  return [[0, d], [0.34 * w, d - (d - b) * 0.08], [0.64 * w, d - (d - b) * 0.42], [0.86 * w, b + 0.006], [0.945 * w, f(0.945)], [0.985 * w, f(0.82)], [w + flare * 0.6, f(0.6)], [0.992 * w + flare, f(0.38)], [0.978 * w + flare, f(0.17)], [0.94 * w, lo]];
}
/** Point t (0..9) along the outline at z. */
function skin(z, t, o = outline(z)) {
  const i = Math.min(8, Math.floor(t)), u = t - i, p = k => (k < 0 ? [-o[1][0], o[1][1]] : o[Math.min(9, k)]), [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  return [0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3));
}
/** Grid of points [i][j] -> geometry; `flip` turns it inside out. */
function sheet(rows, hex, flip) {
  const n = rows[0].length, pos = rows.flat(2), idx = [];
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < n; j++) { const a = i * n + j, b = a + n; idx.push(...(flip ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b])); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx); g.computeVertexNormals();
  return tint(g, hex);
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
/** A piece lying on the body: z from z0 to z1, and between t0(z) and t1(z) along the outline. s: side. */
function patch(s, z0, z1, t0, t1, hex, lift = 0.005, nz = 14, nt = 5) {
  return sheet(range(0, 1, nz).map(u => { const z = z0 + (z1 - z0) * u; return range(0, 1, nt).map(v => { const [x, y] = skin(z, t0(u) + (t1(u) - t0(u)) * v), l = Math.hypot(x, y - 0.55) || 1; return [s * (x + x / l * lift), y + (y - 0.55) / l * lift, z + Math.sign(z) * lift * (Math.abs(z) > 2 ? 1 : 0)]; }); }), hex, (z1 < z0) === (s < 0));
}

export function buildSaloon({ g, tube, box, ball, flat, mesh, lampMat, tailMat }) {
  const PAINT = 0x0e3170, SEAT = 0xaaa59b, TRIM = 0x15171a;
  const paint = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3, clearcoat: 0.55, clearcoatRoughness: 0.08, envMapIntensity: 0.38, emissive: PAINT, emissiveIntensity: 0, side: THREE.DoubleSide });
  // body: sections close together at the ends and round the wheels, where the shape turns quickly
  const zs = [...range(2.46, 2.2, 13), ...range(2.2, -2.2, 60), ...range(-2.2, -2.45, 13), COWL, DECK];
  for (const a of AXLE) for (let i = 0; i <= 22; i++) zs.push(a + Math.cos(i / 22 * Math.PI) * ARCH * 0.9999);
  const Z = [...new Set(zs)].sort((a, b) => b - a).filter((z, i, l) => !i || l[i - 1] - z > 1e-4), J = 36, shell = [];
  const row = (z, s, from, n) => { const o = outline(z), lo = sill(z); return range(from, 9, n).map(t => { const [x, y] = skin(z, t, o); return [s * x, Math.max(y, lo), z]; }); };
  for (const s of [1, -1]) {
    for (const part of [Z.filter(z => z >= COWL), Z.filter(z => z <= DECK)]) shell.push(sheet(part.map(z => row(z, s, 0, J)), PAINT, s < 0));
    shell.push(sheet(Z.filter(z => z <= COWL && z >= DECK).map(z => row(z, s, BELT, 24)), PAINT, s < 0));
    // pillar behind the rear side window
    shell.push(sheet(range(-1.42, DECK, 10).map(z => { const a = [railX(z), railY(z)], b = skin(z, BELT); return range(0, 1, 4).map(v => [s * (a[0] + (b[0] - a[0]) * v + 0.004), a[1] + (b[1] - a[1]) * v, z]); }), PAINT, s < 0));
    const rail = new THREE.CatmullRomCurve3(range(COWL + 0.02, DECK, 34).map(z => new THREE.Vector3(s * railX(z), railY(z) + 0.004, z)));
    shell.push(tint(new THREE.TubeGeometry(rail, 70, 0.02, 10), PAINT)); // roof rail and front pillar in one line
  }
  for (const [z, f] of [[2.46, 1], [-2.45, -1]]) { const r = row(z, 1, 0, 12); shell.push(sheet([r, r.map(([x, y]) => [-x, y, z])], PAINT, f < 0)); }
  g.add(mesh(flat(shell), paint)); g.paint = paint;

  const p = [box(1.36, 0.5, 1.0, 0, 0.5, 1.5, 0x08090a), box(1.36, 0.5, 0.95, 0, 0.5, -1.5, 0x08090a), box(1.6, 0.14, 4.0, 0, 0.255, 0, 0x08090a)]; // behind the wheels, and the floor
  // cabin: pale seats, a plain dashboard with one wide screen, right-hand drive
  p.push(box(1.56, 0.12, 0.36, 0, 0.86, 0.72, TRIM), box(1.5, 0.05, 0.03, 0, 0.845, 0.53, 0x8a6a48), box(0.36, 0.21, 0.02, 0, 0.93, 0.47, 0x0a0c0f), box(0.335, 0.185, 0.004, 0, 0.93, 0.458, 0x2c4a63), box(0.2, 0.22, 1.1, 0, 0.42, -0.1, TRIM));
  for (const s of [1, -1]) p.push(box(0.5, 0.13, 0.52, s * 0.38, 0.41, -0.34, SEAT), box(0.48, 0.58, 0.13, s * 0.38, 0.72, -0.68, SEAT), ball(0.12, 1.1, 0.72, 0.42, s * 0.38, 1.08, -0.75, SEAT));
  p.push(box(1.24, 0.13, 0.5, 0, 0.45, -1.18, SEAT), box(1.2, 0.45, 0.12, 0, 0.72, -1.45, SEAT));
  p.push(tint(new THREE.TorusGeometry(0.17, 0.014, 8, 28).rotateX(-0.42).translate(-0.38, 0.87, 0.3), 0x0c0d0f), tube([-0.38, 0.87, 0.3], [-0.38, 0.82, 0.56], 0.022, 0x0c0d0f), box(0.3, 0.035, 0.014, -0.38, 0.87, 0.3, 0x22252a));
  const line = (pts, r = 0.0032, hex = 0x05070b) => { for (let i = 0; i + 1 < pts.length; i++) p.push(tube(pts[i], pts[i + 1], r, hex, 4)); };
  const on = (s, z, t, l = 0.001) => { const [x, y] = skin(z, t); return [s * (x + l), y, z]; };
  p.push(box(0.6, 0.055, 0.012, 0, 0.452, 2.462, 0x08090b), box(0.6, 0.09, 0.012, 0, 0.575, -2.455, 0x0a0b0d), box(0.46, 0.105, 0.012, 0, 0.73, -2.458, 0xe8e8e2)); // low air intake (no grille), diffuser, blank number plate
  line(range(-0.62, 0.62, 14).map(x => [x, 1.062 + 0.03 * (1 - (x / 0.62) ** 2), -2.36]), 0.012, 0x0d0f12); // lip on the boot
  for (const s of [1, -1]) {
    for (const [z0, lean] of [[0.86, 0.1], [-0.24, 0.02], [-1.08, -0.16]]) line(range(BELT + 0.1, 8.7, 18).map(t => { const z = z0 + lean * Math.min(1, (t - 3) / 3); return on(s, z1(z, t), t); })); // door shut lines
    line(range(0.86, -1.08, 26).map(z => on(s, z, 8.7)));
    line(range(COWL, 2.3, 16).map((z, i) => on(s, z, 2.55 - i * 0.01, 0.002))); // bonnet
    for (const z of [0.05, -0.86]) p.push(patch(s, z + 0.1, z - 0.1, () => 5.02, () => 5.2, 0xbfc5ca, 0.004, 4, 2)); // flush handles
    line(range(COWL - 0.04, -1.5, 30).map(z => on(s, z, BELT + 0.04, 0.004)), 0.007, 0x0a0b0d); // window line
    p.push(tube([s * railX(-0.3), railY(-0.3) - 0.01, -0.3], [s * skin(-0.26, 3)[0], belt(-0.26), -0.26], 0.026, 0x0a0b0d), tube([s * railX(-1.36), railY(-1.36) - 0.01, -1.36], [s * skin(-1.2, 3)[0], belt(-1.2), -1.2], 0.02, 0x0a0b0d));
    p.push(ball(0.1, 1.15, 0.62, 0.62, s * 1.0, 1.0, 0.71, PAINT), box(0.15, 0.075, 0.008, s * 1.0, 1.0, 0.662, 0x2f383f), tube([s * 0.83, 0.93, 0.74], [s * 0.96, 0.975, 0.73], 0.016, 0x0a0b0d));
    p.push(patch(s, 2.459, 2.2, u => 7.2 + 0.2 * u, u => 8.9 - 0.7 * u, 0x08090b, 0.004), patch(s, -2.449, -2.12, u => 7.3 + 0.5 * u, () => 9, 0x0a0b0d, 0.004)); // intake and diffuser carry on round the corners
    p.push(patch(s, 2.37, 1.86, u => 3.55 - 0.25 * u, u => 4.75 - 1.2 * u, 0x11151a, 0.004)); // dark headlamp housings
    p.push(tube([s * 0.95, 0.225, 1.0], [s * 0.95, 0.225, -0.98], 0.016, 0x0a0b0d, 6));
    g.add(mesh(patch(s, 2.36, 1.95, u => 3.72 - 0.25 * u, u => 4.1 - 0.62 * u, 0xffffff, 0.009), lampMat));
    g.add(mesh(patch(s, -2.415, -2.02, u => 3.95, u => 4.62 - 0.5 * u, 0xffffff, 0.007), tailMat));
  }
  g.add(mesh(flat(p)));

  // glasshouse: windscreen, roof and rear window in one sweep, and the side windows; dark, but the driver shows
  const canopy = (a, b, n) => sheet(range(a, b, n).map(z => range(-1, 1, 20).map(u => [u * railX(z), railY(z) + (roofY(z) - railY(z)) * (1 - Math.abs(u) ** 2.3), z])), 0xffffff, true), clear = [canopy(COWL, 0.2, 28)];
  for (const s of [1, -1]) clear.push(sheet(range(COWL - 0.02, -1.42, 40).map(z => { const b = skin(z, BELT); return range(0, 1, 6).map(v => [s * (railX(z) + (b[0] - railX(z)) * v + Math.sin(v * Math.PI) * 0.018), railY(z) + (b[1] - railY(z)) * v, z]); }), 0xffffff, s < 0));
  const tinted = (geo, opacity) => { const o = mesh(geo, new THREE.MeshStandardMaterial({ color: 0x070b10, transparent: true, opacity, roughness: 0.05, metalness: 0.5, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true })); o.castShadow = false; return o; };
  g.glass = new THREE.Group(); g.glass.add(tinted(flat(clear), 0.5), tinted(canopy(0.2, DECK, 40), 0.86)); g.add(g.glass);

  // wheels: rounded tyres and dark turbine rims
  const tyre = new THREE.LatheGeometry([[0.24, -0.1], [0.3, -0.118], [0.332, -0.105], [WHEEL, -0.075], [WHEEL, 0.075], [0.332, 0.105], [0.3, 0.118], [0.24, 0.1]].map(([r, y]) => new THREE.Vector2(r, y)), 44).rotateZ(Math.PI / 2);
  const w = [tint(tyre, 0x0a0a0b), tint(new THREE.CylinderGeometry(0.236, 0.236, 0.17, 36).rotateZ(Math.PI / 2), 0x1b1d20)];
  for (const s of [1, -1]) {
    w.push(tint(new THREE.TorusGeometry(0.24, 0.011, 8, 44).rotateY(Math.PI / 2).translate(s * 0.108, 0, 0), 0x7f858b), tint(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 20).rotateZ(Math.PI / 2).translate(s * 0.112, 0, 0), 0x9aa0a6));
    for (let i = 0; i < 10; i++) w.push(tint(new THREE.BoxGeometry(0.018, 0.21, 0.042).rotateX(0.2).translate(s * 0.1, 0.13, 0.012).rotateX(i * Math.PI / 5), 0x565b61));
  }
  const wheel = flat(w);
  for (const s of [1, -1]) for (const z of AXLE) {
    const hub = new THREE.Group(), o = mesh(wheel);
    hub.position.set(s * 0.835, WHEEL, z); hub.add(o); g.add(hub); g.wheels.push({ o, r: WHEEL });
    if (z > 0) g.fronts.push(hub);
  }
  Object.assign(g, { seat: new THREE.Vector3(0, 0.52, -0.4), leanBody: -0.16, foot: new THREE.Vector3(0.1, 0.36, 0.4), side: -0.38, hold: new THREE.Vector3(0.155, 0.87, 0.3) });
}
/** Shut lines keep clear of the wheel arches: the rear door's edge follows the arch round. */
const z1 = (z, t) => { const y = skin(z, t)[1]; for (const a of AXLE) { const d = (ARCH + 0.05) ** 2 - (y - WHEEL) ** 2; if (d > 0 && Math.abs(z - a) < Math.sqrt(d)) return a + Math.sign(z - a) * Math.sqrt(d); } return z; };

// ---------- the motorcycle ----------
export function buildBike({ g, tube, box, ball, flat, mesh, lamp, lampMat, tailMat, at }) {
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
