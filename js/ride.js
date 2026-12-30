// A ride along the chosen route in a small open electric cart. Drag to look around; the view swings back by itself.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceAt } from './terrain.js';
import { chase, onModeChange, setMode, stopFlight } from './controls.js';
import { blobMaterial, tint } from './life.js';
import { instruction, line, showGuide } from './guide.js';

let scene, cart, ride = null;

/** Nose towards +Z. White and teal, like the campus roofs. */
function cartGeometry() {
  const box = (w, h, d, x, y, z, c) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
  const g = [
    box(1.3, 0.14, 2.7, 0, 0.4, 0, 0x2a2d31), box(1.3, 0.42, 0.4, 0, 0.66, 1.15, 0x2f7f78), box(1.3, 0.1, 0.46, 0, 0.9, 1.14, 0xf2f2ee),
    box(1.3, 0.4, 0.5, 0, 0.62, -1.1, 0x2f7f78), box(1.42, 0.07, 2.5, 0, 1.98, -0.05, 0xf2f2ee), box(1.44, 0.1, 2.52, 0, 1.91, -0.05, 0x2f7f78),
  ];
  for (const z of [0.2, -0.75]) g.push(box(1.16, 0.3, 0.44, 0, 0.6, z, 0x3a3f45), box(1.16, 0.1, 0.46, 0, 0.78, z, 0x8a6a48), box(1.16, 0.46, 0.09, 0, 1.06, z - 0.24, 0x8a6a48));
  for (const s of [-1, 1]) {
    for (const z of [1.05, -1.15]) g.push(tint(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6).translate(s * 0.62, 1.4, z), 0xd8dbde));
    for (const z of [0.95, -0.95]) g.push(tint(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 14).rotateZ(Math.PI / 2).translate(s * 0.62, 0.26, z), 0x17181a));
    g.push(box(0.2, 0.12, 0.04, s * 0.45, 0.7, 1.36, 0xfff3d0), box(0.16, 0.12, 0.04, s * 0.5, 0.7, -1.36, 0x8f1518));
  }
  g.push(tint(new THREE.TorusGeometry(0.17, 0.02, 6, 16).rotateX(-0.9).translate(-0.3, 1.1, 0.74), 0x17181a));
  // the driver, and one passenger behind
  for (const [x, z, shirt] of [[-0.3, 0.12, 0x2f4f86], [0.25, -0.82, 0x8c2f39]]) {
    g.push(box(0.38, 0.52, 0.22, x, 1.1, z, shirt), box(0.34, 0.14, 0.42, x, 0.88, z + 0.2, 0x23283a), box(0.3, 0.42, 0.13, x, 0.62, z + 0.42, 0x23283a));
    g.push(tint(new THREE.SphereGeometry(0.12, 10, 8).translate(x, 1.52, z), 0xc99873), tint(new THREE.SphereGeometry(0.127, 10, 6, 0, 6.3, 0, 1.5).translate(x, 1.54, z - 0.01), 0x17181a));
  }
  return mergeGeometries(g);
}

export function initRide(s) {
  scene = s;
  onModeChange(m => { if (m !== 'orbit') stopRide(); });
}

/** points: route points; the first and last are the places themselves, so the cart keeps to the path between them. */
export function startRide(points, name, onArrive, onEnd) {
  stopRide();
  setMode('orbit');
  stopFlight();
  if (!cart) {
    cart = new THREE.Group();
    cart.add(new THREE.Mesh(cartGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })));
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.2).rotateX(-Math.PI / 2).translate(0, 0.03, 0), blobMaterial());
    cart.add(blob);
  }
  scene.add(cart);
  const path = line(points.length > 3 ? points.slice(1, -1) : points);
  ride = { path, name, onArrive, onEnd, s: 0, v: 0, h: path.heading(0), wait: 1.6 };
  place();
}

export const riding = () => !!ride;

export function stopRide() {
  if (!ride) return;
  const { onEnd } = ride;
  ride = null;
  scene.remove(cart);
  showGuide(null);
  onEnd?.(); // however the ride ends, its route goes too
}

const mid = new THREE.Vector3();
function place() {
  // averaging three points along the route rounds its corners
  let x = 0, z = 0;
  for (const o of [-2.2, 0, 2.2]) { const p = ride.path.at(ride.s + o); x += p[0] / 3; z += p[1] / 3; }
  const fx = Math.sin(ride.h), fz = Math.cos(ride.h), y = surfaceAt(x, z) + 0.1;
  const slope = Math.atan2(surfaceAt(x + fx * 1.2, z + fz * 1.2) - surfaceAt(x - fx * 1.2, z - fz * 1.2), 2.4);
  cart.position.set(x, y, z);
  cart.rotation.set(-slope, ride.h, 0, 'YXZ');
  mid.set(x + fx * 2, y + 2.1, z + fz * 2);
}

export function updateRide(dt) {
  if (!ride) return;
  const { path } = ride, left = path.length - ride.s;
  ride.wait -= dt; // let the camera arrive before setting off
  const bend = path.turns.some(t => Math.abs(t.s - ride.s - 4) < 9);
  const want = ride.wait > 0 ? 0 : Math.min(bend ? 3.4 : 7.5, 0.8 + left * 0.6);
  ride.v += Math.max(-4 * dt, Math.min(2.2 * dt, want - ride.v));
  ride.s += ride.v * dt;
  let d = path.heading(ride.s, 3) - ride.h;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  ride.h += d * Math.min(1, dt * 4);
  place();
  chase(mid, ride.h, 10, 2.5, dt);
  const i = instruction(path, ride.s);
  showGuide({ icon: i.icon, text: `Riding to ${ride.name}`, sub: `${Math.max(0, Math.round(path.length - ride.s))} m left · drag to look around`, onStop: stopRide });
  if (ride.s >= path.length - 0.3) { const done = ride.onArrive; stopRide(); done?.(); }
}
