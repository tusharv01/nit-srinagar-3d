// Buildings, roads, walls, trees, street furniture and small landmarks.
//
// Everything is generated from campus.json at load time (no texture downloads):
//  - walls use procedural PBR maps (colour, roughness, emissive "lit windows")
//  - snow is a shader tweak (addSnow) that whitens upward-facing surfaces, driven by one uniform
//  - a building can be swapped for a hand-made glTF/GLB model via pipeline/overrides.json
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, surfaceAt } from './terrain.js';
import { hash, orientedBox, pointInRing, ringArea } from './geo.js';
import { buildMainFaculty, setMainBuildingNight, solidParts } from './mainbuilding.js';
import { addGrain, grainAmount } from './grain.js';
import { addFocus, addGhost } from './focus.js';
import { crownGeometry, leafTexture } from './trees.js';
import { buildCampus, finishCampus, prepareCampus, setCampusNight } from './campusstyle.js';

const FLOOR = 3.4;          // metres per storey
const BAY = 4.2;            // metres per window bay
export const buildingMeshes = [];
export const footprints = []; // walk collision: {p, b:[minx,minz,maxx,maxz], top}

// One uniform drives snow cover on every material that opted in (0 = none, 1 = full winter)
export const snowAmount = { value: 0 };

/** Whiten surfaces that face the sky, so roofs, tree tops, benches and lamp heads collect snow. */
export function addSnow(mat, from = 0.25, to = 0.75) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.uSnow = snowAmount;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowY;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        mat3 snowM = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          snowM = snowM * mat3(instanceMatrix);
        #endif
        vSnowY = normalize(snowM * objectNormal).y;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSnowY;\nuniform float uSnow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.97), smoothstep(${from.toFixed(2)}, ${to.toFixed(2)}, vSnowY) * uSnow);`);
  };
  mat.customProgramCacheKey = () => 'snow' + from + to;
  return mat;
}

// ---------- procedural facade textures ----------
// One tile = 4 bays x 4 storeys. Colour map is light grey (tinted by material colour), emissive map holds
// warm light in ~45% of windows, roughness map makes glass glossy so it reflects the sky.
function facadeMaps(brick, seed) {
  const S = 256, cw = S / 4, ch = S / 4;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const col = mk(), emi = mk(), rgh = mk();
  const g = col.getContext('2d'), e = emi.getContext('2d'), r = rgh.getContext('2d');
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

  g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, S, S);
  if (brick) {
    // brick courses: mortar lines on a light base so the material colour reads as brick
    for (let y = 0; y < S; y += 6) {
      for (let x = (y / 6) % 2 ? -7 : 0; x < S; x += 14) {
        const v = 225 + rnd() * 30;
        g.fillStyle = `rgb(${v},${v - 4},${v - 8})`;
        g.fillRect(x + 1, y + 1, 12, 4);
      }
    }
  } else {
    for (let i = 0; i < 900; i++) { // plaster grain
      const v = 228 + rnd() * 27;
      g.fillStyle = `rgba(${v},${v},${v - 4},0.5)`;
      g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 2 + rnd() * 3);
    }
  }
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  r.fillStyle = 'rgb(235,235,235)'; r.fillRect(0, 0, S, S);

  for (let fy = 0; fy < 4; fy++) {
    for (let fx = 0; fx < 4; fx++) {
      const x0 = fx * cw, y0 = fy * ch;
      // storey band (slab edge) at the bottom of each floor; canvas y grows downward = top of tile is top floor
      g.fillStyle = brick ? '#e9e4dc' : '#e2ded6';
      g.fillRect(x0, y0 + ch - 7, cw, 7);
      const wx = x0 + 15, wy = y0 + 12, ww = cw - 30, wh = ch - 26;
      g.fillStyle = '#f8f8f6'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 7);     // frame / surround
      g.fillStyle = '#2f3a46'; g.fillRect(wx, wy, ww, wh);                    // glass
      g.fillStyle = '#4b5866'; g.fillRect(wx, wy, ww, wh * 0.3);              // sky reflection band
      g.fillStyle = '#d9d6cf'; g.fillRect(wx + ww / 2 - 1, wy, 2, wh);        // mullion
      r.fillStyle = 'rgb(40,40,40)'; r.fillRect(wx, wy, ww, wh);              // glossy glass
      const lit = rnd();
      if (lit < 0.45) {
        const k = 0.55 + rnd() * 0.45;
        const grad = e.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, `rgba(255,${200 + rnd() * 30 | 0},140,${k})`);
        grad.addColorStop(1, `rgba(255,170,90,${k * 0.8})`);
        e.fillStyle = grad; e.fillRect(wx, wy, ww, wh);
        if (rnd() < 0.4) { e.fillStyle = 'rgba(0,0,0,0.55)'; e.fillRect(wx, wy, ww * (0.3 + rnd() * 0.3), wh); } // curtain
      }
    }
  }
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / (4 * BAY), 1 / (4 * FLOOR));
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(col, true), emissiveMap: tex(emi, true), roughnessMap: tex(rgh, false) };
}

// Srinagar palette: brick red, cream plaster, light ochre, white; tin roofs in green, maroon, grey, blue
const WALLS = [
  { c: 0xb0634a, brick: true }, { c: 0xe8dcc2 }, { c: 0xd8c08f }, { c: 0xf0ece4 }, { c: 0xc9b79a }, { c: 0xa65a44, brick: true },
];
const ROOFS = [0x3f6e4a, 0x7a2f2a, 0x6d747a, 0x2f4f6e, 0x8a3a2c];
// campus roofs on the imagery and in the videos: teal-green tin, some blue (indices into roofMats below)
const CAMPUS_ROOFS = [0x2f6b5c, 0x356f57, 0x2c6467, 0x3a6a8c];

let wallMats, roofMats, campusRoofMats, flatRoofMat, parapetMat, bulbMat, poolMat;
const highlight = new THREE.Color(0xffb84d);

function materials() {
  const plaster = facadeMaps(false, 11), brick = facadeMaps(true, 29);
  wallMats = WALLS.map(w => new THREE.MeshStandardMaterial({
    color: w.c, ...(w.brick ? brick : plaster), roughness: 1, metalness: 0,
    emissive: 0xffb36b, emissiveIntensity: 0,
  }));
  roofMats = ROOFS.map(c => addSnow(new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }), 0.1, 0.45));
  campusRoofMats = CAMPUS_ROOFS.map(c => addSnow(new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }), 0.1, 0.45));
  flatRoofMat = addSnow(new THREE.MeshStandardMaterial({ color: 0xa9a59c, roughness: 0.95 }));
  parapetMat = addSnow(new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.9, side: THREE.DoubleSide }));
  bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffc77a, emissiveIntensity: 0 });
}

// Roof colours sampled from satellite imagery (b.rc, sRGB 0-255). Imagery is darker and hazier than the real
// paint, so pitched tin gets a gain; colours are quantised so similar roofs share one material.
const rcMats = new Map();
function roofMatFor(rc, flat) {
  const gain = flat ? 1.05 : 1.35, q = v => Math.min(235, Math.round(v * gain / 8) * 8);
  const key = (flat ? 'f' : 'p') + rc.map(q).join(',');
  if (!rcMats.has(key)) {
    const c = new THREE.Color().setRGB(...rc.map(v => q(v) / 255), THREE.SRGBColorSpace);
    rcMats.set(key, flat
      ? addSnow(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }))
      : addSnow(new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }), 0.1, 0.45));
  }
  return rcMats.get(key);
}

/** Hipped roof over an oriented rectangle. */
function hipRoof(box, y, overhang) {
  const L = box.len + overhang * 2, W = box.wid + overhang * 2;
  const rise = Math.min(W * 0.32, 4.5);
  const inset = Math.min(W / 2, L / 2);
  const c = Math.cos(box.ang), s = Math.sin(box.ang);
  const P = (u, v, h) => [box.cx + u * c - v * s, y + h, box.cz + u * s + v * c];
  const a = P(-L / 2, -W / 2, 0), b = P(L / 2, -W / 2, 0), d = P(L / 2, W / 2, 0), e = P(-L / 2, W / 2, 0);
  const r1 = P(-L / 2 + inset, 0, rise), r2 = P(L / 2 - inset, 0, rise);
  const tri = [a, b, r2, a, r2, r1, b, d, r2, d, e, r1, d, r1, r2, e, a, r1];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  geo.computeVertexNormals();
  return { geo, rise };
}

// ---------- glTF/GLB building models (optional, per building, via overrides.json) ----------
// Loaders are imported lazily, so the ~300 KB of decoder code is only downloaded if a model is configured.
let gltf = null;
async function gltfLoader(renderer) {
  if (gltf) return gltf;
  const [{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js'),
    import('three/addons/loaders/KTX2Loader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
  ]);
  const LIBS = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/';
  gltf = new GLTFLoader()
    .setDRACOLoader(new DRACOLoader().setDecoderPath(LIBS + 'draco/gltf/'))      // compressed geometry
    .setKTX2Loader(new KTX2Loader().setTranscoderPath(LIBS + 'basis/').detectSupport(renderer)) // GPU-compressed textures
    .setMeshoptDecoder(MeshoptDecoder);
  return gltf;
}

async function loadModel(b, scene, renderer, fallback) {
  const m = typeof b.model === 'string' ? { url: b.model } : b.model;
  (await gltfLoader(renderer)).load(m.url, g => {
    const root = g.scene;
    const [ox, oy, oz] = m.offset ?? [0, 0, 0];
    root.position.set(b.c[0] + ox, b.y + oy, b.c[1] + oz);
    root.rotation.y = THREE.MathUtils.degToRad(m.rotation ?? 0);
    root.scale.setScalar(m.scale ?? 1);
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.userData.b = b;
      buildingMeshes.push(o);
    });
    scene.add(root);
    dispatchEvent(new Event('shadows-dirty'));
    fallback.forEach(f => { scene.remove(f); const i = buildingMeshes.indexOf(f); if (i >= 0) buildingMeshes.splice(i, 1); });
  }, undefined, err => console.warn(`Model for ${b.id} failed to load; keeping generated building.`, err));
}

const parapets = { pos: [], idx: [] };

function addFootprint(b) {
  if (b.detail === 'main-faculty') b.solid = solidParts(b);
  for (const p of b.solid ?? [b.p]) {
    const xs = p.map(q => q[0]), zs = p.map(q => q[1]);
    footprints.push({ p, b: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], top: b.top });
  }
}

function buildBuilding(b, scene, renderer) {
  if (b.detail === 'main-faculty') { // hand-modelled in mainbuilding.js instead of the generic extruded block
    const roofColour = new THREE.Color().setRGB(...(b.rc ?? [43, 92, 77]).map(v => Math.min(1, v * 1.35 / 255)), THREE.SRGBColorSpace);
    const { meshes, top } = buildMainFaculty(b, scene, { addSnow, roofColour });
    buildingMeshes.push(...meshes);
    b.top = top;
    addFootprint(b);
    return;
  }
  if (b.camp) { // campus buildings follow the institute's own styles
    const { meshes, top } = buildCampus(b, scene, addSnow);
    buildingMeshes.push(...meshes);
    b.top = top;
    addFootprint(b);
    if (b.model) loadModel(b, scene, renderer, meshes);
    return;
  }
  const r = hash(b.id);
  const shape = new THREE.Shape(b.p.map(([x, z]) => new THREE.Vector2(x, -z)));
  shape.holes = b.o.map(h => new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  const sink = 0.6; // extend below grade so sloped ground never shows a gap
  const geo = new THREE.ExtrudeGeometry(shape, { depth: b.h + sink, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, b.y - sink, 0);
  // ExtrudeGeometry side UVs use v = 1 - depth; remap to "metres above the base" so window rows align with floors
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i) - sink);

  const wall = wallMats[Math.floor(r * wallMats.length)];
  let pitched = null;
  if (b.roof === 'pitched') {
    const box = orientedBox(b.p);
    // only rectangular-ish footprints get a hipped roof; L/U shapes stay flat
    if (Math.abs(ringArea(b.p)) / box.area > 0.82 && b.o.length === 0) pitched = hipRoof(box, b.y + b.h, 0.5);
  }
  const mesh = new THREE.Mesh(geo, [pitched ? wall : b.rc ? roofMatFor(b.rc, true) : flatRoofMat, wall]);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.b = b;
  scene.add(mesh);
  buildingMeshes.push(mesh);
  const made = [mesh];
  if (pitched) {
    const pal = b.camp ? campusRoofMats : roofMats;
    const roof = new THREE.Mesh(pitched.geo, b.rc ? roofMatFor(b.rc, false) : pal[Math.floor(hash(b.id + 'r') * pal.length)]);
    roof.castShadow = roof.receiveShadow = true;
    roof.userData.b = b;
    scene.add(roof);
    buildingMeshes.push(roof);
    made.push(roof);
  } else if (b.fp > 60) {
    // parapet: a 0.9 m upstand around flat roofs; most of the realism of a flat-roofed block comes from it
    strip([...b.p, b.p[0]], b.y + b.h, 0.9, parapets);
    if (b.fp > 150) made.push(addTank(b, scene, r));
  }
  b.top = b.y + b.h + (pitched ? pitched.rise : 0.9);
  addFootprint(b);
  if (b.model) loadModel(b, scene, renderer, made);
}

const tankGeo = new THREE.CylinderGeometry(0.7, 0.7, 1.3, 12);
const tankMat = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.6 });
function addTank(b, scene, r) {
  const t = new THREE.Mesh(tankGeo, tankMat);
  const [cx, cz] = b.c;
  t.position.set(cx + (r - 0.5) * 4, b.y + b.h + 0.65, cz + (hash(b.id + 't') - 0.5) * 4);
  t.castShadow = true;
  scene.add(t);
  return t;
}

export function setBuildingHighlight(b, on) {
  for (const m of buildingMeshes) {
    if (m.userData.b !== b) continue;
    // clone on first highlight so shared materials (and season changes) aren't affected
    if (on && !m.userData.shared) {
      m.userData.shared = m.material;
      // Material.clone() drops onBeforeCompile, so carry the snow shader hook across
      const dup = x => Object.assign(x.clone(), { onBeforeCompile: x.onBeforeCompile, customProgramCacheKey: x.customProgramCacheKey });
      m.material = Array.isArray(m.material) ? m.material.map(dup) : dup(m.material);
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
        x.emissive = highlight.clone();
        x.emissiveMap = null;
        x.emissiveIntensity = 0.35;
      }
    } else if (!on && m.userData.shared) {
      m.material = m.userData.shared;
      m.userData.shared = null;
    }
  }
}

// ---------- roads & walls as draped ribbons ----------
export function ribbon(points, width, lift, out, withDist = false) {
  // densify so the ribbon follows the terrain
  const pts = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
    for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  pts.push(points[points.length - 1]);
  const hw = width / 2;
  const base = out.pos.length / 3;
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(pts.length - 1, i + 1)];
    let dx = q[0] - p[0], dz = q[1] - p[1];
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const [x, z] = pts[i];
    if (i) dist += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    const y = surfaceAt(x, z) + lift;
    out.pos.push(x - dz * hw, y, z + dx * hw, x + dz * hw, y, z - dx * hw);
    if (withDist) out.uv.push(dist, 0, dist, 1);
    if (i > 0) {
      const a = base + (i - 1) * 2;
      out.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); // counter-clockwise from above → faces up
    }
  }
  return dist;
}

/** Vertical strip along a polyline: boundary walls, parapets, kerbs. `y0` null = follow the ground. */
function strip(points, y0, height, out) {
  const base0 = out.pos.length / 3;
  points.forEach(([x, z], i) => {
    const y = y0 ?? heightAt(x, z);
    out.pos.push(x, y - (y0 == null ? 0.3 : 0), z, x, y + height, z);
    if (i > 0) {
      const a = base0 + (i - 1) * 2;
      out.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
}

export function toGeo({ pos, idx, uv }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv?.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Cut a polyline where it crosses the college boundary: [[inside, points], …]. */
function splitAtBoundary(points, ring) {
  const parts = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
    for (let k = 0; k < n; k++) {
      const at = t => [ax + (bx - ax) * t, az + (bz - az) * t], a = at(k / n), b = at((k + 1) / n), m = at((k + 0.5) / n);
      const inside = pointInRing(m[0], m[1], ring), last = parts[parts.length - 1];
      if (last?.[0] === inside) last[1].push(b); else parts.push([inside, [a, b]]);
    }
  }
  return parts;
}

let roadMat, footMat;
function buildRoads(data, scene) {
  const road = { pos: [], idx: [] }, foot = { pos: [], idx: [] }, wall = { pos: [], idx: [] };
  for (const r of data.roads) {
    for (const [inside, p] of splitAtBoundary(r.p, data.campus)) {
      if (inside && r.k === 'wall') strip(p, null, 2.3, wall);
      else if (inside && r.k === 'foot') ribbon(p, r.w, 0.14, foot);
      else if (r.k !== 'wall' && r.k !== 'foot') ribbon(p, r.w, 0.1, road); // public roads too; focus.js greys them from above
    }
  }
  roadMat = addFocus(addGrain(new THREE.MeshStandardMaterial({ color: 0x626262, roughness: 1, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'stone', 2.6, 0.7), 0.8);
  footMat = addGrain(new THREE.MeshStandardMaterial({ color: 0xb8ab90, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'stone', 1.9, 0.5);
  for (const [g, m] of [[road, roadMat], [foot, footMat]]) {
    if (!g.idx.length) continue;
    const mesh = new THREE.Mesh(toGeo(g), m);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // neighbours outside the college: flat outlines on the grey map, never buildings
  const flats = (data.around || []).map(ring => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)) + 0.5);
    return g;
  });
  if (flats.length) scene.add(new THREE.Mesh(mergeGeometries(flats), addGhost(new THREE.MeshStandardMaterial({ color: 0x777b7b, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.6)));
  const w = new THREE.Mesh(toGeo(wall), addSnow(new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.9, side: THREE.DoubleSide })));
  w.castShadow = w.receiveShadow = true;
  scene.add(w);
}

// ---------- instancing helper with spatial tiles (frustum + distance culling = cheap LOD) ----------
export const lodGroups = []; // {mesh, cx, cz, far}
function tiledInstances(items, geo, mat, place, { tile = 160, far = 700, shadow = true } = {}) {
  const cells = new Map();
  for (const it of items) {
    const k = `${Math.floor(it[0] / tile)},${Math.floor(it[1] / tile)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  const m4 = new THREE.Matrix4();
  const out = [];
  for (const list of cells.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => mesh.setMatrixAt(i, place(it, m4, i)));
    mesh.computeBoundingSphere();
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    const cx = list.reduce((s, it) => s + it[0], 0) / list.length, cz = list.reduce((s, it) => s + it[1], 0) / list.length;
    lodGroups.push({ mesh, cx, cz, far });
    out.push(mesh);
  }
  return out;
}

export function updateLOD(cam) {
  let changed = false; // tells the caller that shadows need a redraw
  for (const g of lodGroups) {
    const v = !g.mesh.userData.off && Math.hypot(cam.x - g.cx, cam.z - g.cz) < g.far + cam.y * 0.6;
    if (v !== g.mesh.visible) { g.mesh.visible = v; changed = true; }
  }
  return changed;
}

// ---------- street furniture ----------
function buildProps(data, scene) {
  const { lamps, benches } = data.props;
  const q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  // lamp post: pole + arm + lantern head (one merged geometry) and a separate emissive bulb for the night glow
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.1, 4.4, 6).translate(0, 2.2, 0),
    new THREE.BoxGeometry(0.06, 0.06, 0.7).translate(0, 4.3, 0.32),
    new THREE.CylinderGeometry(0.05, 0.25, 0.25, 6).translate(0, 4.25, 0.62),
  ]);
  const bulbGeo = new THREE.SphereGeometry(0.13, 8, 6).translate(0, 4.05, 0.62);
  const poleMat = addSnow(new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.5, metalness: 0.6 }));
  const place = ([x, z, y], m4, i) => {
    q.setFromAxisAngle(up, hash('l' + i + x) * 6.28);
    return m4.compose(p.set(x, y, z), q, s);
  };
  tiledInstances(lamps, poleGeo, poleMat, place).forEach(m => scene.add(m));
  tiledInstances(lamps, bulbGeo, bulbMat, place, { shadow: false }).forEach(m => scene.add(m));

  // light pools on the ground under each lamp (additive decal, fades in at dusk) — baked-light look, zero lights
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,200,130,0.9)'); grad.addColorStop(0.4, 'rgba(255,170,90,0.35)'); grad.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  poolMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 });
  const poolGeo = new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2);
  tiledInstances(lamps.map(([x, z]) => [x, z, surfaceAt(x, z) + 0.25]), poolGeo, poolMat,
    ([x, z, y], m4) => m4.compose(p.set(x, y, z), q.identity(), s), { shadow: false, far: 500 }).forEach(m => { m.renderOrder = -5; scene.add(m); });

  // bench: seat, backrest and two cast-iron ends
  const benchWood = mergeGeometries([
    new THREE.BoxGeometry(1.7, 0.06, 0.45).translate(0, 0.46, 0),
    new THREE.BoxGeometry(1.7, 0.36, 0.05).translate(0, 0.74, -0.22),
  ]);
  const benchIron = mergeGeometries([
    new THREE.BoxGeometry(0.07, 0.46, 0.45).translate(-0.72, 0.23, 0),
    new THREE.BoxGeometry(0.07, 0.46, 0.45).translate(0.72, 0.23, 0),
  ]);
  const woodMat = addSnow(new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.85 }));
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.5, metalness: 0.6 });
  const placeBench = ([x, z, y, a], m4) => m4.compose(p.set(x, y, z), q.setFromAxisAngle(up, a), s);
  for (const [geo, mat] of [[benchWood, woodMat], [benchIron, ironMat]]) {
    tiledInstances(benches, geo, mat, placeBench, { far: 450 }).forEach(m => scene.add(m));
  }
}

// ---------- fountain: arched stone centrepiece in a round basin, with animated water (switched off and frozen in winter) ----------
const fountains = []; // {waterMat, jets}
const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

const plazaMat = new THREE.MeshStandardMaterial({ color: 0xa69e8f, roughness: 0.9, side: THREE.DoubleSide });

function buildFountain(grp, R, stone) {
  const W = 0.32; // basin wall thickness
  // paved plaza: a low stone platform (its skirt reaches 1.2 m down so it sits cleanly on sloping ground),
  // with a darker inlaid band; kept clear of snow like the paths
  const slab = new THREE.Mesh(lathe([[R - 0.02, 0.14], [R + 3.2, 0.14], [R + 3.28, 0.08], [R + 3.3, -1.2]], 56), plazaMat);
  slab.receiveShadow = true;
  grp.add(slab);
  const band = new THREE.Mesh(new THREE.RingGeometry(R + 1.5, R + 1.8, 56).rotateX(-Math.PI / 2).translate(0, 0.15, 0),
    new THREE.MeshStandardMaterial({ color: 0x8f877a, roughness: 0.9 }));
  band.receiveShadow = true;
  grp.add(band);
  // basin: outer wall, moulded coping, inner wall, floor
  grp.add(new THREE.Mesh(lathe([[0, 0.05], [R - W, 0.05], [R - W, 0.62], [R - W - 0.05, 0.66], [R + 0.08, 0.66],
    [R + 0.12, 0.6], [R, 0.55], [R, 0.08], [R + 0.08, 0]]), stone));
  // centrepiece, after photographs of the real one: four posts leaning inwards, a square tray part-way up,
  // pointed arches joining the posts and a slim spout in the middle (about 3.9 m tall)
  const BR = 0.98, BY = 1.75, HT = 3.7, foot = 1.0, head = 0.68;
  const frame = [];
  const lean = Math.atan2((foot - head) * Math.SQRT2, HT);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, axis = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a));
    const r = (foot + head) / 2 * Math.SQRT2;
    frame.push(new THREE.BoxGeometry(0.2, HT, 0.2).rotateY(-a + Math.PI / 4)
      .applyQuaternion(new THREE.Quaternion().setFromAxisAngle(axis, -lean))
      .translate(Math.cos(a) * r, HT / 2, Math.sin(a) * r).toNonIndexed());
    // arch panel between this post and the next: flat pointed top, curved opening below
    const w = head + 0.1, sh = new THREE.Shape();
    sh.moveTo(-w, 2.75); sh.lineTo(-w, 3.2); sh.lineTo(0, 3.85); sh.lineTo(w, 3.2); sh.lineTo(w, 2.75);
    sh.lineTo(w - 0.16, 2.75); sh.quadraticCurveTo(w - 0.18, 3.15, 0, 3.42); sh.quadraticCurveTo(-w + 0.18, 3.15, -w + 0.16, 2.75);
    frame.push(new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false }).translate(0, 0, head + 0.02).rotateY(i * Math.PI / 2));
  }
  frame.push(new THREE.BoxGeometry(2.3, 0.16, 2.3).translate(0, BY, 0).toNonIndexed(), new THREE.BoxGeometry(1.5, 0.3, 1.5).translate(0, BY - 0.02, 0).toNonIndexed());
  grp.add(new THREE.Mesh(mergeGeometries(frame), stone));
  grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.0, 10).translate(0, BY + 0.5, 0), stone));

  // water: reflective pool and upper bowl; turned to matte ice in winter (see setWorldSeason)
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x3f7f95, roughness: 0.04, metalness: 0.25, transparent: true, opacity: 0.9 });
  grp.add(new THREE.Mesh(new THREE.CircleGeometry(R - W, 48).rotateX(-Math.PI / 2).translate(0, 0.48, 0), waterMat));
  grp.add(new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0).rotateX(-Math.PI / 2).translate(0, BY + 0.1, 0), waterMat));

  // jets: a central plume falling back into the bowl + a curtain spilling from the bowl rim into the basin
  const N = 900, attr = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) attr.set([Math.random(), Math.random() * Math.PI * 2, i < N * 0.3 ? 0 : 1], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); // positions come from the shader
  geo.setAttribute('seed', new THREE.BufferAttribute(attr, 3));
  const jetMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uBR: { value: BR }, uBY: { value: BY }, uScale: { value: innerHeight / 2 }, uGlow: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec3 seed; // x: phase, y: angle, z: 0 = central plume, 1 = rim curtain
      uniform float uTime, uBR, uBY, uScale;
      varying float vA;
      void main() {
        vec3 p;
        if (seed.z < 0.5) {            // plume: up at ~3.2 m/s from the finial, slight spread
          float t = fract(uTime * 0.75 + seed.x) * 0.68;
          float r = t * 0.35;
          p = vec3(cos(seed.y) * r, uBY + 1.0 + 2.6 * t - 4.9 * t * t, sin(seed.y) * r);
          vA = 0.8;
        } else {                       // curtain: leaves the bowl lip with a small outward velocity, falls ~1.2 m
          float t = fract(uTime * 1.6 + seed.x) * 0.52;
          float r = uBR + 0.08 + 0.55 * t;
          p = vec3(cos(seed.y) * r, uBY + 0.12 - 4.9 * t * t, sin(seed.y) * r);
          vA = 0.55 * (1.0 - smoothstep(0.4, 0.52, t));
        }
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(0.09 * uScale / max(-mv.z, 0.5), 1.0, 10.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uGlow;
      varying float vA;
      void main() {
        float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * vA;
        if (a < 0.02) discard;
        gl_FragColor = vec4(mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 0.85, 0.6), uGlow), a); // warm lit at night
      }`,
  });
  const jets = new THREE.Points(geo, jetMat);
  jets.frustumCulled = false;
  jets.castShadow = false;
  grp.add(jets);
  fountains.push({ waterMat, jets, jetMat });
}

export function updateFountains(dt) {
  for (const f of fountains) if (f.jets.visible) f.jetMat.uniforms.uTime.value += dt;
}

// ---------- small landmarks (type set in overrides.json → features) ----------
function buildFeatures(data, scene) {
  for (const f of data.features || []) {
    const [cx, cz] = f.c;
    const R = Math.min(9, Math.sqrt(Math.abs(ringArea(f.p)) / Math.PI));
    // seat the landmark on the highest ground under its footprint (plaza included), so slopes never poke through
    let y = f.y;
    for (let a = 0; a < 16; a++) for (const r of [R * 0.5, R, R + 3.3]) {
      y = Math.max(y, heightAt(cx + Math.cos(a / 16 * Math.PI * 2) * r, cz + Math.sin(a / 16 * Math.PI * 2) * r));
    }
    const grp = new THREE.Group();
    grp.position.set(cx, y, cz);
    const stone = addSnow(new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.85 }));
    if (f.type === 'garden') {
      // raised circular bed with clipped shrubs; snow settles on top in winter
      grp.add(new THREE.Mesh(new THREE.TorusGeometry(R, 0.18, 6, 40).rotateX(Math.PI / 2).translate(0, 0.25, 0), stone));
      const soil = addSnow(new THREE.MeshStandardMaterial({ color: 0x4e3a28, roughness: 1 }), 0.3, 0.6);
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.4, 40).translate(0, 0.1, 0), soil));
      const shrubMat = addSnow(new THREE.MeshStandardMaterial({ color: 0x2f5a35, roughness: 0.9, flatShading: true }));
      const shrub = new THREE.IcosahedronGeometry(0.55, 0);
      const n = Math.round(R * 2.5);
      const ring = new THREE.InstancedMesh(shrub, shrubMat, n + 1);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        ring.setMatrixAt(i, m4.makeTranslation(Math.cos(a) * (R - 0.8), 0.7, Math.sin(a) * (R - 0.8)));
      }
      ring.setMatrixAt(n, m4.makeScale(2.2, 1.6, 2.2).setPosition(0, 1, 0)); // centre piece
      ring.castShadow = true;
      grp.add(ring);
    } else if (f.type === 'statue') {
      grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6, 1.8).translate(0, 0.8, 0), stone));
      const bronze = addSnow(new THREE.MeshStandardMaterial({ color: 0x6b5232, metalness: 0.8, roughness: 0.35 }));
      grp.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.2, 4, 10).translate(0, 2.4, 0), bronze));
      grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10).translate(0, 3.35, 0), bronze));
    } else if (f.type === 'fountain') {
      stone.side = THREE.DoubleSide; // lathe profiles are thin shells
      stone.color.set(0xcfc8b4);
      buildFountain(grp, R, stone);
    } // 'lawn' = nothing raised; the ground painter draws it as grass
    grp.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    scene.add(grp);
  }
}

// ---------- trees: chinar (broad), poplar (columnar), deodar (conifer) ----------
const TREE_SEASON = {
  spring: { chinar: 0x7fb24a, poplar: 0x8cc05a, deodar: 0x2f5a3a },
  summer: { chinar: 0x4f8a35, poplar: 0x5f9a3a, deodar: 0x2a5034 },
  autumn: { chinar: 0xc8501e, poplar: 0xe0b23a, deodar: 0x2f5a3a },
  winter: { chinar: 0x6e5f52, poplar: 0x7d7366, deodar: 0x2f4d3c },
  dry: { chinar: 0x6e5f52, poplar: 0x7d7366, deodar: 0x2f4d3c },
};
const crownMats = {};
const crownMeshes = { chinar: [], poplar: [], deodar: [] };
const branchMeshes = { chinar: [], poplar: [] };

/** Bare winter branches in tree-local metres (trunk top at `top`), merged into one geometry per species. */
function branchGeometry(kind) {
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  let seed = kind === 'chinar' ? 3 : 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const limb = (from, dir, len, r0, r1) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 4, 1, true).translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize()));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    return from.clone().addScaledVector(dir.clone().normalize(), len);
  };
  const spec = kind === 'chinar'
    ? { n: 7, top: 5, tilt: [0.55, 0.95], len: [4, 5.5], sub: 3, subLen: [2, 3.2], r: 0.2 }   // broad, spreading
    : { n: 9, top: 3, tilt: [0.12, 0.3], len: [5, 7.5], sub: 2, subLen: [1.5, 2.5], r: 0.1 }; // columnar
  for (let i = 0; i < spec.n; i++) {
    const a = (i / spec.n) * Math.PI * 2 + rnd() * 0.6;
    const t = spec.tilt[0] + rnd() * (spec.tilt[1] - spec.tilt[0]);
    const dir = new THREE.Vector3(Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a));
    const start = new THREE.Vector3(0, spec.top - rnd() * 1.2, 0);
    const len = spec.len[0] + rnd() * (spec.len[1] - spec.len[0]);
    const end = limb(start, dir, len, spec.r, spec.r * 0.4);
    for (let j = 0; j < spec.sub; j++) {
      const b = a + (rnd() - 0.5) * 1.6, tt = t * 0.7 + rnd() * 0.4;
      const from = start.clone().lerp(end, 0.55 + j * 0.2);
      limb(from, new THREE.Vector3(Math.sin(tt) * Math.cos(b), Math.cos(tt), Math.sin(tt) * Math.sin(b)),
        spec.subLen[0] + rnd() * (spec.subLen[1] - spec.subLen[0]), spec.r * 0.4, spec.r * 0.12);
    }
  }
  return mergeGeometries(parts);
}

function buildTrees(data, scene) {
  const kinds = {
    chinar: { trunk: new THREE.CylinderGeometry(0.35, 0.55, 1, 6), crown: crownGeometry('chinar'), list: [] },
    poplar: { trunk: new THREE.CylinderGeometry(0.2, 0.3, 1, 5), crown: crownGeometry('poplar'), list: [] },
    deodar: { trunk: new THREE.CylinderGeometry(0.2, 0.3, 1, 5), crown: crownGeometry('deodar'), list: [] },
  };
  // crown radius of a unit tree (k = 1) per kind, used to size trees whose crown was measured on imagery
  const unitR = { chinar: 6, poplar: 1.1, deodar: 3.2 }, base = { chinar: [0.8, 0.6], poplar: [0.85, 0.5], deodar: [0.8, 0.6] };
  for (const [x, z, , seed, crown] of data.trees) {
    const r = seed / 1000, name = r < 0.55 ? 'chinar' : r < 0.83 ? 'poplar' : 'deodar';
    let v = (seed * 7919 % 1000) / 1000;
    if (crown) { // invert k = a + v·b so the modelled crown matches the measured one (clamped to plausible sizes)
      const [a, b] = base[name];
      const k = THREE.MathUtils.clamp(crown * (name === 'poplar' ? 0.55 : 1.05) / unitR[name], 0.55, 1.5);
      v = (k - a) / b;
    }
    kinds[name].list.push([x, z, v]);
  }
  const trunkMat = addFocus(new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 1 }));
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  // size/position per kind: [trunk scale y, trunk y, crown scale xyz, crown y]
  const form = {
    chinar: r => { const k = 0.8 + r * 0.6; return [5 * k, 2.5 * k, [6 * k, 4.5 * k, 6 * k], 8.5 * k]; },
    poplar: r => { const k = 0.85 + r * 0.5; return [5.6 * k, 2.8 * k, [2.2 * k, 4.4 * k, 2.2 * k], 9 * k]; },
    deodar: r => { const k = 0.8 + r * 0.6; return [2 * k, 1 * k, [3.2 * k, 5 * k, 3.2 * k], 5 * k]; },
  };
  for (const [name, k] of Object.entries(kinds)) {
    crownMats[name] = addFocus(addSnow(new THREE.MeshStandardMaterial({ map: leafTexture(name), vertexColors: true, alphaTest: 0.4, roughness: 0.95, side: THREE.DoubleSide }), 0.35, 0.95));
    const items = k.list.map(([x, z, r]) => [x, z, r, heightAt(x, z)]);
    tiledInstances(items, k.trunk, trunkMat, ([x, z, r, y], m4) => {
      const [ts, ty] = form[name](r);
      return m4.compose(p.set(x, y + ty, z), q.setFromAxisAngle(up, r * 6.28), s.set(1, ts, 1));
    }, { far: 1400 }).forEach(m => scene.add(m));
    tiledInstances(items, k.crown, crownMats[name], ([x, z, r, y], m4) => {
      const [, , cs, cy] = form[name](r);
      return m4.compose(p.set(x, y + cy, z), q.setFromAxisAngle(up, r * 6.28), s.set(...cs));
    }, { far: 2200 }).forEach((m, gi) => {
      for (let i = 0; i < m.count; i++) m.setColorAt(i, c.setHSL(0, 0, 0.82 + hash(name + gi + i) * 0.3));
      crownMeshes[name].push(m);
      scene.add(m);
    });
    if (branchMeshes[name]) {
      // trunk geometry is 1 m tall scaled by ts; branches are authored for a unit tree of size k
      const geo = branchGeometry(name);
      tiledInstances(items, geo, branchMat, ([x, z, r, y], m4) => {
        const k = name === 'chinar' ? 0.8 + r * 0.6 : 0.85 + r * 0.5;
        return m4.compose(p.set(x, y, z), q.setFromAxisAngle(up, r * 6.28), s.set(k, k, k));
      }, { far: 900 }).forEach(m => { m.userData.off = true; branchMeshes[name].push(m); scene.add(m); });
    }
  }
}
const branchMat = addSnow(new THREE.MeshStandardMaterial({ color: 0x4a3c30, roughness: 1, side: THREE.DoubleSide }), 0.5, 0.9);

export function setWorldSeason(season) {
  const T = TREE_SEASON[season];
  const bare = season === 'winter' || season === 'dry';
  for (const [name, m] of Object.entries(crownMats)) {
    m.color.set(T[name]);
    // chinars and poplars drop their leaves: hide the crown, show the branch skeleton
    if (name !== 'deodar') {
      crownMeshes[name].forEach(x => (x.userData.off = bare));
      branchMeshes[name].forEach(x => (x.userData.off = !bare));
    }
  }
  snowAmount.value = season === 'winter' ? 1 : 0;
  grainAmount.value = season === 'winter' ? 0.35 : 1;
  for (const f of fountains) { // Srinagar fountains are switched off in winter; the pools freeze over
    f.jets.visible = !bare;
    f.waterMat.color.set(bare ? 0xc9dbe3 : 0x3f7f95);
    f.waterMat.roughness = bare ? 0.35 : 0.04;
    f.waterMat.opacity = bare ? 1 : 0.9;
  }
  roadMat.userData.dry = season === 'winter' ? 0xa6a7a9 : 0x626262;   // ploughed asphalt, salt-dusted
  footMat.userData.dry = season === 'winter' ? 0x9c968a : 0xb8ab90;   // swept paths read clearly against snow
  setWet(wet);
}

let wet = false;
/** Rain darkens roads and paths and gives them a sheen. */
export function setWet(on) {
  wet = on;
  for (const m of [roadMat, footMat]) {
    m.color.set(m.userData.dry).multiplyScalar(on ? 0.5 : 1);
    m.roughness = on ? 0.3 : 1;
    m.envMapIntensity = on ? 0.9 : 0.3;
  }
}

/** 0 = daylight, 1 = full night: windows, lamp bulbs and light pools fade in together. */
export function setNight(n) {
  for (const m of wallMats) m.emissiveIntensity = n * 2.4;
  setMainBuildingNight(n);
  setCampusNight(n);
  bulbMat.emissiveIntensity = n * 6;
  poolMat.opacity = n * 0.75;
  for (const f of fountains) f.jetMat.uniforms.uGlow.value = n; // underwater lights tint the jets at dusk
}

export function buildWorld(data, scene, renderer) {
  materials();
  prepareCampus(data);
  for (const b of data.buildings) buildBuilding(b, scene, renderer);
  finishCampus(scene);
  const pm = new THREE.Mesh(toGeo(parapets), parapetMat);
  pm.castShadow = pm.receiveShadow = true;
  scene.add(pm);
  buildRoads(data, scene);
  buildProps(data, scene);
  buildFeatures(data, scene);
  buildTrees(data, scene);
}
