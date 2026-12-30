// Instanced figures, drawn only where they are seen. A figure is made of many garments, and most people wear few of them;
// a Pack keeps every person's matrix and colour and hands the graphics card just the garments that are worn and in view.
import * as THREE from 'three';

export class Pack {
  constructor(mesh, n, colours = true) {
    this.mesh = mesh; this.M = new Float32Array(n * 16); this.C = colours ? new Float32Array(n * 3).fill(1) : null; this.on = new Uint8Array(n);
    this.instanceColor = {}; // so callers can flag it as with an InstancedMesh
    if (colours) { mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false;
  }
  setMatrixAt(i, m) { const e = m.elements; this.on[i] = e[0] || e[1] || e[2] || e[5] ? 1 : 0; if (this.on[i]) this.M.set(e, i * 16); }
  setColorAt(i, c) { this.C[i * 3] = c.r; this.C[i * 3 + 1] = c.g; this.C[i * 3 + 2] = c.b; }
  /** seen: 1 for each person in view; n: only the first n people are about. */
  flush(seen, n) {
    const { mesh, M, C, on } = this, a = mesh.instanceMatrix.array, c = C && mesh.instanceColor.array; let j = 0;
    for (let i = 0; i < n; i++) {
      if (!on[i] || !seen[i]) continue;
      for (let k = 0, p = i * 16, q = j * 16; k < 16; k++) a[q + k] = M[p + k];
      if (C) { c[j * 3] = C[i * 3]; c[j * 3 + 1] = C[i * 3 + 1]; c[j * 3 + 2] = C[i * 3 + 2]; }
      j++;
    }
    mesh.count = j; mesh.visible = j > 0;
    if (j) { mesh.instanceMatrix.needsUpdate = true; if (C) mesh.instanceColor.needsUpdate = true; }
  }
}

export const crowd = { reach: 1 }; // phones draw people only this share of the usual distance away
const F = new THREE.Frustum(), PV = new THREE.Matrix4(), B = new THREE.Sphere();
/** Returns a test for "can the camera see somebody at (x, y, z)?", up to `far` metres away. */
export function sight(camera, far) {
  far *= crowd.reach;
  camera.updateMatrixWorld();
  F.setFromProjectionMatrix(PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const c = camera.position;
  return (x, y, z, r = 1.6) => (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 < far * far && F.intersectsSphere(B.set(B.center.set(x, y + 0.9, z), r));
}
