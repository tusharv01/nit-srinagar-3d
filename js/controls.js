// Camera modes: orbit (map view), walk (the visitor's own figure, on foot or in a vehicle: see avatar.js), fly (free)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { surfaceAt, waterAt } from './terrain.js';
import { footprints } from './world.js';
import { pointInRing } from './geo.js';

const keys = new Set();
let camera, orbit, dom, mode = 'orbit';
/** Where the visitor looks in walk and fly mode. After a drag the view stays put until `freeUntil`. */
export const look = { yaw: 0, pitch: 0, zoom: 1, freeUntil: 0 };
/** Where the visitor stands in walk mode (feet). The camera is usually a few metres behind. */
export const walker = new THREE.Vector3();
let driver = null; // moves the visitor and the camera in walk mode: {enter, leave, update}
export const setDriver = d => { driver = d; };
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
    if (e.code === 'Space' && !e.repeat && mode === 'walk') driver.jump();
    if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code) && mode !== 'orbit') e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // look around: pointer lock when available, drag otherwise
  let dragging = null, lx = 0, ly = 0; // the pointer that is dragging: another finger may be on the arrow pad
  dom.addEventListener('pointerdown', e => {
    if (mode === 'orbit') return;
    dragging = e.pointerId; lx = e.clientX; ly = e.clientY;
  });
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (e.pointerId === dragging) dragging = null; });
  dom.addEventListener('wheel', e => { if (mode === 'walk') { e.preventDefault(); look.zoom = THREE.MathUtils.clamp(look.zoom * Math.exp(e.deltaY * 0.0012), 0.55, 2.2); } }, { passive: false });
  dom.addEventListener('dblclick', () => { if (mode !== 'orbit') dom.requestPointerLock?.(); });
  addEventListener('pointermove', e => {
    if (mode === 'orbit') return;
    const locked = document.pointerLockElement === dom;
    if (!locked && e.pointerId !== dragging) return;
    const dx = locked ? e.movementX : e.clientX - lx;
    const dy = locked ? e.movementY : e.clientY - ly;
    lx = e.clientX; ly = e.clientY;
    look.yaw -= dx * 0.0025;
    look.pitch = THREE.MathUtils.clamp(look.pitch - dy * 0.0025, -1.45, 1.45);
    look.freeUntil = performance.now() + 1500;
  });
}

export const stopFlight = () => cancelAnim();

/** Stop a camera flight; its promise still resolves, so whoever awaits it (the tour) never hangs. */
function cancelAnim() { const d = anim?.done; anim = null; d?.(); }

const FRONT = { x: -240, z: -68, tx: -197, tz: -65.5 }; // drive in front of the fountain and the Main Faculty Building

/** The view direction nearest to `yaw` with 5 m of open space behind the visitor, where the camera stands. */
function roomy(spot, yaw) {
  let best = yaw, most = -1;
  for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4, 3.14]) {
    let d = 0; // the camera is behind: +(sin, cos) of the yaw
    while (d < 5 && !blocked(spot.x + Math.sin(yaw + turn) * (d + 0.5), spot.z + Math.cos(yaw + turn) * (d + 0.5))) d += 0.5;
    if (d >= 5) return yaw + turn;
    if (d > most) { most = d; best = yaw + turn; }
  }
  return best;
}

export function setMode(m) {
  if (m === mode) return;
  cancelAnim();
  const prev = mode;
  mode = m;
  if (prev === 'walk') driver.leave();
  if (m === 'orbit') {
    document.exitPointerLock?.();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    if (prev === 'walk') {
      // rise up behind the walker so the transition reads as "zooming out"
      const target = walker.clone().addScaledVector(dir.setY(0).normalize(), 20);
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
      look.yaw = Math.atan2(-dir.x, -dir.z);
      look.pitch = m === 'fly' ? -0.25 : 0;
      if (m === 'walk' && t.distanceTo(camera.position) > 400) { // from the overview nobody has picked a spot: start on the drive to the main building
        look.yaw = Math.atan2(-(FRONT.tx - FRONT.x), -(FRONT.tz - FRONT.z));
        driver.enter(FRONT.x, FRONT.z, look.yaw);
      } else if (m === 'walk') {
        const spot = freeSpot(t.x, t.z);
        let ax = spot.x - t.x, az = spot.z - t.z;
        const L = Math.hypot(ax, az);
        if (L > 0.5) {
          // target was inside a building: step back from it, then turn to face it
          ax /= L; az /= L;
          for (let k = 0; k < 10 && !blocked(spot.x + ax * 1.5, spot.z + az * 1.5, 1); k++) {
            spot.x += ax * 1.5; spot.z += az * 1.5;
          }
          look.yaw = Math.atan2(ax, az);
        }
        look.yaw = roomy(spot, look.yaw);
        driver.enter(spot.x, spot.z, look.yaw);
      } else {
        camera.position.copy(t).add(new THREE.Vector3(0, 60, 0)).addScaledVector(dir, -80);
      }
    } else {
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      look.yaw = e.y; look.pitch = e.x;
      if (m === 'walk') {
        const spot = freeSpot(camera.position.x, camera.position.z);
        driver.enter(spot.x, spot.z, look.yaw);
      } else {
        camera.position.y += 35; // take off: above the roofs, looking slightly down
        look.pitch = -0.3;
      }
    }
  }
  listeners.forEach(f => f(m));
}

/** Nearest point that is not inside a building or lake (spiral search). */
export function freeSpot(x, z) {
  for (let r = 0; r < 200; r += 3) {
    for (let a = 0; a < 6.28; a += r ? 3 / r : 7) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!blocked(px, pz, 2.5)) return { x: px, z: pz };
    }
  }
  return { x, z };
}

export function blocked(x, z, R = 0.45) {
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
  if (mode === 'walk') {
    driver.update(dt, { fwd, side, fast, brake: keys.has('Space') });
  } else {
    camera.quaternion.setFromEuler(new THREE.Euler(look.pitch, look.yaw, 0, 'YXZ'));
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

/** Put the visitor at (x, z) looking along (dx, dz) — used by "Walk this route". */
export function placeWalker(x, z, dx, dz) {
  if (mode !== 'walk') { orbit.target.set(x, surfaceAt(x, z), z); setMode('walk'); }
  look.yaw = Math.atan2(-dx, -dz);
  driver.enter(x, z, look.yaw);
}

/** On-screen buttons (touch devices) feed the same key set as the keyboard. */
export function virtualKey(code, down) {
  down ? keys.add(code) : keys.delete(code);
}
