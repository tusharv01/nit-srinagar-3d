// The Main Gate, modelled on photos from 2026: two pillars clad in stainless steel (one much taller), a blue name board
// across them, a steel beam that sweeps down over the board, a curved strut on the right over the side gate, arched steel
// gates standing open, and black granite walls with red plaques. Heights are estimated from the photos.
// Local axes, as you face the gate from the road: x to the right, y up, z towards you. Metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addSnow } from './world.js';
import { rails } from './rails.js';
import { selfLit } from './landmarks.js';

const LEFT = -3.6, RIGHT = 3.65, POST = 0.95, TALL = 9.9, SHORT = 7.3, BOARD = [-4.8, 4.95, 5.4, 6.55]; // board: x0, x1, y0, y1
/** Stretch of the boundary wall that this gate replaces, in local x. */
export const GATE_SPAN = [-11.05, 9.35];

const at = (g, x, y, z) => g.translate(x, y, z);
const box = (w, h, d, x, y, z) => at(new THREE.BoxGeometry(w, h, d), x, y, z);
/** Texture coordinates in metres, projected along the main direction of each face, so the cladding has one scale everywhere. */
function metric(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c);
    const n = [Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)], k = n[2] >= n[0] && n[2] >= n[1] ? [0, 1] : n[0] >= n[1] ? [2, 1] : [0, 2];
    for (let j = 0; j < 3; j++) { a.fromBufferAttribute(p, i + j); uv.set([a.getComponent(k[0]), a.getComponent(k[1])], (i + j) * 2); }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
const merge = list => mergeGeometries(list.map(metric));

/** Brushed steel sheets with seams, a little uneven from sheet to sheet. */
function steelTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'); let s = 5; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const v = 205 + R() * 26, d = g.createLinearGradient(i * 256, j * 256, i * 256 + 256, j * 256 + 256);
    d.addColorStop(0, `rgb(${v},${v + 1},${v + 3})`); d.addColorStop(0.5, `rgb(${v - 16},${v - 14},${v - 11})`); d.addColorStop(1, `rgb(${v - 4},${v - 3},${v})`);
    g.fillStyle = d; g.fillRect(i * 256, j * 256, 256, 256);
  }
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '70,74,80'},0.05)`; g.fillRect(R() * 512, R() * 512, 1, 20 + R() * 90); }
  g.strokeStyle = 'rgba(52,56,62,0.75)'; g.lineWidth = 2;
  for (const q of [1, 257]) { g.beginPath(); g.moveTo(q, 0); g.lineTo(q, 512); g.moveTo(0, q); g.lineTo(512, q); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(1 / 1.9, 1 / 1.9);
  return t;
}
function boardTexture(text) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 242;
  const g = c.getContext('2d'), d = g.createLinearGradient(0, 0, 0, 242);
  d.addColorStop(0, '#2a78c4'); d.addColorStop(1, '#1a5ea6'); g.fillStyle = d; g.fillRect(0, 0, 2048, 242);
  if (text) { // raised white letters, with the shadow they throw on the board
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 150px "Arial Narrow", "Helvetica Neue Condensed", "Liberation Sans Narrow", Arial, sans-serif';
    for (const [o, col] of [[7, '#0d3767'], [0, '#ffffff']]) { g.fillStyle = col; g.fillText(text, 1024 - o, 126 + o, 1950); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}
function plaqueTexture() {
  const c = document.createElement('canvas'); c.width = 384; c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#7d3a30'; g.fillRect(0, 0, 384, 512); g.strokeStyle = '#b9bdc1'; g.lineWidth = 16; g.strokeRect(8, 8, 368, 496);
  g.fillStyle = '#f0e6da'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 50px "Kohinoor Devanagari", "Devanagari Sangam MN", "Noto Sans Devanagari", sans-serif';
  ['राष्ट्रीय', 'प्रौद्योगिकी', 'संस्थान', 'श्रीनगर'].forEach((w, i) => g.fillText(w, 192, 112 + i * 96, 320));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Flat shape between an upper and a lower curve through [x, y] points, given some depth. */
function band(upper, lower, depth) {
  const crv = p => new THREE.SplineCurve(p.map(q => new THREE.Vector2(...q))).getPoints(28);
  return new THREE.ExtrudeGeometry(new THREE.Shape([...crv(upper), ...crv(lower).reverse()]), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}
/** Square pillar with a slanting top. */
function pillar(x, h) {
  const g = box(POST, h + 0.6, POST, x, h / 2 - 0.3, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 1 && p.getX(i) > x) p.setY(i, h - 0.38);
  g.computeVertexNormals();
  return g;
}
/** One gate leaf from its hinge (x = 0) to its free edge (x = w), rising in a quarter arch. */
function leaf(w, low, high) {
  const top = x => low + (high - low) * Math.sqrt(Math.max(0, 1 - ((w - x) / w) ** 2)), g = [], n = Math.round(w / 0.105);
  for (let i = 1; i < n; i++) { const x = w * i / n, h = top(x) - 0.12; g.push(at(new THREE.CylinderGeometry(0.0125, 0.0125, h, 6, 1, true), x, 0.12 + h / 2, 0)); }
  g.push(box(0.07, low, 0.06, 0.035, low / 2 + 0.05, 0), box(0.07, high, 0.06, w - 0.035, high / 2 + 0.05, 0), box(w, 0.07, 0.06, w / 2, 0.12, 0));
  g.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => { const x = w * (1 - Math.cos(i / 24 * Math.PI / 2)); return new THREE.Vector3(x, top(x), 0); })), 40, 0.034, 8));
  for (const y of [1.2, 2.0]) g.push(box(w, 0.24, 0.035, w / 2, y, 0)); // plain bands, with rings between them
  for (let i = 0, k = Math.floor(w / 0.3); i < k; i++) g.push(at(new THREE.TorusGeometry(0.12, 0.013, 6, 18), w * (i + 0.5) / k, 1.6, 0));
  return g;
}

export function buildMainGate(gate, scene, night) {
  const c = Math.cos(gate.ang), s = Math.sin(gate.ang), root = new THREE.Group();
  root.matrixAutoUpdate = false; root.matrix.makeBasis(new THREE.Vector3(-s, 0, c), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-c, 0, -s)).setPosition(gate.x, gate.y, gate.z);
  const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; root.add(m); return m; };
  const steel = addSnow(new THREE.MeshStandardMaterial({ map: steelTexture(), color: 0xc4c8cc, roughness: 0.36, metalness: 0.72, envMapIntensity: 0.85, side: THREE.DoubleSide }), 0.8, 0.98);
  const granite = addSnow(new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.22, metalness: 0.1 }), 0.8, 0.98);

  for (const [m, k] of [[steel, 0.3], [granite, 0.8]]) { selfLit(m); m.emissive.set(0xffeed6); night.floodLit.push([m, k]); } // floodlit after dark

  const clad = [pillar(LEFT, TALL), pillar(RIGHT, SHORT)];
  // the beam: level across the tall pillar, then sweeping down to the board; bars hang from it
  clad.push(band([[-4.85, 8.4], [-3.6, 8.42], [-2.3, 8.38], [-0.7, 8.08], [0.9, 7.5], [2.2, 6.95], [3.1, 6.5]], [[-4.85, 7.55], [-3.6, 7.6], [-2.3, 7.62], [-0.7, 7.42], [0.5, 7.02], [1.4, 6.5]], 0.66));
  const under = new THREE.SplineCurve([[-2.3, 7.62], [-0.7, 7.42], [0.5, 7.02], [1.4, 6.5]].map(q => new THREE.Vector2(...q)));
  const bars = [];
  for (let x = -2.95; x < 0.95; x += 0.28) { let y = 7.62; if (x > -2.3) for (let t = 0; t <= 1; t += 0.02) { const q = under.getPoint(t); if (q.x <= x) y = q.y; } bars.push(at(new THREE.CylinderGeometry(0.022, 0.022, y - 6.5, 6), x, (y + 6.5) / 2, 0)); }
  // the strut: out from the short pillar and down to the ground, over the side gate
  clad.push(band([[4.05, 5.45], [4.62, 5.15], [5.2, 4.35], [5.75, 3.1], [6.03, 1.6], [6.1, -0.3]], [[4.05, 4.75], [4.45, 4.35], [4.9, 3.5], [5.22, 2.5], [5.42, 1.3], [5.48, -0.3]], 0.62));
  add(merge(clad), steel);

  // name board: letters on the road side; its back is left plain, as no photo shows it
  const [x0, x1, y0, y1] = BOARD, w = x1 - x0, h = y1 - y0, blue = new THREE.MeshStandardMaterial({ color: 0x1c61a8, roughness: 0.45 });
  add(box(w, h, 0.42, (x0 + x1) / 2, (y0 + y1) / 2, 0.42), blue); add(box(RIGHT - LEFT, h * 0.8, 0.3, (LEFT + RIGHT) / 2, (y0 + y1) / 2, 0), blue);
  const map = boardTexture('NATIONAL INSTITUTE OF TECHNOLOGY SRINAGAR'), face = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.45 });
  night.floodLit.push([face, 1.1]);
  add(at(new THREE.PlaneGeometry(w, h), (x0 + x1) / 2, (y0 + y1) / 2, 0.635), face, false);

  // gates, standing open to the inside, and the side gate under the strut
  const reach = 3.02, open = 1.3, place = (list, x, turn) => list.map(g => g.rotateY(turn).translate(x, 0, -0.1));
  bars.push(...place(leaf(reach, 2.45, 4.5), LEFT + POST / 2 + 0.05, open), ...place(leaf(reach, 2.45, 4.5), RIGHT - POST / 2 - 0.05, Math.PI - open));
  bars.push(...leaf(1.25, 2.3, 2.95).map(g => g.rotateY(Math.PI).translate(5.42, 0, 0)));

  // granite walls with a steel railing and plaques
  const stone = [], wall = (a, b, high, d = 0.4) => stone.push(box(b - a, high + 0.6, d, (a + b) / 2, high / 2 - 0.3, 0));
  wall(-5.35, -4.08, 2.85, 0.75); wall(GATE_SPAN[0], -5.35, 2.2); wall(6.1, 7.0, 2.85, 0.75); wall(7.0, GATE_SPAN[1], 2.2);
  add(mergeGeometries(stone), granite);
  for (const [a, b] of [[GATE_SPAN[0], -5.35], [7.0, GATE_SPAN[1]]]) {
    bars.push(box(b - a, 0.05, 0.05, (a + b) / 2, 2.95, 0), box(b - a, 0.05, 0.05, (a + b) / 2, 2.35, 0));
    for (let x = a + 0.1; x < b; x += 0.16) bars.push(at(new THREE.CylinderGeometry(0.014, 0.014, 0.76, 6), x, 2.58, 0));
  }
  add(merge(bars), steel);
  const plaque = selfLit(new THREE.MeshStandardMaterial({ map: plaqueTexture(), roughness: 0.5 })); night.floodLit.push([plaque, 0.35]);
  for (const x of [-6.6, 8.2]) add(at(new THREE.PlaneGeometry(1.15, 1.5), x, 1.2, 0.206), plaque, false);

  // floodlights on the pillars
  const lamps = [], glow = new THREE.MeshStandardMaterial({ color: 0xe9edf0, emissive: 0xfff1d6, emissiveIntensity: 0, roughness: 0.3 });
  night.globes.push(glow);
  for (const [x, y] of [[LEFT, TALL], [RIGHT, SHORT]]) { lamps.push(box(0.34, 0.26, 0.12, x, y + 0.12, 0.2), box(0.05, 0.4, 0.05, x, y - 0.1, 0.12)); add(box(0.28, 0.2, 0.01, x, y + 0.12, 0.267), glow, false); }
  add(mergeGeometries(lamps), new THREE.MeshStandardMaterial({ color: 0x24272a, roughness: 0.6 }));
  scene.add(root); root.updateMatrixWorld(true);

  // what visitors can't walk through: walls, pillars and the open leaves
  const world = (x, z) => [gate.x - s * x - c * z, gate.z + c * x - s * z], stop = (a, b) => rails.push({ a: world(...a), b: world(...b) });
  const hx = LEFT + POST / 2 + 0.05, kx = RIGHT - POST / 2 - 0.05, dx = Math.cos(open) * reach, dz = -Math.sin(open) * reach;
  for (const z of [-0.4, 0.4]) { for (let x = GATE_SPAN[0]; x < -3.2; x += 1.4) stop([x, z], [Math.min(x + 1.4, -3.15), z]); for (let x = 3.2; x < GATE_SPAN[1]; x += 1.25) stop([x, z], [Math.min(x + 1.25, GATE_SPAN[1]), z]); }
  stop([-3.13, -0.45], [-3.13, 0.45]); stop([3.18, -0.45], [3.18, 0.45]);
  stop([hx, 0], [hx + dx, dz]); stop([kx, 0], [kx - dx, dz]);
}
