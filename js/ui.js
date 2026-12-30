// Interface: markers & filters, search, directions, info card, guided tour, minimap, touch pad
import { track } from './stats.js';
import { pointInRing } from './geo.js';
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { buildingMeshes, setBuildingHighlight } from './world.js';
import { HIDDEN } from './batch.js';
import { flyTo, getMode, getOrbit, onModeChange, placeWalker, setMode, virtualKey, walker } from './controls.js';
import { avatar, RIDE_INFO } from './avatar.js';
import { surfaceAt } from './terrain.js';
import { guideTo, initLocate, stopGuide } from './locate.js';
import { showGuide } from './guide.js';
import { riding, startRide, stopRide } from './ride.js';
import { CATS, iconSvg, buildMarkers, updateMarkers, setCategoryVisible, markSelected, findRoute, showRoute, clearRoute, updateRoute, currentRoute } from './pois.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let ctx, labelRenderer, places = [], selected = null, labelsOn = true;
const byId = new Map();

// ---------- places (POIs from the pipeline, linked to their buildings) ----------
function collectPlaces(data) {
  data.buildings.forEach(b => byId.set(b.id, b));
  const out = data.pois.map(p => {
    const b = p.b ? byId.get(p.b) : null;
    return { ...p, b, top: b ? b.top : p.y + 1 };
  });
  const count = {};
  out.forEach(p => (count[p.n] = (count[p.n] || 0) + 1));
  const seen = {};
  out.forEach(p => { if (count[p.n] > 1) p.n = `${p.n} ${(seen[p.n] = (seen[p.n] || 0) + 1)}`; });
  // lakes as big-picture landmarks
  for (const a of data.areas) {
    if (a.k === 'water' && a.n === 'Dal Lake') out.push({ n: 'Dal Lake', cat: 'park', x: 420, z: -120, y: a.lvl, top: a.lvl + 8, lake: true });
  }
  return out;
}

/** Statistics: the visitor opened this place (the tour's own stops don't count). */
function opened(p) { if (p?.n && p.n !== 'Unnamed building') track(`Place: ${p.n}`); }

function goTo(p) {
  stopRide();
  select(p);
  const y = surfaceAt(p.x, p.z);
  const size = p.b ? Math.sqrt(p.b.fp) : 25;
  flyTo(new THREE.Vector3(p.x, y + (p.b ? p.b.h * 0.4 : 1), p.z), p.lake ? 900 : p.b ? Math.max(70, size * 3.2) : p.size ? Math.max(60, p.size * 1.9) : 38, 2200, p.b ? 0.75 : 0.45);
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); // the same rule as in pipeline/pages.py

/** A link such as ?place=central-library opens the map at that place. */
export function openLinked() {
  const want = new URLSearchParams(location.search).get('place');
  const p = want && places.find(q => slug(q.n) === slug(want));
  if (p) { goTo(p); opened(p); }
}

// ---------- search list & category chips ----------
function renderList(q = '') {
  const ql = q.toLowerCase();
  const groups = {};
  for (const p of places) {
    if (!p.n.toLowerCase().replace(/^lh (\d+)$/, 'lh $1 lh$1 lecture hall $1').includes(ql) && !CATS[p.cat]?.label.toLowerCase().includes(ql)) continue;
    (groups[p.cat] ||= []).push(p);
  }
  $('placelist').innerHTML = Object.keys(CATS).filter(c => groups[c]).map(c =>
    `<li class="grp" style="--c:${CATS[c].color}">${iconSvg(c)}${CATS[c].label}</li>` +
    groups[c].sort((a, b) => a.n.localeCompare(b.n)).map(p => `<li data-i="${places.indexOf(p)}">${esc(p.n)}</li>`).join('')
  ).join('') || '<li class="empty">No match. Add missing places in pipeline/overrides.json</li>';
}

function buildChips() {
  const present = new Set(places.map(p => p.cat));
  $('chips').innerHTML = `<button data-cat="*" class="on">All</button>` + Object.entries(CATS)
    .filter(([c]) => present.has(c))
    .map(([c, v]) => `<button data-cat="${c}" class="on" style="--c:${v.color}"><span class="dot"></span>${v.label}</button>`).join('');
  $('chips').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const cat = b.dataset.cat;
    const btns = [...$('chips').querySelectorAll('button[data-cat]:not([data-cat="*"])')];
    if (cat === '*') {
      const allOn = btns.every(x => x.classList.contains('on'));
      btns.forEach(x => { x.classList.toggle('on', !allOn); setCategoryVisible(x.dataset.cat, !allOn); });
      b.classList.toggle('on', !allOn);
    } else {
      b.classList.toggle('on');
      setCategoryVisible(cat, b.classList.contains('on'));
      $('chips').querySelector('[data-cat="*"]').classList.toggle('on', btns.every(x => x.classList.contains('on')));
    }
  };
}

/** Places and Directions share one spot on screen, so only one is open at a time (null = close both).
 *  Closing Directions takes its route off the map, unless the visitor is setting off along it (keepRoute). */
function showPanel(which, keepRoute = false) {
  if (which !== 'dir' && !keepRoute && !$('dir').classList.contains('hidden')) endDirections();
  for (const id of ['places', 'dir']) {
    $(id).classList.toggle('hidden', id !== which);
    $('btn-' + id).classList.toggle('on', id === which);
  }
}

// ---------- directions ----------
function fillDirectionSelects() {
  const opts = places.filter(p => !p.lake).sort((a, b) => a.n.localeCompare(b.n))
    .map(p => `<option value="${places.indexOf(p)}">${esc(p.n)}</option>`).join('');
  $('dir-from').innerHTML = ('geolocation' in navigator ? '<option value="me">My location</option>' : '') + opts;
  $('dir-to').innerHTML = opts;
  const main = places.findIndex(p => p.n === 'Main Gate');
  if (main >= 0) $('dir-from').value = main;
}

let asked = 0; // goes up whenever directions end, so a location that arrives late is ignored
/** Removes the route and everything that follows it: the ride, the location guide and the panel at the bottom. */
function endDirections() {
  asked++;
  stopRide(); stopGuide(); showGuide(null); clearRoute();
  $('dir-out').textContent = '';
}

function openDirections(toPlace) {
  showPanel('dir');
  if (toPlace) $('dir-to').value = places.indexOf(toPlace);
}

async function routeBetween() {
  endDirections();
  const b = places[$('dir-to').value];
  if ($('dir-from').value === 'me') {
    $('dir-out').textContent = 'Finding you…';
    const mine = asked, pts = b && await guideTo(b);
    if (mine !== asked) { if (pts) endDirections(); return; } // closed while waiting for the location
    if (pts) { $('dir-out').textContent = 'Follow the arrow at the bottom of the map.'; showPanel(null, true); }
    else $('dir-out').textContent = 'No directions from your location. Choose a starting place instead.';
    return;
  }
  const a = places[$('dir-from').value];
  if (!a || !b || a === b) { $('dir-out').textContent = 'Pick two different places.'; return; }
  const pts = findRoute(ctx.data, a.x, a.z, b.x, b.z);
  if (!pts) { $('dir-out').textContent = 'No connected footpath found between these places.'; return; }
  track('Directions');
  const len = showRoute(pts, a.n, b.n);
  const mins = Math.max(1, Math.round(len / 75)); // ~4.5 km/h
  $('dir-out').innerHTML = `<b>${Math.round(len)} m</b> · about ${mins} min walk
    <div class="row"><button id="dir-walk">Walk this route</button><button id="dir-ride">Ride it</button><button id="dir-clear">Clear</button></div>`;
  $('dir-ride').onclick = () => {
    showPanel(null, true); select(null);
    startRide(pts, b.n, () => { hint(`You have arrived: ${b.n}`); goTo(b); }, endDirections);
  };
  $('dir-walk').onclick = () => {
    const [p0, p1] = [pts[0], pts[Math.min(2, pts.length - 1)]];
    showPanel(null, true); select(null);
    placeWalker(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
    showGuide({ icon: 'on', text: `Walking to ${b.n}`, sub: `${Math.round(len)} m · follow the line`, onStop: endDirections });
  };
  $('dir-clear').onclick = endDirections;
  // frame the whole route
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  flyTo(new THREE.Vector3(cx, surfaceAt(cx, cz), cz), Math.max(160, Math.hypot(x1 - x0, z1 - z0) * 1.05), 1800, 0.95);
}

// ---------- info card ----------
export function select(p) {
  if (selected?.b) setBuildingHighlight(selected.b, false);
  selected = p;
  markSelected(p);
  if (!p) { $('card').classList.add('hidden'); return; }
  const b = p.b;
  if (b) setBuildingHighlight(b, true);
  const cat = CATS[p.cat] ?? CATS.other;
  let rows = '';
  if (b) {
    const floors = b.lv ?? Math.max(1, Math.round((b.h - 1.2) / 3.4));
    const est = b.est ? ' <span class="est">estimated</span>' : '';
    rows = `<tr><td>Floors</td><td>${esc(floors)}${est}</td></tr>
      <tr><td>Height</td><td>~${b.h.toFixed(0)} m${est}</td></tr>
      <tr><td>Footprint</td><td>${b.fp.toLocaleString()} m²</td></tr>
      <tr><td>Map id</td><td>${esc(b.id)}</td></tr>`;
  }
  const osm = !b ? '' : b.osm
    ? `<a href="https://www.openstreetmap.org/${esc(b.osm)}" target="_blank" rel="noopener">Outline from OpenStreetMap ↗</a>`
    : b.src === 'imagery'
    ? '<span class="muted">Outline traced from satellite imagery (not in OpenStreetMap yet)</span>'
    : `<a href="https://www.openstreetmap.org/${{ w: 'way', r: 'relation' }[b.id[0]]}/${b.id.slice(1)}" target="_blank" rel="noopener">Edit on OSM ↗</a>`;
  $('card').innerHTML = `
    <button class="x" title="Close">×</button>
    <div class="cat" style="--c:${cat.color}">${iconSvg(p.cat)}${cat.label}</div>
    <h3>${esc(p.n || 'Unnamed building')}</h3>
    ${p.about ? `<p class="about">${esc(p.about)}</p>` : ''}
    ${rows ? `<table>${rows}</table>` : ''}
    <div class="row">
      ${p.lake ? '' : '<button data-act="dir" class="on">Directions</button>'}
      <button data-act="walk">Walk here</button>
      ${osm}
    </div>`;
  $('card').classList.remove('hidden');
  $('card').querySelector('.x').onclick = () => select(null);
  $('card').querySelector('[data-act=dir]')?.addEventListener('click', () => { select(null); openDirections(p); routeBetween(); });
  $('card').querySelector('[data-act=walk]').onclick = () => {
    getOrbit().target.set(p.x, surfaceAt(p.x, p.z), p.z);
    setMode('walk');
  };
}

/** Select a building that has no POI (unnamed): wrap it as a place. */
function selectBuilding(b) {
  const p = places.find(q => q.b === b) ?? { n: b.n || 'Unnamed building', cat: b.cat || 'other', x: b.c[0], z: b.c[1], y: b.y, b };
  select(p);
}

// ---------- guided tour ----------
const TOUR = [
  { name: null, title: 'NIT Srinagar', text: 'National Institute of Technology, Hazratbal: on the western shore of Dal Lake', dist: 820, tilt: 0.55, heading: -2.4 },
  { name: 'Main Gate', text: 'The main gate on Hazratbal Road, under the navy arched name board', dist: 60 },
  { name: 'Fountain', text: 'The fountain circle in front of the main building', dist: 70 },
  { name: 'Main Faculty Building', text: 'Main Faculty Building: three floors and an attic of dormers under one long roof, with the entrance gable facing the fountain' },
  { name: 'Central Library', text: 'Library' },
  { name: 'NIT Srinagar Auditorium', text: 'Auditorium' },
  { name: 'Civil Mechanical Laboratories', title: 'Civil & Mechanical Laboratories', text: 'Engineering labs' },
  { name: 'Athletic Track', title: 'Athletics Stadium', text: '8-lane synthetic track around the football ground, with floodlights', dist: 240 },
  { name: 'Cricket Ground', text: 'Cricket ground and the tennis and basketball courts', dist: 260 },
  { name: 'Chenab Hostel', text: 'Chenab Hostel: multi-seater, third-year B.Tech' },
  { name: 'Jhelum Hostel', text: 'Jhelum Hostel: single-seater rooms for final-year B.Tech, blocks A to F' },
  { name: 'Girls Hostel', text: 'Girls Hostel: three floors, with its own mess' },
  { name: 'Dal Lake', text: 'Dal Lake, with the Zabarwan range beyond', dist: 1400, tilt: 0.25, heading: -1.75 },
];
let tour = null;

function stopTour() {
  tour = null;
  $('caption').classList.add('hidden');
  $('btn-tour').classList.remove('on');
  document.body.classList.remove('touring');
  getOrbit().autoRotate = false;
}

async function runTour() {
  if (tour) { stopTour(); return; }
  showPanel(null); endDirections();
  const stops = TOUR.map(s => ({ ...s, p: s.name ? places.find(p => p.n === s.name) : { x: 0, z: 0 } })).filter(s => s.p);
  const me = tour = {};
  $('btn-tour').classList.add('on');
  document.body.classList.add('touring');
  for (let i = 0; i < stops.length && tour === me; i++) {
    const s = stops[i];
    $('caption').innerHTML = `<b>${esc(s.title ?? s.name)}</b><span>${esc(s.text)}</span><i>${i + 1} of ${stops.length} · click Tour to stop</i>`;
    $('caption').classList.remove('hidden');
    select(s.p.n ? s.p : null);
    const y = surfaceAt(s.p.x, s.p.z) + (s.p.b ? s.p.b.h * 0.4 : 0);
    const dist = s.dist ?? Math.max(80, (s.p.b?.fp ?? 400) ** 0.5 * 3);
    await flyTo(new THREE.Vector3(s.p.x, y, s.p.z), dist, 3200, s.tilt ?? 0.55, s.heading ?? null);
    if (tour !== me) break; // stopped mid-flight
    const orbit = getOrbit();
    orbit.autoRotate = true; orbit.autoRotateSpeed = 0.9;
    await new Promise(r => setTimeout(r, 5200));
    if (tour === me) orbit.autoRotate = false;
  }
  if (tour === me) { stopTour(); select(null); }
}

// ---------- minimap ----------
let mini, miniBase;
const miniScale = 0.16; // px per metre on the base canvas
function buildMinimap(data) {
  mini = $('minimap').getContext('2d');
  miniBase = document.createElement('canvas');
  const R = 1100;
  miniBase.width = miniBase.height = Math.round(2 * R * miniScale);
  const g = miniBase.getContext('2d');
  const tx = x => (x + R) * miniScale;
  const poly = (ring, close = true) => {
    g.beginPath();
    ring.forEach(([x, z], i) => (i ? g.lineTo(tx(x), tx(z)) : g.moveTo(tx(x), tx(z))));
    if (close) g.closePath();
  };
  g.fillStyle = '#26323a'; g.fillRect(0, 0, miniBase.width, miniBase.height);
  poly(data.campus); g.fillStyle = '#34444c'; g.fill();
  for (const a of data.areas) {
    if (a.k === 'water') { poly(a.p); g.fillStyle = '#2c5870'; g.fill(); }
    if (a.k === 'pitch') { poly(a.p); g.fillStyle = '#4a6a52'; g.fill(); }
  }
  g.strokeStyle = '#8b959c';
  for (const r of data.roads) {
    if (r.k === 'wall') continue;
    g.globalAlpha = pointInRing(...r.p[r.p.length >> 1], data.campus) ? 1 : r.k === 'foot' ? 0 : 0.35;
    g.lineWidth = r.k === 'foot' ? 0.6 : 1.4;
    poly(r.p, false); g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = '#d9d4c8';
  for (const b of data.buildings) { poly(b.p); g.fill(); }
  poly(data.campus); g.strokeStyle = '#e8a33d'; g.lineWidth = 1.5; g.stroke();
  miniBase.R = R;
}

function drawMinimap() {
  const { camera } = ctx;
  const c = $('minimap');
  const W = c.width, R = miniBase.R;
  const walking = getMode() === 'walk', focus = getMode() === 'orbit' ? getOrbit().target : walking ? walker : camera.position;
  const zoom = walking ? 3.2 : 1.2;
  const k = miniScale * zoom;
  mini.save();
  mini.clearRect(0, 0, W, W);
  mini.translate(W / 2, W / 2);
  mini.scale(zoom, zoom);
  mini.drawImage(miniBase, -(focus.x + R) * miniScale, -(focus.z + R) * miniScale);
  mini.restore();
  if (currentRoute) {
    mini.save();
    mini.strokeStyle = '#ffb444'; mini.lineWidth = 3; mini.lineJoin = 'round';
    mini.beginPath();
    currentRoute.points.forEach(([x, z], i) => {
      const px = W / 2 + (x - focus.x) * k, pz = W / 2 + (z - focus.z) * k;
      i ? mini.lineTo(px, pz) : mini.moveTo(px, pz);
    });
    mini.stroke();
    mini.restore();
  }
  const dir = new THREE.Vector3();
  if (walking) dir.set(Math.sin(avatar.state.h), 0, Math.cos(avatar.state.h)); else camera.getWorldDirection(dir);
  mini.save();
  mini.translate(W / 2, W / 2);
  mini.rotate(Math.atan2(dir.z, dir.x));
  mini.fillStyle = '#ffb444';
  mini.beginPath(); mini.moveTo(11, 0); mini.lineTo(-7, -7); mini.lineTo(-3, 0); mini.lineTo(-7, 7); mini.closePath(); mini.fill();
  mini.restore();
  mini.fillStyle = '#fff'; mini.font = 'bold 13px system-ui'; mini.textAlign = 'center';
  mini.fillText('N', W / 2, 16);
}

// ---------- hints ----------
let hintTimer;
export function hint(msg) {
  $('hint').textContent = msg;
  $('hint').classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => $('hint').classList.remove('show'), 5000);
}

// ---------- touch pad (walk / fly on phones) ----------
function buildTouchPad() {
  const pad = $('pad');
  const map = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', rise: 'KeyE', sink: 'KeyQ' };
  pad.querySelectorAll('button').forEach(b => {
    const code = map[b.dataset.k];
    const on = e => { e.preventDefault(); if (b.dataset.k === 'jump') avatar.jump(); else virtualKey(code, true); };
    const off = () => code && virtualKey(code, false);
    b.addEventListener('pointerdown', on);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, off));
  });
}

// ---------- walk mode: on foot, cycle, luxury bike, luxury car ----------
const KINDS = ['foot', 'cycle', 'superbike', 'supercar'];
function rideHint(kind) {
  const touch = document.body.classList.contains('touch');
  if (kind === 'foot') return touch ? 'Walking · arrows to move, ⤒ to jump, drag to look round' : 'Walking · WASD or arrows to move, Shift to run, Space to jump, drag to look round';
  const what = RIDE_INFO[kind].car ? 'Driving' : 'Riding';
  return touch ? `${what} · ▲ to go, ◀ ▶ to steer, ▼ to brake and reverse` : `${what} · W to go, A and D to steer, S to brake and reverse, Space to stop, Shift for speed`;
}
function initRides() {
  document.querySelectorAll('[data-ride]').forEach(b => (b.onclick = () => { avatar.ride(b.dataset.ride); b.blur(); }));

  $('r-view').onclick = () => { avatar.view(); hint(avatar.state.first ? 'Your own eyes · V to step back out' : 'Following behind · scroll to zoom'); $('r-view').blur(); };
  let kind = avatar.state.ride;
  avatar.onChange((me, moved) => {
    if (me.on && me.ride !== 'foot') track(`Ride: ${RIDE_INFO[me.ride].name ?? me.ride}`);
    document.querySelectorAll('[data-ride]').forEach(b => b.classList.toggle('on', b.dataset.ride === me.ride));
    document.body.classList.toggle('riding', me.ride !== 'foot'); // the jump button is for walking only
    $('r-view').classList.toggle('on', me.first);
    if (me.ride !== kind) { const r = RIDE_INFO[me.ride]; hint((moved ? `${r.name} waiting on the nearest road. ` : '') + rideHint(me.ride)); }
    kind = me.ride;
  });
}

export function initUI(c) {
  ctx = c;
  ctx.surfaceAt = surfaceAt;
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(innerWidth, innerHeight);
  Object.assign(labelRenderer.domElement.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 2 });
  document.body.appendChild(labelRenderer.domElement);
  addEventListener('resize', () => labelRenderer.setSize(innerWidth, innerHeight));

  places = collectPlaces(c.data);
  buildMarkers(ctx, places, p => { stopTour(); goTo(p); opened(p); });
  renderList();
  buildChips();
  fillDirectionSelects();
  buildMinimap(c.data);
  buildTouchPad();
  initRides();
  initLocate(ctx, hint, () => { $('dir-out').textContent = ''; });

  $('btn-places').onclick = () => showPanel($('places').classList.contains('hidden') ? 'places' : null);
  $('btn-dir').onclick = () => showPanel($('dir').classList.contains('hidden') ? 'dir' : null);
  $('search').oninput = e => renderList(e.target.value);
  $('placelist').onclick = e => {
    const li = e.target.closest('li[data-i]');
    if (li) { stopTour(); goTo(places[li.dataset.i]); opened(places[li.dataset.i]); }
  };
  $('dir-x').onclick = () => showPanel(null);
  $('dir-go').onclick = routeBetween;
  $('dir-swap').onclick = () => { if ($('dir-from').value === 'me') return; const f = $('dir-from').value; $('dir-from').value = $('dir-to').value; $('dir-to').value = f; };
  $('btn-tour').onclick = () => { if (!tour) track('Tour'); return runTour(); };
  $('labels').onchange = e => { labelsOn = e.target.checked; };
  $('dock').addEventListener('change', e => { if (getMode() !== 'orbit') e.target.blur(); }); // so the keys move the visitor again

  // 'button' matters: <body> carries data-mode too, and matching it made every click cancel the tour
  document.querySelectorAll('button[data-mode]').forEach(b => (b.onclick = () => { stopTour(); setMode(b.dataset.mode); b.blur(); }));
  onModeChange(m => {
    track({ orbit: 'Orbit', walk: 'Walk', fly: 'Fly' }[m]);
    document.querySelectorAll('button[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    document.body.dataset.mode = m;
    const touch = document.body.classList.contains('touch');
    if (m === 'orbit') $('hint').classList.remove('show');
    else if (m === 'walk') hint(rideHint(avatar.state.ride));
    else if (touch) hint('Flying · arrows to move, ↑ ↓ for height, drag to look');
    else hint('Flying · WASD to move, Space/E up, Q/C down, Shift for speed');
  });
  addEventListener('keydown', e => {
    if (['INPUT', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === '1') setMode('orbit');
    if (e.key === '2') setMode('walk');
    if (e.key === '3') setMode('fly');
    if (e.key === 'p' || e.key === 'P') $('btn-places').click();
    if (e.code === 'KeyD' && e.shiftKey && getMode() === 'orbit') $('btn-dir').click(); // elsewhere it means running right
    if (getMode() === 'walk' && !e.repeat && !e.metaKey && !e.ctrlKey) {
      if (e.code === 'KeyR') avatar.ride(KINDS[(KINDS.indexOf(avatar.state.ride) + 1) % KINDS.length]);
      if (e.code === 'KeyV') $('r-view').click();
    }
    if (e.key === 't' || e.key === 'T') $('btn-tour').click();
    if (e.key === 'Escape') { select(null); stopTour(); showPanel(null); endDirections(); }
  });

  // click-to-select (ignore drags)
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  c.renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  c.renderer.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || getMode() !== 'orbit') return;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, c.camera); ray.layers.enable(HIDDEN);
    const hit = ray.intersectObjects(buildingMeshes, false)[0];
    stopTour();
    hit ? selectBuilding(hit.object.userData.b) : select(null);
    if (hit) opened(selected);
  });
  getOrbit().addEventListener('start', () => { if (tour) stopTour(); }); // grabbing the map ends the tour
  hint('Drag to orbit · right-drag or two fingers to pan · scroll or pinch to zoom · tap a marker');
}

let miniT = 0;
export function updateUI(dt) {
  updateMarkers(dt, labelsOn, riding() ? 'walk' : getMode());
  updateRoute(dt);
  labelRenderer.render(ctx.scene, ctx.camera);
  miniT += dt;
  if (miniT > (document.body.classList.contains('touch') ? 0.15 : 0.05)) { miniT = 0; drawMinimap(); $('r-speed').textContent = getMode() === 'walk' && avatar.state.ride !== 'foot' ? `${Math.round(Math.abs(avatar.state.v) * 3.6)} km/h` : ''; }
}
