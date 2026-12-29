// Camera modes: orbit (map view), walk (first person, collides with buildings), fly (free)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { surfaceAt, waterAt } from './terrain.js';
import { footprints } from './world.js';
import { pointInRing } from './geo.js';

const EYE = 1.7;
const keys = new Set();
let camera, orbit, dom, mode = 'orbit';
let yaw = 0, pitch = 0, eyeY = 0;
let anim = null, freeUntil = 0;
const listeners = [];

export const getMode = () => mode;
export const onModeChange = fn => listeners.push(fn);

export function initControls(cam, element) {
  camera = cam;
  dom = element;
  orbit = new OrbitControls(camera, dom);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.47;
  orbit.minDistance = 8;
  orbit.maxDistance = 4000;
  orbit.screenSpacePanning = false;
  orbit.addEventListener('start', cancelAnim);
  orbit.addEventListener('start', () => { freeUntil = Infinity; });
  orbit.addEventListener('end', () => { freeUntil = performance.now() + 3500; });

  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code) && mode !== 'orbit') e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // look around: pointer lock when available, drag otherwise
  let dragging = false, lx = 0, ly = 0;
  dom.addEventListener('pointerdown', e => {
    if (mode === 'orbit') return;
    dragging = true; lx = e.clientX; ly = e.clientY;
  });
  addEventListener('pointerup', () => { dragging = false; });
  dom.addEventListener('dblclick', () => { if (mode !== 'orbit') dom.requestPointerLock?.(); });
  addEventListener('pointermove', e => {
    if (mode === 'orbit') return;
    const locked = document.pointerLockElement === dom;
    if (!locked && !dragging) return;
    const dx = locked ? e.movementX : e.clientX - lx;
    const dy = locked ? e.movementY : e.clientY - ly;
    lx = e.clientX; ly = e.clientY;
    yaw -= dx * 0.0025;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0025, -1.45, 1.45);
  });
}

export const stopFlight = () => cancelAnim();

/** Stop a camera flight; its promise still resolves, so whoever awaits it (the tour) never hangs. */
function cancelAnim() { const d = anim?.done; anim = null; d?.(); }

export function setMode(m) {
  if (m === mode) return;
  cancelAnim();
  const prev = mode;
  mode = m;
  if (m === 'orbit') {
    document.exitPointerLock?.();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    if (prev === 'walk') {
      // rise up behind the walker so the transition reads as "zooming out"
      const target = camera.position.clone().addScaledVector(dir.setY(0).normalize(), 20);
      target.y = surfaceAt(target.x, target.z);
      flyTo(target, 160, 1400, 0.9);
    } else {
      const t = camera.position.clone().addScaledVector(dir, 150);
      t.y = surfaceAt(t.x, t.z);
      orbit.target.copy(t);
    }
    orbit.enabled = true;
  } else {
    orbit.enabled = false;
    if (prev === 'orbit') {
      // drop in at the orbit target, facing the same way the camera looked
      const t = orbit.target.clone();
      const dir = t.clone().sub(camera.position).setY(0).normalize();
      yaw = Math.atan2(-dir.x, -dir.z);
      pitch = m === 'fly' ? -0.25 : 0;
      if (m === 'walk') {
        const spot = freeSpot(t.x, t.z);
        let ax = spot.x - t.x, az = spot.z - t.z;
        const L = Math.hypot(ax, az);
        if (L > 0.5) {
          // target was inside a building: step back from it, then turn to face it
          ax /= L; az /= L;
          for (let k = 0; k < 10 && !blocked(spot.x + ax * 1.5, spot.z + az * 1.5, 1); k++) {
            spot.x += ax * 1.5; spot.z += az * 1.5;
          }
          yaw = Math.atan2(ax, az);
          pitch = 0.12;
        }
        camera.position.set(spot.x, surfaceAt(spot.x, spot.z) + EYE, spot.z);
      } else {
        camera.position.copy(t).add(new THREE.Vector3(0, 60, 0)).addScaledVector(dir, -80);
      }
    } else {
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      yaw = e.y; pitch = e.x;
      if (m === 'walk') {
        const spot = freeSpot(camera.position.x, camera.position.z);
        camera.position.set(spot.x, surfaceAt(spot.x, spot.z) + EYE, spot.z);
      } else {
        camera.position.y += 35; // take off: above the roofs, looking slightly down
        pitch = -0.3;
      }
    }
    eyeY = camera.position.y;
  }
  listeners.forEach(f => f(m));
}

/** Nearest point that is not inside a building or lake (spiral search). */
function freeSpot(x, z) {
  for (let r = 0; r < 200; r += 3) {
    for (let a = 0; a < 6.28; a += r ? 3 / r : 7) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!blocked(px, pz, 2.5)) return { x: px, z: pz };
    }
  }
  return { x, z };
}

function blocked(x, z, R = 0.45) {
  if (waterAt(x, z) !== null) return true;
  for (const f of footprints) {
    if (x < f.b[0] - R || x > f.b[2] + R || z < f.b[1] - R || z > f.b[3] + R) continue;
    if (pointInRing(x, z, f.p) || pointInRing(x + R, z, f.p) || pointInRing(x - R, z, f.p) ||
      pointInRing(x, z + R, f.p) || pointInRing(x, z - R, f.p)) return true;
  }
  return false;
}

/** Smoothly move the orbit camera to look at `target` from `dist` metres. */
export function flyTo(target, dist = 120, ms = 2200, tilt = 0.75, heading = null) {
  if (mode !== 'orbit') setMode('orbit');
  cancelAnim();
  const from = { p: camera.position.clone(), t: orbit.target.clone() };
  const cur = camera.position.clone().sub(orbit.target);
  const h = heading ?? Math.atan2(cur.x, cur.z);
  const to = {
    t: target.clone(),
    p: target.clone().add(new THREE.Vector3(Math.sin(h) * Math.cos(tilt), Math.sin(tilt), Math.cos(h) * Math.cos(tilt)).multiplyScalar(dist)),
  };
  anim = { from, to, t0: performance.now(), ms };
  return new Promise(res => { anim.done = res; });
}

const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export function updateControls(dt) {
  if (anim) {
    const k = Math.min(1, (performance.now() - anim.t0) / anim.ms);
    const e = ease(k);
    // arc upward mid-flight for long hops
    const span = anim.from.t.distanceTo(anim.to.t);
    orbit.target.lerpVectors(anim.from.t, anim.to.t, e);
    camera.position.lerpVectors(anim.from.p, anim.to.p, e);
    camera.position.y += Math.sin(e * Math.PI) * Math.min(span * 0.35, 300);
    if (k >= 1) { const d = anim.done; anim = null; d?.(); }
  }
  if (mode === 'orbit') {
    orbit.update();
    // keep the camera above ground
    const g = surfaceAt(camera.position.x, camera.position.z) + 3;
    if (camera.position.y < g) camera.position.y = g;
    return;
  }

  const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
  camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));

  if (mode === 'walk') {
    const speed = (fast ? 9 : 4) * dt;
    const sx = -Math.sin(yaw), sz = -Math.cos(yaw);
    let dx = (sx * fwd + -sz * side) * speed;
    let dz = (sz * fwd + sx * side) * speed;
    const p = camera.position;
    // slide along walls: try each axis separately
    if (dx && !blocked(p.x + dx, p.z)) p.x += dx;
    if (dz && !blocked(p.x, p.z + dz)) p.z += dz;
    const target = surfaceAt(p.x, p.z) + EYE + (fwd || side ? Math.sin(performance.now() / 140) * 0.03 : 0);
    eyeY += (target - eyeY) * Math.min(1, dt * 12);
    p.y = eyeY;
  } else {
    const speed = (fast ? 140 : 40) * dt;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = (keys.has('Space') || keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') || keys.has('KeyC') ? 1 : 0);
    camera.position.addScaledVector(dir, fwd * speed).addScaledVector(right, side * speed);
    camera.position.y += up * speed;
    const g = surfaceAt(camera.position.x, camera.position.z) + 2;
    if (camera.position.y < g) camera.position.y = g;
  }
}

/** Follow something: call every frame. heading null keeps the present side. After a drag, the visitor's angle holds for a while. */
export function chase(target, heading, back, up, dt) {
  const before = orbit.target.clone();
  orbit.target.lerp(target, 1 - Math.exp(-dt * 5));
  camera.position.add(before.subVectors(orbit.target, before));
  if (performance.now() < freeUntil) return;
  const h = heading ?? Math.atan2(orbit.target.x - camera.position.x, orbit.target.z - camera.position.z);
  const want = new THREE.Vector3(-Math.sin(h) * back, up, -Math.cos(h) * back).add(orbit.target);
  camera.position.lerp(want, 1 - Math.exp(-dt * 2));
}

export function getOrbit() { return orbit; }

/** Put the walker at (x, z) looking along (dx, dz) — used by "Walk this route". */
export function placeWalker(x, z, dx, dz) {
  if (mode !== 'walk') { orbit.target.set(x, surfaceAt(x, z), z); setMode('walk'); }
  camera.position.set(x, surfaceAt(x, z) + EYE, z);
  eyeY = camera.position.y;
  yaw = Math.atan2(-dx, -dz);
  pitch = -0.05;
}

/** On-screen buttons (touch devices) feed the same key set as the keyboard. */
export function virtualKey(code, down) {
  down ? keys.add(code) : keys.delete(code);
}
