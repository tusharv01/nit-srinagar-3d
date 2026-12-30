// Phones only: joins still objects that share a material into a few larger pieces, one per part of campus, because a phone
// spends much of each picture just being handed hundreds of separate small objects.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TILE = 260; // metres; the parts behind the viewer are still skipped
export const HIDDEN = 1; // layer of the originals: not drawn, but a tap still finds them

/** The triangles of one geometry group (a mesh with several materials), as a geometry of its own. */
function part(geo, start, count) {
  const g = new THREE.BufferGeometry(), src = geo.index?.array;
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  const n = src ? src.length : geo.attributes.position.count, end = Math.min(n, start + count);
  g.setIndex(Array.from({ length: end - start }, (_, i) => (src ? src[start + i] : start + i)));
  return g;
}

const still = new THREE.Matrix4();
/** Attributes are shared with the original, so only a mesh that was moved needs copies. */
const placed = (geo, m) => (m.equals(still) ? geo : geo.clone().applyMatrix4(m));

/** Call once the still world is built and before anything that moves is added. `skip`: meshes that change on their own. */
export function batchStatic(scene, skip = new Set()) {
  const sets = new Map(), c = new THREE.Vector3();
  scene.updateMatrixWorld();
  for (const m of scene.children) {
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || !m.visible || !m.frustumCulled || m.name || m.customDepthMaterial || m.userData.fine !== undefined || skip.has(m)) continue;
    const mats = [].concat(m.material), geo = m.geometry;
    if (mats.some(x => x.isShaderMaterial || x.transparent) || Object.keys(geo.morphAttributes).length || Object.values(geo.attributes).some(a => a.isInterleavedBufferAttribute)) continue;
    geo.computeBoundingSphere(); c.copy(geo.boundingSphere.center).applyMatrix4(m.matrixWorld);
    if (geo.boundingSphere.radius > TILE) continue; // roads and walls that cross the campus are single pieces already
    const groups = Array.isArray(m.material) ? geo.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex], attrs = Object.keys(geo.attributes).sort().map(k => k + geo.attributes[k].itemSize + geo.attributes[k].array.constructor.name + geo.attributes[k].normalized);
      const key = [mat.uuid, m.castShadow, m.receiveShadow, m.renderOrder, Math.floor(c.x / TILE), Math.floor(c.z / TILE), attrs].join();
      if (!sets.has(key)) sets.set(key, { mat, m, list: [] });
      sets.get(key).list.push({ m, g });
    }
  }
  // a mesh with several materials is replaced as a whole or not at all
  const alone = new Set();
  for (const s of sets.values()) if (s.list.length < 2 && !Array.isArray(s.m.material)) alone.add(s.m);
  const done = new Set(); let made = 0;
  for (const { mat, m, list } of sets.values()) {
    const use = list.filter(x => !alone.has(x.m));
    if (!use.length) continue;
    const geo = mergeGeometries(use.map(x => placed(part(x.m.geometry, x.g.start, x.g.count), x.m.matrixWorld)));
    if (!geo) throw new Error('batchStatic: pieces do not fit together');
    const one = new THREE.Mesh(geo, mat);
    Object.assign(one, { castShadow: m.castShadow, receiveShadow: m.receiveShadow, renderOrder: m.renderOrder, name: 'batch' });
    scene.add(one); made++;
    use.forEach(x => done.add(x.m));
  }
  for (const m of done) m.layers.set(HIDDEN);
  return { joined: done.size, into: made };
}

/**
 * Small things such as railings and shrubs carry `userData.fine`: on phones they throw no shadow, and beyond that many
 * metres (0 = never) they are left out. `add` takes { mesh, cx, cz, far }, see lodGroups in world.js.
 */
export function lightenFine(scene, add) {
  scene.traverse(m => {
    const far = m.userData.fine;
    if (far === undefined) return;
    m.castShadow = false;
    if (!far) return;
    const s = m.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere);
    add({ mesh: m, cx: s.center.x, cz: s.center.z, far: (far + s.radius) * 2 }); // phones halve the distance again in updateLOD
  });
}
