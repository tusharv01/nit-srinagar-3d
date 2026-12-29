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

/** Water surface level if (x, z) is on a lake, else null. */
export function waterAt(x, z) {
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

let groundCanvas, groundTex, farMesh, waterMat;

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
  const near = new THREE.Mesh(geo, addFocus(addGrain(new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }), 'grass', 3.2, 0.9)));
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
  waterMat = addFocus(new THREE.MeshStandardMaterial({ color: 0x3b6b80, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.92 }), 0.55); // Dal Lake stays blue, only calmer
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
