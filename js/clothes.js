// Clothes for the people on campus: half wear Kashmiri dress, half modern clothes (MODERN sets the share).
//  - winter: long woollen pherans, wide sleeves, some hands tucked inside, some carrying a kangri (wicker fire pot)
//  - warm months: women in light embroidered pherans; men in khan dress (long shirt and loose trousers), often with a waistcoat
//  - headscarves, skullcaps, karakul caps and pashmina shawls on some, bare heads on others
//  - modern: jeans with T-shirts and shirts; padded jackets, beanies and mufflers in winter
// Every garment is one instanced mesh; dress() decides who wears what in a season and sets the colours.
import * as THREE from 'three';
import { Pack } from './crowd.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SEG = 16;
export const oval = (rt, rb, h, y, open = false) => new THREE.CylinderGeometry(rt, rb, h, SEG, 1, open).scale(1, 1, 0.62).translate(0, y, 0);
export const shoulders = (r, y) => new THREE.SphereGeometry(r, SEG, 5, 0, 6.3, 0, 1.6).scale(1.06, 0.42, 0.66).translate(0, y, 0);
const wrap = (rt, rb, h, y, gap) => new THREE.CylinderGeometry(rt, rb, h, SEG, 1, true, gap / 2, Math.PI * 2 - gap).scale(1, 1, 0.68).translate(0, y, 0); // open at the front
const limb = (r0, r1, len) => new THREE.CylinderGeometry(r0, r1, len, 8).translate(0, -len / 2, 0); // pivots at its top

function paint(geo, hex) { // vertex colour, multiplied by the garment's own colour
  const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Tilla / aari needlework: a worked neckline and placket, and a border of buta (paisley) round the hem. */
export function needlework() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = 'round';
  const buta = (x, y, s, dir) => { // one paisley: a drop with a curled tip, a line inside and a dot
    g.save(); g.translate(x, y); g.scale(s * dir, s);
    for (const [k, w] of [[1, 3.4], [0.55, 2.6]]) {
      g.lineWidth = w / s; g.beginPath(); g.moveTo(5 * k, -17 * k);
      g.bezierCurveTo(-4 * k, -14 * k, -11 * k, -2 * k, -9 * k, 6 * k);
      g.bezierCurveTo(-6 * k, 15 * k, 8 * k, 14 * k, 9 * k, 4 * k);
      g.bezierCurveTo(9 * k, -4 * k, 0, -7 * k, 5 * k, -17 * k); g.stroke();
    }
    g.beginPath(); g.arc(0, 4, 2.2, 0, 7); g.fill(); g.restore();
  };
  const X = 512;
  for (const s of [-1, 1]) {
    g.lineWidth = 5; g.beginPath(); g.moveTo(X + s * 9, 0); g.lineTo(X + s * 9, 205); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.moveTo(X + s * 105, 8); g.bezierCurveTo(X + s * 100, 90, X + s * 62, 150, X, 232); g.stroke();
    buta(X + s * 40, 40, 1.35, s); buta(X + s * 38, 92, 1.1, s); buta(X + s * 30, 138, 0.85, s); buta(X + s * 76, 48, 0.9, s);
    for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(X + s * (118 - i * i * 0.9), 24 + i * 22, 3.2, 0, 7); g.fill(); }
  }
  for (const [y, w] of [[432, 4], [500, 9]]) { g.lineWidth = w; g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
  for (let i = 0; i < 28; i++) buta((i + 0.5) * 1024 / 28, 466, 1.25, i % 2 ? 1 : -1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** Kangri: clay pot in woven willow, with a hoop handle; hangs from the hand (its top is at y = 0). */
export function kangri() {
  const pot = new THREE.LatheGeometry([[0.055, -0.33], [0.1, -0.27], [0.115, -0.2], [0.085, -0.14], [0.1, -0.11]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
  const out = [paint(pot, 0xa9753d)];
  for (const [r, y, c] of [[0.108, -0.25, 0x6e4522], [0.117, -0.2, 0xc98f4c], [0.094, -0.155, 0x6e4522], [0.1, -0.11, 0x8d5426]]) out.push(paint(new THREE.TorusGeometry(r, 0.009, 5, 14).rotateX(Math.PI / 2).translate(0, y, 0), c));
  out.push(paint(new THREE.TorusGeometry(0.095, 0.009, 5, 12, Math.PI).scale(1, 1.15, 1).translate(0, -0.11, 0), 0xb07a3e));
  return mergeGeometries(out);
}

const jean = () => mergeGeometries([ // straight trousers, light trainers
  paint(new THREE.CylinderGeometry(0.088, 0.062, 0.8, 8).translate(0, -0.4, 0), 0xffffff),
  paint(new THREE.BoxGeometry(0.084, 0.06, 0.22).translate(0, -0.845, 0.045), 0xe9e9e6)]);
/** Padded jacket: quilted rings. */
export function puffer() {
  const pts = [[0.17, 0.82]];
  for (let i = 0; i < 5; i++) { const y = 0.86 + i * 0.112; pts.push([0.2, y], [0.232, y + 0.03], [0.236, y + 0.07], [0.205, y + 0.108]); }
  pts.push([0.15, 1.46], [0.085, 1.5], [0.09, 1.56], [0.07, 1.565]);
  return new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), SEG).scale(1, 1, 0.7);
}
const leg = () => mergeGeometries([ // loose shalwar gathered at the ankle, dark shoe
  paint(new THREE.CylinderGeometry(0.1, 0.085, 0.72, 8).translate(0, -0.36, 0), 0xffffff),
  paint(new THREE.CylinderGeometry(0.085, 0.055, 0.1, 8).translate(0, -0.77, 0), 0xffffff),
  paint(new THREE.BoxGeometry(0.078, 0.055, 0.21).translate(0, -0.86, 0.045), 0x2a1d14)]);
export const hood = () => mergeGeometries([ // headscarf: round the face, then draped over the shoulders
  new THREE.SphereGeometry(0.132, 16, 10, 0, Math.PI * 2, 0.88, Math.PI - 0.88).rotateX(Math.PI / 2).scale(0.92, 1.14, 1).translate(0, 1.625, -0.01),
  oval(0.085, 0.12, 0.12, 1.5), shoulders(0.236, 1.412), oval(0.25, 0.256, 0.06, 1.388), // round the neck and over the shoulders
  new THREE.CylinderGeometry(0.095, 0.14, 0.42, 10).scale(1, 1, 0.3).rotateX(0.1).translate(0, 1.32, -0.135), // the end hanging down the back
  new THREE.CylinderGeometry(0.045, 0.06, 0.34, 8).scale(1, 1, 0.4).rotateX(-0.12).translate(0.075, 1.31, 0.148)]);
export const HAIR = () => new THREE.SphereGeometry(0.12, 12, 7, 0, 6.3, 0, 1.75).scale(0.95, 1.05, 1.04).rotateX(-0.4).translate(0, 1.645, -0.012);

const WOOL_M = [0x5a4632, 0x3f434a, 0x7b6a55, 0x2c3a4a, 0x4d4038, 0x4d5a45, 0x6a665f];
const WOOL_W = [0x74202f, 0x1f2f5a, 0x1d4b3b, 0x552449, 0x252127, 0x8d3d24, 0x17525c, 0x8f641d];
const LIGHT_W = [0xb23a48, 0x2b7d78, 0xc9803a, 0x7a58a0, 0xe6dcc6, 0x5487b4, 0xc26583, 0x47875a];
const KHAN = [0xf1eee5, 0xf1eee5, 0xe3d8bf, 0xb7c8d2, 0x9aa09f, 0xc6b391, 0x7f8669, 0x6f5c4a, 0x454a52];
const VEST = [0x26272b, 0x4a3626, 0x37432f, 0x555a61, 0x5f2b27];
const SCARF = [0xf0e8da, 0xd7b8b8, 0x20202a, 0x9c3546, 0x34597f, 0x71855f, 0xc99b52, 0x6b4c7c];
const SHAWL = [0xe7dac0, 0x9c3434, 0x2c476b, 0x8a6847, 0x66744d];
const MODERN = 0.5; // share of people in modern clothes
const TOPS = [0xf2f2ee, 0x2f4f86, 0x8c2f39, 0x3c6e57, 0xd8a13a, 0x5b6f8c, 0x24272e, 0xb7c9d9, 0x7a4a6b, 0xc96f4a];
const JACKETS = [0x1f2a3d, 0x24272b, 0x7c2430, 0x35543f, 0xc0802f, 0x4f5f78, 0x5a4a3c, 0x2f6f86];
const JEANS = [0x2b3a55, 0x3e5478, 0x23262d, 0x1f2430, 0x6b6558];
const ZARI = [0xe8bd58, 0xe8bd58, 0xe4e7ea, 0xf4e7c4];
const SKIN = [0xd3a37e, 0xc99873, 0xdfb692, 0xb9835c], BAG = [0x24272e, 0x35507a, 0x6e2d2d, 0x4b5a3c];

/** Builds the garments for `n` people. Returns {name: Pack}. */
export function wardrobe(n, group) {
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  const mixed = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
  const denim = mixed.clone(); // the trainers keep their own light colour: only the white parts take the colour of the jeans
  denim.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n if ( color.r < 0.98 ) vColor.xyz = color.xyz;'); };
  denim.customProgramCacheKey = () => 'denim';
  const thread = new THREE.MeshStandardMaterial({ map: needlework(), alphaTest: 0.22, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide });
  const ember = new THREE.MeshBasicMaterial({ color: 0xff6a1c });
  const parts = {};
  const part = (key, geo, mat = cloth) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    parts[key] = new Pack(m, n);
    // drawn just after the lamps' light pools, which would otherwise glow through people's legs on sloping ground
    mat.transparent = true;
    m.renderOrder = -4;
    group.add(m);
  };
  part('pheran', mergeGeometries([oval(0.21, 0.36, 1.0, 0.93), shoulders(0.2, 1.42)]));
  part('needle', new THREE.CylinderGeometry(0.217, 0.368, 1.0, SEG, 1, true).scale(1, 1, 0.63).rotateY(Math.PI).translate(0, 0.932, 0), thread);
  part('kurta', mergeGeometries([oval(0.205, 0.195, 0.46, 1.19), oval(0.195, 0.27, 0.46, 0.73), shoulders(0.2, 1.41)]));
  part('vest', mergeGeometries([wrap(0.222, 0.22, 0.52, 1.17, 0.75), wrap(0.12, 0.222, 0.07, 1.46, 0.9)]));
  part('shawl', mergeGeometries([wrap(0.13, 0.285, 0.17, 1.41, 0.5), wrap(0.285, 0.31, 0.34, 1.16, 0.95)]));
  part('head', mergeGeometries([new THREE.SphereGeometry(0.108, 12, 9).scale(0.92, 1.16, 1).translate(0, 1.62, 0), new THREE.CylinderGeometry(0.05, 0.06, 0.12, 8).translate(0, 1.49, 0),
    new THREE.SphereGeometry(0.02, 6, 5).scale(0.8, 1.2, 1).translate(0, 1.615, 0.106)]));
  part('hair', HAIR());
  part('longHair', mergeGeometries([HAIR(), new THREE.CylinderGeometry(0.1, 0.075, 0.36, 10).scale(1, 1, 0.45).translate(0, 1.47, -0.085)]));
  part('beard', new THREE.SphereGeometry(0.074, 10, 7, 0, Math.PI, 1.35, 1.79).scale(1.02, 0.85, 0.95).translate(0, 1.555, 0.034));
  part('hood', hood());
  part('skullcap', new THREE.CylinderGeometry(0.1, 0.119, 0.075, 14).translate(0, 1.735, -0.005));
  part('karakul', new THREE.CylinderGeometry(0.075, 0.122, 0.13, 14).scale(0.8, 1, 1.08).translate(0, 1.765, 0)); // the peaked lambskin cap
  part('bag', new THREE.BoxGeometry(0.27, 0.4, 0.15).translate(0, 1.16, -0.215));
  for (const s of 'LR') {
    part('leg' + s, leg(), mixed);
    part('arm' + s, mergeGeometries([limb(0.074, 0.088, 0.53), new THREE.SphereGeometry(0.074, 8, 6).scale(1, 0.8, 1)])); // set into the shoulder
    part('hand' + s, new THREE.SphereGeometry(0.042, 7, 6).scale(0.8, 1.3, 1).translate(0, -0.56, 0));
  }
  // modern
  part('shirt', mergeGeometries([oval(0.205, 0.188, 0.5, 1.17), oval(0.188, 0.2, 0.12, 0.86), shoulders(0.2, 1.41)]));
  part('puffer', puffer());
  part('beanie', mergeGeometries([new THREE.SphereGeometry(0.127, 12, 6, 0, 6.3, 0, 1.5).scale(0.95, 1.12, 1.03).translate(0, 1.655, -0.006), new THREE.CylinderGeometry(0.128, 0.127, 0.045, 14).scale(0.96, 1, 1.03).translate(0, 1.675, -0.006)]));
  part('cap', mergeGeometries([new THREE.SphereGeometry(0.126, 12, 6, 0, 6.3, 0, 1.45).scale(0.95, 0.95, 1.03).translate(0, 1.672, -0.006), new THREE.CylinderGeometry(0.09, 0.09, 0.014, 12, 1, false, -1.5, 3).translate(0, 1.688, 0.1)]));
  part('muffler', mergeGeometries([new THREE.TorusGeometry(0.095, 0.042, 7, 14).rotateX(Math.PI / 2).scale(1.05, 1.1, 1).translate(0, 1.485, 0.005), new THREE.CylinderGeometry(0.045, 0.05, 0.36, 8).scale(1, 1, 0.45).translate(0.06, 1.28, 0.165)]));
  for (const s of 'LR') {
    part('jean' + s, jean(), denim);
    part('sleeve' + s, mergeGeometries([limb(0.076, 0.078, 0.22), new THREE.SphereGeometry(0.076, 8, 6).scale(1, 0.8, 1)]));
    part('bare' + s, limb(0.046, 0.036, 0.54));
  }
  part('kangri', kangri(), mixed);
  part('ember', new THREE.CircleGeometry(0.078, 10).rotateX(-Math.PI / 2).translate(0, -0.125, 0), ember);
  return parts;
}

/** Shares out modern clothes so that the split holds for the whole crowd and within every group of people standing or sitting together. */
function shareStyles(people) {
  let all = 0;
  people.forEach((p, i) => {
    const count = r => { let n = 0, m = 0; for (let j = 0; j < i; j++) { const q = people[j]; if (q.still && Math.hypot(p.x - q.x, p.z - q.z) < r) { n++; m += q.modern; } } return (n + 1) * MODERN - m; };
    let here = 0.5; // a circle of friends first (2.6 m), then everyone about (9 m)
    if (p.still) { here = count(2.6); if (Math.abs(here - 0.5) < 0.3) here = count(9); }
    const whole = (i + 1) * MODERN - all; // how many more are due, here and overall
    p.modern = (Math.abs(here - 0.5) > 0.3 ? here : whole) > 0.49 ? 1 : 0;
    all += p.modern;
  });
  for (let i = people.length - 1, due = Math.round(people.length * MODERN) - all; i >= 0 && due; i--) if (!people[i].still && p01(due) === 1 - people[i].modern) { people[i].modern = p01(due); due -= Math.sign(due); } // settle the last few among the walkers
}
const p01 = d => (d > 0 ? 1 : 0);

/** Gives each person a character that stays the same all year. */
export function cast(people, R) {
  shareStyles(people);
  const pick = a => a[Math.floor(R() * a.length)];
  for (const p of people) {
    const modern = !!p.modern;
    const w = R() < 0.45, elder = !modern && !w && R() < 0.4;
    const light = pick(LIGHT_W), khan = pick(KHAN);
    p.who = {
      w, elder, modern, top: pick(TOPS), jacket: pick(JACKETS), jeans: pick(JEANS), knit: pick(SCARF), style: R(), head: R(),
      skin: pick(SKIN), wool: pick(w ? WOOL_W : WOOL_M), light, khan, vestC: pick(VEST), scarf: pick(SCARF), shawlC: pick(SHAWL), zari: pick(ZARI), bagC: pick(BAG),
      hood: w && R() < 0.75, skullcap: !w && !elder && R() < 0.3, vest: !w && R() < 0.55, beard: !w && (elder || R() < 0.35), bag: !elder && R() < 0.4,
      shawl: R(), tucked: R(), pot: R(), autumnPheran: R(),
    };
  }
}

const WHITE = new THREE.Color(0xffffff);
/** Who wears what in this season: sets p.on (names of the garments worn) and all garment colours. */
export function dress(people, parts, season) {
  const cold = season === 'winter' || season === 'dry', cool = season === 'autumn', c = new THREE.Color();
  people.forEach((p, i) => {
    if (p.who.modern) { modernDress(p, i, parts, cold, cool, c); return; }
    const o = p.who, pheran = o.w || cold || (cool && o.autumnPheran < 0.5);
    p.pot = cold && o.pot < 0.24;
    p.tucked = cold && !p.pot && o.tucked < 0.45; // hands inside the pheran
    const shawl = o.shawl < (cold ? 0.22 : cool ? 0.25 : o.w ? 0.1 : 0) || (o.elder && (cold || cool));
    const body = pheran ? (o.w && !cold ? o.light : o.wool) : o.khan;
    p.on = new Set(['head', 'legL', 'legR', pheran ? 'pheran' : 'kurta', o.hood ? 'hood' : o.w ? 'longHair' : 'hair']);
    if (o.w) p.on.add('needle');
    if (!pheran && o.vest) p.on.add('vest');
    if (shawl) p.on.add('shawl');
    if (o.beard) p.on.add('beard');
    if (o.elder) p.on.add('karakul'); else if (o.skullcap) p.on.add('skullcap');
    if (o.bag && !shawl) p.on.add('bag');
    if (!p.tucked) for (const k of ['armL', 'armR', 'handL', 'handR']) p.on.add(k);
    if (p.pot) p.on.add('kangri').add('ember');
    const hair = o.elder ? 0x9b9893 : 0x17120f, leg = pheran ? (o.w ? (cold ? 0x2a2a30 : 0xefe8da) : 0x3a3a3e) : o.khan;
    const col = { pheran: body, kurta: body, armL: body, armR: body, needle: body === 0xe6dcc6 ? 0xa3283a : o.zari, vest: o.vestC, shawl: o.shawlC, head: o.skin, handL: o.skin, handR: o.skin,
      hair, longHair: hair, beard: hair, hood: o.scarf, skullcap: 0xf1eee6, karakul: o.pot < 0.5 ? 0x3a322c : 0x8a8580, bag: o.bagC, legL: leg, legR: leg };
    for (const k in parts) parts[k].setColorAt(i, k in col ? c.set(col[k]) : WHITE);
  });
  for (const k in parts) parts[k].instanceColor.needsUpdate = true;
}

function modernDress(p, i, parts, cold, cool, c) {
  const o = p.who, jacket = cold || (cool && o.style < 0.45), tee = !jacket && o.style < (o.w ? 0.4 : 0.65);
  p.pot = p.tucked = false;
  p.on = new Set(['head', 'jeanL', 'jeanR', 'handL', 'handR', jacket ? 'puffer' : 'shirt', o.hood && o.head < 0.3 ? 'hood' : o.w ? 'longHair' : 'hair']);
  for (const s of 'LR') if (tee) p.on.add('sleeve' + s).add('bare' + s); else p.on.add('arm' + s);
  if (o.beard) p.on.add('beard');
  if (cold && !p.on.has('hood')) { if (o.head > 0.5) p.on.add('beanie'); if (o.shawl < 0.55) p.on.add('muffler'); }
  if (!cold && !o.w && o.head < 0.18) p.on.add('cap');
  if (o.bag || o.pot < 0.25) p.on.add('bag');
  const body = jacket ? o.jacket : o.top;
  const col = { puffer: body, shirt: body, armL: body, armR: body, sleeveL: body, sleeveR: body, head: o.skin, handL: o.skin, handR: o.skin, bareL: o.skin, bareR: o.skin,
    hair: 0x17120f, longHair: 0x17120f, beard: 0x17120f, hood: o.scarf, beanie: o.knit, muffler: o.shawlC, cap: o.jacket, bag: o.bagC, jeanL: o.jeans, jeanR: o.jeans };
  for (const k in parts) parts[k].setColorAt(i, k in col ? c.set(col[k]) : WHITE);
}
