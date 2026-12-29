// The visitor's figure in Walk mode: a young man in a blue hooded coat, a rust-red scarf, a knitted jumper, brown trousers and
// boots, with a leather satchel. The model (models/visitor.glb) is made by pipeline/avatar/build.py from MakeHuman's CC0 body, skin,
// hair and clothes. Here its skeleton is posed: every joint's turn is worked out in the figure's own axes (y up, +z forward).
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), ax = V(), ay = V(), az = V(), q1 = new THREE.Quaternion(), e1 = new THREE.Euler();

/** The turn that carries direction d0 (and, as nearly as possible, n0) to d (and n). */
function frame(m, d, n) { ax.copy(d).normalize(); az.crossVectors(ax, n).normalize(); ay.crossVectors(az, ax); return m.makeBasis(ax, ay, az); }
const align = (out, d0, n0, d, n) => out.setFromRotationMatrix(frame(m1, d, n).multiply(frame(m2, d0, n0).transpose()));

export async function loadHero(url) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); // only needed here, so not part of the first load
  const gltf = await new GLTFLoader().loadAsync(url), g = gltf.scene, meshes = {}, B = {};
  g.traverse(o => {
    if (o.isBone) B[o.name] = { o, name: o.name, up: null, off: o.position.clone(), rest: V(), p: V(), q: new THREE.Quaternion() };
    if (!o.isMesh) return;
    meshes[o.name] = o; o.frustumCulled = false; o.receiveShadow = true;
    o.castShadow = !['eyes', 'brows', 'lashes', 'buckles', 'jumper'].includes(o.name);
    if (o.material.map) o.material.map.anisotropy = 4;
  });
  const order = []; // parents first
  (function walk(o, up) { const b = B[o.name]; if (b) { b.up = up; b.rest.copy(b.off); if (up) b.rest.add(up.rest); order.push(b); } o.children.forEach(c => walk(c, b ?? up)); })(g, null);
  const extra = gltf.parser.json.extras, sides = ['L', 'R'].map((k, i) => {
    const s = i ? -1 : 1, b = n => B[`${n}_${k}`], leg = [b('upperleg01'), b('lowerleg01'), b('foot'), b('toe2-1')], arm = [b('upperarm01'), b('lowerarm01'), b('wrist')];
    const dirs = l => { const d = [V().subVectors(l[1].rest, l[0].rest), V().subVectors(l[2].rest, l[1].rest)], len = d.map(v => v.length()); d.forEach(v => v.normalize()); return { d, len }; };
    const A = dirs(arm), L = dirs(leg);
    return { s, leg, arm, collar: b('clavicle'), A, L, elbow: V().crossVectors(A.d[0], A.d[1]).normalize(), knee: V(1, 0, 0), hand: extra.hands[k].map(v => V(...v)) };
  });
  const locate = b => { if (b.up) b.p.copy(b.off).applyQuaternion(b.up.q).add(b.up.p); return b.p; };
  const dir = V(), mid = V(), end = V(), bend = V(), hinge = V(), u = V(), v = V();
  /** Two-bone reach from where the upper bone sits to `to`, bending towards `pole`. */
  function reach(l, D, hinge0, to, pole) {
    const [a, b, c] = l, from = locate(a), [la, lb] = D.len;
    dir.subVectors(to, from); const d = clamp(dir.length(), 0.08, (la + lb) * 0.998); dir.normalize();
    const along = (la * la - lb * lb + d * d) / (2 * d), out = Math.sqrt(Math.max(0, la * la - along * along));
    bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize(); hinge.crossVectors(bend, dir);
    mid.copy(from).addScaledVector(dir, along).addScaledVector(bend, out); end.copy(from).addScaledVector(dir, d);
    align(a.q, D.d[0], hinge0, u.subVectors(mid, from), hinge); align(b.q, D.d[1], hinge0, v.subVectors(end, mid), hinge);
    locate(b); locate(c);
  }
  const { root, spine04, spine02, spine01, neck01, head } = B;
  return {
    g, meshes, bones: B, sides, reach, locate, lerp,
    /** Hips at (x, y, z); `turn(b, ...)` then bends the trunk joint by joint, each on top of the one below. */
    hips(x, y, z, rx, ry, rz) { // y is the height of the hip joints
      root.q.setFromEuler(e1.set(rx, ry, rz)); const c = u.copy(sides[0].leg[0].rest).add(sides[1].leg[0].rest).multiplyScalar(0.5).sub(root.rest).applyQuaternion(root.q); root.p.set(x, y, z).sub(c);
    },
    turn(b, rx, ry, rz) { b.q.copy(b.up.q).multiply(q1.setFromEuler(e1.set(rx, ry, rz))); locate(b); },
    /** A joint turned in the figure's axes, whatever the body below it does. */
    face(b, rx, ry, rz) { b.q.setFromEuler(e1.set(rx, ry, rz, 'YXZ')); locate(b); },
    trunk: { root, spine04, spine02, spine01, neck01, head },
    /** Points a hand's fingers along d with the palm towards n. */
    hand(k, d, n) { align(k.arm[2].q, k.hand[0], k.hand[1], d, n); },
    apply() { for (const b of order) { if (!b.up) b.o.position.copy(b.p); b.o.quaternion.copy(b.up ? q1.copy(b.up.q).invert().multiply(b.q) : b.q); } },
  };
}
