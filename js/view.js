// Ways to look at the campus: the opening flight, top view, compass, full screen and "hide buttons" for clean photos.
import * as THREE from 'three';
import { surfaceAt } from './terrain.js';
import { flyTo, getMode, getOrbit, setMode } from './controls.js';

const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
let cam, data, draw, canvas3d, flight = null, atTop = false;

// best view: from the south-west over the campus toward Dal Lake and the Zabarwan range, sun behind the camera
const HOME = { x: 60, z: -30, dist: 596, tilt: 0.387, heading: -0.785 };
const at = (x, z, up = 0) => new THREE.Vector3(x, surfaceAt(x, z) + up, z);
const go = (v, ms) => flyTo(at(v.x, v.z, v.up), v.dist, ms, v.tilt, v.heading);

/** Puts the camera straight at a view, without flying. */
function jump(v) {
  const o = getOrbit(), c = Math.cos(v.tilt);
  o.target.copy(at(v.x, v.z, v.up));
  cam.position.copy(o.target).add(new THREE.Vector3(Math.sin(v.heading) * c, Math.sin(v.tilt), Math.cos(v.heading) * c).multiplyScalar(v.dist));
}

export const goHome = (ms = 1600) => { atTop = false; $('v-top').classList.remove('on'); return go(HOME, ms); };

/** The opening: down from high over the valley, to the main gate, on to the fountain, then out to the best view. */
export async function playOpening() {
  endOpening();
  if (getMode() !== 'orbit') setMode('orbit');
  const me = flight = {}, gate = data.gates.find(g => g.main), hall = data.buildings.find(b => b.detail === 'main-faculty');
  const say = (title, text) => { $('caption').innerHTML = `<b>${title}</b><span>${text}</span>`; $('caption').classList.remove('hidden'); };
  document.body.classList.add('opening');
  jump({ x: 260, z: 60, dist: 3600, tilt: 0.95, heading: -0.9 });
  await wait(700); // let the loading screen clear first
  if (flight !== me) return;
  const stops = [
    [() => say('Srinagar', 'Dal Lake and the Kashmir valley'), { x: 40, z: -30, dist: 1500, tilt: 0.7, heading: -1.1 }, 3000, 0],
    gate && [() => say('NIT Srinagar', 'The main gate, Hazratbal'), { x: gate.x, z: gate.z, up: 2.6, dist: 27, tilt: 0.09, heading: -Math.PI / 2 - gate.ang }, 5200, 1500],
    hall && [() => say('Main Faculty Building', 'Behind the fountain circle'), { x: hall.c[0] - 18, z: hall.c[1], up: 7, dist: 95, tilt: 0.2, heading: -Math.PI / 2 }, 4200, 1300],
    [() => say('NIT Srinagar in 3D', 'Drag to look around, or tap a place'), HOME, 4000, 900],
  ].filter(Boolean);
  for (const [caption, view, ms, hold] of stops) {
    caption();
    await go(view, ms);
    if (flight === me && hold) await wait(hold);
    if (flight !== me) return;
  }
  endOpening();
}

function endOpening() {
  if (!flight) return false;
  flight = null;
  document.body.classList.remove('opening');
  $('caption').classList.add('hidden');
  return true;
}
const skip = () => { if (endOpening()) goHome(1200); };

function topView() {
  if (atTop) { goHome(); return; }
  if (getMode() !== 'orbit') setMode('orbit');
  const xs = data.campus.map(p => p[0]), zs = data.campus.map(p => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs), t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const x = (Math.max(...xs) + Math.min(...xs)) / 2, z = (Math.max(...zs) + Math.min(...zs)) / 2;
  go({ x, z, dist: Math.max(h / 2 / t, w / 2 / t / cam.aspect) * 1.12, tilt: 1.55, heading: 0 }, 1800);
  atTop = true;
  $('v-top').classList.add('on');
}

/** Turns the view so north is up, keeping the same spot and distance. */
function faceNorth() {
  if (getMode() !== 'orbit') return;
  const o = getOrbit(), d = cam.position.clone().sub(o.target), dist = d.length();
  flyTo(o.target.clone(), dist, 700, Math.asin(d.y / dist), 0);
}

/** The present view without buttons, with the name and the map credit along the bottom. */
export function takePhoto() {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  draw(); // the picture is only readable straight after drawing
  c.width = canvas3d.width; c.height = canvas3d.height;
  g.drawImage(canvas3d, 0, 0);
  const u = Math.max(12, c.width / 80), shade = g.createLinearGradient(0, c.height - u * 4, 0, c.height);
  shade.addColorStop(0, 'rgba(8,14,22,0)'); shade.addColorStop(1, 'rgba(8,14,22,0.75)');
  g.fillStyle = shade; g.fillRect(0, c.height - u * 4, c.width, u * 4);
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `600 ${u * 1.3}px system-ui, sans-serif`; g.fillText('NIT Srinagar in 3D', u, c.height - u);
  g.font = `${u * 0.75}px system-ui, sans-serif`; g.textAlign = 'right'; g.fillText('Unofficial · Map data © OpenStreetMap contributors', c.width - u, c.height - u);
  return c;
}

function savePhoto() {
  takePhoto().toBlob(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'nit-srinagar-3d.jpg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }, 'image/jpeg', 0.92);
}

function clean(on) {
  document.body.classList.toggle('clean', on);
}

export function initView(c) {
  cam = c.camera; data = c.data;
  jump(HOME);
  $('v-north').onclick = faceNorth;
  $('v-top').onclick = topView;
  $('v-replay').onclick = playOpening;
  $('v-hide').onclick = () => clean(true);
  $('v-show').onclick = () => clean(false);
  $('v-skip').onclick = skip;
  draw = c.draw; canvas3d = c.renderer.domElement;
  $('v-photo').onclick = savePhoto;
  if (!document.fullscreenEnabled) $('v-full').classList.add('hidden'); // iPhones
  $('v-full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  document.addEventListener('fullscreenchange', () => $('v-full').classList.toggle('on', !!document.fullscreenElement));

  const canvas = c.renderer.domElement;
  for (const ev of ['pointerdown', 'wheel']) canvas.addEventListener(ev, () => {
    skip();
    if (atTop) { atTop = false; $('v-top').classList.remove('on'); }
  }, { passive: true });
  addEventListener('keydown', e => {
    if (['INPUT', 'SELECT'].includes(e.target.tagName) || e.metaKey || e.ctrlKey) return;
    if (flight) { skip(); return; }
    if (e.key === 'h' || e.key === 'H') clean(!document.body.classList.contains('clean'));
    if (e.key === 'n' || e.key === 'N') faceNorth();
    if (e.key === 'm' || e.key === 'M') topView();
    if (e.key === 'Escape') clean(false);
  });
}

/** Plays the opening once per browser session, unless the visitor prefers less motion. */
export function maybeOpening() {
  const link = new URLSearchParams(location.search);
  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches || link.has('debug') || link.has('place');
  let seen = false;
  try { seen = !!sessionStorage.getItem('opened'); sessionStorage.setItem('opened', '1'); } catch { /* storage blocked: just play it */ }
  if (!quiet && !seen) playOpening();
}

let last = 9;
export function updateView() {
  const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y;
  if (Math.abs(e - last) > 0.005) { last = e; $('needle').style.transform = `rotate(${e}rad)`; }
}
