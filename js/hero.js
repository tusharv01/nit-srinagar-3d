// The visitor's figure in Walk mode: a young traveller with untidy dark hair, a blue hooded coat, a rust-red scarf, a knitted
// jumper, a leather satchel, brown trousers with thick turned-up cuffs, and boots. Modelled in code; heights in metres.
// Body surfaces are "wrapped": a table of half width / depth at each height, plus folds, so clothes fit over each other.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Smooth curve through a table of [height, ...values]. */
function along(T, y) {
  let i = 0; while (i < T.length - 2 && y > T[i + 1][0]) i++;
  const a = T[i], b = T[i + 1], p = T[i - 1] || a, n = T[i + 2] || b, h = b[0] - a[0], t = Math.min(1, Math.max(0, (y - a[0]) / h));
  return a.slice(1).map((_, m) => {
    const k = m + 1, ma = (b[k] - p[k]) / (b[0] - p[0]) * h, mb = (n[k] - a[k]) / (n[0] - a[0]) * h, t2 = t * t, t3 = t2 * t;
    return Math.max(0.0005, (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * mb);
  });
}
// height, half width, depth to the front, depth to the back
const COAT = [[0.64, 0.272, 0.2, 0.205], [0.8, 0.254, 0.183, 0.19], [0.95, 0.236, 0.168, 0.174], [1.1, 0.226, 0.16, 0.164], [1.25, 0.228, 0.155, 0.166], [1.34, 0.212, 0.14, 0.156], [1.395, 0.172, 0.118, 0.134], [1.435, 0.126, 0.096, 0.11], [1.475, 0.09, 0.08, 0.09]];
const KNIT = [[0.86, 0.19, 0.142, 0.13], [0.92, 0.192, 0.148, 0.13], [1.1, 0.188, 0.14, 0.13], [1.28, 0.186, 0.13, 0.13], [1.4, 0.15, 0.1, 0.1], [1.46, 0.08, 0.07, 0.07]];
const SKULL = [[1.486, 0.026, 0.05, 0.02], [1.505, 0.05, 0.086, 0.045], [1.53, 0.071, 0.098, 0.072], [1.56, 0.085, 0.101, 0.092], [1.6, 0.0945, 0.102, 0.105], [1.64, 0.098, 0.104, 0.111], [1.68, 0.0965, 0.103, 0.111], [1.71, 0.088, 0.093, 0.101], [1.735, 0.063, 0.068, 0.074], [1.75, 0.001, 0.001, 0.001]];
/** Point on a wrapped surface: a = angle from the front (+ to the figure's left), out = metres outside it. */
const on = (T, a, y, out = 0) => { const [w, f, b] = along(T, y), s = Math.sin(a), c = Math.cos(a); return V((w + out) * s, y, ((c > 0 ? f : b) + out) * c); };

/** Grid of points f(u, v) -> Vector3, with a shade per point (cloth folds, contact shadow). */
function sheet(nu, nv, f, shade = () => 1, tile = [1, 1]) {
  const pos = [], uv = [], col = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = f(u, v), s = shade(u, v, p);
    pos.push(p.x, p.y, p.z); uv.push(u * tile[0], v * tile[1]); col.push(s, s, s);
    if (i < nu && j < nv) { const o = j * (nu + 1) + i; idx.push(o, o + 1, o + nu + 2, o, o + nu + 2, o + nu + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Soft tube along points [Vector3, half width, half thickness]; flat = direction the wide side lies in. */
function strap(pts, sides, flat, shade = () => 1, tile = 6) {
  const n = pts.length - 1;
  return sheet(sides, n, (u, v) => {
    const i = Math.round(v * n), [p, w, h] = pts[i], d = pts[Math.min(n, i + 1)][0].clone().sub(pts[Math.max(0, i - 1)][0]).normalize();
    const f = (typeof flat === 'function' ? flat(i / n, p) : flat).clone(), ax = f.addScaledVector(d, -f.dot(d)).normalize(), ay = d.clone().cross(ax), t = u * 6.28319;
    return p.clone().addScaledVector(ax, Math.cos(t) * w).addScaledVector(ay, Math.sin(t) * h);
  }, shade, [2, tile]);
}
const plain = (g, s = 1) => { const n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(s), 3)); return g; };
const box = (w, h, d, x, y, z, s = 1) => plain(new THREE.BoxGeometry(w, h, d, 2, 2, 2).translate(x, y, z), s);
const merge = list => mergeGeometries(list.map(g => (g.index ? g.toNonIndexed() : g)));

// ---------- cloth textures ----------
function cloth(kind) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), r = rng(kind.length * 71 + 3);
  g.fillStyle = '#dcdcdc'; g.fillRect(0, 0, S, S);
  if (kind === 'knit') for (let x = 0; x < S; x += 32) for (let y = 0; y < S; y += 16) { // ribs of little V stitches
    for (const [s, q] of [[1, 0], [-1, 16]]) { const d = g.createLinearGradient(x + q, 0, x + q + 16, 0); d.addColorStop(0, s > 0 ? '#6a6a6a' : '#f4f4f4'); d.addColorStop(1, s > 0 ? '#f4f4f4' : '#6a6a6a'); g.strokeStyle = d; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(x + q + 3, y + (s > 0 ? 0 : 13)); g.lineTo(x + q + 13, y + (s > 0 ? 13 : 0)); g.stroke(); }
  }
  else if (kind === 'leather') for (let i = 0; i < 1500; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(20,10,5,0.18)'; g.beginPath(); g.ellipse(r() * S, r() * S, 1 + r() * 5, 1 + r() * 2.5, r() * 3, 0, 6.3); g.fill(); }
  else { // twill with worn, crumpled patches
    for (let i = -S; i < S * 2; i += 6) { g.strokeStyle = 'rgba(20,25,35,0.16)'; g.lineWidth = 2; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + S, S); g.stroke(); }
  }
  for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.12)' : 'rgba(10,10,16,0.14)'; g.fillRect(r() * S, r() * S, 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
const stuff = (color, kind, o = {}) => { const t = cloth(kind); return new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: kind === 'knit' ? 5 : 2, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, ...o }); };

// ---------- hair ----------
const HC = V(0, 1.632, -0.004), HR = V(0.1, 0.122, 0.112);
/** One lock: hugs the head from polar angle p0 to p1 (0 = crown, 1.57 = ear height), then flicks out at the tip. */
function lock(az, p0, p1, wide, r, { turn = 0, lift = 0.02, flick = 0.03, thick = 0.014 } = {}) {
  const N = 7, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = az + turn * t * t, p = p0 + (p1 - p0) * t, d = V(Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a));
    const o = 0.004 + lift * Math.sin(Math.min(1, t * 1.25) * 2.2) + flick * t * t * t;
    const pt = HC.clone().add(d.clone().multiply(HR.clone().addScalar(o)));
    const k = Math.pow(1 - t, 0.72) * (0.62 + 0.75 * Math.sin(Math.min(1, t * 1.5 + 0.18) * 1.7));
    pts.push([pt, Math.max(0.0006, wide * k), Math.max(0.0005, thick * k)]);
  }
  const tone = 0.72 + r() * 0.5;
  return strap(pts, 7, (_, p) => UP.clone().cross(p.clone().sub(HC)).normalize(), (u, v) => tone * (0.62 + 0.62 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.1)), 1.5)) * (0.8 + 0.3 * Math.sin(u * 6.28)), 1);
}
function hair() {
  const r = rng(977), out = [plain(new THREE.SphereGeometry(1, 24, 14, 0, 6.3, 0, 1.75).scale(HR.x + 0.006, HR.y + 0.006, HR.z + 0.006).rotateX(-0.95).translate(HC.x, HC.y, HC.z), 0.5)];
  const ring = (n, p0, p1, wide, o) => { for (let i = 0; i < n; i++) { const a = (i + 0.5 * r()) / n * 6.283; if (o.from !== undefined && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < o.from) continue; out.push(lock(a, p0 + r() * 0.15, p1 + (r() - 0.4) * 0.3, wide * (0.8 + r() * 0.45), r, { turn: (r() - 0.5) * 0.7, lift: o.lift * (0.7 + r() * 0.7), flick: o.flick * (0.3 + r() * 1.2) })); } };
  ring(17, 1.1, 2.25, 0.031, { from: 1.0, lift: 0.012, flick: 0.022 });  // nape and behind the ears
  ring(16, 0.8, 1.86, 0.034, { from: 0.85, lift: 0.024, flick: 0.034 });
  ring(15, 0.4, 1.5, 0.036, { from: 0.6, lift: 0.034, flick: 0.04 });
  ring(12, 0.02, 1.05, 0.037, { lift: 0.034, flick: 0.045 });            // crown
  for (let i = 0; i < 19; i++) { const a = -1.15 + i / 18 * 2.3; out.push(lock(a * 0.8 + 0.06, 0.12 + r() * 0.3, 1.5 + 0.3 * Math.abs(a) + (r() - 0.5) * 0.24, 0.03 + r() * 0.008, r, { turn: a * 0.3 - 0.14 + (r() - 0.5) * 0.25, lift: 0.024 + (i % 3) * 0.007, flick: 0.004 })); } // fringe, down to the eyes
  for (const [a, t] of [[0.5, 0.6], [2.6, -0.5], [-2.2, 0.5], [-0.9, -0.6], [1.7, 0.4]]) out.push(lock(a, 0.1, 0.72, 0.024, r, { turn: t, lift: 0.05, flick: 0.055 })); // tufts that stick up
  return merge(out);
}

// ---------- face ----------
function face() {
  const bump = (a, y) => { // nose, cheeks, eye hollows, chin
    const g = (a0, y0, sa, sy) => Math.exp(-(((a - a0) / sa) ** 2) - ((y - y0) / sy) ** 2);
    return 0.0165 * g(0, 1.588, 0.12, 0.013) + 0.0055 * g(0, 1.61, 0.09, 0.03) - 0.0065 * (g(0.4, 1.628, 0.24, 0.017) + g(-0.4, 1.628, 0.24, 0.017)) + 0.003 * (g(0.62, 1.58, 0.3, 0.025) + g(-0.62, 1.58, 0.3, 0.025)) + 0.0035 * g(0, 1.545, 0.17, 0.006) + 0.004 * g(0, 1.512, 0.3, 0.014);
  };
  const at = (a, y, o = 0) => on(SKULL, a, y, bump(a, y) + o), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const head = sheet(56, 44, (u, v) => at(wrap(u * 6.28319), 1.486 + 0.264 * v), (u, v, p) => 0.82 + 0.2 * ease(1.5, 1.58, p.y));
  const neck = plain(new THREE.CylinderGeometry(0.046, 0.054, 0.12, 14).translate(0, 1.47, -0.008), 0.72);
  const ears = [1, -1].map(s => plain(new THREE.SphereGeometry(0.024, 10, 8).scale(0.42, 1.15, 0.78).rotateY(s * 0.3).translate(s * 0.098, 1.606, -0.008), 0.92));
  /** A patch on the face between two curves (u along, v up), o metres proud of the skin. */
  const patch = (a0, a1, lo, hi, o, n = 12, m = 3) => sheet(n, m, (u, v) => { const a = a0 + (a1 - a0) * u; return at(a, lo(u) + (hi(u) - lo(u)) * v, o); });
  const eyes = [], irises = [], lines = [], glints = [], brows = [];
  for (const s of [1, -1]) {
    const A = (u, r0 = 0.17, r1 = 0.57) => s * (r0 + (r1 - r0) * u), low = u => 1.6135 - 0.004 * Math.sin(u * 3.14), top = u => 1.6165 + 0.0085 * Math.sin(Math.min(1, u * 1.02) * 3.14);
    const eye = (f, g, o, a = A, n = 12) => { const q = sheet(n, 3, (u, v) => at(a(u), f(u) + (g(u) - f(u)) * v, o)); if (s < 0) { const i = q.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; q.computeVertexNormals(); } return q; };
    eyes.push(eye(low, top, 0.0012));
    irises.push(eye(u => 1.6125 - 0.003 * Math.sin(u * 3.14), u => 1.6162 + 0.0078 * Math.sin(u * 3.14), 0.002, u => s * (0.27 + 0.2 * u)));
    lines.push(eye(u => top(u) - 0.0012, u => top(u) + 0.0042 + 0.0025 * u, 0.0036)); // heavy upper lid, looking down
    glints.push(plain(new THREE.SphereGeometry(0.0022, 6, 5).translate(...at(s * 0.33, 1.6205, 0.003).toArray())));
    brows.push(eye(u => 1.647 + 0.004 * Math.sin(u * 2.4) - 0.003 * u, u => 1.6525 + 0.004 * Math.sin(u * 2.4) - 0.005 * u, 0.0025, u => s * (0.17 + 0.44 * u)));
  }
  const mouth = patch(-0.13, 0.13, u => 1.5555 - 0.001 * Math.sin(u * 3.14), u => 1.5575 + 0.0006 * Math.sin(u * 3.14), 0.0014);
  return { skin: merge([head, neck, ...ears]), white: merge(eyes), iris: merge(irises), dark: merge([...lines, ...brows, mouth]), glint: merge(glints) };
}

// ---------- clothes ----------
const HEM = 0.64, GAP = y => 0.36 + 0.22 * ease(1.3, 0.66, y) * 1 + 0.12 * ease(1.36, 1.46, y); // how far the coat hangs open
/** Folds of the coat: vertical at the hem, cross-wise at the elbows and waist. */
const fold = (a, y) => { const low = ease(1.02, 0.7, y); return 0.0085 * low * Math.sin(a * 9 + 0.6) + 0.005 * low * Math.sin(a * 5.3 + 2) + 0.0042 * Math.sin(y * 46 + a * 3.2) * ease(1.32, 1.1, y) * ease(0.84, 1.0, y) + 0.004 * Math.sin(a * 4 + y * 22) * ease(1.1, 1.3, y); };
function coat(y0) {
  const parts = [], f = (o, dark) => sheet(64, 34, (u, v) => {
    const y = y0 + (1.472 - y0) * v, gap = GAP(y), a = gap + (6.28319 - 2 * gap) * u, e = Math.min(u, 1 - u);
    return on(COAT, a > Math.PI ? a - 6.28319 : a, y, fold(a, y) + o + 0.006 * ease(0.03, 0, e));
  }, (u, v) => { const y = y0 + (1.472 - y0) * v, a = u * 6.28; return dark * (0.86 + fold(a, y) * 15) * (0.8 + 0.2 * ease(0, 0.1, v)); }, [11, 7]);
  parts.push(f(0, 1), f(-0.011, 0.42));
  // turned hem, front edges, centre-back seam
  const line = (pts, w, s) => parts.push(strap(pts.map(p => [p, w, 0.0035]), 5, UP, () => s, 5));
  const around = (y, o) => Array.from({ length: 41 }, (_, i) => { const g = GAP(y), a = g + (6.28319 - 2 * g) * i / 40; return on(COAT, a > Math.PI ? a - 6.28319 : a, y, fold(a, y) + o); });
  line(around(y0 + 0.007, 0.001), 0.007, 0.8); line(around(y0 + 0.045, 0.0015), 0.0022, 0.6);
  const up = (a, y1, o, w, s) => { const p = []; for (let i = 0; i <= 22; i++) { const y = y0 + (y1 - y0) * i / 22; const b = typeof a === 'function' ? a(y) : a; p.push([on(COAT, b, y, fold(b < 0 ? b + 6.28319 : b, y) + o), w, 0.0035]); } parts.push(strap(p, 5, (_, q) => V(q.z, 0, -q.x).normalize(), () => s, 6)); };
  up(3.1415, 1.41, 0.001, 0.0035, 0.62);
  for (const s of [1, -1]) { up(y => s * (GAP(y) + 0.02), 1.42, 0.004, 0.012, 1.12); up(y => s * (GAP(y) + 0.13), 1.36, 0.0015, 0.002, 0.6); up(s * 1.62, 1.2, 0.001, 0.0025, 0.66); }
  // slanting pockets with flaps, and buttons
  if (y0 < 0.8) for (const s of [1, -1]) parts.push(sheet(10, 5, (u, v) => { const a = s * (0.78 + 0.48 * u), y = 0.905 + 0.02 * u - 0.062 * (1 - v); return on(COAT, a, y, fold(a < 0 ? a + 6.28319 : a, y) + 0.007 + 0.003 * Math.sin(v * 3.1)); }, (u, v) => 0.75 + 0.4 * v, [2, 1]));
  // yoke across the shoulders
  parts.push(sheet(40, 5, (u, v) => { const a = 1.75 + 2.78 * u, y = 1.255 + 0.13 * v - 0.012 * Math.cos((u - 0.5) * 9) * (1 - v); return on(COAT, a > Math.PI ? a - 6.28319 : a, y, fold(a, y) + 0.0055 * (1 - v * 0.6)); }, (u, v) => 0.82 + 0.25 * v, [6, 1]));
  return merge(parts);
}
const buttons = () => merge([0.8, 0.94, 1.08, 1.22].map(y => { const a = -(GAP(y) + 0.075), p = on(COAT, a, y, 0.013 + fold(a + 6.283, y)); return plain(new THREE.CylinderGeometry(0.0085, 0.0085, 0.005, 12).rotateX(Math.PI / 2).rotateY(a).translate(p.x, p.y, p.z)); }));
/** The hood lying on the back, and its collar standing round the scarf. */
function hoodDown() {
  const bag = sheet(34, 14, (u, v) => { // u: from the left front round the back to the right front; v: across the roll
    const a = 0.62 + (6.28319 - 1.24) * u, b = Math.pow(Math.max(0, -Math.cos(a)), 1.3), side = Math.sin(u * Math.PI), t = v * 6.28319;
    const R = 0.028 + 0.034 * b, drop = 0.075 * b, ring = V(Math.sin(a) * (0.112 + 0.032 * side), 1.468 - drop * 0.75, Math.cos(a) * (0.098 + 0.035 * side) - 0.012 - 0.024 * b), n = V(Math.sin(a), 0, Math.cos(a));
    return ring.addScaledVector(n, Math.cos(t) * R * (1 + 0.15 * b)).add(V(0, Math.sin(t) * R * (1 + 1.05 * b) + 0.004 * Math.sin(a * 11) * b, 0));
  }, (u, v) => 0.62 + 0.45 * (0.5 + 0.5 * Math.sin(v * 6.28 + 0.4)) + 0.05 * Math.sin(u * 40), [8, 3]);
  return bag;
}
function scarf() {
  const parts = [];
  for (const [y, R, w, tilt, ph] of [[1.452, 0.1, 0.033, 0.16, 0], [1.488, 0.088, 0.03, -0.13, 2]]) parts.push(sheet(48, 10, (u, v) => {
    const a = u * 6.28319, t = v * 6.28319, k = 1 + 0.13 * Math.sin(a * 5 + ph) + 0.08 * Math.sin(a * 11 + t * 2), n = V(Math.sin(a), 0, Math.cos(a));
    return V(0, y + Math.cos(a + ph * 0.2) * -tilt * 0.12, 0.004).addScaledVector(n, R + (0.028 * Math.max(0, Math.cos(a))) + Math.cos(t) * w * 0.72 * k).add(V(0, Math.sin(t) * w * k, 0));
  }, (u, v) => 0.62 + 0.42 * (0.5 + 0.5 * Math.sin(v * 6.28)) + 0.08 * Math.sin(u * 31), [9, 1]));
  // the loose end down the front, with a fringe
  const tail = [[1.462, 0.1, 0.13, 0.024], [1.42, 0.092, 0.152, 0.036], [1.36, 0.086, 0.158, 0.04], [1.28, 0.083, 0.16, 0.043], [1.2, 0.082, 0.164, 0.045], [1.13, 0.082, 0.168, 0.046]].map(([y, x, z, w]) => [V(x, y, z + 0.012), w, 0.0085]);
  parts.push(strap(tail, 10, V(1, 0, 0), (u, v) => 0.82 + 0.25 * Math.sin(u * 12.5), 4));
  for (let i = 0; i < 9; i++) parts.push(plain(new THREE.CylinderGeometry(0.0028, 0.0018, 0.04, 5).rotateX(0.05 * (i % 3)).translate(0.045 + i * 0.0094, 1.112, 0.181), 0.85));
  return merge(parts);
}
const jumper = () => merge([
  sheet(40, 24, (u, v) => { const a = u * 6.28319, y = 0.862 + 0.6 * v; return on(KNIT, a > Math.PI ? a - 6.28319 : a, y, 0.006 * Math.sin(y * 38 + a * 2) * ease(1.15, 0.95, y) + (y < 0.915 ? -0.004 : 0.003)); }, (u, v) => (0.82 + 0.18 * v) * (Math.abs(v - 0.09) < 0.02 ? 0.7 : 1), [9, 9])]);
/** Satchel on the right hip, its strap over the right shoulder. */
function satchel() {
  const X = -0.268, Y = 0.86, Z = 0.085, out = [];
  const soft = (w, h, d, x, y, z, s) => { const g = new THREE.BoxGeometry(w, h, d, 4, 6, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = p.getY(i) / h * 2, b = p.getZ(i) / d * 2; p.setX(i, p.getX(i) * (1 - 0.28 * Math.max(Math.abs(a), Math.abs(b)) ** 4)); } g.computeVertexNormals(); return plain(g.translate(x, y, z), s); };
  out.push(soft(0.078, 0.2, 0.17, X, Y, Z, 0.85), soft(0.02, 0.125, 0.178, X - 0.038, Y + 0.044, Z, 1.12), box(0.05, 0.02, 0.176, X - 0.012, Y + 0.102, Z, 1.05));
  for (const z of [-0.045, 0.045]) out.push(box(0.008, 0.155, 0.018, X - 0.05, Y + 0.018, Z + z, 0.7));
  const path = [[X, Y + 0.09, Z + 0.075], [-0.222, 1.04, 0.13], [-0.178, 1.2, 0.17], [-0.135, 1.33, 0.156], [-0.112, 1.415, 0.105], [-0.108, 1.452, 0.03], [-0.11, 1.44, -0.05], [-0.13, 1.37, -0.14], [-0.175, 1.22, -0.186], [-0.222, 1.05, -0.165], [X, Y + 0.09, Z - 0.075]];
  const curve = new THREE.CatmullRomCurve3(path.map(p => V(...p)));
  out.push(strap(Array.from({ length: 49 }, (_, i) => [curve.getPoint(i / 48), 0.0145, 0.0035]), 6, (t, p) => V(p.z, 0, -p.x).normalize(), () => 0.8, 14));
  return merge(out);
}
const buckles = () => merge([0.04, 0.13].map(z => plain(new THREE.TorusGeometry(0.011, 0.0028, 6, 14).rotateY(Math.PI / 2).translate(-0.324, 0.85, z))));

// limbs hang from the origin; len = to the next joint
function sleeve(r0, r1, len, seed, tight, close = 0) {
  return sheet(20, 18, (u, v) => { const a = u * 6.28319, t = Math.pow(v, 0.9), y = 0.012 - (len + 0.022) * t, cap = (t < 0.24 ? Math.sqrt(Math.max(0, 1 - ((0.24 - t) / 0.25) ** 2)) : 1) * (1 - close * ease(0.9, 1, t)), R = (r0 + (r1 - r0) * t) * cap + 0.0024 * Math.sin(y * 74 + a * 2 + seed + Math.sin(y * 21) * 2) * (0.35 + 0.65 * Math.max(0, Math.cos(a - seed))) + 0.0025 * Math.sin(a * 3 + y * 20) + tight * ease(0.86, 1, t); return V(Math.sin(a) * R, y, Math.cos(a) * R); },
    (u, v) => 0.92 + 0.09 * Math.sin((0.02 - (len + 0.03) * Math.pow(v, 0.9)) * 74 + u * 12.6 + seed), [4, 3]);
}
/** Turned-up cuff of a sleeve or trouser leg: a fat rolled band. */
const rolled = (r, h, y, fat) => sheet(22, 12, (u, v) => { const a = u * 6.28319, t = v * 6.28319, R = r + Math.cos(t) * fat + 0.002 * Math.sin(a * 7), Y = y + Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), 0.6) * h / 2; return V(Math.sin(a) * R, Y + 0.003 * Math.sin(a * 3), Math.cos(a) * R); }, (u, v) => 0.75 + 0.3 * (0.5 + 0.5 * Math.sin(v * 6.28)), [6, 1]);
function hand() {
  const g = [plain(new THREE.SphereGeometry(0.036, 12, 9).scale(0.62, 1.15, 1).translate(0, -0.03, 0.002))];
  for (let i = 0; i < 4; i++) g.push(plain(new THREE.CapsuleGeometry(0.0085, 0.042, 3, 7).rotateX(-0.22 - i * 0.04).translate(0, -0.082 + Math.abs(i - 1.4) * 0.004, -0.02 + i * 0.0155), 0.94));
  g.push(plain(new THREE.CapsuleGeometry(0.0095, 0.03, 3, 7).rotateX(-0.75).translate(0, -0.042, 0.043), 0.95));
  return merge(g);
}
/** Laced boot; the ankle is the origin. */
function boot() {
  const last = sheet(26, 16, (u, v) => { // from the sole up to the shaft
    const a = u * 6.28319, y = -0.062 + 0.17 * v, k = ease(0.32, 0.62, v), toe = Math.max(0, Math.cos(a)), w = 0.052 * (1 - k) + 0.049 * k, len = 0.155 * (1 - Math.pow(v / 0.62, 2.4)) * (1 - k) + 0.052 * k;
    return V(Math.sin(a) * w * (1 + 0.12 * toe * (1 - k)), y, Math.cos(a) * (Math.cos(a) > 0 ? Math.max(len, 0.05) : 0.066 - 0.012 * k));
  }, (u, v) => 0.75 + 0.35 * v, [5, 2]);
  const sole = sheet(26, 5, (u, v) => { const a = u * 6.28319, c = Math.cos(a), t = v < 0.5 ? v * 2 : 1, R = v < 0.99 ? 1 : 0.0; return V(Math.sin(a) * 0.061 * R, -0.066 - 0.02 * (1 - t) * 0 - 0.022 * t + (v < 0.2 ? 0.006 : 0), c * (c > 0 ? 0.166 : 0.073) * R); }, () => 0.36, [4, 1]);
  const g = [last, sole, plain(new THREE.SphereGeometry(0.05, 14, 9).scale(1.02, 0.66, 1.05).translate(0, -0.042, 0.106), 1.12), rolled(0.051, 0.022, 0.1, 0.007)];
  for (let i = 0; i < 4; i++) g.push(plain(new THREE.CylinderGeometry(0.0032, 0.0032, 0.058, 5).rotateZ(Math.PI / 2).rotateY(i % 2 ? 0.25 : -0.25).translate(0, -0.012 + i * 0.026, 0.098 - i * 0.0125), 0.35));
  g.push(plain(new THREE.CylinderGeometry(0.058, 0.06, 0.02, 14, 1, false, -1.57, 3.14).rotateY(Math.PI).translate(0, -0.083, -0.014), 0.3));
  return merge(g);
}

export function buildHero() {
  const skin = new THREE.MeshStandardMaterial({ color: 0xdba788, roughness: 0.62, vertexColors: true });
  const m = {
    skin, coat: stuff(0x3f5668, 'twill'), lining: stuff(0x8d99a3, 'twill'), knit: stuff(0xa39884, 'knit', { roughness: 1 }), scarf: stuff(0x8a3a2c, 'knit', { roughness: 1 }), trousers: stuff(0x6a4931, 'twill'), wool: stuff(0xc9bfae, 'knit', { roughness: 1 }),
    leather: stuff(0x7a4a2e, 'leather', { roughness: 0.55 }), boot: stuff(0x6e4731, 'leather', { roughness: 0.5 }), hair: new THREE.MeshStandardMaterial({ color: 0x3d2f2c, roughness: 0.55, vertexColors: true, side: THREE.DoubleSide }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08d4c, roughness: 0.35, metalness: 0.8 }), white: new THREE.MeshStandardMaterial({ color: 0xf2efec, roughness: 0.4 }), iris: new THREE.MeshStandardMaterial({ color: 0x35241f, roughness: 0.2 }), dark: new THREE.MeshStandardMaterial({ color: 0x1f1516, roughness: 0.7, side: THREE.DoubleSide }), glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  const f = face();
  return {
    m, hem: HEM,
    head: { skin: [f.skin, m.skin], white: [f.white, m.white], iris: [f.iris, m.iris], dark: [f.dark, m.dark], glint: [f.glint, m.glint], hair: [hair(), m.hair] },
    body: { jumper: [jumper(), m.knit], seat: [plain(new THREE.SphereGeometry(0.178, 22, 12).scale(1, 0.68, 0.76).translate(0, 0.895, 0), 0.8), m.trousers], coat: [coat(HEM), m.coat], coatShort: [coat(0.85), m.coat], hood: [hoodDown(), m.coat], buttons: [buttons(), m.brass], scarf: [scarf(), m.scarf], bag: [satchel(), m.leather], buckles: [buckles(), m.brass] },
    limb: {
      thigh: sleeve(0.099, 0.076, 0.43, 1, 0, 0.3), shin: sleeve(0.082, 0.068, 0.4, 4, 0.004), upper: sleeve(0.077, 0.066, 0.28, 2, 0, 0.3), fore: sleeve(0.071, 0.06, 0.245, 6, 0.002),
      cuff: rolled(0.064, 0.05, -0.222, 0.0075), turnup: rolled(0.071, 0.085, -0.352, 0.0145), hand: hand(), boot: boot(),
    },
  };
}
