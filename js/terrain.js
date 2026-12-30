// Terrain: height lookup, painted campus ground, far hills, lakes
import * as THREE from 'three';
import { addGrain } from './grain.js';
import { addFocus, setFocusSeason } from './focus.js';
import { bbox, pointInRing, orientedBox } from './geo.js';

let D;
let waters = [];

function sampleGrid(g, x, z) {
  const fx = (x - g.x0) / g.dx;
  const fz = (z - g.z0) / g.dz;
  if (fx < 0 || fz < 0 || fx > g.nx - 1 || fz > g.nz - 1) return null;
  const i = Math.min(Math.floor(fx), g.nx - 2);
  const j = Math.min(Math.floor(fz), g.nz - 2);
  const tx = fx - i, tz = fz - j, h = g.h, n = g.nx;
  return (h[j * n + i] * (1 - tx) + h[j * n + i + 1] * tx) * (1 - tz) +
    (h[(j + 1) * n + i] * (1 - tx) + h[(j + 1) * n + i + 1] * tx) * tz;
}

/** Ground height in metres at local (x, z), ignoring lakes. */
export function heightAt(x, z) {
  const v = sampleGrid(D.near, x, z);
  return v ?? sampleGrid(D.far, x, z) ?? 0;
}

// Dal Lake's outline has hundreds of points, and this is asked for every person in every frame. So the land is divided into
// squares: one without a shoreline is all water or all land, and its answer is kept. Only squares on a shore are worked out in full.
const SQ = 16, kept = new Map(), shore = new Set();
const square = (x, z) => (Math.floor(x / SQ) + 8192) * 16384 + Math.floor(z / SQ) + 8192;
function findShores() {
  kept.clear(); shore.clear();
  for (const w of waters) for (const ring of [w.p, ...w.o]) ring.forEach(([x1, z1], i) => {
    const [x0, z0] = ring.at(i - 1), n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 8) + 1;
    for (let k = 0; k <= n; k++) for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) shore.add(square(x0 + (x1 - x0) * k / n + u * SQ, z0 + (z1 - z0) * k / n + v * SQ));
  });
}

/** Water surface level if (x, z) is on a lake, else null. */
export function waterAt(x, z) {
  const k = square(x, z);
  if (shore.has(k)) return findWater(x, z);
  let w = kept.get(k);
  if (w === undefined) kept.set(k, w = findWater(x, z));
  return w;
}
function findWater(x, z) {
  for (const w of waters) {
    if (x < w.b[0] || x > w.b[2] || z < w.b[1] || z > w.b[3]) continue;
    if (pointInRing(x, z, w.p) && !w.o.some(h => pointInRing(x, z, h))) return w.lvl;
  }
  return null;
}

/** Built surfaces people can climb, e.g. the amphitheatre's steps: (x, z) => height, or null outside. */
export const decks = [];

/** Height a walker stands at: ground, built steps, or water surface if lower. */
export function surfaceAt(x, z) {
  for (const d of decks) { const h = d(x, z); if (h !== null) return h; }
  const g = heightAt(x, z);
  const w = waterAt(x, z);
  return w !== null ? Math.max(w, g) : g;
}

export function initTerrain(data) {
  D = data;
  waters = data.areas.filter(a => a.k === 'water').map(a => ({ ...a, b: bbox(a.p) }));
  findShores();
}

// ---- season palettes for land cover ----
export const PALETTE = {
  spring: { base: '#7a9a55', grass: '#6fae4e', pitch: '#5f9e45', wood: '#4c7a3a', campus: '#83a65c', far: [0x6f8f4e, 0x7d7a55, 0x8d8a80], snow: 2650 },
  summer: { base: '#6c8c45', grass: '#5d9a3e', pitch: '#4f8e38', wood: '#3c6a2e', campus: '#73983f', far: [0x5f8040, 0x76704c, 0x8a857a], snow: 3400 },
  autumn: { base: '#9a9259', grass: '#a3a55a', pitch: '#7e9a4a', wood: '#8a6a35', campus: '#a8a161', far: [0x8f8650, 0x8c7553, 0x8f8a82], snow: 2550 },
  dry: { base: '#94895f', grass: '#9c9560', pitch: '#8c9058', wood: '#7d7052', campus: '#9d9566', far: [0x8b8160, 0x857660, 0xe3e7ea], snow: 2100 }, // winter between snowfalls
  winter: { base: '#c9cfd3', grass: '#dfe5e8', pitch: '#d5dde0', wood: '#b9c0c0', campus: '#e4e9ec', far: [0xbfc6c9, 0x9c9a95, 0xe9eef1], snow: 1700 },
};

/** Paint land cover (grass, pitches, parking, campus lawn) into a canvas draped over the near terrain. */
function paintGround(ctx, W, H, season) {
  const g = D.near;
  const x0 = g.x0, z0 = g.z0, sx = W / (g.dx * (g.nx - 1)), sz = H / (g.dz * (g.nz - 1));
  const P = PALETTE[season];
  const path = (ring) => {
    ctx.moveTo((ring[0][0] - x0) * sx, (ring[0][1] - z0) * sz);
    for (const [x, z] of ring) ctx.lineTo((x - x0) * sx, (z - z0) * sz);
    ctx.closePath();
  };
  const fill = (rings, color) => {
    ctx.beginPath();
    rings.forEach(path);
    ctx.fillStyle = color;
    ctx.fill('evenodd');
  };
  ctx.fillStyle = P.base;
  ctx.fillRect(0, 0, W, H);
  // speckle noise so large lawns don't look like flat paint
  const rnd = mulberry(3);
  for (let i = 0; i < 26000; i++) {
    ctx.fillStyle = `rgba(${rnd() < 0.5 ? '40,50,20' : '255,250,220'},${0.04 + rnd() * 0.05})`;
    ctx.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 6, 2 + rnd() * 6);
  }
  fill([D.campus], P.campus);
  for (const a of D.areas) {
    if (a.k === 'grass') fill([a.p, ...a.o], P.grass);
    if (a.k === 'wood') fill([a.p, ...a.o], P.wood);
  }
  for (const a of D.areas) {
    if (a.k === 'paved') fill([a.p, ...a.o], season === 'winter' ? '#b4b3ae' : '#a89f8e');
    if (a.k === 'parking') fill([a.p, ...a.o], season === 'winter' ? '#b8bdc0' : '#8d8f8c');
    if (a.k === 'pitch') {
      const sport = (a.sport || '').split(';')[0];
      if (sport === 'table_tennis') continue; // the White Tent stands on the lawn
      const hard = /tennis|basketball|badminton|volleyball/.test(sport);
      // hard courts are blue on a green surround (as on the imagery); in winter they're under snow like the lawns
      fill([a.p, ...a.o], season === 'winter' ? P.pitch : hard ? '#4c7d57' : sport === 'cricket' ? '#7f8f4e' : P.pitch);
      if (hard) continue; // courts carry their own lines
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); path(a.p); ctx.stroke();
    }
  }
  // landmark features: lawn/garden beds get their own ground patch
  for (const f of D.features || []) {
    if (f.type === 'lawn') fill([f.p], P.grass);
    if (f.type === 'garden') fill([f.p], season === 'winter' ? '#d3d9dc' : '#5e7a3e');
  }

  // ---- baked ambient occlusion: soft contact shadows under buildings and trees ----
  // (static, so it costs nothing at runtime; the real-time sun shadow sits on top of it)
  const px = sx; // canvas px per metre
  ctx.save();
  ctx.shadowColor = `rgba(20,25,30,${season === 'winter' ? 0.55 : 0.6})`;
  ctx.shadowBlur = 5 * px;
  ctx.fillStyle = 'rgba(20,25,30,0.35)';
  for (const b of D.buildings) { ctx.beginPath(); path(b.p); ctx.fill(); }
  ctx.restore();
  ctx.save();
  for (const [x, z] of D.trees) {
    const cx = (x - x0) * sx, cz = (z - z0) * sz, r = 3.2 * px;
    const g2 = ctx.createRadialGradient(cx, cz, 0, cx, cz, r);
    g2.addColorStop(0, season === 'winter' ? 'rgba(120,110,95,0.35)' : 'rgba(20,30,10,0.28)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(cx - r, cz - r, r * 2, r * 2);
  }
  ctx.restore();

  if (season === 'autumn') { // fallen leaves under the chinars and poplars
    const r = mulberry(21), tones = ['#b5491d', '#d98a2b', '#c9a03a', '#8e3a1c', '#dcb24a'];
    for (const [x, z, , seed, crown] of D.trees) {
      if (seed >= 830) continue;
      const R = seed < 550 ? (crown ?? 6) * 1.25 + 1.5 : 3;
      for (let i = 0, n = R * R * 4.5; i < n; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * R; ctx.globalAlpha = 0.35 + 0.5 * r(); ctx.fillStyle = tones[Math.floor(r() * 5)]; ctx.fillRect((x + Math.cos(a) * d - x0) * sx, (z + Math.sin(a) * d - z0) * sz, 1, 1); }
    }
    ctx.globalAlpha = 1;
  }

  // shoreline: sandy/stony edge under lakes
  for (const a of D.areas) {
    if (a.k !== 'water') continue;
    ctx.strokeStyle = season === 'winter' ? '#d8dcdc' : '#9b927a';
    ctx.lineWidth = 6;
    ctx.beginPath(); path(a.p); ctx.stroke();
  }
}

function mulberry(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

let groundCanvas, groundTex, farMesh, waterMat, lawn;

/** Where grass grows, for the blades (grass.js) and the ground's grain: white = lawn, grey = mown short, black = hard ground. */
function lawnMask() {
  const xs = D.campus.map(p => p[0]), zs = D.campus.map(p => p[1]), pad = 12, S = 2048;
  const x0 = Math.min(...xs) - pad, z0 = Math.min(...zs) - pad, w = Math.max(...xs) + pad - x0, h = Math.max(...zs) + pad - z0;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), k = S / w, trace = p => { g.beginPath(); p.forEach(([x, z]) => g.lineTo((x - x0) / w * S, (z - z0) / h * S)); };
  const fill = (p, v, edge = 0) => { trace(p); g.closePath(); g.fillStyle = g.strokeStyle = `rgb(${v},${v},${v})`; g.fill(); if (edge) { g.lineWidth = edge * 2 * k; g.stroke(); } };
  g.lineJoin = g.lineCap = 'round';
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  for (const a of D.areas) {
    const sport = (a.sport || '').split(';')[0];
    if (a.k === 'pitch' && sport === 'cricket') fill(a.p, 90);
    else if (a.k === 'water' || a.k === 'paved' || a.k === 'parking' || a.k === 'track' || (a.k === 'pitch' && sport !== 'table_tennis')) fill(a.p, 0, a.k === 'track' ? 7 : 0.4);
  }
  for (const f of D.features) if (f.p) fill(f.p, 0, 0.8);
  if (D.amphi) { g.beginPath(); g.arc((D.amphi.x - x0) * k, (D.amphi.z - z0) / h * S, (D.amphi.r + 1.8) * k, 0, 6.3); g.fillStyle = '#000'; g.fill(); }
  for (const t of D.yard?.tables ?? []) { g.beginPath(); g.arc((t.x - x0) * k, (t.z - z0) / h * S, 3.4 * k, 0, 6.3); g.fillStyle = '#000'; g.fill(); }
  g.strokeStyle = '#000';
  for (const r of D.roads) if (r.k !== 'wall') { trace(r.p); g.lineWidth = (r.w + 0.5) * k; g.stroke(); }
  for (const b of D.buildings) fill(b.p, 0, 0.7);
  const texture = new THREE.CanvasTexture(c); texture.flipY = false; texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
  return { texture, box: [x0, z0, w, h] };
}
export const groundInfo = () => ({ ground: { texture: groundTex, box: [D.near.x0, D.near.z0, D.near.dx * (D.near.nx - 1), D.near.dz * (D.near.nz - 1)] }, mask: lawn, near: D.near });

/** Small waves as a tiling normal map. */
function waves() {
  const S = 256, h = new Float32Array(S * S), px = new Uint8Array(S * S * 4), r = mulberry(9), w = Array.from({ length: 26 }, () => { const n = 2 + Math.floor(r() * 13), a = (r() - 0.5) * 2.2; return [Math.round(Math.cos(a) * n), Math.round(Math.sin(a) * n), r() * 6.28, 1 / (n + 2)]; });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) for (const [i, j, p, a] of w) h[y * S + x] += a * Math.sin((x * i + y * j) / S * 6.28319 + p);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], dy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x], l = Math.hypot(dx * 3, dy * 3, 1), o = (y * S + x) * 4;
    px[o] = (-dx * 3 / l * 0.5 + 0.5) * 255; px[o + 1] = (-dy * 3 / l * 0.5 + 0.5) * 255; px[o + 2] = (1 / l * 0.5 + 0.5) * 255; px[o + 3] = 255;
  }
  const t = new THREE.DataTexture(px, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 19, 1 / 19); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/** The waves drift, and flatten out as the camera climbs, where they would only show as a pattern. */
export function updateWater(dt, height) { if (waterMat) { waterMat.normalScale.setScalar(0.55 * Math.min(1, 14 / Math.max(1, height))); const o = waterMat.normalMap.offset; o.x = (o.x + dt * 0.012) % 1; o.y = (o.y + dt * 0.007) % 1; } }

export function buildTerrain(scene, renderer, texSize = 4096) {
  const g = D.near;
  const W = g.dx * (g.nx - 1), H = g.dz * (g.nz - 1);
  const STEP = 8;
  const nx = Math.round(W / STEP), nz = Math.round(H / STEP);
  const geo = new THREE.PlaneGeometry(W, H, nx, nz);
  geo.rotateX(-Math.PI / 2);
  geo.translate(g.x0 + W / 2, 0, g.z0 + H / 2);
  { // drape over the DEM (set explicitly: after rotateX the plane's y values are ~1e-15, not exactly 0)
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  }
  sinkUnderWater(geo, 1.6);
  geo.computeVertexNormals();

  groundCanvas = document.createElement('canvas');
  groundCanvas.width = texSize;
  groundCanvas.height = Math.round(texSize * H / W);
  groundTex = new THREE.CanvasTexture(groundCanvas);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  // PlaneGeometry UVs run v=1 at -z after rotation; flip so canvas row 0 = north edge (z0)
  groundTex.flipY = true;
  lawn = lawnMask();
  const near = new THREE.Mesh(geo, addFocus(addGrain(new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }), 'grass', 3.2, 0.9, lawn)));
  near.receiveShadow = true;
  near.name = 'ground';
  scene.add(near);

  // far hills: resample coarse DEM into a smoother mesh, vertex-coloured by altitude
  const f = D.far;
  const FW = f.dx * (f.nx - 1), FH = f.dz * (f.nz - 1);
  const fgeo = new THREE.PlaneGeometry(FW, FH, 160, 160);
  fgeo.rotateX(-Math.PI / 2);
  fgeo.translate(f.x0 + FW / 2, 0, f.z0 + FH / 2);
  const pos = fgeo.attributes.position;
  const nb = [g.x0 + 4, g.z0 + 4, g.x0 + W - 4, g.z0 + H - 4];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let h = sampleGrid(f, x, z) ?? 0;
    // Inside the detailed area, sink the coarse mesh well below the fine ground. Its ~370 m DEM can sit
    // metres above the 55 m one, and its 100 m triangles cut corners, so a 3 m offset let it poke through.
    if (x > nb[0] && x < nb[2] && z > nb[1] && z < nb[3]) h = Math.min(h, sampleGrid(g, x, z) ?? h) - 6;
    pos.setY(i, h);
  }
  sinkUnderWater(fgeo, 2.5);
  fgeo.computeVertexNormals();
  fgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  farMesh = new THREE.Mesh(fgeo, addFocus(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })));
  farMesh.receiveShadow = true;
  scene.add(farMesh);

  // lakes
  waterMat = addFocus(new THREE.MeshStandardMaterial({ color: 0x3b6b80, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.94, normalMap: waves(), normalScale: new THREE.Vector2(0.55, 0.55) }), 0.55); // Dal Lake stays blue, only calmer
  for (const w of waters) {
    const shape = new THREE.Shape(w.p.map(([x, z]) => new THREE.Vector2(x, -z)));
    shape.holes = w.o.map(h => new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    const wg = new THREE.ShapeGeometry(shape);
    wg.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(wg, waterMat);
    m.position.y = w.lvl;
    m.receiveShadow = true;
    m.name = 'water';
    scene.add(m);
  }
}

function sinkUnderWater(geo, depth) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const w = waterAt(x, z);
    if (w !== null) pos.setY(i, Math.min(pos.getY(i), w - depth));
  }
}

export function setTerrainSeason(season) {
  setFocusSeason(season);
  const ctx = groundCanvas.getContext('2d');
  paintGround(ctx, groundCanvas.width, groundCanvas.height, season);
  groundTex.needsUpdate = true;
  const P = PALETTE[season];
  const [low, mid, snowC] = P.far.map(c => new THREE.Color(c));
  const rock = new THREE.Color(0x7d776e);
  const pos = farMesh.geometry.attributes.position;
  const nrm = farMesh.geometry.attributes.normal;
  const col = farMesh.geometry.attributes.color;
  const base = D.base, c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const alt = pos.getY(i) + base;
    const steep = 1 - nrm.getY(i);
    c.copy(low).lerp(mid, THREE.MathUtils.smoothstep(alt, 1650, 2200));
    c.lerp(rock, THREE.MathUtils.clamp(steep * 2.2, 0, 0.7));
    c.lerp(snowC, THREE.MathUtils.smoothstep(alt, P.snow - 120, P.snow + 80) * (1 - steep * 0.6));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
  waterMat.color.set(season === 'winter' || season === 'dry' ? 0x5d7f8c : 0x3b6b80);
}
