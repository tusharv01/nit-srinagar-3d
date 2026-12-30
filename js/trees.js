// Trees, grown by code: chinar (broad), Lombardy poplar (columnar) and deodar (conifer).
//
// Each species has a few "grown" variants. A variant is one skeleton (trunk, limbs, boughs) whose branch tips carry
// the foliage, so leaves sit where branches end and the sky shows through the gaps. In winter the same tips carry
// fine bare twigs instead. Every variant comes in three levels of detail, chosen per tree by distance, and only trees
// in view are drawn. Shadows use one light set of their own, so a tree behind the camera still throws its shadow.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
export const speciesOf = seed => (seed < 550 ? 'chinar' : seed < 830 ? 'poplar' : 'deodar');
/** Trunk radius at walking height, for collisions. */
export const trunkRadius = seed => ({ chinar: 0.5, poplar: 0.24, deodar: 0.3 })[speciesOf(seed)];

// ---------- textures ----------
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };

/** Four sprays in a 2 x 2 atlas on transparent ground: leaves of the species, or bare twigs. */
function sprayTexture(kind) {
  const S = 1024, H = S / 2, [c, g] = canvas(S, S), r = rng(kind.length * 97 + 5);
  const grey = (v, warm = 0) => `rgb(${Math.min(255, v * (0.98 + warm)) | 0},${v | 0},${v * (0.86 - warm) | 0})`; // near-neutral: the season sets the hue
  for (let q = 0; q < 4; q++) {
    g.save();
    g.beginPath(); g.rect((q % 2) * H + 4, (q >> 1) * H + 4, H - 8, H - 8); g.clip();
    g.translate((q % 2) * H, (q >> 1) * H);
    if (kind === 'twigs') { // a fan of forking twigs growing up from the bottom middle
      g.lineCap = 'round';
      const fork = (x, y, a, len, w, n) => {
        const x1 = x + Math.sin(a) * len, y1 = y - Math.cos(a) * len, b = a + (r() - 0.5) * 0.3;
        g.strokeStyle = grey(120 + r() * 60, 0.05); g.lineWidth = w;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.sin(b) * len * 0.5, y - Math.cos(b) * len * 0.5, x1, y1); g.stroke();
        if (n > 0) for (let i = 0; i < 3; i++) { const t = 0.45 + i * 0.27; fork(x + (x1 - x) * t, y + (y1 - y) * t, a + (i % 2 ? 1 : -1) * (0.3 + r() * 0.45), len * (0.5 + r() * 0.2), Math.max(2.4, w * 0.62), n - 1); }
      };
      for (let i = 0; i < 3; i++) fork(H / 2, H * 0.98, (i - 1) * 0.42 + (r() - 0.5) * 0.2, H * 0.4, 7, 3);
    } else if (kind === 'deodar') { // a flat bough: side twigs off one stem, tufts of needles all along them
      const stem = t => [H / 2 + Math.sin(t * 2 + q) * 12, H * (0.99 - t * 0.93)];
      const tuft = (x, y, n, v) => { g.strokeStyle = grey(v, -0.06); g.lineWidth = 1.7; g.beginPath(); for (let i = 0; i < 11; i++) { const a = r() * 6.28; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * n, y + Math.sin(a) * n); } g.stroke(); };
      for (let i = 0; i < 21; i++) {
        const t = 0.03 + i / 21 * 0.95, [x, y] = stem(t), L = H * 0.46 * Math.pow(1 - t, 0.65) + 14;
        for (const s of [-1, 1]) {
          const a = s * (1.02 - t * 0.35 + (r() - 0.5) * 0.2), v = 105 + r() * 70;
          for (let d = 4; d < L; d += 8.5) tuft(x + Math.sin(a) * d, y - Math.cos(a) * d + d * d * 0.0006, 12 + r() * 5, v + 62 * d / L + r() * 16);
        }
      }
    } else {
      const chinar = kind === 'chinar', n = chinar ? 74 : 150;
      g.strokeStyle = grey(95, 0.1); g.lineWidth = 3.4;
      for (let i = 0; i < 7; i++) { const a = r() * 6.28; g.beginPath(); g.moveTo(H / 2, H / 2); g.quadraticCurveTo(H / 2 + Math.cos(a + 0.4) * H * 0.2, H / 2 + Math.sin(a + 0.4) * H * 0.2, H / 2 + Math.cos(a) * H * 0.4, H / 2 + Math.sin(a) * H * 0.4); g.stroke(); }
      for (let i = 0; i < n; i++) {
        const a = r() * 6.28, d = Math.pow(r(), 0.62) * H * 0.42, size = chinar ? 34 + r() * 20 : 19 + r() * 10, v = 112 + 118 * (i / n) * (0.7 + r() * 0.3);
        g.save();
        g.translate(H / 2 + Math.cos(a) * d, H / 2 + Math.sin(a) * d);
        g.rotate(a + Math.PI / 2 + (r() - 0.5) * 1.5); // leaves point outwards, roughly
        g.scale(0.65 + r() * 0.35, 1); // seen a little from the side
        g.fillStyle = grey(v, (r() - 0.5) * 0.12);
        g.beginPath();
        if (chinar) { // five deep, pointed lobes
          for (let k = 0; k <= 10; k++) {
            const t = (k / 10 - 0.5) * 4.5, l = size * (k % 2 ? 1 - Math.abs(k - 5) * 0.075 : 0.42);
            k ? g.lineTo(Math.sin(t) * l, -Math.cos(t) * l) : g.moveTo(Math.sin(t) * l, -Math.cos(t) * l);
          }
          g.lineTo(0, size * 0.34);
        } else { g.moveTo(0, -size); g.quadraticCurveTo(size * 0.95, -size * 0.1, 0, size * 0.62); g.quadraticCurveTo(-size * 0.95, -size * 0.1, 0, -size); }
        g.closePath(); g.fill();
        g.strokeStyle = grey(Math.min(250, v * 1.22)); g.lineWidth = 1.3; // veins
        g.beginPath(); g.moveTo(0, size * 0.4); g.lineTo(0, -size * 0.8);
        if (chinar) for (const s of [-1, 1]) { g.moveTo(0, size * 0.25); g.lineTo(s * size * 0.62, -size * 0.42); }
        g.stroke();
        g.restore();
      }
    }
    g.restore();
  }
  // see-through pixels get the leaf colour too, otherwise the smaller mip levels grow dark fringes
  const px = g.getImageData(0, 0, S, S).data, fill = kind === 'twigs' ? [140, 135, 118] : [165, 170, 148];
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 10) { px[i] = fill[0]; px[i + 1] = fill[1]; px[i + 2] = fill[2]; }
  const up = new Uint8Array(px.length); // canvas rows run downwards, texture rows upwards
  for (let y = 0; y < S; y++) up.set(px.subarray(y * S * 4, (y + 1) * S * 4), (S - 1 - y) * S * 4);
  const t = new THREE.DataTexture(up, S, S);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** Bark, 1 tile = once round the trunk. Chinar bark flakes off in pale patches; the others are furrowed. */
function barkTexture(kind) {
  const W = 256, H = 512, [c, g] = canvas(W, H), r = rng(kind.length * 53 + 11);
  const wrap = (x, y, m, draw) => { for (const i of [-W, 0, W]) for (const j of [-H, 0, H]) if (x + i > -m && x + i < W + m && y + j > -m && y + j < H + m) draw(x + i, y + j); };
  if (kind === 'chinar') {
    g.fillStyle = '#6f6856'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 420; i++) {
      const s = 4 + r() * r() * 20, pts = [], col = ['#7a725d', '#857d66', '#686150', '#625d4a', '#746d59', '#5a5443'][i % 6];
      for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28, q = s * (0.65 + r() * 0.5); pts.push([Math.cos(a) * q * 0.75, Math.sin(a) * q * 1.3]); }
      const x0 = r() * W, y0 = r() * H;
      wrap(x0, y0, 50, (x, y) => { g.fillStyle = col; g.beginPath(); pts.forEach(([a, b]) => g.lineTo(x + a, y + b)); g.closePath(); g.fill(); g.strokeStyle = 'rgba(50,42,30,0.22)'; g.lineWidth = 1.2; g.stroke(); });
    }
  } else {
    const dark = kind === 'deodar';
    g.fillStyle = dark ? '#5b4a3c' : '#837a6b'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 420; i++) { // long broken furrows
      const L = 24 + r() * 80, a = r(), dx = (r() - 0.5) * 14; g.lineWidth = 1.5 + r() * 4.5;
      g.strokeStyle = a < 0.55 ? `rgba(30,22,14,${0.2 + r() * 0.35})` : `rgba(${dark ? '150,125,100' : '190,182,164'},${0.15 + r() * 0.3})`;
      wrap(r() * W, r() * H, 90, (x, y) => { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dx, y + L / 2, x + dx * 0.3, y + L); g.stroke(); });
    }
  }
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${i % 2 ? '255,250,235' : '30,24,16'},0.08)`; g.fillRect(r() * W, r() * H, 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// ---------- growing ----------
/** Collects bent, tapering limbs into one geometry. `min` drops limbs thinner than this at the base. */
class Wood {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  /** pts: [Vector3, radius] along the limb. */
  tube(pts, sides) {
    const base = this.pos.length / 3; let len = 0, ax = V(1, 0, 0);
    pts.forEach(([p, rad], i) => {
      const a = pts[Math.max(0, i - 1)][0], b = pts[Math.min(pts.length - 1, i + 1)][0], d = b.clone().sub(a).normalize();
      if (i) len += p.distanceTo(pts[i - 1][0]);
      ax = ax.clone().addScaledVector(d, -ax.dot(d)); if (ax.lengthSq() < 0.01) ax = V(0, 0, 1).addScaledVector(d, -d.z);
      ax.normalize(); const ay = d.clone().cross(ax);
      for (let k = 0; k <= sides; k++) {
        const t = k / sides * 6.28318, n = ax.clone().multiplyScalar(Math.cos(t)).addScaledVector(ay, Math.sin(t));
        this.pos.push(p.x + n.x * rad, p.y + n.y * rad, p.z + n.z * rad); this.nor.push(n.x, n.y, n.z);
        this.uv.push(k / sides * Math.max(1, Math.round(rad * 3)), len / 2.6);
      }
      if (i) for (let k = 0; k < sides; k++) { const o = base + (i - 1) * (sides + 1) + k, q = o + sides + 1; this.idx.push(o, o + 1, q, q, o + 1, q + 1); }
    });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** A limb from `from` along `dir`, bending by `lift` towards the sky. Returns points along it. */
function limb(from, dir, len, r0, r1, lift, r, n = 4) {
  const pts = [[from.clone(), r0]], d = dir.clone().normalize(), p = from.clone();
  for (let i = 1; i <= n; i++) {
    d.add(V((r() - 0.5) * 0.28, lift / n + (r() - 0.5) * 0.14, (r() - 0.5) * 0.28)).normalize();
    p.addScaledVector(d, len / n);
    pts.push([p.clone(), r0 + (r1 - r0) * i / n]);
  }
  return pts;
}
const along = (pts, t) => { const f = Math.min(0.999, t) * (pts.length - 1), i = Math.floor(f); return pts[i][0].clone().lerp(pts[i + 1][0], f - i); };
const heading = (pts, i = pts.length - 1) => pts[i][0].clone().sub(pts[i - 1][0]).normalize();
const spread = (dir, angle, turn) => { // tilt `dir` by angle, around it by turn
  const a = Math.abs(dir.y) > 0.95 ? V(1, 0, 0) : UP.clone().cross(dir).normalize();
  return dir.clone().applyAxisAngle(a, angle).applyAxisAngle(dir, turn).normalize();
};

/**
 * Grows one variant in metres (a tree of size 1). Returns limbs [{pts, sides, rank}] (rank 0 trunk, 1 limbs, 2 boughs)
 * and tips [{p, d, s}] (where foliage sits, which way the twig points, how big the tuft is), plus the crown's middle.
 */
function grow(kind, seed) {
  const r = rng(seed), limbs = [], tips = [];
  if (kind === 'chinar') {
    const top = 3.6 + r() * 0.7, lean = V((r() - 0.5) * 0.5, top, (r() - 0.5) * 0.5);
    limbs.push({ rank: 0, sides: 12, pts: [[V(0, -0.5, 0), 0.92], [V(0, 0.12, 0), 0.74], [V(lean.x * 0.15, 0.7, lean.z * 0.15), 0.55], [V(lean.x * 0.5, top * 0.55, lean.z * 0.5), 0.47], [lean, 0.44]] });
    const n = 6 + Math.floor(r() * 2);
    const inside = p => { const y = (p.y - 8.6) / 4.6; return Math.hypot(p.x / 6.1, y, p.z / 6.1); };
    for (let i = 0; i < n + 2; i++) {
      const mid = i >= n, a = i / n * 6.283 + (r() - 0.5) * 0.6, t = mid ? 0.12 + r() * 0.15 : 0.75 + r() * 0.42;
      const dir = V(Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)), from = lean.clone().add(V(0, -r() * 0.7, 0));
      const L = mid ? 5.6 + r() * 1.4 : 4.4 + r() * 1.3, main = limb(from, dir, L, 0.27, 0.11, mid ? 0.1 : 0.42, r, 5);
      limbs.push({ rank: 1, sides: 7, pts: main });
      const m = 5 + Math.floor(r() * 2);
      for (let j = 0; j < m; j++) {
        const s = 0.38 + j / m * 0.62, start = along(main, s), d = spread(heading(main), 0.45 + r() * 0.55, j * 2.4 + r());
        d.y += 0.12; const l2 = (2.1 + r() * 1.4) * (1.1 - s * 0.25), b = limb(start, d, l2, 0.1, 0.035, 0.25, r, 3);
        limbs.push({ rank: 2, sides: 4, pts: b });
        for (const [q, w] of [[1, 1], [0.6, 0.85], [1, 0.8]]) {
          const p = along(b, q).add(q === 1 && w < 1 ? V((r() - 0.5) * 2.2, (r() - 0.2) * 1.2, (r() - 0.5) * 2.2) : V(0, 0, 0)), k = inside(p);
          if (k > 1.02) p.add(V(0, 8.6, 0).sub(p).multiplyScalar(1 - 1.02 / k)); // keep to the broad dome
          tips.push({ p, d: heading(b), s: (0.95 + r() * 0.45) * w });
        }
      }
    }
    return { limbs, tips, mid: V(0, 7.9, 0), dome: 5.2 };
  }
  if (kind === 'poplar') {
    const H = 13.4, trunk = [[V(0, -0.4, 0), 0.4], [V(0, 0.15, 0), 0.31]];
    for (let i = 1; i <= 7; i++) trunk.push([V((r() - 0.5) * 0.12, H * i / 7, (r() - 0.5) * 0.12), 0.25 * (1 - i / 7) + 0.025]);
    limbs.push({ rank: 0, sides: 9, pts: trunk });
    for (let i = 0; i < 46; i++) { // upright boughs hugging the trunk
      const t = i / 46, y = 1.7 + t * 10.6, a = i * 2.39996 + r() * 0.5, tilt = 0.26 + r() * 0.16, R = Math.sin(Math.min(1, (t + 0.1) * 1.15) * Math.PI * 0.86 + 0.32);
      const b = limb(V(0, y, 0), V(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a)), (1.7 + r() * 0.8) * (0.55 + 0.6 * R), 0.07 * (1.15 - t * 0.7), 0.016, 0.25, r, 3);
      limbs.push({ rank: i % 2 ? 2 : 1, sides: 4, pts: b });
      for (const q of [0.5, 1]) tips.push({ p: along(b, q).add(V(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12)), d: heading(b), s: (0.5 + 0.18 * r()) * (0.75 + 0.35 * R) });
    }
    return { limbs, tips, mid: V(0, 7.4, 0), dome: 1.1 };
  }
  const H = 13.2, trunk = [[V(0, -0.4, 0), 0.52], [V(0, 0.15, 0), 0.4]];
  for (let i = 1; i <= 6; i++) trunk.push([V(0, H * i / 6, 0), 0.32 * (1 - i / 6) + 0.02]);
  limbs.push({ rank: 0, sides: 9, pts: trunk });
  const W = 17;
  for (let i = 0; i < W; i++) { // level tiers of boughs, drooping at the tips
    const t = i / (W - 1), y = 1.5 + Math.pow(t, 0.94) * 11.1 + r() * 0.2, R = 3.35 * Math.pow(1 - t, 0.82) + 0.32, n = Math.round(8 - t * 4), a0 = r() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k + (r() - 0.5) * 0.35) / n * 6.283, L = R * (0.8 + r() * 0.3), up = 0.16 + t * 0.55;
      const b = limb(V(0, y, 0), V(Math.cos(a), up, Math.sin(a)), L, 0.075 * (1.1 - t * 0.7), 0.014, -0.42, r, 4);
      limbs.push({ rank: i % 2 ? 2 : 1, sides: 4, pts: b });
      tips.push({ p: b[0][0].clone(), d: heading(b, 2), s: L * 1.16, droop: 0.22, roll: (r() - 0.5) * 0.5 });
      if (R > 1.1) for (const s of [-1, 1]) tips.push({ p: along(b, 0.42), d: V(Math.cos(a + s * 0.62), up * 0.4 - 0.16, Math.sin(a + s * 0.62)).normalize(), s: L * 0.62, droop: 0.2, roll: (r() - 0.5) * 0.6 });
    }
  }
  tips.push({ p: V(0, 12.4, 0), d: V(0.05, 1, 0), s: 1.3, droop: 0, roll: 0 }, { p: V(0, 12.3, 0), d: V(0, 1, 0.05), s: 1.2, droop: 0, roll: 1.57 });
  return { limbs, tips, mid: V(0, 6, 0), dome: 3 };
}

function woodGeometry({ limbs }, maxRank, thin) {
  const w = new Wood();
  for (const l of limbs) if (l.rank <= maxRank) w.tube(thin && l.pts.length > 3 ? l.pts.filter((_, i, a) => i % 2 === 0 || i === a.length - 1) : l.pts, Math.max(3, Math.round(l.sides * (thin ? 0.5 : 1))));
  return w.geometry();
}

/** Growing list of quads (two triangles each) with a normal and a shade per corner. */
class Cards {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  /** corners from bottom-left anticlockwise; q = atlas cell */
  quad(c, normals, q, shades) {
    const b = this.pos.length / 3, u = (q % 2) * 0.5, v = (q >> 1) * 0.5, e = 0.006;
    c.forEach((p, i) => { this.pos.push(p.x, p.y, p.z); const n = normals[i], s = shades[i]; this.nor.push(n.x, n.y, n.z); this.col.push(...s); });
    this.uv.push(u + e, v + e, u + 0.5 - e, v + e, u + 0.5 - e, v + 0.5 - e, u + e, v + 0.5 - e);
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [k, a, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.setIndex(this.idx);
    return g;
  }
}

/** Foliage at the tips. `per` cards for each tip, `keep` = share of tips used, `size` makes up for fewer cards. */
function leafGeometry(kind, { tips, mid, dome }, per, keep, size, seed) {
  const r = rng(seed), out = new Cards();
  if (kind === 'deodar') {
    tips.forEach((t, i) => {
      if (keep < 1 && i % Math.round(1 / keep)) return;
      const side = UP.clone().cross(t.d).normalize(); if (side.lengthSq() < 0.5) side.set(1, 0, 0);
      side.applyAxisAngle(t.d, t.roll);
      const lift = t.d.clone().cross(side).normalize(), W = t.s * 0.5 * size, L = t.s, q = Math.floor(r() * 4), tone = 0.86 + r() * 0.24;
      let prev = null; // two quads along the bough, so its outer half can droop
      const rows = [0, 0.55, 1].map(k => [t.p.clone().addScaledVector(t.d, L * k).add(V(0, -t.droop * L * k * k, 0)), k]);
      const at = (row, s) => row[0].clone().addScaledVector(side, s * W).add(V(0, -Math.abs(s) * W * 0.22, 0));
      for (const row of rows) {
        if (prev) {
          const c = [at(prev, -1), at(prev, 1), at(row, 1), at(row, -1)], ns = c.map(p => lift.clone().multiplyScalar(lift.y < 0 ? -1 : 1).add(V(p.x, 0, p.z).normalize().multiplyScalar(0.75)).normalize());
          const sh = k => { const v = tone * (0.42 + 0.66 * k); return [v * (0.96 + 0.1 * k), v * (0.98 + 0.08 * k), v]; };
          const b = out.pos.length / 3; out.quad(c, ns, q, [sh(prev[1]), sh(prev[1]), sh(row[1]), sh(row[1])]);
          const v0 = (q >> 1) * 0.5; for (const [i2, k] of [[0, prev[1]], [1, prev[1]], [2, row[1]], [3, row[1]]]) out.uv[(b + i2) * 2 + 1] = v0 + 0.004 + k * 0.492;
        }
        prev = row;
      }
    });
    return out.geometry();
  }
  const R0 = kind === 'chinar' ? 1.0 : 0.62;
  tips.forEach((t, i) => {
    if (keep < 1 && (i * 0.618034) % 1 > keep) return;
    const tone = 0.86 + r() * 0.26, warm = (r() - 0.5) * 0.12;
    for (let k = 0; k < per; k++) {
      // a card near the outside of the tuft, facing roughly outwards from it
      const o = V(r() - 0.5, (r() - 0.42) * 0.85, r() - 0.5).normalize(), p = t.p.clone().addScaledVector(o, t.s * R0 * (0.35 + r() * 0.5));
      const f = o.clone().add(V((r() - 0.5) * 1.5, (r() - 0.5) * 1.1, (r() - 0.5) * 1.5)).normalize(), a = Math.abs(f.y) > 0.95 ? V(1, 0, 0) : UP.clone().cross(f).normalize().applyAxisAngle(f, (r() - 0.5) * 1.4), b = f.clone().cross(a);
      const h = t.s * (kind === 'chinar' ? 0.72 : 0.62) * (0.8 + r() * 0.4) * size;
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => p.clone().addScaledVector(a, x * h).addScaledVector(b, y * h));
      // light rolls over each tuft and over the whole crown; tufts inside and underneath sit in shade
      const ns = c.map(q => q.clone().sub(t.p).normalize().multiplyScalar(0.8).add(q.clone().sub(mid).divide(V(dome, kind === 'chinar' ? 4.2 : 6.5, dome)).multiplyScalar(0.8)).add(V(0, 0.22, 0)).normalize());
      const sh = c.map(q => {
        const e = q.clone().sub(mid).divide(V(dome * 1.15, kind === 'chinar' ? 5 : 6.8, dome * 1.15)), out1 = Math.min(1, e.length()), low = q.clone().sub(t.p).y / t.s;
        const v = tone * Math.max(0.3, 0.34 + 0.52 * out1 * out1 + 0.16 * Math.max(-1, Math.min(1, low)) + 0.13 * e.y);
        return [v * (1 + warm), v, v * (1 - warm)];
      });
      out.quad(c, ns, Math.floor(r() * 4), sh);
    }
  });
  return out.geometry();
}

/** Bare twigs for the cold months: fans growing on from every tip. */
function twigGeometry(kind, { tips, limbs }, per, keep, size, seed) {
  const r = rng(seed), out = new Cards(), wide = kind === 'chinar';
  const ends = [...tips, ...limbs.filter(l => l.rank === 2).map(l => ({ p: along(l.pts, 0.55), d: heading(l.pts, 2), s: wide ? 0.9 : 0.5 }))];
  ends.forEach((t, i) => {
    if (keep < 1 && (i * 0.618034) % 1 > keep) return;
    for (let k = 0; k < per; k++) {
      const d = spread(t.d, 0.15 + r() * (wide ? 0.55 : 0.2), r() * 6.28).add(V(0, wide ? 0.25 : 0.5, 0)).normalize();
      const side = d.clone().cross(V(r() - 0.5, r() - 0.5, r() - 0.5)).normalize(), L = t.s * (wide ? 1.75 : 2.1) * (0.8 + r() * 0.4) * size, w = L * (wide ? 0.5 : 0.32), from = t.p.clone().addScaledVector(d, -0.25 * L);
      const c = [from.clone().addScaledVector(side, -w), from.clone().addScaledVector(side, w), from.clone().addScaledVector(side, w).addScaledVector(d, L), from.clone().addScaledVector(side, -w).addScaledVector(d, L)];
      const n = V(t.p.x, 1.4, t.p.z).normalize().add(V(r() - 0.5, r() * 0.3, r() - 0.5)).normalize(), v = 0.8 + r() * 0.3;
      out.quad(c, [n, n, n, n], Math.floor(r() * 4), [[v, v, v], [v, v, v], [v, v, v], [v, v, v]]);
    }
  });
  return out.geometry();
}

// ---------- materials ----------
export const wind = { time: { value: 0 }, force: { value: 1 } };

/** Sways with the wind, more with height; `flutter` = metres single leaves move. */
function addWind(mat, flutter) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uWind = wind.time; sh.uniforms.uForce = wind.force;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind, uForce;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        { float ph = instanceMatrix[3].x * 0.09 + instanceMatrix[3].z * 0.07, h = max(0.0, position.y - 1.5);
          float gust = 0.65 + 0.35 * sin(uWind * 0.43 + ph * 0.6);
          transformed.xz += uForce * gust * h * h * vec2(0.00075, 0.0005) * (sin(uWind * 1.15 + ph) + 0.35 * sin(uWind * 2.7 + ph * 2.0));
          ${flutter ? `transformed += uForce * gust * ${flutter.toFixed(3)} * sin(uWind * vec3(3.1, 3.9, 2.6) + position.zxy * vec3(2.3, 2.9, 2.1) + ph);` : ''} }
        #endif`);
  };
  mat.customProgramCacheKey = () => 'wind' + flutter + key;
  return mat;
}

/** Leaves: light shines through them, both sides are lit alike, and edges stay soft and full at any distance. */
function addLeaf(mat, glow, smooth) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <alphatest_fragment>', `
        { vec2 px = vMapUv * 1024.0; float lod = 0.5 * log2(max(1.0, max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
          diffuseColor.a *= 1.0 + lod * 0.24; // small mip levels average the gaps in: give the leaves their size back
          ${smooth ? 'diffuseColor.a = clamp((diffuseColor.a - 0.42) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.05) discard;' : 'if (diffuseColor.a < 0.42) discard;'} }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        { vec3 L = directionalLights[0].direction;
          float through = pow(saturate(dot(-geometryViewDir, L)), 5.0) * 0.9 + 0.35 * saturate(0.4 - dot(geometryNormal, L));
          reflectedLight.directDiffuse += ${glow.toFixed(2)} * through * directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.1, 0.55) * RECIPROCAL_PI; }
        #endif`)
      .replace('#include <opaque_fragment>', `gl_FragColor = vec4(outgoingLight, ${smooth ? 'diffuseColor.a' : '1.0'});`);
  };
  mat.customProgramCacheKey = () => 'leaf' + glow + smooth + key;
  return mat;
}

// ---------- the forest ----------
const SEASON = { // leaf colours: each tree gets its own mix of the two (three in autumn)
  spring: { chinar: [0x86b24a, 0x9cbd58], poplar: [0x93bd58, 0xa8c768], deodar: [0x4b774c, 0x5c8854] },
  summer: { chinar: [0x568a38, 0x74a045], poplar: [0x64963f, 0x80a94e], deodar: [0x4f7f50, 0x638f58] },
  autumn: { chinar: [0xb8401a, 0xe0832a, 0xe3a83a], poplar: [0xdba932, 0xecc95a, 0xb9a545], deodar: [0x4c7a4e, 0x5d8755] },
  winter: { chinar: [0x9c8a76, 0xa8967f], poplar: [0xa39684, 0xafa28e], deodar: [0x3d6150, 0x476a56] },
};
SEASON.dry = SEASON.winter;
const VARIANTS = { chinar: 3, poplar: 2, deodar: 2 };
const NEAR = 55, MID = 170;   // metres at which the detail steps down
let trees = [], sets = [], season = 'summer', force = true, leafMats = [], twigMats = [];
const frustum = new THREE.Frustum(), PV = new THREE.Matrix4(), lastPV = new THREE.Matrix4(), ball = new THREE.Sphere();

/**
 * list: [{x, y, z, k: size, seed, kind}]. wrap(mat, snowFrom, snowTo) adds the map's snow and focus effects.
 * low = phones: detail steps down sooner.
 */
export function buildForest(list, scene, { wrap, low = false, smooth = true }) {
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = V(), S = V();
  const cap = {}, twigs = sprayTexture('twigs');
  trees = list.map(t => {
    const h = (t.seed * 7919) % 1000 / 1000, v = (t.seed * 31) % VARIANTS[t.kind], wide = 0.93 + h * 0.14;
    M.compose(P.set(t.x, t.y, t.z), Q.setFromAxisAngle(UP, h * 6.283), S.set(t.k * wide, t.k * (2 - wide) * 1, t.k * wide));
    cap[t.kind + v] = (cap[t.kind + v] ?? 0) + 1;
    return { ...t, h, v, key: t.kind + v, m: M.toArray(), lod: 2, r: t.k * (t.kind === 'chinar' ? 8.2 : 7.6), cy: t.y + t.k * 7 };
  });
  for (const kind of Object.keys(VARIANTS)) {
    const bark = barkTexture(kind);
    const wood = addWind(wrap(new THREE.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 3, roughness: 0.95 }), 0.45, 0.95), 0);
    const map = sprayTexture(kind);
    const leaf = addWind(addLeaf(wrap(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 1, side: THREE.DoubleSide, alphaToCoverage: smooth, envMapIntensity: 0.35 }), kind === 'deodar' ? 0.5 : 0.35, kind === 'deodar' ? 1.25 : 1.0), kind === 'deodar' ? 0.35 : 1.25, smooth), kind === 'deodar' ? 0.02 : 0.045);
    const twig = kind === 'deodar' ? null : addWind(addLeaf(wrap(new THREE.MeshStandardMaterial({ map: twigs, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, alphaToCoverage: smooth, envMapIntensity: 0.6 }), 0.55, 1.6), 0.01, smooth), 0.02);
    leafMats.push(leaf); if (twig) twigMats.push(twig);
    // shadows: plain cut-out materials, seen only by the sun
    const cut = new THREE.MeshBasicMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide }), cutTwig = new THREE.MeshBasicMaterial({ map: twigs, alphaTest: 0.3, side: THREE.DoubleSide }), plain = new THREE.MeshBasicMaterial();
    for (let v = 0; v < VARIANTS[kind]; v++) {
      const n = cap[kind + v] ?? 0; if (!n) continue;
      const g = grow(kind, 101 + v * 977 + kind.length * 13), big = kind === 'chinar', dark = kind === 'deodar', sd = 7 + v * 31;
      const mesh = (geo, mat, colour) => {
        const m = new THREE.InstancedMesh(geo, mat, n);
        m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (colour) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
        scene.add(m); return m;
      };
      const levels = [
        { wood: mesh(woodGeometry(g, 2, false), wood), leaf: mesh(leafGeometry(kind, g, big ? 9 : 5, 1, 1, sd), leaf, true), twig: twig && mesh(twigGeometry(kind, g, big ? 4 : 3, 1, 1, sd), twig, true) },
        { wood: mesh(woodGeometry(g, 1, true), wood), leaf: mesh(leafGeometry(kind, g, big ? 4 : 2, 1, dark ? 1 : 1.42, sd), leaf, true), twig: twig && mesh(twigGeometry(kind, g, 2, 0.8, 1.25, sd), twig, true) },
        { wood: mesh(woodGeometry(g, 0, true), wood), leaf: mesh(leafGeometry(kind, g, big ? 2 : 1, dark ? 0.5 : 0.62, dark ? 1.5 : big ? 2.05 : 2.3, sd), leaf, true), twig: twig && mesh(twigGeometry(kind, g, 1, 0.5, 1.7, sd), twig, true) },
      ];
      // the shadow set holds every tree but draws nothing in the picture itself
      const mine = trees.filter(t => t.key === kind + v), shade = (geo, mat) => {
        const m = new THREE.InstancedMesh(geo, mat, n);
        mine.forEach((t, i) => m.setMatrixAt(i, M.fromArray(t.m)));
        m.computeBoundingSphere(); m.castShadow = true; m.count = 0; m.frustumCulled = false;
        m.onBeforeShadow = () => { m.count = n; }; m.onAfterShadow = () => { m.count = 0; };
        scene.add(m); return m;
      };
      sets.push({ key: kind + v, kind, levels, shadeWood: shade(levels[low ? 2 : 1].wood.geometry, plain), shadeLeaf: shade(levels[low ? 2 : 1].leaf.geometry, cut), shadeTwig: twig && shade(levels[low ? 2 : 1].twig.geometry, cutTwig) });
    }
  }
  low && (lodScale = 0.55);
}
let lodScale = 1;

export function setForestSeason(s) {
  season = s; force = true;
  const bare = s === 'winter' || s === 'dry', a = new THREE.Color(), b = new THREE.Color();
  for (const t of trees) {
    const p = SEASON[s][t.kind], u = (t.h * 7.3) % 1;
    a.set(p[0]).lerp(b.set(p[1]), p.length > 2 ? Math.min(1, u * 1.7) : u);
    if (p.length > 2 && u > 0.6) a.lerp(b.set(p[2]), (u - 0.6) * 2);
    t.c = [a.r, a.g, a.b];
    if (t.kind !== 'deodar' && bare) t.c = [a.r, a.g, a.b];
  }
  for (const q of sets) { if (q.shadeTwig) { q.shadeTwig.visible = bare; q.shadeLeaf.visible = !bare; } }
}

/** Every frame: pick each visible tree's detail and hand the lists to the graphics card. */
export function updateForest(dt, camera) {
  wind.time.value += dt;
  camera.updateMatrixWorld();
  PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  if (!force && PV.equals(lastPV)) return;
  force = false; lastPV.copy(PV); frustum.setFromProjectionMatrix(PV);
  const { x: cx, y: cy, z: cz } = camera.position, bare = season === 'winter' || season === 'dry', n = {};
  for (const t of trees) {
    if (!frustum.intersectsSphere(ball.set(ball.center.set(t.x, t.cy, t.z), t.r))) continue;
    const d = Math.hypot(t.x - cx, t.cy - cy, t.z - cz) / lodScale, edge = 6; // a few metres of slack, so trees don't flicker between levels
    t.lod = d < NEAR + (t.lod === 0 ? edge : 0) ? 0 : d < MID + (t.lod < 2 ? edge * 2 : 0) ? 1 : 2;
    ((n[t.key] ??= [[], [], []])[t.lod]).push(t);
  }
  for (const q of sets) q.levels.forEach((lv, i) => {
    const list = n[q.key]?.[i] ?? [], leafy = lv.twig && bare ? lv.twig : lv.leaf;
    for (const m of [lv.wood, lv.leaf, lv.twig]) {
      if (!m) continue;
      m.visible = list.length > 0 && (m === lv.wood || m === leafy);
      if (!m.visible) { m.count = 0; continue; }
      m.count = list.length;
      const a = m.instanceMatrix.array, c = m.instanceColor?.array;
      list.forEach((t, j) => { a.set(t.m, j * 16); c?.set(t.c, j * 3); });
      m.instanceMatrix.needsUpdate = true; if (c) m.instanceColor.needsUpdate = true;
    }
  });
}
export const forestStats = () => ({ trees: trees.length, drawn: sets.flatMap(q => q.levels.map((l, i) => [q.key, i, l.wood.count, Math.round((l.leaf.geometry.index.count + l.wood.geometry.index.count) / 3)])).filter(x => x[2]) });
