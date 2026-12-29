// The Main Faculty Building and the Administrative Block wing joined to it, modelled by hand.
//
// Proportions come from three places: the OSM footprint (position, length, width), satellite imagery (ridge lines,
// 14 dormers either side of the central cross-gable) and front photographs on Wikimedia Commons (storey heights,
// window bays, entrance frame, department boards). The photos were only looked at; no image is included here.
//
// Local frame per block: +X runs south along the building, +Y up, +Z faces west (the fountain side).
// Switched on from pipeline/overrides.json: buildings -> w361692007 -> "detail": "main-faculty".
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.js';

// Main block: centre of its north wall, centre of its south wall (metres, campus coordinates), half width
const MAIN = { a: [-169.85, -117.98], b: [-181.28, -2.16], half: 10.48, eave: 10.6, ridge: 15.3, bay: 3.72, bays: 14 };
const ADMIN = { a: [-207.41, -20.5], b: [-211.98, 28.54], half: 7.98, eave: 7.3, ridge: 11.1, bays: 13 };
const GABLE = { half: 5.9, spring: 12.1, apex: 16.3, out: 1.0 }; // entrance cross-gable; `out` = projection from the wall

const DEEP = 3.5; // how far foundations reach below the ground floor, so sloping ground never shows a gap
const C = {
  white: 0xe6e0d5, brick: '#c4705a', terracotta: 0xbd694b, wood: 0x5b2e20, trim: 0x44585f, stone: 0x8d8778,
  navy: '#1f3f86', teal: '#2f7f9c',
};

const nightMats = [];
/** 0 = day … 1 = night: lit windows. */
export function setMainBuildingNight(n) {
  for (const [m, k] of nightMats) m.emissiveIntensity = n * k;
}

// ---------- drawn textures ----------
function tex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/**
 * Seven window bays, full wall height, drawn to scale. Returns colour + emissive maps.
 * style 'main': white wall, brick-pink panels, white sashes. style 'admin': pebbledash, terracotta surrounds, blue sashes.
 */
function facade(style, bayW, wallH, floors) {
  const W = 2048, H = Math.round(W / (7 * bayW) * wallH), k = W / (7 * bayW);
  const main = style === 'main';
  const pitch = 3.5;
  const windows = []; // [x, y, w, h] in px, reused for the emissive map
  const map = tex(W, H, (g) => {
    const r = rng(7);
    const Y = m => H - m * k; // metres above ground -> canvas y
    const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x * k, Y(y + h), w * k, h * k); };
    g.fillStyle = '#e6e0d5'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(120,110,95,${r() * 0.07})`; g.fillRect(r() * W, r() * H, 3 + r() * 9, 2); }
    for (let f = 0; f < floors; f++) for (let b = 0; b < 7; b++) {
      const x = b * bayW, y = f * pitch, top = Math.min(3.35, wallH - y - 0.1);
      // infill panel between the pilasters, from sill to window head
      box(x + 0.2, y + 0.92, bayW - 0.4, top - 0.92, main ? C.brick : '#948d7c');
      if (main) {
        for (let yy = y + 0.95; yy < y + top; yy += 0.09) box(x + 0.2, yy, bayW - 0.4, 0.012, 'rgba(90,40,30,0.28)');
      } else {
        for (let i = 0; i < 260; i++) { // pebbledash
          const v = 110 + r() * 95 | 0;
          g.fillStyle = `rgb(${v},${v - 6},${v - 22})`;
          g.fillRect((x + 0.2 + r() * (bayW - 0.4)) * k, Y(y + 0.92 + r() * (top - 0.92)), 3, 3);
        }
      }
      // window unit: row of small top lights over tall sashes
      const ww = 1.75, wx = x + (bayW - ww) / 2, frame = main ? '#f1eee7' : '#bd7354', sash = main ? '#f1eee7' : '#4e7690';
      box(wx - 0.1, y + 0.92, ww + 0.2, top - 0.92, frame);
      const tl = 0.5, panes = main ? 4 : 3, gap = 0.07, pw = (ww - gap * (panes + 1)) / panes;
      for (let i = 0; i < panes; i++) {
        const px = wx + gap + i * (pw + gap), y1 = y + 1.02, h1 = top - 0.92 - tl - 0.42, y2 = y + top - tl - 0.08;
        box(px - 0.03, y1 - 0.03, pw + 0.06, h1 + 0.06, sash);
        for (const [py, ph] of [[y1, h1], [y2, tl]]) {
          box(px, py, pw, ph, '#27313b');
          box(px, py + ph * 0.55, pw, ph * 0.45, '#3d4a57');
          windows.push([px * k, Y(py + ph), pw * k, ph * k, b * 10 + f]);
        }
        box(px, y1 + h1 / 2 - 0.02, pw, 0.04, sash);
      }
      box(x, y + top + 0.02, bayW, 0.09, main ? '#cfc8ba' : '#bd7354'); // string courses
      box(x, y + 0.82, bayW, 0.1, main ? '#cfc8ba' : '#bd7354');
    }
  });
  const emissiveMap = tex(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const lit = {}, r = rng(31);
    for (const [x, y, w, h, id] of windows) {
      lit[id] ??= r() < 0.5 ? 0.45 + r() * 0.55 : 0; // whole windows are lit or dark, never single panes
      if (lit[id]) { g.fillStyle = `rgba(255,196,128,${lit[id]})`; g.fillRect(x, y, w, h); }
    }
  });
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffb36b, emissiveIntensity: 0, roughness: 0.85 });
  nightMats.push([m, 2.2]);
  return m;
}

const boards = tex(256, 256, (g, w, h) => { // timber cladding: vertical boards, 8 per repeat
  const r = rng(17);
  for (let i = 0; i < 8; i++) {
    const v = 0.8 + r() * 0.4;
    g.fillStyle = `rgb(${104 * v | 0},${54 * v | 0},${38 * v | 0})`;
    g.fillRect(i * w / 8, 0, w / 8, h);
    g.fillStyle = 'rgba(20,8,4,0.55)'; g.fillRect(i * w / 8, 0, 2, h);
  }
  for (let i = 0; i < 160; i++) { g.fillStyle = 'rgba(30,12,6,0.12)'; g.fillRect(r() * w, r() * h, 1, 20 + r() * 60); }
});

const lattice = tex(256, 256, (g, w, h) => { // dark glazed screen behind slim timber bars; one repeat = one bay x one storey
  g.fillStyle = '#17120f'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#231c18'; g.fillRect(0, 0, w, h * 0.22);
  g.fillStyle = '#4a3024';
  for (let i = 0; i <= 16; i++) g.fillRect(i * w / 16 - 2, h * 0.22, 4, h);
  g.fillRect(0, h * 0.2, w, 7); g.fillRect(0, h * 0.62, w, 5); g.fillRect(0, h - 8, w, 8);
});

const latticeGlow = tex(256, 256, (g, w, h) => { // night: warm hall light behind the bars, brighter near the ceiling
  const gr = g.createLinearGradient(0, h * 0.2, 0, h);
  gr.addColorStop(0, '#d9a066'); gr.addColorStop(1, '#6e4a2a');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#120a06';
  for (let i = 0; i <= 16; i++) g.fillRect(i * w / 16 - 2, h * 0.22, 4, h);
  g.fillRect(0, 0, w, h * 0.23); g.fillRect(0, h * 0.62, w, 5); g.fillRect(0, h - 8, w, 8);
});

export const ribs = tex(64, 8, (g, w, h) => { // corrugated tin, light so the material colour tints it
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, '#d9d9d9'); gr.addColorStop(0.42, '#ffffff'); gr.addColorStop(0.5, '#a9a9a9'); gr.addColorStop(0.58, '#ffffff'); gr.addColorStop(1, '#d9d9d9');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

function signMaterial(lines, bg, w, h, ink = '#f4f6f8') {
  const map = tex(512, Math.round(512 * h / w), (g, W, H) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 4; g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, i) => {
      let size = H / lines.length * 0.62;
      do { g.font = `700 ${size}px Georgia, 'Times New Roman', serif`; size -= 2; } while (g.measureText(t).width > W - 50);
      g.fillText(t, W / 2, H * (i + 0.5) / lines.length + (lines.length > 1 ? (i ? -4 : 6) : 2));
    });
  });
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
  nightMats.push([m, 0.35]);
  return m;
}

// ---------- geometry helpers (local frame) ----------
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();

/** Triangles/quads from points; quads are [a, b, c, d] counter-clockwise from outside. UV = metres (scaled by the caller's texture repeat). */
export function faces(list) {
  const pos = [], uv = [];
  for (const f of list) {
    const p = f.map(a => new THREE.Vector3(...a));
    const e1 = p[1].clone().sub(p[0]).normalize();
    const n = e1.clone().cross(p[2].clone().sub(p[0])).normalize(), e2 = n.clone().cross(e1);
    const T = i => { const d = p[i].clone().sub(p[0]); pos.push(p[i].x, p[i].y, p[i].z); uv.push(d.dot(e1), d.dot(e2)); };
    [0, 1, 2].forEach(T);
    if (p.length === 4) [0, 2, 3].forEach(T);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Gabled roof with its ridge along X, plus the fascia and barge boards round its edge. */
function gableRoof(x0, x1, half, eave, ridge, { over = 0.9, end = 0.6, end0 = end, end1 = end, trim = 0.26 } = {}) {
  const t = (ridge - eave) / half, z = half + over, y = eave - over * t, a = x0 - end0, b = x1 + end1;
  const lift = 0.14;
  const roof = faces([
    [[a, y + lift, z], [b, y + lift, z], [b, ridge + lift, 0], [a, ridge + lift, 0]],
    [[b, y + lift, -z], [a, y + lift, -z], [a, ridge + lift, 0], [b, ridge + lift, 0]],
  ]);
  const parts = [box(b - a, trim, 0.1, (a + b) / 2, y + lift - trim / 2, z), box(b - a, trim, 0.1, (a + b) / 2, y + lift - trim / 2, -z)];
  const L = Math.hypot(z, ridge - y), ang = Math.atan2(ridge - y, z);
  for (const [x, e] of [[a, end0], [b, end1]]) for (const s of e > 0 ? [1, -1] : []) { // no barge board where the roof runs on
    parts.push(new THREE.BoxGeometry(0.1, trim, L).rotateX(s * ang).translate(x, (y + ridge) / 2 + lift - trim / 2, s * z / 2).toNonIndexed());
  }
  return { roof, trim: mergeGeometries(parts) };
}

/** Attic dormer facing +Z at (x, z = front) on a roof slope falling from the ridge (z = 0) to the eave (z = half). */
export function dormer(x, half, eave, tan, inset, out) {
  const w = 1.0, front = half - inset, yb = eave + inset * tan - 0.1, wallH = 1.0, rise = 0.72, ov = 0.42;
  const ye = yb + wallH, yr = ye + rise + 0.1, zr = half - (yr - eave) / tan;
  const yo = ye - ov * rise / w, zo = half - (yo - eave) / tan; // roof edge, a little wider than the walls
  const f = front + 0.35;
  out.walls.push(faces([
    [[x - w, yb, front], [x + w, yb, front], [x + w, ye, front], [x - w, ye, front]],
    [[x - w, ye, front], [x + w, ye, front], [x, ye + rise, front]],
    [[x + w, yb, front], [x + w, ye, half - (ye - eave) / tan], [x + w, ye, front]],
    [[x - w, yb, front], [x - w, ye, front], [x - w, ye, half - (ye - eave) / tan]],
  ]));
  out.roof.push(faces([
    [[x + w + ov, yo, f], [x + w + ov, yo, zo], [x, yr, zr], [x, yr, f]],
    [[x - w - ov, yo, zo], [x - w - ov, yo, f], [x, yr, f], [x, yr, zr]],
  ]));
  const L = Math.hypot(w + ov, yr - yo), a = Math.atan2(yr - yo, w + ov);
  for (const s of [1, -1]) {
    out.walls.push(new THREE.BoxGeometry(L, 0.16, 0.07).rotateZ(-s * a).translate(x + s * (w + ov) / 2, (yo + yr) / 2 - 0.08, f).toNonIndexed());
  }
  out.frames.push(box(1.62, 0.8, 0.06, x, yb + 0.52, front + 0.02));
  for (let i = 0; i < 3; i++) out.glass.push(box(0.42, 0.62, 0.05, x + (i - 1) * 0.5, yb + 0.52, front + 0.05));
}

/** One wall facing +Z with the facade texture: `n` bays starting at x0. */
function wall(x0, len, h, z, n) {
  const g = new THREE.PlaneGeometry(len, h).translate(x0 + len / 2, h / 2, z);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * n / 7);
  return g.toNonIndexed();
}

// ---------- assembly ----------
/** Builds both blocks at the footprint's ground level; returns {meshes, top}. */
export function buildMainFaculty(b, scene, { addSnow, roofColour }) {
  const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
  const tinMap = ribs.clone(); tinMap.repeat.set(1.6, 1); // a rib every ~0.6 m
  const boardMap = boards.clone(); boardMap.repeat.set(0.7, 0.35);
  const M = {
    roof: addSnow(std(roofColour, { map: tinMap, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide }), 0.1, 0.45),
    trim: addSnow(std(C.trim, { side: THREE.DoubleSide }), 0.85, 0.99),
    white: addSnow(std(C.white), 0.9, 1), terracotta: addSnow(std(C.terracotta), 0.9, 1),
    wood: std(0xffffff, { map: boardMap, side: THREE.DoubleSide }), stone: std(C.stone, { roughness: 1 }),
    slab: addSnow(std(0xa9a39a)), dark: std(0x1c1a19, { roughness: 0.4 }),
    glass: std(0x2a3540, { roughness: 0.15, emissive: 0xffb36b, emissiveIntensity: 0 }),
    lattice: std(0xffffff, { map: lattice, emissive: 0xffc58a, emissiveMap: latticeGlow, emissiveIntensity: 0, roughness: 0.6 }),
  };
  nightMats.push([M.glass, 0.7], [M.lattice, 0.9]);
  const meshes = [];

  let top = -Infinity;
  const block = ({ a, b: e, half, ridge }) => {
    const L = Math.hypot(e[0] - a[0], e[1] - a[1]), ux = (e[0] - a[0]) / L, uz = (e[1] - a[1]) / L;
    // Ground floor sits just above the highest ground along the front; the plinth runs DEEP metres further down.
    let base = -Infinity;
    for (let u = 0; u <= L; u += 4) base = Math.max(base, heightAt(a[0] + ux * u - uz * (half + 1), a[1] + uz * u + ux * (half + 1)) + 0.15);
    top = Math.max(top, base + ridge);
    const grp = new THREE.Group();
    grp.matrixAutoUpdate = false;
    // columns: local X = along (south), Y = up, Z = X x Y (west)
    grp.matrix.set(ux, 0, -uz, a[0], 0, 1, 0, base, uz, 0, ux, a[1], 0, 0, 0, 1);
    scene.add(grp);
    const add = (geos, mat, shadow = true) => {
      const g = Array.isArray(geos) ? mergeGeometries(geos) : geos;
      const m = new THREE.Mesh(g, mat);
      m.castShadow = shadow; m.receiveShadow = true;
      m.userData.b = b;
      grp.add(m); meshes.push(m);
      return m;
    };
    return { L, add, base };
  };

  // ===== Main Faculty Building =====
  {
    const { L, add } = block(MAIN);
    const { half, eave, ridge, bay, bays } = MAIN, tan = (ridge - eave) / half;
    const wing = bays * bay, mid = L / 2, g0 = mid - GABLE.half - 0.2, g1 = mid + GABLE.half + 0.2;
    const x0N = g0 - wing, x0S = g1; // first bay of each wing; the ends are closed by corner piers
    const fac = facade('main', bay, eave, 3);

    // walls: textured skins on a plain core
    const E = 0.02;
    add([wall(x0N, wing, eave, half + E, bays), wall(x0S, wing, eave, half + E, bays)], fac);
    const rear = [wall(x0N, wing, eave, 0, bays), wall(x0S, wing, eave, 0, bays)]
      .map(g => g.translate(-mid, 0, 0).rotateY(Math.PI).translate(mid, 0, -half - E));
    add(rear, fac);
    // gable-end walls: five bays each
    const ends = [-1, 1].map(s => wall(-half + 0.4, 2 * half - 0.8, eave, 0, 5).rotateY(s * Math.PI / 2).translate(s < 0 ? -E : L + E, 0, 0));
    add(ends, fac);
    add([box(L, eave, 2 * half, mid, eave / 2, 0)], M.white);
    add([box(L + 0.3, DEEP + 0.35, 2 * half + 0.3, mid, (0.35 - DEEP) / 2, 0)], M.stone); // plinth

    // pilasters at every bay line, both long sides, and the corner piers
    const pil = [];
    for (const z of [half, -half]) {
      for (const s of [x0N, x0S]) for (let i = 0; i <= bays; i++) pil.push(box(0.42, eave + 0.6, 0.36, s + i * bay, eave / 2 - 0.3, z));
    }
    for (const x of [0, L]) for (const z of [half, -half]) pil.push(box(0.7, eave + 0.6, 0.7, x, eave / 2 - 0.3, z));
    add(pil, M.white);

    // roof, gable triangles, dormers
    // the main roof is pulled back behind the entrance gable, so its eave doesn't run across the front
    const rN = gableRoof(0, g0, half, eave, ridge, { end1: 0 }), rS = gableRoof(g1, L, half, eave, ridge, { end0: 0 });
    const rMid = gableRoof(g0, g1, half, eave, ridge, { over: -0.5, end: 0 });
    const cross = gableRoof(-half - GABLE.out - 0.2, half + GABLE.out + 0.2, GABLE.half, GABLE.spring, GABLE.apex, { over: 0.95, end: 0.7, trim: 0.34 });
    const turn = g => g.rotateY(Math.PI / 2).translate(mid, 0, 0);
    const D = { walls: [], roof: [], frames: [], glass: [] };
    for (const s of [x0N, x0S]) for (let i = 0; i < bays; i++) dormer(s + (i + 0.5) * bay, half, eave, tan, 2.5, D);
    const both = list => list.flatMap(g => [g, g.clone().translate(-mid, 0, 0).rotateY(Math.PI).translate(mid, 0, 0)]);
    add([rN.roof, rS.roof, rMid.roof, turn(cross.roof), ...both(D.roof)], M.roof);
    add([rN.trim, rS.trim, turn(cross.trim), ...both(D.walls)], M.trim);
    add(both(D.frames), M.white, false);
    add(both(D.glass), M.glass, false);
    add(faces([
      [[0, eave, -half], [0, eave, half], [0, ridge, 0]],
      [[L, eave, half], [L, eave, -half], [L, ridge, 0]],
    ]), M.wood);

    // entrance: terracotta frame, three bays of dark screens, timber gable above. Same composition on the garden side.
    const G = { terra: [], wood: [], screen: [], slits: [], side: [] };
    const zf = half + GABLE.out, tg = (GABLE.apex - GABLE.spring) / GABLE.half, posts = [-5.65, -1.9, 1.9, 5.65];
    const under = x => GABLE.apex - Math.abs(x) * tg - 0.12;
    for (const x of posts) { const h = under(x); G.terra.push(box(0.46, h + 0.6, 0.55, mid + x, h / 2 - 0.3, zf - 0.05)); }
    for (const [y, h] of [[6.75, 0.3], [3.2, 0.5]]) G.terra.push(box(11.3, h, 0.42, mid, y, zf - 0.08));
    for (const x of [-5.1, -2.5, -1.3, 1.3, 2.5, 5.1]) G.terra.push(box(0.75, 0.62, 0.4, mid + x, 10.05, zf - 0.08)); // corbel stubs
    G.side.push(box(11.5, 10, GABLE.out - 0.45, mid, 5, half + (GABLE.out - 0.45) / 2));
    for (let i = 0; i < 3; i++) for (const y of [0, 3.35, 6.8]) {
      G.screen.push(new THREE.PlaneGeometry(3.6, 3.4).translate(mid + (i - 1) * 3.77, y + 1.7, zf - 0.4).toNonIndexed());
    }
    const shape = new THREE.Shape([[-5.8, 9.95], [5.8, 9.95], [5.8, under(5.8)], [0, GABLE.apex - 0.1], [-5.8, under(5.8)]].map(p => new THREE.Vector2(...p)));
    G.wood.push(new THREE.ExtrudeGeometry(shape, { depth: GABLE.out + 0.1, bevelEnabled: false }).translate(mid, 0, half - 0.35));
    for (const x of posts.slice(1, 3)) for (const s of [-0.62, 0.62]) for (const y of [11.2, 12.4]) G.slits.push(box(0.3, 0.8, 0.05, mid + x + s, y, half + GABLE.out - 0.24));
    add(both(G.terra), M.terracotta);
    add([...both(G.wood), box(11.6, 2.1, 2 * half - 0.8, mid, 11.05, 0)], M.wood); // box = cheeks of the gable above the main eave
    add(both(G.screen), M.lattice, false);
    add(both(G.slits), M.glass, false);
    add(both(G.side), M.dark);

    // porch on the fountain side: deep terracotta slab on four columns, two steps
    const porch = [box(13.4, 0.85, 2.7, mid, 3.05, zf + 1.05)];
    for (const x of [-6.2, -1.9, 1.9, 6.2]) porch.push(box(0.5, 3.4, 0.5, mid + x, 1.0, zf + 1.95));
    add(porch, M.terracotta);
    add([box(13.6, DEEP + 0.25, 2.9, mid, (0.25 - DEEP) / 2, zf + 1.1), box(14.2, DEEP + 0.1, 3.7, mid, (0.1 - DEEP) / 2, zf + 1.3)], M.slab);

    // boards, placed in the bays where the photographs show them (k = bays counted from the entrance)
    const board = (lines, bg, w, h, x, y, z) => add(new THREE.PlaneGeometry(w, h).translate(x, y, z), signMaterial(lines, bg, w, h), false);
    board(['MAIN FACULTY', 'BLOCK'], C.navy, 3.3, 1.45, mid, 9.95, zf + 0.2);
    const north = k => g0 - (k - 0.5) * bay, south = k => g1 + (k - 0.5) * bay, bw = bay - 0.5, zb = half + 0.12;
    for (const [t, bg, x, y] of [
      ['DEPARTMENT OF', C.teal, north(5), 7.38], ['PHYSICS', C.teal, north(4), 7.38],
      ['DEPARTMENT OF', C.teal, north(7), 3.88], ['CHEMISTRY', C.teal, north(6), 3.88],
      ['DEPARTMENT OF', C.teal, south(6), 7.38], ['MATHEMATICS', C.teal, south(7), 7.38],
      ['CIVIL', C.navy, south(5), 3.88], ['ENGG.', C.navy, south(6), 3.88], ['DEPARTMENT', C.navy, south(7), 3.88],
    ]) board([t], bg, bw, 0.8, x, y, zb);
  }

  // ===== Administrative Block (the south-west wing) =====
  {
    const { L, add } = block(ADMIN);
    const { half, eave, ridge, bays } = ADMIN, tan = (ridge - eave) / half, bay = L / bays, mid = L / 2;
    const fac = facade('admin', bay, eave, 2);
    const flip = g => g.clone().translate(-mid, 0, 0).rotateY(Math.PI).translate(mid, 0, 0);
    const front = wall(0, L, eave, half + 0.02, bays);
    add([front, flip(front)], fac);
    add([box(L, eave, 2 * half, mid, eave / 2, 0), box(L + 0.3, DEEP + 0.35, 2 * half + 0.3, mid, (0.35 - DEEP) / 2, 0)], M.stone);
    const pil = [];
    for (const z of [half, -half]) for (let i = 0; i <= bays; i++) pil.push(box(0.42, eave + 0.6, 0.4, i * bay, eave / 2 - 0.3, z));
    // director's entrance: flat canopy with its name board, near the south end
    const ex = 9.5 * bay;
    pil.push(box(5.2, 0.4, 3.2, ex, 3.35, half + 1.6), box(0.42, 3.8, 0.42, ex - 2.2, 1.4, half + 2.8), box(0.42, 3.8, 0.42, ex + 2.2, 1.4, half + 2.8));
    add(pil, M.terracotta);
    add([box(3.0, 2.7, 0.12, ex, 1.45, half + 0.1)], M.dark, false);
    add([box(5.4, DEEP + 0.2, 3.4, ex, (0.2 - DEEP) / 2, half + 1.7)], M.slab);
    const sg = [4.9, 1.0];
    add(new THREE.PlaneGeometry(...sg).translate(ex, 4.05, half + 3.18), signMaterial(['Director', 'NATIONAL INSTITUTE OF TECHNOLOGY'], C.navy, ...sg), false);
    add([box(4.9, 1.0, 0.08, ex, 4.05, half + 3.12)], M.dark);

    const r = gableRoof(0, L, half, eave, ridge);
    const D = { walls: [], roof: [], frames: [], glass: [] };
    for (let i = 0; i < bays; i++) dormer((i + 0.5) * bay, half, eave, tan, 2.2, D);
    const both = list => list.flatMap(g => [g, flip(g)]);
    add([r.roof, ...both(D.roof)], M.roof);
    add([r.trim, ...both(D.walls)], M.trim);
    add(both(D.frames), M.trim, false);
    add(both(D.glass), M.glass, false);
    add(faces([
      [[0, eave, -half], [0, eave, half], [0, ridge, 0]],
      [[L, eave, half], [L, eave, -half], [L, ridge, 0]],
    ]), M.wood);

    // covered walkway to the main block (local z < 0 is east, towards it): a slim roof on imagery, and OSM's footpath
    // runs under it, so it's open at ground level. The posts and the fascia are assumed.
    const lx = 5.6, lz = -half - 4.8, link = gableRoof(-5.2, 5.2, 2.5, 5.6, 6.9, { over: 0.5, end: 0 });
    const open = [box(5, 2.3, 10.2, lx, 4.45, lz)];
    for (const x of [-2.3, 2.3]) for (const z of [-4.8, 4.8]) open.push(box(0.4, 3.5 + DEEP, 0.4, lx + x, (3.5 - DEEP) / 2, lz + z));
    add(open, M.white);
    add(link.roof.rotateY(Math.PI / 2).translate(lx, 0, lz), M.roof);
    add(link.trim.rotateY(Math.PI / 2).translate(lx, 0, lz), M.trim);
  }
  return { meshes, top: top + GABLE.apex - MAIN.ridge };
}

/** The two blocks as separate outlines, without the open walkway between them: for walking and for routes. */
export const solidParts = b => [b.p.filter(q => q[0] > -195), b.p.filter(q => q[0] <= -195)];
