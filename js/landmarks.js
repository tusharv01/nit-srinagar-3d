// Campus-scale landmarks that need more than a generic block:
//  - the synthetic athletics stadium (OSM leisure=track): 8-lane red track, football infield, apron,
//    chain-link fence and floodlight masts that switch on at dusk
//  - the campus gates, with the main gate modelled on the real one (charcoal pillars with globe lamps,
//    navy arched name board, white steel sliding gates)
//  - the boundary wall along the campus outline, with gaps at the gates
//  - a dashed boundary line that fades in when the camera is far away (overview readability)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, waterAt } from './terrain.js';
import { addSnow, footprints, ribbon, toGeo } from './world.js';
import { decks } from './terrain.js';
import { rubble } from './campusstyle.js';
import { orientedBox, pointInRing } from './geo.js';
import { setFocus } from './focus.js';
import { buildYard } from './yard.js';
import { buildRails, onPath, rails } from './rails.js';

/** Lets a material glow in its own final colour (snow and instance tints included): floodlight without real lamps. Set by emissiveIntensity. */
export function selfLit(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;');
  };
  mat.customProgramCacheKey = () => 'lit' + key;
  mat.emissive.set(0xffffff); mat.emissiveIntensity = 0;
  return mat;
}
/** Where games are played: filled in while the grounds are built, used by players.js. y is the playing surface. */
export const fields = [];

const night = { floodHeads: [], floodPools: [], floodLit: [], globes: [] };
let boundaryLine = null;

// ---------- helpers ----------
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
/** Axis-aligned box placed in a local frame: centre (u, y, v) in a frame rotated by `ang` about (ox, oz). */
function boxAt(w, h, d, u, y, v, frame, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(-frame.ang - rotY);
  const [x, z] = frame.to(u, v);
  g.translate(x, y, z);
  return g;
}
function frameOf(ox, oz, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return { ang, to: (u, v) => [ox + u * c - v * s, oz + u * s + v * c] };
}

// ---------- athletics stadium ----------
const LANES = 8, LANE_W = 1.22, TRACK_W = LANES * LANE_W + 0.4;

/** Points around a stadium shape (two straights joined by semicircles) of radius r, with matching sampling for any r. */
function stadiumRing(S, r, nStraight = 40, nArc = 48) {
  const pts = [];
  for (let i = 0; i < nStraight; i++) pts.push([-S + 2 * S * i / nStraight, -r]);            // far straight
  for (let i = 0; i < nArc; i++) { const a = -Math.PI / 2 + Math.PI * i / nArc; pts.push([S + r * Math.cos(a), r * Math.sin(a)]); }
  for (let i = 0; i < nStraight; i++) pts.push([S - 2 * S * i / nStraight, r]);              // home straight
  for (let i = 0; i < nArc; i++) { const a = Math.PI / 2 + Math.PI * i / nArc; pts.push([-S + r * Math.cos(a), r * Math.sin(a)]); }
  return pts;
}

function ringRibbon(inner, outer, frame, y, uvAlong) {
  const pos = [], uv = [], idx = [];
  let dist = 0;
  const n = inner.length;
  for (let i = 0; i <= n; i++) {
    const a = inner[i % n], b = outer[i % n];
    if (i > 0) { const p = inner[(i - 1) % n]; dist += Math.hypot(a[0] - p[0], a[1] - p[1]); }
    const [ax, az] = frame.to(a[0], a[1]), [bx, bz] = frame.to(b[0], b[1]);
    pos.push(ax, y, az, bx, y, bz);
    uv.push(0, dist / uvAlong, 1, dist / uvAlong);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  for (let i = 0; i < g.attributes.normal.count; i++) g.attributes.normal.setXYZ(i, 0, 1, 0);
  return g;
}

/** Flat polygon in local (u, v) coordinates → world, with UVs normalised to its bounding box. */
function flatShape(ring, frame, y, [u0, v0, u1, v1]) {
  const shape = new THREE.Shape(ring.map(([u, v]) => new THREE.Vector2(u, v)));
  const g = new THREE.ShapeGeometry(shape, 8);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i);
    const [x, z] = frame.to(u, v);
    p.setXYZ(i, x, y, z);
    uv.setXY(i, (u - u0) / (u1 - u0), (v - v0) / (v1 - v0));
  }
  g.computeVertexNormals();
  for (let i = 0; i < g.attributes.normal.count; i++) g.attributes.normal.setXYZ(i, 0, 1, 0);
  return g;
}

function trackTexture() {
  // across the track: lanes with white lines; along it: subtle grain, repeating every 8 m
  return canvasTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#b8472f';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '90,20,10' : '230,120,90'},0.18)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.fillStyle = '#f4f1ea';
    const pxPerM = w / TRACK_W;
    for (let i = 0; i <= LANES; i++) ctx.fillRect(Math.round((0.2 + i * LANE_W) * pxPerM) - 2, 0, 4, h);
  }, true);
}

function pitchTexture(L, W, pitchL, pitchW) {
  // infield grass with mowing stripes and football markings, drawn to scale (8 px per metre)
  const k = 8;
  return canvasTex(Math.round(L * k), Math.round(W * k), (ctx, w, h) => {
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = i % 2 ? '#4f8f3a' : '#5a9a42';
      ctx.fillRect(i * w / 20, 0, w / 20 + 1, h);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 0.12 * k * 1.2;
    const cx = w / 2, cy = h / 2, X = (m) => cx + m * k, Y = (m) => cy + m * k;
    const hl = pitchL / 2, hw = pitchW / 2;
    ctx.strokeRect(X(-hl), Y(-hw), pitchL * k, pitchW * k);
    ctx.beginPath(); ctx.moveTo(cx, Y(-hw)); ctx.lineTo(cx, Y(hw)); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 9.15 * k, 0, Math.PI * 2); ctx.stroke();
    for (const s of [-1, 1]) {
      const gx = X(s * hl);
      ctx.strokeRect(Math.min(gx, gx - s * 16.5 * k), Y(-20.15), 16.5 * k, 40.3 * k);  // penalty box
      ctx.strokeRect(Math.min(gx, gx - s * 5.5 * k), Y(-9.15), 5.5 * k, 18.3 * k);     // goal box
      const a0 = Math.acos(5.5 / 9.15), mid = s > 0 ? Math.PI : 0;  // the "D": arc outside the penalty box
      ctx.beginPath(); ctx.arc(X(s * (hl - 11)), cy, 9.15 * k, mid - a0, mid + a0); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(X(s * (hl - 11)), cy, 0.3 * k, 0, 7); ctx.fill();
    }
  });
}

function fenceTexture() {
  // chain-link: diamond mesh with transparency (alphaTest), dark green coated wire
  return canvasTex(64, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#1f3a2a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.moveTo(w, 0); ctx.lineTo(0, h);
    ctx.moveTo(-w / 2, h / 2); ctx.lineTo(w / 2, -h / 2); ctx.moveTo(w / 2, h * 1.5); ctx.lineTo(w * 1.5, h / 2);
    ctx.stroke();
  }, true);
}

let fenceSet;
const fenceMats = () => fenceSet ??= {
  fenceMat: new THREE.MeshStandardMaterial({ map: fenceTexture(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.4 }),
  postMat: new THREE.MeshStandardMaterial({ color: 0x24392c, roughness: 0.6, metalness: 0.5 }),
};

function buildStadium(area, data, scene) {
  const ob = orientedBox(area.p);
  const Rout = ob.wid / 2, S = Math.max(0, (ob.len - ob.wid) / 2), Rin = Rout - TRACK_W;
  const frame = frameOf(ob.cx, ob.cz, ob.ang);
  // stadiums are levelled: sit everything on one plane at the highest ground under the apron
  let y = -Infinity;
  for (const [u, v] of stadiumRing(S, Rout + 5, 12, 12)) y = Math.max(y, heightAt(...frame.to(u, v)));
  y += 0.08;
  const grp = new THREE.Group();

  // apron (concrete surround) with a skirt down to the ground, so slopes never show a gap
  const apronOut = stadiumRing(S, Rout + 5), trackOut = stadiumRing(S, Rout);
  const concrete = addSnow(new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.95, side: THREE.DoubleSide }), 0.5, 1.1);
  grp.add(new THREE.Mesh(ringRibbon(trackOut, apronOut, frame, y - 0.01, 10), concrete));
  const skirt = [], n = apronOut.length;
  for (let i = 0; i < n; i++) {
    const a = frame.to(...apronOut[i]), b = frame.to(...apronOut[(i + 1) % n]);
    skirt.push(a[0], y - 0.01, a[1], b[0], y - 0.01, b[1], a[0], y - 2, a[1], b[0], y - 2, b[1]);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3));
  sg.setIndex([...Array(n).keys()].flatMap(i => [i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3]));
  sg.computeVertexNormals();
  grp.add(new THREE.Mesh(sg, concrete));

  // the track: 8 lanes, white lines; kerb on the inside edge
  const trackMat = addSnow(new THREE.MeshStandardMaterial({ map: trackTexture(), roughness: 0.85, side: THREE.DoubleSide }), 0.5, 1.35); // to > 1: lanes still show through the snow
  grp.add(new THREE.Mesh(ringRibbon(stadiumRing(S, Rin), trackOut, frame, y, 8), trackMat));
  const kerb = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide });
  grp.add(new THREE.Mesh(ringRibbon(stadiumRing(S, Rin - 0.12), stadiumRing(S, Rin), frame, y + 0.05, 10), kerb));
  // finish line across the home straight
  {
    const [x, z] = frame.to(S - 2, Rin + TRACK_W / 2);
    const g = new THREE.PlaneGeometry(0.1, TRACK_W).rotateX(-Math.PI / 2).rotateY(-ob.ang).translate(x, y + 0.012, z);
    grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })));
  }

  // football infield
  const L = 2 * (S + Rin), W = 2 * Rin;
  const pitchL = Math.min(105, L - 12), pitchW = Math.min(68, W - 8);
  const infield = addSnow(new THREE.MeshStandardMaterial({ map: pitchTexture(L, W, pitchL, pitchW), roughness: 0.95, side: THREE.DoubleSide }), 0.5, 1.4);
  fields.push({ kind: 'football', fr: frame, y, L: pitchL, W: pitchW }, { kind: 'track', fr: frame, y, S, r: Rin, lane: LANE_W });
  const inRing = stadiumRing(S, Rin - 0.12);
  grp.add(new THREE.Mesh(flatShape(inRing, frame, y - 0.005, [-L / 2, -W / 2, L / 2, W / 2]), infield));
  // goals
  const goalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  for (const sx of [-1, 1]) {
    const u = sx * pitchL / 2;
    const parts = [boxAt(0.12, 2.44, 0.12, u, y + 1.22, -3.66, frame), boxAt(0.12, 2.44, 0.12, u, y + 1.22, 3.66, frame),
      boxAt(0.12, 0.12, 7.44, u, y + 2.44, 0, frame)];
    grp.add(new THREE.Mesh(mergeGeometries(parts), goalMat));
  }

  // chain-link fence round the apron, with openings at both ends
  const { fenceMat, postMat } = fenceMats();
  const fenceH = 2.6, fr = stadiumRing(S, Rout + 5, 30, 30), posts = [], fpos = [], fuv = [], fidx = [];
  for (let i = 0; i < fr.length; i++) {
    const [u, v] = fr[i], [u2, v2] = fr[(i + 1) % fr.length];
    if (Math.abs(v) < 6 && Math.abs(u) > S) continue; // gateways at the two ends
    const [ax, az] = frame.to(u, v), [bx, bz] = frame.to(u2, v2);
    if (onPath(data, [ax, az], [bx, bz])) continue;
    rails.push({ a: [ax, az], b: [bx, bz] });
    const len = Math.hypot(bx - ax, bz - az), k = fpos.length / 3;
    fpos.push(ax, y, az, bx, y, bz, ax, y + fenceH, az, bx, y + fenceH, bz);
    fuv.push(0, 0, len / 0.6, 0, 0, fenceH / 0.6, len / 0.6, fenceH / 0.6);
    fidx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    posts.push(new THREE.CylinderGeometry(0.05, 0.05, fenceH + 0.1, 6).translate(ax, y + fenceH / 2, az));
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
  fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
  fg.setIndex(fidx);
  fg.computeVertexNormals();
  grp.add(new THREE.Mesh(fg, fenceMat));
  grp.add(new THREE.Mesh(mergeGeometries(posts), postMat));

  // floodlight masts: four along the long sides, heads aimed at the field
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.7 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x30343a, emissive: 0xfff4dc, emissiveIntensity: 0,
    emissiveMap: canvasTex(64, 32, (ctx, w, h) => {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) ctx.fillRect(3 + c * 10, 3 + r * 10, 7, 7);
    }) });
  night.floodHeads.push(headMat);
  const MH = 24;
  for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    const u = su * S * 0.8, v = sv * (Rout + 7.5);
    const [x, z] = frame.to(u, v);
    const gy = heightAt(x, z);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, MH + (y - gy), 10).translate(x, gy + (MH + y - gy) / 2, z), mastMat);
    mast.castShadow = true;
    grp.add(mast);
    const head = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.2, 0.35), headMat);
    head.position.set(x, y + MH + 0.6, z);
    head.rotation.order = 'YXZ';
    head.rotation.y = Math.atan2(ob.cx - x, ob.cz - z);  // face the field
    head.rotation.x = -0.45;
    grp.add(head);
  }
  // floodlit at night: track, infield and apron glow with their own texture, so lanes and markings stay visible
  for (const [m, k] of [[trackMat, 1], [infield, 1], [concrete, 0.5]]) {
    selfLit(m);
    night.floodLit.push([m, k]);
  }
  // plus a faint additive wash
  const pool = new THREE.MeshBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  night.floodPools.push(pool);
  grp.add(new THREE.Mesh(flatShape(stadiumRing(S, Rout + 2), frame, y + 0.02, [-1, -1, 1, 1]), pool));

  grp.traverse(o => { if (o.isMesh && o.material !== pool) { o.receiveShadow = true; } });
  scene.add(grp);
}

// ---------- gates ----------
function nameBoard(w, h) {
  // navy arched board: Hindi line over the English name, as on the real main gate
  return canvasTex(1024, Math.round(1024 * h / w), (ctx, W, H) => {
    ctx.fillStyle = '#1d3170';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#c9d3ff';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, W - 12, H - 12);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(H * 0.26)}px "Kohinoor Devanagari", "Devanagari Sangam MN", "Noto Sans Devanagari", sans-serif`;
    ctx.fillText('राष्ट्रीय प्रौद्योगिकी संस्थान श्रीनगर', W / 2, H * 0.3);
    ctx.font = `800 ${Math.round(H * 0.3)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    ctx.fillText('NATIONAL INSTITUTE OF TECHNOLOGY SRINAGAR', W / 2, H * 0.7, W * 0.94);
  });
}

function steelGateTexture() {
  // white steel bars with two rails; transparent between bars
  return canvasTex(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#eef0f2';
    for (let x = 4; x < w; x += 16) ctx.fillRect(x, 0, 4, h);
    ctx.fillRect(0, 10, w, 7);
    ctx.fillRect(0, h - 22, w, 7);
  }, true);
}

/** Arched strip between two points across the road: bottom follows an arc, constant height. */
function archStrip(half, yBase, rise, height, frame, off, flipU) {
  const pos = [], uv = [], idx = [], N = 32;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = -half + 2 * half * t;
    const yb = yBase + rise * Math.sin(Math.PI * t);
    const [x, z] = frame.to(off, a);
    pos.push(x, yb, z, x, yb + height, z);
    const u = flipU ? 1 - t : t;
    uv.push(u, 0, u, 1);
    if (i < N) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildGate(gate, scene) {
  // frame: u along the road (into campus ±), v across the road
  const frame = frameOf(gate.x, gate.z, gate.ang);
  const y = gate.y, grp = new THREE.Group();
  const half = gate.main ? Math.max(gate.w, 9) / 2 : Math.max(gate.w, 5) / 2;
  const steel = new THREE.MeshStandardMaterial({ map: steelGateTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.6 });

  if (gate.main) {
    // charcoal pillars with white globe lamps
    const pillarMat = addSnow(new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.7 }), 0.6, 0.9);
    const PW = 1.2, PH = 4.6;
    const parts = [];
    for (const s of [-1, 1]) {
      parts.push(boxAt(PW, PH, PW, 0, y + PH / 2 - 0.3, s * (half + PW / 2), frame));
      parts.push(boxAt(PW + 0.2, 0.2, PW + 0.2, 0, y + PH - 0.2, s * (half + PW / 2), frame));
    }
    const pillars = new THREE.Mesh(mergeGeometries(parts), pillarMat);
    pillars.castShadow = pillars.receiveShadow = true;
    grp.add(pillars);
    const globeMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd0, emissive: 0xffe2b0, emissiveIntensity: 0, roughness: 0.25, metalness: 0.1 });
    night.globes.push(globeMat);
    for (const s of [-1, 1]) {
      const [x, z] = frame.to(0, s * (half + PW / 2));
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), globeMat);
      globe.position.set(x, y + PH + 0.35, z);
      grp.add(globe);
    }
    // navy arched name board spanning the pillars (front and back faces read correctly)
    const board = nameBoard(2 * half, 1.35);
    // two faces 0.28 m apart; each is drawn so it reads left-to-right from its own side (the nearer one hides the other)
    const boardMat = new THREE.MeshStandardMaterial({ map: board, roughness: 0.5, side: THREE.DoubleSide });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x15234f, roughness: 0.5, side: THREE.DoubleSide });
    const yb = y + PH - 0.9, rise = 1.0, bh = 1.35;
    grp.add(new THREE.Mesh(archStrip(half + 0.1, yb, rise, bh, frame, -0.14, false), boardMat));
    grp.add(new THREE.Mesh(archStrip(half + 0.1, yb, rise, bh, frame, 0.14, true), boardMat));
    // thickness: top and bottom edges
    for (const [dy, hh] of [[0, 0.02], [bh, 0.02]]) {
      const top = [], N = 32;
      for (let i = 0; i <= N; i++) {
        const t = i / N, a = -half - 0.1 + 2 * (half + 0.1) * t, yy = yb + dy + rise * Math.sin(Math.PI * t);
        top.push(boxAt(0.3, 0.08, 2 * (half + 0.1) / N + 0.02, 0, yy, a, frame));
      }
      grp.add(new THREE.Mesh(mergeGeometries(top), edgeMat));
    }
    // sliding gates, pushed open behind the left pillar along the wall line
    for (const s of [-1, 1]) {
      const leafW = half, g = new THREE.PlaneGeometry(leafW, 2.3);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * leafW / 1.1, uv.getY(i) * 2.3 / 1.1);
      g.rotateY(-Math.PI / 2 - gate.ang);
      const [x, z] = frame.to(0.9 + (s > 0 ? 0.25 : 0), -(half + PW + leafW / 2 + 0.2 + (s > 0 ? 0 : 0.1)));
      g.translate(x, y + 1.15, z);
      grp.add(new THREE.Mesh(g, steel));
    }
  } else {
    // ordinary gate: plaster pillars with caps and a closed pair of steel leaves
    const mat = addSnow(new THREE.MeshStandardMaterial({ color: 0xbdb19a, roughness: 0.9 }), 0.6, 0.9);
    const parts = [];
    for (const s of [-1, 1]) {
      parts.push(boxAt(0.8, 3.0, 0.8, 0, y + 1.5, s * (half + 0.4), frame));
      parts.push(boxAt(1.0, 0.18, 1.0, 0, y + 3.08, s * (half + 0.4), frame));
    }
    const m = new THREE.Mesh(mergeGeometries(parts), mat);
    m.castShadow = m.receiveShadow = true;
    grp.add(m);
    const g = new THREE.PlaneGeometry(2 * half, 2.2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * half / 1.1, uv.getY(i) * 2.2 / 1.1);
    g.rotateY(-Math.PI / 2 - gate.ang);
    g.translate(gate.x, y + 1.1, gate.z);
    grp.add(new THREE.Mesh(g, steel));
  }
  scene.add(grp);
}

// ---------- boundary wall ----------
function buildBoundary(data, scene) {
  const ring = data.campus, gates = data.gates || [];
  const gapFor = g => (g.main ? Math.max(g.w, 9) / 2 + 1.25 : Math.max(g.w, 5) / 2 + 0.85);
  const H = 2.3, T = 0.28, PANEL = 3.2;
  const walls = [], caps = [], piers = [];
  const plaster = addSnow(new THREE.MeshStandardMaterial({ color: 0xbdb19a, roughness: 0.95 }), 0.7, 0.95);
  const coping = addSnow(new THREE.MeshStandardMaterial({ color: 0x8b857b, roughness: 0.8 }), 0.4, 0.8);
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / PANEL)), ang = Math.atan2(bz - az, bx - ax);
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, tm = (t0 + t1) / 2;
      const mx = ax + (bx - ax) * tm, mz = az + (bz - az) * tm;
      if (gates.some(g => Math.hypot(mx - g.x, mz - g.z) < gapFor(g))) continue;
      if (waterAt(mx, mz) !== null) continue;
      const gy = heightAt(mx, mz), pl = len / n;
      const geo = (w, h, d, y) => new THREE.BoxGeometry(w, h, d).rotateY(-ang).translate(mx, y, mz);
      walls.push(geo(pl, H + 0.6, T, gy + H / 2 - 0.3));
      caps.push(geo(pl + 0.02, 0.12, T + 0.12, gy + H + 0.06));
      const px = ax + (bx - ax) * t0, pz = az + (bz - az) * t0, py = heightAt(px, pz);
      piers.push(new THREE.BoxGeometry(0.5, H + 0.9, 0.5).rotateY(-ang).translate(px, py + H / 2 - 0.15, pz));
      piers.push(new THREE.BoxGeometry(0.62, 0.14, 0.62).rotateY(-ang).translate(px, py + H + 0.37, pz));
    }
  }
  for (const [list, mat] of [[walls, plaster], [caps, coping], [piers, coping]]) {
    if (!list.length) continue;
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  // glowing amber line along the boundary, faded in only when seen from above (see updateLandmarks)
  const line = { pos: [], idx: [], uv: [] };
  ribbon([...ring, ring[0]], 16, 0.9, line, true);
  boundaryLine = new THREE.Mesh(toGeo(line), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uOpacity; varying vec2 vUv;
      void main(){ float d = abs(vUv.y - 0.5) * 2.0; // bright core, soft halo
        gl_FragColor = vec4(1.0, 0.71, 0.27, uOpacity * (0.75 * (1.0 - smoothstep(0.18, 0.32, d)) + 0.35 * (1.0 - d) * (1.0 - d))); }`,
  }));
  boundaryLine.renderOrder = 2;
  scene.add(boundaryLine);
}


// ---------- courts and the cricket square ----------
// OSM gives each court block as one outline. Courts are laid out in it on a grid of standard sizes (with
// run-off), long axis north-south as on the imagery, evenly spaced. Surfaces, markings and equipment are drawn
// to the official dimensions.
const COURT = {
  basketball: { L: 28, W: 15, fpL: 32, fpW: 19, base: '#3f63a8', edge: '#3f63a8' },
  tennis: { L: 23.77, W: 10.97, fpL: 36.6, fpW: 18.3, base: '#3e63a6', edge: '#4f8a68' },
  badminton: { L: 13.4, W: 6.1, fpL: 19, fpW: 11, base: '#3e63a6', edge: '#4f8a68' },
  volleyball: { L: 18, W: 9, fpL: 24, fpW: 15, base: '#3e63a6', edge: '#4f8a68' },
};
const PX = 24; // texture pixels per metre
const MARGIN = 1.6; // surface beyond the lines, metres

/** m: surface beyond the lines; bare: plain concrete, as the small blocks look on the imagery */
function courtTexture(kind, m = MARGIN, bare = false) {
  const c = bare ? { ...COURT[kind], base: '#b3aa9b', edge: '#b3aa9b' } : COURT[kind], L = c.L + 2 * m, W = c.W + 2 * m, key = bare ? '#bd9f90' : '#d98a72';
  return canvasTex(Math.round(W * PX), Math.round(L * PX), (ctx, w, h) => {
    // canvas: x across the court (W), y along it (L); origin at the court centre
    ctx.fillStyle = c.edge; ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    const R = (x, y, ww, hh, fill) => { ctx.fillStyle = fill; ctx.fillRect(x * PX, y * PX, ww * PX, hh * PX); };
    R(-c.W / 2, -c.L / 2, c.W, c.L, c.base);
    ctx.strokeStyle = '#f5f5f0'; ctx.lineWidth = Math.max(2, 0.07 * PX);
    const line = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0 * PX, y0 * PX); ctx.lineTo(x1 * PX, y1 * PX); ctx.stroke(); };
    const rect = (x, y, ww, hh) => ctx.strokeRect(x * PX, y * PX, ww * PX, hh * PX);
    const arc = (x, y, r, a0, a1) => { ctx.beginPath(); ctx.arc(x * PX, y * PX, r * PX, a0, a1); ctx.stroke(); };
    const hl = c.L / 2, hw = c.W / 2;
    rect(-hw, -hl, c.W, c.L);
    if (kind === 'basketball') {
      line(-hw, 0, hw, 0);
      ctx.fillStyle = key;
      ctx.beginPath(); ctx.arc(0, 0, 1.8 * PX, 0, 7); ctx.fill(); arc(0, 0, 1.8, 0, 7);
      for (const s of [-1, 1]) {
        const yb = s * hl, yf = s * (hl - 5.8);
        R(-2.45, Math.min(yb, yf), 4.9, 5.8, key); rect(-2.45, Math.min(yb, yf), 4.9, 5.8);
        arc(0, yf, 1.8, s > 0 ? Math.PI : 0, s > 0 ? 2 * Math.PI : Math.PI);
        // three-point line: straight 0.9 m in from the sidelines, then an arc of 6.75 m round the basket
        const by = s * (hl - 1.575), a = Math.asin((hw - 0.9) / 6.75), yj = by - s * 6.75 * Math.cos(a);
        line(-(hw - 0.9), yb, -(hw - 0.9), yj); line(hw - 0.9, yb, hw - 0.9, yj);
        arc(0, by, 6.75, s > 0 ? -Math.PI / 2 - a : Math.PI / 2 - a, s > 0 ? -Math.PI / 2 + a : Math.PI / 2 + a);
      }
    } else if (kind === 'tennis') {
      const sw = 4.115;
      line(-sw, -hl, -sw, hl); line(sw, -hl, sw, hl);
      line(-sw, -6.4, sw, -6.4); line(-sw, 6.4, sw, 6.4); line(0, -6.4, 0, 6.4);
      line(0, -hl, 0, -hl + 0.2); line(0, hl, 0, hl - 0.2);
    } else if (kind === 'badminton') {
      line(-hw + 0.46, -hl, -hw + 0.46, hl); line(hw - 0.46, -hl, hw - 0.46, hl);
      for (const s of [-1, 1]) { line(-hw, s * 1.98, hw, s * 1.98); line(-hw, s * (hl - 0.76), hw, s * (hl - 0.76)); line(0, s * 1.98, 0, s * hl); }
    } else if (kind === 'volleyball') {
      line(-hw, 0, hw, 0); line(-hw, -3, hw, -3); line(-hw, 3, hw, 3);
    }
  });
}

function netTexture() {
  return canvasTex(64, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(30,30,30,0.95)'; ctx.lineWidth = 2;
    for (let i = 0; i <= w; i += 8) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.moveTo(0, i); ctx.lineTo(w, i); ctx.stroke(); }
  }, true);
}

/** Court positions inside one OSM court block: [{x, z, ang}] */
function layoutCourts(poly, spec, count) {
  const ob = orientedBox(poly);
  if (count) { // a known number of courts, end to end
    const fr = frameOf(ob.cx, ob.cz, ob.ang), k = Math.min(1, (ob.len / count - 1.6) / spec.L, (ob.wid - 1.4) / spec.W);
    return Array.from({ length: count }, (_, i) => { const [x, z] = fr.to((i + 0.5) / count * ob.len - ob.len / 2, 0); return { x, z, ang: ob.ang, k }; });
  }
  const tries = [];
  for (const [ang, Lav, Wav] of [[ob.ang, ob.len, ob.wid], [ob.ang + Math.PI / 2, ob.wid, ob.len]]) {
    const ns = Math.abs(Math.sin(ang)); // 1 when the court's long axis runs north-south
    for (const [fl, fw] of [[spec.fpL, spec.fpW], [spec.L + 2, spec.W + 2]]) {
      const rows = Math.floor(Lav / fl), cols = Math.floor(Wav / fw);
      if (rows * cols > 0) tries.push({ ang, Lav, Wav, rows, cols, score: ns * 10 + (fl === spec.fpL ? 5 : 0) + rows * cols * 0.01 });
    }
  }
  if (!tries.length) { // block no bigger than a court: one court, shrunk to fit if need be
    const k = Math.min(1, (ob.len - 0.2) / spec.L, (ob.wid - 0.2) / spec.W);
    return k > 0.6 ? [{ x: ob.cx, z: ob.cz, ang: ob.ang, k }] : [];
  }
  const t = tries.sort((a, b) => b.score - a.score)[0];
  const frame = frameOf(ob.cx, ob.cz, t.ang), out = [];
  for (let i = 0; i < t.rows; i++) for (let j = 0; j < t.cols; j++) {
    const [x, z] = frame.to(-t.Lav / 2 + (i + 0.5) * t.Lav / t.rows, -t.Wav / 2 + (j + 0.5) * t.Wav / t.cols);
    out.push({ x, z, ang: t.ang });
  }
  return out;
}

function buildCourts(data, scene) {
  const texCache = {}, sideMat = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.95 });
  const netMat = new THREE.MeshStandardMaterial({ map: netTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.5, metalness: 0.6 });
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4 });
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xd8572a, roughness: 0.5, metalness: 0.4 });
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 });
  const posts = [], boards = [], rings = [], nets = [], tapes = [], blocks = [];
  for (const a of data.areas) {
    if (a.k !== 'pitch') continue;
    const kind = (a.sport || '').split(';')[0];
    const full = COURT[kind];
    if (kind === 'table_tennis' && data.campus && pointInRing(a.p[0][0], a.p[0][1], data.campus)) buildTent(a, scene);
    if (!full || !data.campus) continue;
    const ob = orientedBox(a.p);
    if (!pointInRing(ob.cx, ob.cz, data.campus)) continue;
    const courts = layoutCourts(a.p, full, a.rows);
    if (courts.length && a.rail !== false) blocks.push({ p: a.p, out: courts[0].k ? 1.4 : 0.3 }); // small blocks: clear of the concrete
    for (const [nth, ct] of courts.entries()) {
      const k = ct.k ?? 1, bare = !!ct.k, spec = { L: full.L * k, W: full.W * k }, key = kind + bare, mg = bare ? 0.8 : MARGIN;
      const tex = texCache[key] ??= addSnow(new THREE.MeshStandardMaterial({ map: courtTexture(kind, mg, bare), roughness: bare ? 0.92 : 0.75 }), 0.5, 1.6); // to > 1: swept for play, lines show through the snow
      const L = spec.L + 2 * mg * k, W = spec.W + 2 * mg * k;
      const fr = frameOf(ct.x, ct.z, ct.ang);
      let y = -Infinity;
      for (const [u, v] of [[0, 0], [L / 2, W / 2], [-L / 2, W / 2], [L / 2, -W / 2], [-L / 2, -W / 2]]) y = Math.max(y, heightAt(...fr.to(u, v)));
      y += 0.06;
      // slab: court surface on top (u along the court = canvas y), thin sides down into the ground
      const slab = new THREE.BoxGeometry(L, 0.5, W);
      // top face UVs: BoxGeometry maps +y face u→x(L), v→-z(W); the canvas is W wide and L tall, so swap
      const uv = slab.attributes.uv, nrm = slab.attributes.normal, pos = slab.attributes.position;
      for (let i = 0; i < uv.count; i++) if (nrm.getY(i) > 0.5) uv.setXY(i, pos.getZ(i) / W + 0.5, pos.getX(i) / L + 0.5);
      slab.rotateY(-ct.ang).translate(ct.x, y - 0.25, ct.z);
      const m = new THREE.Mesh(slab, [sideMat, sideMat, tex, sideMat, sideMat, sideMat]);
      m.receiveShadow = true;
      scene.add(m);
      fields.push({ kind, fr, y, L: spec.L, W: spec.W, nth });
      const hw = spec.W / 2, hl = spec.L / 2;
      if (kind === 'basketball') {
        for (const s of [-1, 1]) {
          posts.push(boxAt(0.18, 3.6, 0.18, s * (hl + 1.0), y + 1.8, 0, fr));
          posts.push(boxAt(2.2, 0.12, 0.12, s * (hl - 0.1), y + 3.3, 0, fr)); // arm out to the backboard
          boards.push(boxAt(0.05, 1.05, 1.8, s * (hl - 1.2), y + 3.4, 0, fr));
          const [rx, rz] = fr.to(s * (hl - 1.575), 0);
          rings.push(new THREE.TorusGeometry(0.23, 0.02, 6, 16).rotateX(Math.PI / 2).translate(rx, y + 3.05, rz));
        }
      } else {
        // net across the middle: tennis 1.07 m posts outside the doubles lines; badminton 1.55 m; volleyball 2.43 m
        const top = kind === 'tennis' ? 1.0 : kind === 'badminton' ? 1.55 : 2.43;
        const depth = kind === 'tennis' ? 1.0 : 0.76;
        const reach = hw + (kind === 'tennis' ? 0.914 : kind === 'badminton' ? 0 : 1.0);
        for (const s of [-1, 1]) posts.push(boxAt(0.08, top + 0.07, 0.08, 0, y + (top + 0.07) / 2, s * reach, fr));
        const g = new THREE.PlaneGeometry(2 * reach, depth);
        const nuv = g.attributes.uv;
        for (let i = 0; i < nuv.count; i++) nuv.setXY(i, nuv.getX(i) * reach * 2 / 0.35, nuv.getY(i) * depth / 0.35);
        g.rotateY(Math.PI / 2 - ct.ang).translate(ct.x, y + top - depth / 2, ct.z);
        nets.push(g);
        tapes.push(boxAt(0.03, 0.06, 2 * reach, 0, y + top - 0.03, 0, fr));
      }
    }
  }
  buildRails(data, scene, blocks, fenceMats());
  for (const [list, mat] of [[posts, postMat], [boards, boardMat], [rings, ringMat], [nets, netMat], [tapes, tapeMat]]) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = mat !== netMat;
    scene.add(mesh);
  }
}

// The White Tent: outline and north-south ridge from the imagery. Heights, open sides and the two tables are assumed.
function buildTent(a, scene) {
  const ob = orientedBox(a.p), fr = frameOf(ob.cx, ob.cz, ob.ang), hl = ob.len / 2, hw = ob.wid / 2, EAVE = 3, RIDGE = 4.9;
  let y = -Infinity;
  for (const [u, v] of [[0, 0], [hl, hw], [-hl, hw], [hl, -hw], [-hl, -hw]]) y = Math.max(y, heightAt(...fr.to(u, v)));
  y += 0.14;
  const add = (g, mat, cast = true) => { const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; scene.add(m); };
  add(boxAt(ob.len - 0.4, 0.6, ob.wid - 0.4, 0, y - 0.3, 0, fr), new THREE.MeshStandardMaterial({ color: 0x9c9a92, roughness: 0.9 }), false);
  const tri = [], q = (...p) => tri.push(p[0], p[1], p[2], p[0], p[2], p[3]);
  for (const s of [-1, 1]) {
    q([-hl, EAVE, s * hw], [hl, EAVE, s * hw], [hl, RIDGE, 0], [-hl, RIDGE, 0]);            // roof slope
    q([-hl, EAVE - 0.4, s * hw], [hl, EAVE - 0.4, s * hw], [hl, EAVE, s * hw], [-hl, EAVE, s * hw]); // valance
    tri.push([s * hl, EAVE - 0.4, -hw], [s * hl, EAVE - 0.4, hw], [s * hl, EAVE, hw], [s * hl, EAVE - 0.4, -hw], [s * hl, EAVE, hw], [s * hl, EAVE, -hw], [s * hl, EAVE, -hw], [s * hl, EAVE, hw], [s * hl, RIDGE, 0]); // gable
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap(([u, h, v]) => { const [x, z] = fr.to(u, v); return [x, y + h, z]; }), 3));
  g.computeVertexNormals();
  add(g, addSnow(new THREE.MeshStandardMaterial({ color: 0xf3f3ef, roughness: 0.8, side: THREE.DoubleSide, emissive: 0xf3f3ef, emissiveIntensity: 0.06 }), 0.6, 0.9));
  const poles = [];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) poles.push(boxAt(0.09, EAVE, 0.09, mix4(-hl, hl, i / 3) * 0.985, y + EAVE / 2, s * hw * 0.985, fr));
  add(mergeGeometries(poles), new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.4, metalness: 0.6 }));
  const top = [], legs = [], lines = [];
  for (const s of [-1, 1]) { // tables across the tent, end to end play along v
    const t = frameOf(...fr.to(s * hl * 0.5, 0), ob.ang + Math.PI / 2);
    top.push(boxAt(2.74, 0.04, 1.525, 0, y + 0.74, 0, t));
    lines.push(boxAt(0.02, 0.15, 1.83, 0, y + 0.835, 0, t), boxAt(2.74, 0.004, 0.015, 0, y + 0.763, 0, t));
    for (const e of [-1, 1]) { lines.push(boxAt(0.02, 0.004, 1.525, e * 1.36, y + 0.763, 0, t), boxAt(2.74, 0.004, 0.02, 0, y + 0.763, e * 0.75, t)); for (const f of [-1, 1]) legs.push(boxAt(0.05, 0.72, 0.05, e * 0.95, y + 0.36, f * 0.6, t)); }
    fields.push({ kind: 'tabletennis', fr: t, y, L: 2.74, W: 1.525, nth: s < 0 ? 0 : 1 });
  }
  add(mergeGeometries(top), new THREE.MeshStandardMaterial({ color: 0x1f4f8f, roughness: 0.5 }));
  add(mergeGeometries(legs), new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 0.5 }));
  add(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 }), false);
}
const mix4 = (a, b, t) => a + (b - a) * t;

function buildCricket(data, scene) {
  const PXM = 32;
  const turf = addSnow(new THREE.MeshStandardMaterial({ roughness: 0.95, map: canvasTex(8 * PXM, 30 * PXM, (ctx, w, h) => {
    // worn square with the match pitch (20.12 × 3.05 m) and its creases, drawn to scale
    ctx.fillStyle = '#76684a'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '70,60,35' : '170,150,105'},0.25)`; ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
    ctx.translate(w / 2, h / 2);
    ctx.fillStyle = '#a3906a'; ctx.fillRect(-1.525 * PXM, -11.5 * PXM, 3.05 * PXM, 23 * PXM);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    for (const s of [-1, 1]) {
      const bowl = s * 10.06, pop = s * (10.06 - 1.22);
      ctx.beginPath(); ctx.moveTo(-1.32 * PXM, bowl * PXM); ctx.lineTo(1.32 * PXM, bowl * PXM); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-1.83 * PXM, pop * PXM); ctx.lineTo(1.83 * PXM, pop * PXM); ctx.stroke();
      for (const x of [-1.32, 1.32]) { ctx.beginPath(); ctx.moveTo(x * PXM, pop * PXM); ctx.lineTo(x * PXM, (bowl + s * 1.22) * PXM); ctx.stroke(); }
    }
  }) }), 0.5, 1.6);
  const mat = addSnow(new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTex(8 * 16, 31 * 16, (ctx, w, h) => {
    ctx.fillStyle = '#6c7a48'; ctx.fillRect(0, 0, w, h);
    const tiles = [['#ab9c6c', 0.6], ['#b3a474', 10.9], ['#a69564', 21.0]];  // matting: pale, but not paper-white under bloom
    for (const [c, y0] of tiles) { ctx.fillStyle = c; ctx.fillRect(0.4 * 16, y0 * 16, 7.2 * 16, 9.6 * 16); }
  }) }), 0.6, 0.9);
  const side = new THREE.MeshStandardMaterial({ color: 0x8f8058, roughness: 0.95 });
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0xf0e6cf, roughness: 0.6 });
  const stumps = [], discs = [];
  for (const c of data.cricket || []) {
    const ang = (c.ang || 0) * Math.PI / 180 + Math.PI / 2; // 0 = north-south
    const fr = frameOf(c.x, c.z, ang);
    let y = -Infinity;
    for (const [u, v] of [[0, 0], [c.len / 2, c.wid / 2], [-c.len / 2, c.wid / 2], [c.len / 2, -c.wid / 2], [-c.len / 2, -c.wid / 2]]) y = Math.max(y, heightAt(...fr.to(u, v)));
    y += 0.05;
    const slab = new THREE.BoxGeometry(c.len, 0.4, c.wid);
    const uv = slab.attributes.uv, nrm = slab.attributes.normal, pos = slab.attributes.position;
    for (let i = 0; i < uv.count; i++) if (nrm.getY(i) > 0.5) uv.setXY(i, pos.getZ(i) / c.wid + 0.5, pos.getX(i) / c.len + 0.5);
    slab.rotateY(-ang).translate(c.x, y - 0.2, c.z);
    const m = new THREE.Mesh(slab, [side, side, c.kind === 'mat' ? mat : turf, side, side, side]);
    m.receiveShadow = true;
    scene.add(m);
    if (c.kind !== 'mat') {
      fields.push({ kind: 'cricket', fr, y, L: c.len, W: c.wid });
      for (const s of [-1, 1]) for (const dv of [-0.114, 0, 0.114]) {
        const [x, z] = fr.to(s * 10.06, dv);
        stumps.push(new THREE.CylinderGeometry(0.018, 0.018, 0.71, 6).translate(x, y + 0.355, z));
      }
    }
    if (c.circle) { // the inner (30-yard) circle, marked with white discs as on match days
      const n = Math.round(2 * Math.PI * c.circle / 4);
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, x = c.x + Math.cos(a) * c.circle, z = c.z + Math.sin(a) * c.circle;
        discs.push(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 10).translate(x, heightAt(x, z) + 0.03, z));
      }
    }
  }
  if (stumps.length) { const s = new THREE.Mesh(mergeGeometries(stumps), stumpMat); s.castShadow = true; scene.add(s); }
  if (discs.length) scene.add(new THREE.Mesh(mergeGeometries(discs), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })));
}

// ---------- amphitheatre ----------
// Seen on the imagery: a circle of about 16.6 m, one half pale steps, the other a brown floor. TIERS and RISE are assumed.
const TIERS = 4, RISE = 0.38, PIT = 2.9;
/** Places to sit (life.js): [{x, y, z, h}], h = heading. Filled by buildAmphitheatre and buildYard (yard: chairs in the canteen yard). */
export const seats = [];
export const stage = { on: false, x: 0, y: 0, z: 0, h: 0 };

function buildAmphitheatre(a, scene) {
  const { x: cx, z: cz, r: R } = a, mid = (a.seats - 90) * Math.PI / 180, A0 = mid - Math.PI / 2, A1 = mid + Math.PI / 2; // angles from east towards south
  let y = -Infinity;
  for (let i = 0; i < 24; i++) { // level with the highest ground under the floor; the steps cover the slope behind it
    const t = i / 24 * 6.283, seat = Math.cos(t - mid) > 0;
    for (const r of seat ? [0, PIT] : [0, R / 2, R]) y = Math.max(y, heightAt(cx + Math.cos(t) * r, cz + Math.sin(t) * r));
  }
  y += 0.05;
  const deep = 1.6, step = (R - PIT) / TIERS, WALL = 0.36, N = 48;
  const at = (r, t) => [cx + Math.cos(t) * r, cz + Math.sin(t) * r];
  const mesh = () => ({ pos: [], uv: [], col: [] });
  const quad = (g, p, uv, c) => { for (const i of [0, 1, 2, 0, 2, 3]) { g.pos.push(...p[i]); g.uv.push(...uv[i]); g.col.push(c.r, c.g, c.b); } };
  const C = h => new THREE.Color(h);
  /** Part of a ring: top, inner and outer faces, and both ends. */
  const block = (g, r0, r1, t0, t1, y0, y1, top, side, S = 1.6) => {
    const n = Math.max(1, Math.ceil(N * (t1 - t0) / Math.PI));
    for (let i = 0; i < n; i++) {
      const t = t0 + (t1 - t0) * i / n, u = t0 + (t1 - t0) * (i + 1) / n, [ax, az] = at(r0, t), [bx, bz] = at(r1, t), [dx, dz] = at(r0, u), [ex, ez] = at(r1, u);
      quad(g, [[ax, y1, az], [dx, y1, dz], [ex, y1, ez], [bx, y1, bz]], [[t * r1 / S, r0 / S], [u * r1 / S, r0 / S], [u * r1 / S, r1 / S], [t * r1 / S, r1 / S]], top);
      const v0 = y0 / S, v1 = y1 / S;
      if (r0 > 0) quad(g, [[ax, y0, az], [dx, y0, dz], [dx, y1, dz], [ax, y1, az]], [[t * r0 / S, v0], [u * r0 / S, v0], [u * r0 / S, v1], [t * r0 / S, v1]], side);
      quad(g, [[ex, y0, ez], [bx, y0, bz], [bx, y1, bz], [ex, y1, ez]], [[u * r1 / S, v0], [t * r1 / S, v0], [t * r1 / S, v1], [u * r1 / S, v1]], side);
    }
    if (t1 - t0 < 6.28) for (const [t, s] of [[t0, 1], [t1, -1]]) {
      const [p, q] = s > 0 ? [at(r1, t), at(r0, t)] : [at(r0, t), at(r1, t)], [u0, u1] = s > 0 ? [r1, r0] : [r0, r1];
      quad(g, [[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], [[u0 / S, y0 / S], [u1 / S, y0 / S], [u1 / S, y1 / S], [u0 / S, y1 / S]], side);
    }
  };
  const add = (g, mat) => {
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    b.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    b.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
    b.computeVertexNormals();
    const m = new THREE.Mesh(b, mat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  };
  const noise = (w, h, base, n, dark, light) => canvasTex(w, h, g => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? dark : light; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 5, 1 + Math.random() * 3); }
  }, true);

  // steps: brown stone with a paler nosing, two aisles with half steps
  const conc = mesh(), tread = C('#94795f'), riser = C('#6f5846'), nose = C('#b59c80');
  block(conc, 0, PIT + 0.02, A0, A1, y - deep, y + 0.02, tread, riser);
  for (let i = 0; i < TIERS; i++) {
    const r0 = PIT + i * step, h = y + (i + 1) * RISE;
    block(conc, r0, R, A0, A1, h - RISE - (i ? 0 : deep), h, tread, riser);
    block(conc, r0 - 0.03, r0 + 0.12, A0, A1, h - 0.07, h + 0.012, nose, nose);
  }
  const aisles = [mid - 0.62, mid + 0.62];
  for (const t of aisles) for (let i = 0; i < TIERS; i++) {
    const r0 = PIT + i * step, w = 0.55 / r0;
    block(conc, r0 - 0.4, r0, t - w, t + w, y + i * RISE - 0.05, y + (i + 0.5) * RISE, nose, riser);
  }
  add(conc, addSnow(new THREE.MeshStandardMaterial({ map: noise(256, 256, '#f4f2ee', 1400, 'rgba(70,62,50,0.10)', 'rgba(255,255,255,0.5)'), vertexColors: true, roughness: 0.93, side: THREE.DoubleSide }), 0.55, 0.95));

  // low rubble-stone wall behind the top step, with a concrete coping to lean on
  const wall = mesh(), white = C('#ffffff'), cope = mesh(), top = y + TIERS * RISE + 0.5;
  block(wall, R, R + WALL, A0, A1, y - deep, top, white, white, 2.4);
  block(cope, R - 0.05, R + WALL + 0.05, A0 - 0.006, A1 + 0.006, top, top + 0.09, tread, nose);
  const rnd = (s => () => ((s = (s * 16807) % 2147483647) / 2147483647))(4021);
  const stone = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#b3aa94'; g.fillRect(0, 0, w, h); rubble(g, w, h, 512 / 2.4, rnd); }, true);
  const stoneMat = addSnow(new THREE.MeshStandardMaterial({ map: stone, roughness: 0.95, side: THREE.DoubleSide }), 0.6, 0.95);
  add(cope, addSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), 0.5, 0.95));

  // open floor on the other half: pale pavers laid in rings, inside a stone kerb
  const floor = mesh(), kerb = mesh();
  block(floor, 0, R, A1, A1 + Math.PI, y - deep, y, white, white);
  const fl = canvasTex(1024, 1024, (g, w) => {
    const k = w / 2 / R;
    g.fillStyle = '#8d8779'; g.fillRect(0, 0, w, w);
    g.translate(w / 2, w / 2);
    for (let r = 0.15; r < R; r += 0.24) {
      const n = Math.max(4, Math.round(6.283 * r / 0.42)), off = Math.random();
      for (let i = 0; i < n; i++) {
        g.fillStyle = `hsl(${36 + Math.random() * 12},${9 + Math.random() * 8}%,${62 + Math.random() * 11}%)`;
        const t0 = (i + off) / n * 6.283 + 0.02 / r, t1 = (i + 1 + off) / n * 6.283 - 0.02 / r;
        g.beginPath(); g.arc(0, 0, r * k, t0, t1); g.arc(0, 0, (r + 0.21) * k, t1, t0, true); g.fill();
      }
    }
  });
  for (let i = 0; i < floor.pos.length / 3; i++) { floor.uv[i * 2] = (floor.pos[i * 3] - cx) / R / 2 + 0.5; floor.uv[i * 2 + 1] = 0.5 - (floor.pos[i * 3 + 2] - cz) / R / 2; }
  add(floor, addSnow(new THREE.MeshStandardMaterial({ map: fl, roughness: 0.94, side: THREE.DoubleSide }), 0.55, 0.95));
  block(wall, R, R + 0.26, A1, A1 + Math.PI, y - deep, y, white, white, 2.4);
  block(kerb, R - 0.02, R + 0.3, A1, A1 + Math.PI, y, y + 0.1, tread, nose);
  // the ground falls away on this side: a few steps up to the floor, opposite the seating
  const back = mid + Math.PI, [gx, gz] = at(R + 2, back), nUp = Math.max(1, Math.ceil((y - heightAt(gx, gz)) / 0.17)), GO = 0.34, HALF = 0.15;
  for (let i = 0; i < nUp; i++) block(kerb, R + 0.28 + i * GO, R + 0.3 + (i + 1) * GO, back - HALF, back + HALF, y - deep, y + 0.1 - (i + 1) * 0.17, tread, riser);
  add(kerb, addSnow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), 0.55, 0.95));

  add(wall, stoneMat);

  // where feet go, what stops a walker, and who sits where
  const inHalf = (x, z) => (x - cx) * Math.cos(mid) + (z - cz) * Math.sin(mid) > 0;
  decks.push((x, z) => {
    const d = Math.hypot(x - cx, z - cz);
    if (d > R + 0.3) {
      const i = Math.floor((d - R - 0.3) / GO), t = Math.atan2(z - cz, x - cx) - back;
      return i < nUp && Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) < HALF ? y + 0.1 - (i + 1) * 0.17 : null;
    }
    return inHalf(x, z) && d > PIT ? y + Math.min(TIERS, Math.floor((d - PIT) / step) + 1) * RISE : y;
  });
  const ring = [];
  for (let i = 0; i <= 20; i++) ring.push(at(R, A0 + Math.PI * i / 20));
  for (let i = 20; i >= 0; i--) ring.push(at(R + WALL, A0 + Math.PI * i / 20));
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
  footprints.push({ p: ring, b: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], top });
  const [sx, sz] = at(1.9, mid + Math.PI);
  Object.assign(stage, { on: true, x: sx, y, z: sz, h: Math.atan2(Math.cos(mid), Math.sin(mid)) });
  for (const [i, t] of [[0, -0.28], [0, 0.05], [0, 0.95], [1, -0.95], [1, -0.2], [1, -0.08], [1, 0.33], [2, 0.12], [2, 0.21], [2, -0.36], [2, 0.86], [3, -0.16], [3, -0.88], [3, 0.4]]) {
    const [x, z] = at(PIT + (i + 0.74) * step, mid + t);
    seats.push({ x, z, y: y + (i + 1) * RISE, h: Math.atan2(sx - x, sz - z) });
  }
}

// ---------- the national flag ----------
// Source colours are a little stronger than the official ones, because the film-like tone mapping softens them.
// 3:2, saffron, white and green, navy Ashoka Chakra with 24 spokes on the white band (three quarters of its height).
const flagTime = { value: 0 }, flags = [];
function flagTexture() {
  return canvasTex(1536, 1024, (g, w, h) => {
    ['#ff7d0a', '#ffffff', '#0a7a04'].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, Math.round(i * h / 3), w, Math.ceil(h / 3)); });
    const R = h / 8, S = Math.PI / 12;
    g.translate(w / 2, h / 2);
    g.strokeStyle = g.fillStyle = '#000080';
    g.lineWidth = R * 0.1; g.beginPath(); g.arc(0, 0, R * 0.95, 0, 7); g.stroke();
    g.beginPath(); g.arc(0, 0, R * 0.18, 0, 7); g.fill();
    for (let i = 0; i < 24; i++) {
      g.save(); g.rotate(i * S);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(R * 0.42, R * 0.036); g.lineTo(R * 0.9, 0); g.lineTo(R * 0.42, -R * 0.036); g.fill();   // spoke
      g.rotate(S / 2); g.beginPath(); g.arc(R * 0.89, 0, R * 0.04, 0, 7); g.fill();                                                    // dot between spokes
      g.restore();
    }
  });
}
function buildFlag(f, scene) {
  const y = heightAt(f.x, f.z), H = f.height ?? 12, W = 3.6, D = 2.4, grp = new THREE.Group();
  grp.position.set(f.x, y, f.z);
  const stone = addSnow(new THREE.MeshStandardMaterial({ color: 0xf1efe9, roughness: 0.7 }), 0.6, 1.3);
  [[2.2, 0.3, -0.05], [1.6, 0.28, 0.24], [1.0, 0.45, 0.6]].forEach(([s, h, cy]) => grp.add(new THREE.Mesh(new THREE.BoxGeometry(s, h + (cy < 0 ? 0.9 : 0), s).translate(0, cy - (cy < 0 ? 0.3 : 0), 0), stone)));
  grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, H, 12).translate(0, 0.8 + H / 2, 0), new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.3, metalness: 0.7 })));
  grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10).translate(0, 0.85 + H, 0), new THREE.MeshStandardMaterial({ color: 0xd9a93a, roughness: 0.3, metalness: 0.8 })));
  const mat = selfLit(new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.8, side: THREE.DoubleSide })), lit = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    lit.call(mat, sh, r);
    sh.uniforms.uTime = flagTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        // ripples run from the pole to the free end and grow on the way; gusts make them swell and settle
        float fa = position.x / ${W.toFixed(1)}, grow = fa * (1.6 - 0.6 * fa), gust = 0.8 + 0.2 * sin(uTime * 0.9) + 0.12 * sin(uTime * 2.3);
        float p1 = position.x * 2.5 - uTime * 6.0 + position.y * 0.55, p2 = position.x * 5.2 - uTime * 9.5 - position.y * 1.1;
        float a1 = 0.27 * grow * gust, a2 = 0.06 * grow;
        objectNormal = normalize(vec3(-(a1 * 2.5 * cos(p1) + a2 * 5.2 * cos(p2)), -(a1 * 0.55 * cos(p1) - a2 * 1.1 * cos(p2)), 1.0));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += a1 * sin(p1) + a2 * sin(p2);
        transformed.x -= 0.16 * fa * gust;
        transformed.y += -0.2 * fa * fa * (1.35 - gust * 0.5) + 0.05 * fa * sin(p1 + 0.8);`);
  };
  mat.customProgramCacheKey = () => 'flag';
  night.floodLit.push([mat, 1.5]); // the national flag is lit when it flies after dark
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(W, D, 56, 16).translate(W / 2 + 0.06, 0, 0), mat);
  cloth.position.y = 0.8 + H - D / 2 - 0.15;
  cloth.userData.wind = cloth.rotation.y = f.wind ?? -Math.PI / 2; // flies along the front of the Main Faculty Building, broadside to the drive
  flags.push(cloth);
  cloth.frustumCulled = false;
  grp.add(cloth);
  grp.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  scene.add(grp);
}
export function updateFlag(dt) {
  const t = flagTime.value += dt;
  for (const c of flags) c.rotation.y = c.userData.wind + 0.16 * Math.sin(t * 0.43) + 0.07 * Math.sin(t * 1.1 + 1); // the wind veers a little
}

// ---------- public ----------
export function buildLandmarks(data, scene) {
  for (const f of data.flags || []) buildFlag(f, scene);
  if (data.amphi) buildAmphitheatre(data.amphi, scene);
  if (data.yard) buildYard(data.yard, scene, { seats, night, selfLit });
  for (const a of data.areas) if (a.k === 'track') buildStadium(a, data, scene);
  buildCourts(data, scene);
  buildCricket(data, scene);
  for (const g of data.gates || []) buildGate(g, scene);
  if (data.campus) buildBoundary(data, scene);
}

/** n: 0 = day … 1 = night. Floodlights and gate lamps come on at dusk. */
export function setLandmarksNight(n) {
  for (const m of night.floodHeads) m.emissiveIntensity = n * 3.5;
  for (const m of night.floodPools) m.opacity = n * 0.03;
  for (const [m, k] of night.floodLit) m.emissiveIntensity = n * k * 0.55;
  for (const m of night.globes) m.emissiveIntensity = n * 4;
}

/** Fade the dashed boundary in as the camera pulls back (invisible at street level). */
export function updateLandmarks(camera) {
  const h = camera.position.y;
  setFocus(THREE.MathUtils.smoothstep(h, 45, 150));
  if (!boundaryLine) return;
  boundaryLine.material.uniforms.uOpacity.value = THREE.MathUtils.smoothstep(h, 45, 150);
}
