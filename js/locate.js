// "My location": the visitor's position on the map, and walking directions from it.
// Positions are used on this device only; nothing here sends them anywhere.
import * as THREE from 'three';
import { surfaceAt } from './terrain.js';
import { chase, flyTo, getMode, getOrbit, setMode, onModeChange } from './controls.js';
import { clearRoute, findRoute, showRoute } from './pois.js';
import { instruction, line, showGuide } from './guide.js';

const $ = id => document.getElementById(id);
const REACH = 1000; // metres from the campus centre within which the path network is good enough to guide
let ctx, say, watch = null, me = null, dot = null, follow = false, guide = null, waiting = [];

function toLocal(lat, lon) {
  const [a, b] = ctx.data.origin;
  return [(lon - b) * 111320 * Math.cos(a * Math.PI / 180), -(lat - a) * 110574];
}

function buildDot() {
  const flat = (geo, color, opacity, order) => {
    const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false, fog: false, toneMapped: false }));
    m.renderOrder = order;
    return m;
  };
  dot = new THREE.Group();
  const area = flat(new THREE.CircleGeometry(1, 48), 0x3b8cff, 0.16, 20);
  const mark = new THREE.Group();
  const nose = flat(new THREE.CircleGeometry(1.9, 3, -Math.PI / 2 - 0.42, 0.84), 0x3b8cff, 0.75, 21); // points to +Z once turned flat
  mark.add(nose, flat(new THREE.CircleGeometry(1, 32), 0xffffff, 1, 22), flat(new THREE.CircleGeometry(0.74, 32), 0x2a7bf6, 1, 23));
  dot.add(area, mark);
  Object.assign(dot.userData, { area, mark, nose });
}

export function initLocate(c, hint, onStop) {
  ctx = c; say = hint;
  $('v-me').onclick = () => (watch === null ? start() : follow ? stop() : recentre());
  if (!('geolocation' in navigator)) $('v-me').classList.add('hidden');
  getOrbit().addEventListener('start', () => setFollow(false));
  onModeChange(m => { if (m !== 'orbit') setFollow(false); });
  ctx.onLocateStop = onStop;
}

function setFollow(on) {
  follow = on;
  $('v-me').classList.toggle('on', on);
  $('v-me').classList.toggle('live', watch !== null);
}

/** Resolves with the first usable position, or null. */
export function start() {
  if (watch !== null) return me ? Promise.resolve(me) : new Promise(r => waiting.push(r));
  if (!isSecureContext) { say('My location needs a secure (https) address.'); return Promise.resolve(null); }
  say('Finding you… your position stays on this device.');
  const p = new Promise(r => waiting.push(r));
  watch = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  setFollow(true);
  return p;
}

export function stop() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  if (dot) ctx.scene.remove(dot);
  me = null;
  stopGuide();
  setFollow(false);
  answer(null);
}
const answer = v => { waiting.forEach(r => r(v)); waiting = []; };

function onError(e) {
  if (e.code === 1) { stop(); say('Location is blocked for this site. Allow it in the browser to see yourself on the map.'); }
  else if (!me) { stop(); say('Your position could not be found. Try again outdoors.'); }
}

function onFix({ coords: c }) {
  const [x, z] = toLocal(c.latitude, c.longitude), away = Math.hypot(x, z);
  if (away > REACH) {
    stop();
    say(`You're about ${away < 10000 ? (away / 1000).toFixed(1) : Math.round(away / 1000).toLocaleString()} km from the campus. My location works when you're there.`);
    return;
  }
  const first = !me;
  if (first) {
    if (!dot) buildDot();
    ctx.scene.add(dot);
    me = { x, z, sx: x, sz: z, h: null, acc: c.accuracy };
  }
  const moved = Math.hypot(x - me.x, z - me.z);
  if (Number.isFinite(c.heading) && c.speed > 0.4) me.h = Math.PI - c.heading * Math.PI / 180; // compass -> atan2(dx, dz)
  else if (moved > Math.max(4, c.accuracy * 0.4)) me.h = Math.atan2(x - me.x, z - me.z);
  Object.assign(me, { x, z, acc: c.accuracy });
  if (first) { if (follow) recentre(); answer(me); if (c.accuracy > 60) say(`Your position is only accurate to about ${Math.round(c.accuracy)} m here.`); }
  if (guide) progress();
}

async function recentre() {
  if (!me) return;
  if (getMode() !== 'orbit') setMode('orbit');
  setFollow(false);
  const h = guide ? guide.route.heading(guide.s, 8) + Math.PI : null;
  await flyTo(new THREE.Vector3(me.x, surfaceAt(me.x, me.z), me.z), 95, 1300, 0.85, h);
  if (watch !== null && getMode() === 'orbit') setFollow(true);
}

/** Walking directions from the visitor to a place, updated as they move. Returns the route points or null. */
export async function guideTo(place) {
  const at = await start();
  if (!at) return null;
  guide = { place, s: 0, lost: 0 };
  if (!reroute()) { guide = null; say('No footpath found from here.'); return null; }
  recentre();
  return guide.points;
}

function reroute() {
  const { place } = guide, pts = findRoute(ctx.data, me.x, me.z, place.x, place.z);
  if (!pts) return false;
  showRoute(pts, 'Start', place.n);
  Object.assign(guide, { points: pts, route: line(pts), s: 0, lost: 0 });
  progress();
  return true;
}

function progress() {
  const { route, place } = guide, on = route.project(me.x, me.z, guide.s);
  if (on.d > Math.max(25, me.acc)) { // off the route: wait for a third reading before planning again, GPS jumps
    if (++guide.lost > 2) { say('New route from where you are.'); reroute(); return; }
  } else { guide.lost = 0; guide.s = Math.max(guide.s, on.s); }
  const left = route.length - guide.s;
  if (Math.hypot(place.x - me.x, place.z - me.z) < Math.max(14, Math.sqrt(place.b?.fp ?? 0) * 0.55)) { say(`You have arrived: ${place.n}`); stopGuide(); return; }
  const i = instruction(route, guide.s);
  showGuide({ icon: i.icon, text: i.text, sub: `${place.n} · ${Math.round(left)} m · ${Math.max(1, Math.round(left / 75))} min`, onStop: stopGuide });
}

export function stopGuide() {
  if (!guide) return;
  guide = null;
  showGuide(null);
  clearRoute();
  ctx.onLocateStop?.();
}

const V = new THREE.Vector3();
export function updateLocate(dt, camera) {
  if (!me) return;
  const k = 1 - Math.exp(-dt * 2.5);
  me.sx += (me.x - me.sx) * k; me.sz += (me.z - me.sz) * k;
  dot.position.set(me.sx, surfaceAt(me.sx, me.sz) + 0.4, me.sz);
  const { area, mark, nose } = dot.userData;
  area.scale.setScalar(Math.max(2, me.acc));
  mark.scale.setScalar(Math.max(0.9, camera.position.distanceTo(dot.position) * 0.014));
  nose.visible = me.h !== null;
  if (nose.visible) mark.rotation.y = me.h;
  if (follow) chase(V.copy(dot.position), guide ? guide.route.heading(guide.s, 8) : null, 63, 71, dt);
}
