// Every campus building except the Main Faculty Building (mainbuilding.js) is built here from its footprint.
//
// What makes them look like NIT Srinagar rather than generic blocks:
//  - real wall colours and window types per building family (STYLES), read off the campus tour video
//  - whole window bays: each wall gets a whole number of windows, never one cut at a corner
//  - tin roofs that follow the plan: L/U/T-shaped footprints are split into rectangular wings, and each wing gets
//    its own gable or hip running into its neighbour (roofWings), with eaves, fascia and optional dormers
//  - a plinth, pilasters, an entrance on the side facing the nearest path, and a name board
//
// Each building is three meshes at most: walls (textured), roof (tin), details (vertex-coloured). Choose a look in
// pipeline/overrides.json with "style", "front", "gable", "dormers", "shops" and "boards"; see the README.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.js';
import { hash, orientedBox, pointInRing, ringArea } from './geo.js';
import { dormer, faces, ribs } from './mainbuilding.js';

const FLOOR = 3.4, DEEP = 3.5, PITCH = 0.45;

// win: w = width, sill/head = metres above the floor, panes = sashes across, top = height of the small top lights
const STYLES = {
  hostel:   { wall: '#d79482', accent: '#8e4239', trim: '#4d6b69', bay: 3.6, pil: true, win: { w: 1.7, sill: 0.9, head: 2.6, panes: 3, top: 0.4, frame: '#8e4239', sash: '#5d2f2a' } },
  cse:      { wall: '#d98a69', accent: '#8b8984', trim: '#39504b', bay: 3.7, pil: true, hip: true, win: { w: 1.9, sill: 0.95, head: 2.75, panes: 4, top: 0.45, frame: '#f3f0ea', sash: '#f3f0ea' } },
  jhelum:   { wall: '#bd8a78', accent: '#87594c', trim: '#47625f', bay: 3.2, pil: true, hip: true, win: { w: 1.4, sill: 0.9, head: 2.6, panes: 2, top: 0.4, frame: '#a06f60', sash: '#e6dfd3' } },
  white:    { wall: '#ebe7de', accent: '#d3cfc4', trim: '#4a686b', bay: 3.6, pil: true, win: { w: 1.7, sill: 0.9, head: 2.7, panes: 3, top: 0.45, frame: '#f6f4ef', sash: '#5b7f93' } },
  workshop: { wall: '#e0a27c', accent: '#d9d5cb', trim: '#4d6166', bay: 3.9, win: { w: 2.2, sill: 0.95, head: 2.75, panes: 4, top: 0.4, frame: '#eeeae0', sash: '#5c727d' } },
  peach:    { wall: '#e2a77e', accent: '#e9e2d6', trim: '#4a5f63', bay: 3.9, pil: true, win: { w: 2.0, sill: 0.95, head: 2.7, panes: 4, top: 0.45, frame: '#e9e2d6', sash: '#4e6d7e' } },
  slit:     { wall: '#d07f4e', accent: '#e8e0d2', trim: '#4a3a30', bay: 1.35, brick: true, win: { w: 0.55, sill: 0.45, head: 3.05, panes: 1, top: 0, frame: '#eee9df', sash: '#7d8d88' } },
  prefab:   { wall: '#e8e1ce', accent: '#cfc7b2', trim: '#3f5c55', bay: 3.4, panels: true, win: { w: 1.5, sill: 0.95, head: 2.35, panes: 2, top: 0, frame: '#5a3626', sash: '#5a3626' } },
  clinic:   { wall: '#eef0ef', accent: '#dfe3e4', trim: '#5d7f92', bay: 3.8, win: { w: 1.6, sill: 0.8, head: 2.7, panes: 4, top: 0.5, frame: '#f7f8f8', sash: '#d5dbde' } },
  house:    { wall: '#e0b3a0', accent: '#efe8dc', trim: '#e9e3d8', bay: 3.6, hip: true, over: 0.95, win: { w: 1.6, sill: 0.9, head: 2.5, panes: 3, top: 0, frame: '#f2ede3', sash: '#6b4a3a' } },
  hall:     { wall: '#ddd3c1', accent: '#b9785f', trim: '#3d5f57', bay: 5.4, fh: 5, pil: true, win: { w: 1.7, sill: 0.9, head: 4.1, panes: 2, top: 0.6, frame: '#b9785f', sash: '#46545c' } },
  stone:    { wall: '#a89f8a', accent: '#c77f60', trim: '#4a5f63', bay: 3.7, stones: true, hip: true, win: { w: 1.7, sill: 0.95, head: 2.7, panes: 3, top: 0.45, frame: '#efe9dc', sash: '#5d3d2e' } },
  concrete: { wall: '#e2d8c5', accent: '#b5705a', trim: '#cfc6b4', bay: 3.5, slabs: true, win: { w: 1.8, sill: 0.35, head: 2.6, panes: 3, top: 0, frame: '#f1ebdf', sash: '#6f7f86' } },
};

/** The look for a building nobody has configured: judged by name, use and size. */
function styleOf(b) {
  if (STYLES[b.style]) return b.style;
  const n = b.n ?? '';
  if (/Mega Hostel/.test(n)) return 'concrete';
  if (/Jhelum/.test(n)) return 'jhelum';
  if (/Mansar|Manasbal/.test(n)) return 'white';
  if (b.cat === 'hostel' || /Mess/.test(n)) return 'hostel';
  if (/^LH |Prefab|Placement|Computer Labs/.test(n) || (b.h < 5 && b.src === 'imagery')) return 'prefab';
  if (/Health|Physio|Bank|Mosque|Masjid/.test(n)) return 'clinic';
  if (/Auditorium/.test(n)) return 'hall';
  if (b.cat === 'lab') return 'peach';
  if (!n && b.fp < 330) return 'house';
  return b.fp > 330 || b.cat === 'academic' || b.cat === 'library' ? 'white' : 'house';
}

// ---------- materials ----------
const nightMats = [];
export function setCampusNight(n) {
  for (const [m, k] of nightMats) m.emissiveIntensity = n * k;
}

function canvas(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Random rubble masonry: grey-green stones in pale mortar, k pixels per metre. Tiles sideways. */
export function rubble(g, W, H, k, r) {
  const tones = ['#7f8877', '#8d9483', '#747d70', '#99998a', '#878270', '#a09c8a'];
  for (let y = 0, row = 0; y < H; row++) {
    const h = (0.2 + r() * 0.14) * k, n = Math.max(3, Math.round(W / (0.42 * k)));
    const cut = Array.from({ length: n }, (_, i) => (i + (r() - 0.5) * 0.6 + (row % 2) * 0.5) * W / n);
    cut.forEach((x, i) => {
      const e = i + 1 < n ? cut[i + 1] : cut[0] + W, q = 0.035 * k, j = () => (r() - 0.5) * 0.07 * k;
      g.fillStyle = tones[Math.floor(r() * tones.length)];
      const P = [[x + q, y + q + j()], [(x + e) / 2, y + q / 2], [e - q, y + q + j()], [e - q, y + h - q + j()], [x + q, y + h - q + j()]];
      for (const off of [0, -W, W]) { g.beginPath(); for (const [a, b] of P) g.lineTo(a + off, b); g.closePath(); g.fill(); }
    });
    y += h;
  }
}

// Wall UVs count bays (u) and storeys (v). The colour map covers 2 x 1 of them, the lit-window map 8 x 4, so lights
// don't visibly repeat while the detailed map stays small.
const wallCache = new Map();
function wallMaterial(key) {
  if (wallCache.has(key)) return wallCache.get(key);
  const s = STYLES[key], w = s.win, fh = s.fh ?? FLOOR, k = 512 / (2 * s.bay), H = Math.round(fh * k);
  const panes = (x0, put) => { // calls put(x, y, w, h, isTop) in metres for each glass pane of a window
    const gap = 0.07, pw = (w.w - gap * (w.panes + 1)) / w.panes, mid = w.head - w.top;
    for (let i = 0; i < w.panes; i++) {
      const x = x0 + (s.bay - w.w) / 2 + gap + i * (pw + gap);
      put(x, w.sill + 0.08, pw, mid - w.sill - 0.16);
      if (w.top) put(x, mid + 0.02, pw, w.top - 0.09);
    }
  };
  const map = canvas(512, H, g => {
    const r = rng(hash(key) * 1e6 | 1);
    const box = (x, y, bw, bh, c) => { g.fillStyle = c; g.fillRect(x * k, H - (y + bh) * k, bw * k, bh * k); };
    g.fillStyle = s.wall; g.fillRect(0, 0, 512, H);
    for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(60,40,25,0.05)'; g.fillRect(r() * 512, r() * H, 4 + r() * 14, 2 + r() * 4); }
    if (s.brick) for (let y = 0; y < fh; y += 0.085) box(0, y, 2 * s.bay, 0.014, 'rgba(110,55,25,0.35)');
    if (s.stones) rubble(g, 512, H, k, r);
    if (s.panels) for (let x = 0; x < 2 * s.bay; x += s.bay / 4) box(x, 0, 0.025, fh, 'rgba(120,110,90,0.35)');
    for (let i = 0; i < 2; i++) {
      const x0 = i * s.bay, x = x0 + (s.bay - w.w) / 2;
      box(x - 0.1, w.sill - 0.1, w.w + 0.2, w.head - w.sill + 0.2, w.frame);
      box(x, w.sill, w.w, w.head - w.sill, w.sash);
      panes(x0, (px, py, pw, ph) => { box(px, py, pw, ph, '#27323c'); box(px, py + ph * 0.5, pw, ph * 0.5, '#3f4e5b'); });
      box(x - 0.16, w.sill - 0.17, w.w + 0.32, 0.08, s.accent);            // sill
      const g2 = g.createLinearGradient(0, H - w.sill * k, 0, H);             // rain streaks under the sill
      g2.addColorStop(0, 'rgba(70,55,40,0.13)'); g2.addColorStop(1, 'rgba(70,55,40,0)');
      g.fillStyle = g2; g.fillRect(x * k, H - (w.sill - 0.17) * k, w.w * k, (w.sill - 0.17) * k);
    }
    if (!s.panels) box(0, fh - 0.16, 2 * s.bay, 0.16, s.accent);          // slab edge
  });
  map.repeat.set(0.5, 1);
  const lit = canvas(1024, 512, g => {
    const r = rng(77), kx = 1024 / (8 * s.bay), ky = 512 / (4 * fh);
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512);
    for (let f = 0; f < 4; f++) for (let i = 0; i < 8; i++) {
      if (r() > 0.48) continue;
      const a = 0.45 + r() * 0.55;
      g.fillStyle = `rgba(255,${190 + r() * 25 | 0},125,${a})`;
      panes(i * s.bay, (x, y, pw, ph) => g.fillRect(x * kx, 512 - (f * fh + y + ph) * ky, pw * kx, ph * ky));
    }
  });
  lit.repeat.set(1 / 8, 1 / 4);
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: lit, emissive: 0xffb36b, emissiveIntensity: 0, roughness: 0.88 });
  nightMats.push([m, 2.0]);
  wallCache.set(key, m);
  return m;
}

const tin = new Map();
function tinMaterial(rc, addSnow) {
  // satellite colours are darker and hazier than the real paint, hence the gain; quantised so roofs share materials
  const q = rc.map(v => Math.min(235, Math.round(v * 1.35 / 10) * 10)), key = q.join();
  if (!tin.has(key)) {
    const map = ribs.clone();
    map.repeat.set(1.3, 1);
    tin.set(key, addSnow(new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(...q.map(v => v / 255), THREE.SRGBColorSpace), map, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide,
    }), 0.1, 0.45));
  }
  return tin.get(key);
}

// ---------- vertex-coloured detail geometry ----------
class Detail {
  list = [];
  add(geo, colour, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    const c = new THREE.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.list.push(g);
  }
  box(w, h, d, x, y, z, colour, matrix) { this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, matrix); }
}

/** Matrix for a frame at (ox, y, oz): X = (ax, az) along the ground, Y up, Z = X x Y. */
const frameAt = (ox, y, oz, ax, az) => new THREE.Matrix4().set(ax, 0, -az, ox, 0, 1, 0, y, az, 0, ax, oz, 0, 0, 0, 1);

// ---------- roofs ----------
/** Splits an axis-aligned (in its own frame) plan into rectangles, largest first. */
function wings(ring, holes, box) {
  const c = Math.cos(box.ang), s = Math.sin(box.ang);
  const uv = ([x, z]) => [x * c + z * s, -x * s + z * c];
  const R = ring.map(uv), H = holes.map(h => h.map(uv));
  const lines = i => {
    const v = [...R, ...H.flat()].map(p => p[i]).sort((a, b) => a - b), out = [v[0]];
    for (const x of v) if (x - out[out.length - 1] > 0.9) out.push(x);
    out[out.length - 1] = v[v.length - 1];
    return out;
  };
  const U = lines(0), V = lines(1), nu = U.length - 1, nv = V.length - 1;
  const inside = (u, v) => pointInRing(u, v, R) && !H.some(h => pointInRing(u, v, h));
  const free = Array.from({ length: nu }, (_, i) => Array.from({ length: nv }, (_, j) => inside((U[i] + U[i + 1]) / 2, (V[j] + V[j + 1]) / 2)));
  const rects = [];
  for (let n = 0; n < 14; n++) {
    let best = null;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      let jm = nv;
      for (let k = i; k < nu && free[k][j]; k++) {
        let e = j;
        while (e < jm && free[k][e]) e++;
        jm = e;
        const a = (U[k + 1] - U[i]) * (V[jm] - V[j]);
        if (!best || a > best.a) best = { a, i, j, k, jm };
      }
    }
    if (!best || best.a < 4) break;
    for (let i = best.i; i <= best.k; i++) for (let j = best.j; j < best.jm; j++) free[i][j] = false;
    rects.push({ u0: U[best.i], u1: U[best.k + 1], v0: V[best.j], v1: V[best.jm] });
  }
  return { rects, toWorld: (u, v) => [u * c - v * s, u * s + v * c], c, s };
}

/** One wing's roof in its local frame: ridge along X from 0 to L, ridge above z = 0. */
function wingRoof(w, st, out, m) {
  const { L, half, t, j0, j1, jp, jn } = w, over = st.over ?? 0.7, lift = 0.1;
  const hip = st.hip || w.hip, y = z => (half - Math.abs(z)) * t + lift;
  const zp = half + (jp ? 0 : over), zn = -half - (jn ? 0 : over), top = y(0);
  const x0 = j0 ? 0 : -over, x1 = j1 ? L : L + over, inset = Math.min(half, L / 2 - 0.05);
  const r0 = hip && !j0 ? inset : x0, r1 = hip && !j1 ? L - inset : x1;
  const v0 = x0 + w.e0, v1 = x1 - w.e1; // where the eaves stop: a joining wing meets its neighbour along a valley
  const F = [
    [[v0, y(zp), zp], [v1, y(zp), zp], [r1, top, 0], [r0, top, 0]],
    [[v1, y(zn), zn], [v0, y(zn), zn], [r0, top, 0], [r1, top, 0]],
  ];
  const fascia = (len, x, yy, z, ry = 0) => out.detail.add(new THREE.BoxGeometry(len, 0.22, 0.08).rotateY(ry).translate(x, yy - 0.09, z), st.trim, m);
  if (!jp) fascia(v1 - v0, (v0 + v1) / 2, y(zp), zp);
  if (!jn) fascia(v1 - v0, (v0 + v1) / 2, y(zn), zn);
  for (const [joined, x, r, s] of [[j0, x0, r0, -1], [j1, x1, r1, 1]]) {
    if (joined) continue;
    const a = [x, y(zp), zp], b = [x, y(zn), zn];
    if (hip) {
      F.push(s > 0 ? [a, b, [r, top, 0]] : [b, a, [r, top, 0]]);
      fascia(zp - zn, x, y(zp), (zp + zn) / 2, Math.PI / 2);
    } else {
      const wx = s < 0 ? 0 : L; // gable wall and sloping barge boards
      const tri = [[wx, 0, half], [wx, 0, -half], [wx, half * t, 0]];
      out.detail.add(faces([s > 0 ? tri : [tri[1], tri[0], tri[2]]]), st.gableWall ?? st.wall, m);
      for (const z of [zp, zn]) {
        const len = Math.hypot(z, top - y(z)), ang = Math.atan2(top - y(z), Math.abs(z));
        out.detail.add(new THREE.BoxGeometry(0.08, 0.24, len).rotateX(Math.sign(z) * ang).translate(x, (top + y(z)) / 2 - 0.1, z / 2), st.trim, m);
      }
    }
  }
  if (r1 - r0 > 0.5) out.detail.box(r1 - r0, 0.12, 0.34, (r0 + r1) / 2, top + 0.02, 0, st.trim, m); // ridge cap
  out.roof.push(faces(F).applyMatrix4(m));
  if (w.dormers && L > 9) {
    const D = { walls: [], roof: [], frames: [], glass: [] }, a = hip && !j0 ? inset : 0.8, b = hip && !j1 ? L - inset : L - 0.8;
    const n = Math.max(1, Math.round((b - a) / 3.8));
    for (let i = 0; i < n; i++) dormer(a + (i + 0.5) * (b - a) / n, half, 0, t, Math.min(2.4, half * 0.34), D);
    for (const g of D.roof) for (const turn of [0, 1]) out.roof.push(spin(g.clone(), turn, L).applyMatrix4(m));
    for (const [k, col] of [['walls', st.trim], ['frames', '#efeae0'], ['glass', '#2a3540']]) {
      for (const g of D[k]) for (const turn of [0, 1]) out.detail.add(spin(g.clone(), turn, L), col, m);
    }
  }
}
const spin = (g, turn, L) => (turn ? g.translate(-L / 2, 0, 0).rotateY(Math.PI).translate(L / 2, 0, 0) : g);

/** Roofs for a rectilinear plan: big wings first, smaller ones run up to the ridge of the wing they join. */
function roofWings(b, st, eave, box, out) {
  const { rects, toWorld, c, s } = wings(b.p, b.o, box);
  const placed = [];
  let top = 0;
  for (const r of rects) {
    const du = r.u1 - r.u0, dv = r.v1 - r.v0;
    const at = (u, v) => placed.find(q => u > q.u0 && u < q.u1 && v > q.v0 && v < q.v1);
    const um = (r.u0 + r.u1) / 2, vm = (r.v0 + r.v1) / 2;
    const N = { u0: at(r.u0 - 0.6, vm), u1: at(r.u1 + 0.6, vm), v0: at(um, r.v0 - 0.6), v1: at(um, r.v1 + 0.6) };
    // ridge along the longer side, except that a wing runs its ridge into the block it grows out of
    let along = du >= dv ? 'u' : 'v';
    if ((N.v0 || N.v1) && !(N.u0 || N.u1) && dv > du * 0.3) along = 'v';
    if ((N.u0 || N.u1) && !(N.v0 || N.v1) && du > dv * 0.3) along = 'u';
    const half = (along === 'u' ? dv : du) / 2;
    const [lo, hi, a, z] = along === 'u' ? [N.u0, N.u1, 'u0', 'u1'] : [N.v0, N.v1, 'v0', 'v1'];
    let rise = Math.min(half * PITCH, st.maxRise ?? 5.2);
    for (const q of [N.u0, N.u1, N.v0, N.v1]) if (q) rise = Math.min(rise, q.rise - 0.12);
    const e = { ...r };
    const reach = q => (q.along === along ? 0.5 : Math.min(q.half, 14)); // up to the ridge of the wing being joined
    if (lo) e[a] -= reach(lo);
    if (hi) e[z] += reach(hi);
    const L = along === 'u' ? e.u1 - e.u0 : e.v1 - e.v0;
    // local X: +u or +v; local Z = X x up
    const [ox, oz] = along === 'u' ? toWorld(e.u0, vm) : toWorld(um, e.v0);
    const [ax, az] = along === 'u' ? [c, s] : [-s, c];
    const [jp, jn] = along === 'u' ? [N.v1, N.v0] : [N.u0, N.u1];
    const strip = along === 'u' ? N.v0 || N.v1 : N.u0 || N.u1;
    if (half < 2.5 && strip) { leanTo(r, N, st, eave, frameAt(...pick(toWorld(0, 0)), c, s), out); continue; }
    const w = { ...r, along, half, rise, L, t: rise / half, j0: lo, j1: hi, e0: lo ? reach(lo) : 0, e1: hi ? reach(hi) : 0, jp, jn, dormers: b.dormers && half > 3.4, hip: L < half * 2.3 && !lo && !hi };
    wingRoof(w, st, out, frameAt(ox, eave, oz, ax, az));
    placed.push(w);
    top = Math.max(top, rise);
  }
  return top;
}

const pick = ([x, z]) => [x, 0, z];

/** A narrow offset in the plan: a single slope falling away from the wing it leans on (frame: X = u, Z = v). */
function leanTo(r, N, st, eave, m, out) {
  const o = st.over ?? 0.7, hi = eave + 0.3, lo = eave - 0.12, q = N.v0 || N.v1 ? 'v' : 'u', low = !!N[q + '0'];
  const y = v => (low === (v === 1) ? lo : hi); // v = 1 is the far side of the strip along q
  const u0 = r.u0 - (q === 'u' && !low ? o : 0), u1 = r.u1 + (q === 'u' && low ? o : 0);
  const v0 = r.v0 - (q === 'v' && !low ? o : 0), v1 = r.v1 + (q === 'v' && low ? o : 0);
  const Y = (iu, iv) => y(q === 'u' ? iu : iv);
  out.roof.push(faces([[[u0, Y(0, 1), v1], [u1, Y(1, 1), v1], [u1, Y(1, 0), v0], [u0, Y(0, 0), v0]]]).applyMatrix4(m));
}

/** Moves every edge of a ring inwards by d (outwards if negative). */
function inset(ring, d) {
  const sgn = Math.sign(ringArea(ring)), n = ring.length;
  const nor = i => { const [a, b] = [ring[i], ring[(i + 1) % n]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l * sgn, (b[0] - a[0]) / l * sgn]; };
  return ring.map((p, i) => {
    const a = nor((i + n - 1) % n), b = nor(i), k = d / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  });
}

/** Roof for curved or angled plans: every edge slopes inwards to a narrow flat top. */
function roofOffset(b, st, eave, out) {
  const ok = q => q.every((p, i) => {
    const j = (i + 1) % q.length, a = b.p[i], z = b.p[j];
    return (q[j][0] - p[0]) * (z[0] - a[0]) + (q[j][1] - p[1]) * (z[1] - a[1]) > 0;
  });
  let d = 0.5;
  while (d < 7 && ok(inset(b.p, d + 0.25))) d += 0.25;
  const over = st.over ?? 0.7, o = inset(b.p, -over), i = inset(b.p, d), y0 = eave - over * PITCH + 0.1, y1 = eave + d * PITCH + 0.1;
  const F = [], flip = ringArea(b.p) > 0, n = b.p.length;
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n, q = [[o[k][0], y0, o[k][1]], [o[l][0], y0, o[l][1]], [i[l][0], y1, i[l][1]], [i[k][0], y1, i[k][1]]];
    F.push(flip ? [q[1], q[0], q[3], q[2]] : q);
    const L = Math.hypot(o[l][0] - o[k][0], o[l][1] - o[k][1]);
    out.detail.box(L, 0.22, 0.08, L / 2, -0.09, 0, st.trim, frameAt(o[k][0], y0, o[k][1], (o[l][0] - o[k][0]) / L, (o[l][1] - o[k][1]) / L));
  }
  const V = i.map(p => new THREE.Vector2(p[0], p[1]));
  for (const [a, c, e] of THREE.ShapeUtils.triangulateShape(V, [])) {
    const T = [i[a], i[c], i[e]].map(p => [p[0], y1, p[1]]);
    const up = (T[1][0] - T[0][0]) * (T[2][2] - T[0][2]) - (T[1][2] - T[0][2]) * (T[2][0] - T[0][0]) < 0;
    F.push(up ? T : [T[0], T[2], T[1]]);
  }
  out.roof.push(faces(F));
  return d * PITCH;
}

// ---------- the building ----------
let env = null; // {roads: [[x, z]...], others: [ring...], signs: [], named: Map}
export function prepareCampus(data) {
  const camp = data.buildings.filter(b => b.camp), roads = [], named = new Map();
  for (const r of data.roads) {
    if (r.k === 'wall') continue;
    for (let i = 0; i + 1 < r.p.length; i++) {
      const [a, b] = [r.p[i], r.p[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
      for (let k = 0; k <= n; k++) roads.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
  }
  for (const b of camp) if (b.n && (!named.has(b.n) || named.get(b.n).fp < b.fp)) named.set(b.n, b);
  env = { roads, camp, named, signs: [] };
}
const NO_SIGN = /Residence|Hut|Greenhouse|Fountain/;

export function buildCampus(b, scene, addSnow) {
  const st = STYLES[styleOf(b)], fh = st.fh ?? FLOOR;
  const floors = Math.max(1, Math.round((b.h - 0.6) / fh)), H = floors * fh;
  const solid = (x, z) => pointInRing(x, z, b.p) && !b.o.some(h => pointInRing(x, z, h));

  // walls as seen from outside: s = left end, r = direction to the right, n = outward
  const walls = [];
  for (const ring of [b.p, ...b.o]) for (let i = 0; i < ring.length; i++) {
    let s = ring[i], e = ring[(i + 1) % ring.length];
    const L = Math.hypot(e[0] - s[0], e[1] - s[1]);
    if (L < 0.05) continue;
    let r = [(e[0] - s[0]) / L, (e[1] - s[1]) / L], n = [-r[1], r[0]];
    const mx = (s[0] + e[0]) / 2, mz = (s[1] + e[1]) / 2;
    if (solid(mx + n[0] * 0.15, mz + n[1] * 0.15)) { [s, e] = [e, s]; r = [-r[0], -r[1]]; n = [-n[0], -n[1]]; }
    walls.push({ s, e, r, n, L, mx, mz, bays: L < 2 ? 0 : Math.max(1, Math.round(L / st.bay)), outer: ring === b.p });
  }

  const front = pickFront(b, walls);
  // ground floor: level with the ground at the entrance, but never sunk more than ~0.6 m anywhere else
  const g = walls.map(w => heightAt(w.mx + w.n[0], w.mz + w.n[1])).sort((a, c) => a - c);
  const at = front ? heightAt(front.mx + front.n[0], front.mz + front.n[1]) : g[g.length >> 1];
  const base = Math.max(at, g[g.length - 1] - 0.6) + 0.18, eave = base + H;

  const out = { detail: new Detail(), roof: [] }, D = out.detail;
  const pos = [], nor = [], uv = [], r0 = hash(b.id);
  for (const w of walls) {
    const m = frameAt(w.s[0], base, w.s[1], w.r[0], w.r[1]);
    if (w.bays) {
      const off = 2 * Math.floor(r0 * 4 + w.L), P = (p, y) => [p[0], y, p[1]];
      const q = [P(w.s, base), P(w.e, base), P(w.e, eave), P(w.s, base), P(w.e, eave), P(w.s, eave)];
      const t = [[0, 0], [w.bays, 0], [w.bays, floors], [0, 0], [w.bays, floors], [0, floors]];
      q.forEach((p, i) => { pos.push(...p); nor.push(w.n[0], 0, w.n[1]); uv.push(t[i][0] + off, t[i][1]); });
    } else D.add(new THREE.PlaneGeometry(w.L, H).translate(w.L / 2, H / 2, 0), st.wall, m);
    D.box(w.L + 0.2, DEEP + 0.3, 0.2, w.L / 2, (0.3 - DEEP) / 2, 0.02, '#8f897b', m); // plinth, deep enough for slopes
    if (st.pil && w.bays > 1 && w.L > 6) {
      for (let i = 0; i <= w.bays; i++) D.box(0.36, H, 0.24, i * w.L / w.bays, H / 2, 0.04, st.accent, m);
    } else if (w.L > 2) for (const x of [0, w.L]) D.box(0.24, H, 0.24, x, H / 2, 0, st.accent, m);
    if (st.slabs && w.L > 5) for (let f = 1; f <= floors; f++) D.box(w.L, 0.22, 0.5, w.L / 2, f * fh - 0.1, 0.25, st.accent, m);
  }

  // roof
  let rise;
  if (b.roof === 'flat') {
    D.add(flat(b, eave), '#b3ada0');
    for (const w of walls) D.box(w.L, 1.0, 0.18, w.L / 2, H + 0.5, -0.09, st.trim, frameAt(w.s[0], base, w.s[1], w.r[0], w.r[1]));
    for (const w of walls.filter(w => w.outer && w.L > 25)) { // stair heads and water tanks along the long wings
      const m = frameAt(w.s[0], eave, w.s[1], w.r[0], w.r[1]);
      for (const k of [0.25, 0.7]) {
        D.box(5, 2.6, 4, w.L * k, 1.3, -7, st.wall, m); D.box(5.4, 0.18, 4.4, w.L * k, 2.65, -7, '#b3ada0', m);
        for (const x of [4.5, 6.2]) D.add(new THREE.CylinderGeometry(0.65, 0.65, 1.3, 12).translate(w.L * k + x, 0.65, -7), '#1d1f22', m);
      }
    }
    rise = 1;
  } else {
    D.add(flat(b, eave - 0.03), st.trim); // soffit: closes the box under the tin
    const box = orientedBox(b.p), tl = Math.cos(box.ang), ts = Math.sin(box.ang);
    const square = walls.reduce((a, w) => a + (Math.min(Math.abs(w.r[0] * tl + w.r[1] * ts), Math.abs(w.r[0] * ts - w.r[1] * tl)) < 0.15 ? w.L : 0), 0) / walls.reduce((a, w) => a + w.L, 0);
    rise = square > 0.9 ? roofWings(b, st, eave, box, out) : roofOffset(b, st, eave, out);
  }

  if (front && b.walkway) walkway(front, base, out);
  if (front && b.shops) shopfronts(b, front, base);
  else if (front) entrance(b, st, front, base, H, floors, out);
  if (front && b.shops) shopParts(b, front, base, H, D);

  const meshes = [], add = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    m.userData.b = b;
    scene.add(m); meshes.push(m);
  };
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (pos.length) add(wg, wallMaterial(styleOf(b)));
  detailMat ??= addSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), 0.85, 0.99);
  add(mergeGeometries(D.list), detailMat);
  if (out.roof.length) add(mergeGeometries(out.roof), tinMaterial(b.rc ?? [57, 95, 84], addSnow));
  return { meshes, top: eave + rise };
}
let detailMat = null;

function flat(b, y) {
  const s = new THREE.Shape(b.p.map(([x, z]) => new THREE.Vector2(x, -z)));
  s.holes = b.o.map(h => new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, y, 0);
}

/** The wall that gets the door: the one nearest the configured door, or on the configured compass side, otherwise the long wall nearest a road or path. */
function pickFront(b, walls) {
  if (b.fp < 45 && !b.shops) return null;
  const side = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[b.front];
  let best = null;
  for (const w of walls) {
    if (!w.outer || w.L < 3.2) continue;
    if (b.door) {
      const u = Math.max(2, Math.min(w.L - 2, (b.door[0] - w.s[0]) * w.r[0] + (b.door[1] - w.s[1]) * w.r[1]));
      const score = Math.hypot(w.s[0] + w.r[0] * u - b.door[0], w.s[1] + w.r[1] * u - b.door[1]);
      if (!best || score < best.score) best = { ...w, score, doorAt: u };
      continue;
    }
    const x = w.mx + w.n[0] * 2.5, z = w.mz + w.n[1] * 2.5;
    if (env.camp.some(o => o !== b && Math.hypot(o.c[0] - x, o.c[1] - z) < 90 && pointInRing(x, z, o.p))) continue;
    let score;
    if (side) score = (w.n[0] * side[0] + w.n[1] * side[1] > 0.8 ? 0 : 1000) 
      + (b.gable ? Math.hypot(w.mx - b.c[0], w.mz - b.c[1]) * 0.1 - w.L       // a centre bay belongs on the middle of the front
        : -(w.mx * side[0] + w.mz * side[1]) - Math.min(w.L, 20) * 0.2);       // otherwise the part that stands out furthest
    else {
      let d = 60;
      for (const [rx, rz] of env.roads) d = Math.min(d, Math.hypot(rx - x, rz - z));
      score = d - Math.min(w.L, 30) * 0.45;
    }
    if (!best || score < best.score) best = { ...w, score };
  }
  return best;
}

function entrance(b, st, w, base, H, floors, out) {
  const D = out.detail, bays = Math.max(1, w.bays), x = w.doorAt ?? (b.gable ? w.L / 2 : (Math.floor(bays / 2) + 0.5) * w.L / bays);
  const m = frameAt(w.s[0], base, w.s[1], w.r[0], w.r[1]);
  const wide = Math.min(3.4, w.L - 0.4), deep = 2.0;
  let z0 = 0;
  if (b.gable) { // projecting centre bay with its own gable, stair windows stacked above the door
    const gw = Math.min(6.4, w.L * 0.45), h = H + 0.5, pr = 1.0, rise = gw / 2 * 0.62, back = 6;
    D.box(gw, h + DEEP, pr + 0.3, x, (h - DEEP) / 2, (pr - 0.3) / 2, st.wall, m);
    for (const s of [-1, 1]) D.box(0.4, h + DEEP, 0.3, x + s * (gw / 2 - 0.2), (h - DEEP) / 2, pr, st.accent, m);
    D.add(faces([[[x - gw / 2, h, pr], [x + gw / 2, h, pr], [x, h + rise, pr]]]), '#5f6a68', m);
    const o = 0.55, e = gw / 2 + o, ye = h - o * 0.62 + 0.12, yr = h + rise + 0.12;
    out.roof.push(faces([
      [[x + e, ye, pr + o], [x + e, ye, -back], [x, yr, -back], [x, yr, pr + o]],
      [[x - e, ye, -back], [x - e, ye, pr + o], [x, yr, pr + o], [x, yr, -back]],
    ]).applyMatrix4(m));
    for (const s of [-1, 1]) {
      const len = Math.hypot(e, yr - ye), a = Math.atan2(yr - ye, e);
      D.add(new THREE.BoxGeometry(len, 0.26, 0.1).rotateZ(-s * a).translate(x + s * e / 2, (ye + yr) / 2 - 0.1, pr + o), st.trim, m);
      D.box(0.3, h - H + 0.4, back, x + s * (gw / 2 - 0.15), (h + H) / 2 - 0.2, -back / 2, st.wall, m);
    }
    for (let f = 1; f < floors; f++) for (const dy of [0.5, 1.75]) {
      D.box(gw * 0.5, 1.0, 0.08, x, f * FLOOR + dy + 0.5, pr + 0.16, st.win.frame, m);
      for (let i = 0; i < 3; i++) D.box(gw * 0.14, 0.82, 0.06, x + (i - 1) * gw * 0.16, f * FLOOR + dy + 0.5, pr + 0.2, '#2c3843', m);
    }
    z0 = pr + 0.15;
  }
  // door, canopy, steps
  D.box(Math.min(2.7, wide), 2.75, 0.12, x, 1.4, z0 + 0.1, st.win.frame, m);
  for (const s of [-0.52, 0.52]) D.box(0.92, 2.25, 0.08, x + s, 1.2, z0 + 0.17, '#4b2f22', m);
  for (const s of [-0.52, 0.52]) D.box(0.6, 0.9, 0.05, x + s, 1.65, z0 + 0.22, '#33424d', m);
  D.box(wide, 0.28, deep, x, 3.0, z0 + deep / 2, st.accent, m);
  for (const s of [-1, 1]) D.box(0.26, 3.0 + 1.5, 0.26, x + s * (wide / 2 - 0.2), 1.5 - 0.75, z0 + deep - 0.25, st.accent, m);
  D.box(wide + 0.3, DEEP + 0.05, deep + 0.3, x, (0.05 - DEEP) / 2, z0 + deep / 2, '#a39d90', m);
  D.box(wide + 0.3, DEEP - 0.12, deep + 0.8, x, (-0.12 - DEEP) / 2, z0 + deep / 2, '#a39d90', m);
  // name boards
  const own = b.n && !NO_SIGN.test(b.n) && env.named.get(b.n) === b;
  const boards = b.boards ?? (own ? [{ t: b.n }] : []);
  for (const s of boards) {
    const dx = s.dx ?? 0, y = s.dx ? 3.75 : 3.55; // beside the door on the wall, or standing on the porch roof
    env.signs.push({ t: s.t, m: m.clone(), x: x + dx, y, z: s.dx ? 0.22 : z0 + deep + 0.05, max: s.dx ? Math.min(5.2, w.L - 2 * Math.abs(dx) - 0.5) : Math.min(6.5, w.L * 0.8) });
  }
}

/** Covered walkway along the front, as at the Central Workshop: pale ground-floor wall under a concrete ledge on posts, with a rail. */
function walkway(w, base, out) {
  const D = out.detail, m = frameAt(w.s[0], base, w.s[1], w.r[0], w.r[1]), deep = 2.4, n = Math.max(2, Math.round(w.L / 4)), y = FLOOR - 0.15;
  D.box(w.L, 0.95, 0.08, w.L / 2, 0.475, 0.05, '#e9e5d9', m);
  D.box(w.L, 0.55, 0.08, w.L / 2, y - 0.4, 0.05, '#e9e5d9', m);
  D.box(w.L, 0.45, deep, w.L / 2, y, deep / 2, '#d8c9b6', m);
  D.box(w.L, DEEP, deep, w.L / 2, -DEEP / 2 - 0.02, deep / 2, '#a39d90', m);
  for (let i = 0; i <= n; i++) {
    const x = 0.15 + (w.L - 0.3) * i / n;
    D.box(0.26, y, 0.26, x, y / 2, deep - 0.2, '#d6d3ca', m);
    D.box(0.07, 0.55, 0.07, x, y + 0.45, deep - 0.12, '#6d2f28', m);
  }
  for (const h of [0.45, 0.72]) D.box(w.L, 0.07, 0.07, w.L / 2, y + h, deep - 0.12, '#6d2f28', m);
}

// ---------- small shops ----------
/** Where customers stand (life.js): [{x, z, h}]. */
export const counters = [];
const BOARD = ['#a3262a', '#1d6b45', '#213f86', '#8a4b12', '#5b2a78'], AWNING = [['#b8332f', '#efe9dc'], ['#2c7a55', '#efe9dc'], ['#2f62a8', '#efe9dc'], ['#d59a2a', '#efe9dc']];
const shopKind = t => (/copy|print|bind/i.test(t) ? 1 : /tea|canteen|snack|meal|juice|bak/i.test(t) ? 2 : 0);
const inside = []; // painted interiors, one mesh

/** A row of open shops along a front wall; `shops` lists their boards, null = shutter down, "" = open but no board. */
function shopfronts(b, w, base) {
  const n = b.shops.length, sw = w.L / n, m = frameAt(w.s[0], base, w.s[1], w.r[0], w.r[1]);
  b.shops.forEach((t, i) => {
    if (t === null) return;
    const x = (i + 0.5) * sw, ow = sw - 0.5, g = new THREE.PlaneGeometry(ow, 2.3).translate(x, 1.2, 0.13), uv = g.attributes.uv, k = shopKind(t);
    for (let q = 0; q < 4; q++) uv.setX(q, (k + uv.getX(q)) / 3);
    inside.push(g.applyMatrix4(m));
    if (t) env.signs.push({ t, m: m.clone(), x, y: 3.32, z: 0.98, max: sw - 0.3, bg: BOARD[Math.floor(hash(b.id + t) * 97 + i) % BOARD.length] });
    for (const dx of [-0.45, 0.5]) { const p = new THREE.Vector3(x + dx, 0, 1.35).applyMatrix4(m); counters.push({ x: p.x, z: p.z, h: Math.atan2(-w.n[0], -w.n[1]) }); }
  });
}
function shopParts(b, w, base, H, D) {
  const n = b.shops.length, sw = w.L / n, m = frameAt(w.s[0], base, w.s[1], w.r[0], w.r[1]), r = rng(1 + Math.floor(hash(b.id) * 1e6));
  D.box(w.L, H, 0.1, w.L / 2, H / 2, 0.05, '#d9d0bd', m);
  D.box(w.L + 0.1, DEEP, 1.0, w.L / 2, -DEEP / 2 - 0.04, 0.5, '#a39d90', m); // step along the front
  for (let i = 0; i <= n; i++) D.box(0.3, H, 0.42, Math.min(w.L - 0.15, Math.max(0.15, i * sw)), H / 2, 0.2, '#c9bda6', m);
  b.shops.forEach((t, i) => {
    const x = (i + 0.5) * sw, ow = sw - 0.5;
    D.box(sw - 0.1, 0.8, 0.36, x, 2.98, 0.2, '#8d8878', m);
    if (t === null) { for (let y = 0.1; y < 2.5; y += 0.14) D.box(ow, 0.11, 0.06, x, y, 0.16, '#8c9398', m); return; }
    D.box(ow, 0.24, 0.3, x, 2.44, 0.26, '#8c9398', m); // rolled-up shutter
    if (t) D.box(Math.min(sw - 0.4, 4), 0.06, 0.7, x, 3.3, 0.6, '#5f6468', m); // bracket of the board on the roof edge
    D.box(ow * 0.72, 0.9, 0.5, x - ow * 0.14, 0.45, 0.45, ['#7a5236', '#d8dadb', '#8f979c'][shopKind(t)], m);
    D.box(ow * 0.74, 0.04, 0.56, x - ow * 0.14, 0.92, 0.45, '#e6e0d2', m);
    for (let q = 0; q < 6; q++) D.box(0.13 + r() * 0.1, 0.12 + r() * 0.22, 0.16, x - ow * 0.46 + q * ow * 0.125, 1.04, 0.42, ['#c8402f', '#e2b23a', '#f1ede2', '#3b7fb5', '#4f9a4d', '#d9772b'][Math.floor(r() * 6)], m);
    const c = AWNING[Math.floor(hash(t + b.id) * 4)], k = Math.round((sw - 0.2) / 0.36), aw = (sw - 0.2) / k; // striped awning
    for (let q = 0; q < k; q++) D.box(aw, 0.03, 1.3, 0, 0, 0, c[q % 2], m.clone().multiply(new THREE.Matrix4().makeRotationX(0.3).setPosition(x - (sw - 0.2) / 2 + (q + 0.5) * aw, 2.4, 1.02)));
  });
}
function finishShops(scene) {
  if (!inside.length) return;
  const r = rng(4177), GOODS = ['#c8402f', '#e2b23a', '#f1ede2', '#3b7fb5', '#4f9a4d', '#d9772b', '#8b4fa0', '#e87fa0'];
  const map = canvas(1536, 512, g => {
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    for (let k = 0; k < 3; k++) {
      const X = k * 512, l = g.createLinearGradient(0, 0, 0, 512);
      l.addColorStop(0, '#7a6a52'); l.addColorStop(1, '#2b251f'); R(X, 0, 512, 512, l);
      if (k === 0) for (let s = 0; s < 5; s++) { // shelves of packets and jars
        for (let x = 14; x < 480;) { const w = 14 + r() * 26, h = 34 + r() * 34; R(X + x, 88 + s * 84 - h, w, h, GOODS[Math.floor(r() * 8)]); R(X + x + 3, 88 + s * 84 - h * 0.6, w - 6, h * 0.25, 'rgba(255,255,255,0.55)'); x += w + 3; }
        R(X, 88 + s * 84, 512, 8, '#a98a5e');
      }
      if (k === 1) { // photocopiers, reams of paper, files
        for (let s = 0; s < 2; s++) { for (let x = 10; x < 490; x += 17) R(X + x, 34 + s * 84 + r() * 8, 14, 52, ['#2f5f9a', '#b8433a', '#e9e4d6', '#3f7f58', '#d8a93a'][Math.floor(r() * 5)]); R(X, 90 + s * 84, 512, 8, '#a9a296'); }
        for (const x of [40, 285]) { R(X + x, 262, 190, 230, '#d5d8da'); R(X + x - 8, 238, 206, 30, '#5d646b'); R(X + x + 14, 300, 162, 10, '#6d747a'); for (let q = 0; q < 3; q++) R(X + x + 14, 340 + q * 46, 162, 38, '#b9bec2'); R(X + x + 132, 214, 60, 26, '#2f3a44'); R(X + x + 138, 219, 34, 14, '#7fd0c0'); R(X + x + 20, 226, 90, 12, '#fbfbf7'); }
      }
      if (k === 2) { // kitchen: jars, samovar, pans on the stove
        for (let s = 0; s < 2; s++) { for (let x = 16; x < 480; x += 40) { R(X + x, 30 + s * 84, 28, 54, ['#d9a55a', '#c98440', '#efe2c0', '#a85c2c'][Math.floor(r() * 4)]); R(X + x, 24 + s * 84, 28, 9, '#c9352c'); } R(X, 86 + s * 84, 512, 8, '#a98a5e'); }
        R(X, 372, 512, 20, '#b9bec2'); R(X, 392, 512, 120, '#6a6f73');
        g.fillStyle = '#c07f3a'; g.beginPath(); g.ellipse(X + 110, 306, 42, 62, 0, 0, 7); g.fill(); R(X + 96, 222, 28, 40, '#a9692c');
        for (const x of [250, 390]) { R(X + x - 52, 326, 104, 46, '#3b3f43'); R(X + x - 60, 320, 120, 9, '#83898d'); }
      }
      R(X + 150, 6, 212, 10, '#fffbe8'); // tube light
      const v = g.createRadialGradient(X + 256, 200, 120, X + 256, 256, 380); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)'); R(X, 0, 512, 512, v);
    }
  });
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffe2b8, emissiveIntensity: 0, roughness: 0.9 });
  nightMats.push([mat, 1.1]);
  const mesh = new THREE.Mesh(mergeGeometries(inside), mat);
  mesh.receiveShadow = true; scene.add(mesh);
}

/** All name boards share one texture and one mesh. */
export function finishCampus(scene) {
  finishShops(scene);
  const S = env.signs, row = 64, W = 1024;
  if (!S.length) return;
  const map = canvas(W, row * S.length, g => {
    g.textBaseline = 'middle'; g.textAlign = 'center';
    S.forEach((s, i) => {
      const t = s.t.toUpperCase();
      g.font = '700 34px Georgia, "Times New Roman", serif';
      s.px = Math.min(W, g.measureText(t).width + 48);
      g.fillStyle = s.bg ?? '#213f86'; g.fillRect(0, i * row, W, row);
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3; g.strokeRect(4, i * row + 5, s.px - 8, row - 10);
      g.fillStyle = '#f5f7fa'; g.fillText(t, s.px / 2, i * row + row / 2 + 2, W - 30);
    });
  });
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const geos = S.map((s, i) => {
    let h = 0.8, w = h * s.px / row;
    if (w > s.max) { h *= s.max / w; w = s.max; }
    const g = new THREE.PlaneGeometry(w, h).translate(s.x, s.y, s.z), uv = g.attributes.uv, n = S.length;
    for (let k = 0; k < 4; k++) uv.setXY(k, uv.getX(k) * s.px / W, 1 - (i + 1 - uv.getY(k)) / n);
    return g.applyMatrix4(s.m);
  });
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
  nightMats.push([m, 0.4]);
  scene.add(new THREE.Mesh(mergeGeometries(geos), m));
}
