// Points of interest: category markers, filter chips, and walking directions (A* over the OSM path network)
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { ribbon, toGeo } from './world.js';
import { pointInRing } from './geo.js';

// Category look. Keep keys in sync with CAT_RULES in pipeline/build.py
export const CATS = {
  academic: { label: 'Academic', color: '#5b8def', icon: 'M2 9l10-5 10 5-10 5z M6 11v5c3 2 9 2 12 0v-5' },
  library:  { label: 'Library',  color: '#a47ae6', icon: 'M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4z M20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z' },
  hostel:   { label: 'Hostels',  color: '#e9785e', icon: 'M3 18V7 M3 13h18v5 M21 13a3 3 0 0 0-3-3h-7v3 M7 11.5h.01' },
  lab:      { label: 'Labs',     color: '#2bb3a3', icon: 'M9 3h6 M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3' },
  food:     { label: 'Food',     color: '#f2a541', icon: 'M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M17 10h2a2 2 0 0 1 0 4h-2 M8 2v3 M12 2v3' },
  sports:   { label: 'Sports',   color: '#58b45c', icon: 'M12 3a9 9 0 1 0 .01 0 M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18' },
  worship:  { label: 'Worship',  color: '#d6b25e', icon: 'M5 20h14 M6 20v-7a6 6 0 0 1 12 0v7 M12 7V3 M10 20v-4a2 2 0 0 1 4 0v4' },
  services: { label: 'Services', color: '#8fa3b3', icon: 'M12 3a9 9 0 1 0 .01 0 M12 11v6 M12 7.5v.5' },
  gate:     { label: 'Gates',    color: '#e4e7ea', icon: 'M4 21V5 M20 21V5 M4 5c4-3 12-3 16 0 M8 21v-9 M12 21v-10 M16 21v-9' },
  park:     { label: 'Parks',    color: '#7fb069', icon: 'M12 22v-6 M12 3l6 9h-3l4 5H5l4-5H6z' },
  other:    { label: 'Other',    color: '#b0b0b0', icon: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z M12 10h.01' },
};
export const iconSvg = cat => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${CATS[cat]?.icon ?? CATS.other.icon}"/></svg>`;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let ctx, markers = [];

// Landmarks shown from far away; everything else appears as you zoom in (keeps the overview readable).
// Add names here, or give a POI "major": true in overrides.json.
const MAJOR = /^(main faculty building|central library|nit srinagar auditorium|main gate|athletic track|cricket ground|dal lake)$/i;
const isMajor = p => p.major || p.lake || MAJOR.test(p.n) || p.cat === 'hostel' || (p.b && p.b.fp > 2500);
export const hidden = new Set();

// ---------- markers ----------
export function buildMarkers(c, pois, onPick) {
  ctx = c;
  for (const p of pois) {
    const cat = CATS[p.cat] ? p.cat : 'other';
    const el = document.createElement('div');
    el.className = 'poi';
    el.style.setProperty('--c', CATS[cat].color);
    el.innerHTML = `<i>${iconSvg(cat)}</i><b>${esc(p.n)}</b>`;
    el.title = `${p.n} · ${CATS[cat].label}`;
    el.addEventListener('pointerdown', e => e.stopPropagation());
    el.addEventListener('click', e => { e.stopPropagation(); onPick(p); });
    const o = new CSS2DObject(el);
    o.center.set(0.5, 1); // anchor at the bottom of the pin stem
    o.position.set(p.x, (p.top ?? p.y + (p.h || 0)) + 2, p.z);
    ctx.scene.add(o);
    const major = isMajor(p);
    if (major) el.classList.add('major');
    markers.push({ o, el, p, cat, major });
  }
}

export function setCategoryVisible(cat, on) {
  on ? hidden.delete(cat) : hidden.add(cat);
}

let declutterT = 0;
const v = new THREE.Vector3();
/** Fade by distance; collapse overlapping markers to icon-only so names never pile up. */
export function updateMarkers(dt, labelsOn, mode) {
  declutterT += dt;
  const doLayout = declutterT > 0.15;
  if (doLayout) declutterT = 0;
  const cam = ctx.camera.position;
  const placed = [];
  const list = doLayout ? [...markers].sort((a, b) => a.o.position.distanceToSquared(cam) - b.o.position.distanceToSquared(cam)) : markers;
  for (const m of list) {
    const d = cam.distanceTo(m.o.position);
    const max = mode === 'walk' ? 220 : m.major ? 2000 : m.p.cat === 'gate' ? 300 : 360;
    const show = labelsOn && !hidden.has(m.cat) && d < max;
    m.o.visible = show;
    if (!show || !doLayout) continue;
    m.el.style.opacity = d > max * 0.75 ? (max - d) / (max * 0.25) : 1;
    // screen-space overlap test against nearer markers
    v.copy(m.o.position).project(ctx.camera);
    if (v.z > 1) continue;
    const sx = (v.x + 1) / 2 * innerWidth, sy = (1 - v.y) / 2 * innerHeight;
    const full = { x0: sx - 8, x1: sx + 12 + m.p.n.length * 6.6, y0: sy - 34, y1: sy - 10 };
    const clash = placed.some(r => !(full.x1 < r.x0 || full.x0 > r.x1 || full.y1 < r.y0 || full.y0 > r.y1));
    const compact = clash && !m.el.classList.contains('sel');
    m.el.classList.toggle('compact', compact);
    placed.push(compact ? { x0: sx - 11, x1: sx + 11, y0: sy - 34, y1: sy - 10 } : full);
  }
}

export function markSelected(p) {
  for (const m of markers) m.el.classList.toggle('sel', m.p === p);
}

// ---------- routing ----------
let G = null;
/** Share of a path segment (0..1) that lies inside buildings. */
function indoors(data, x0, z0, x1, z1) {
  boxes ??= data.buildings.flatMap(b => b.solid ?? [b.p]).map(p => { const xs = p.map(q => q[0]), zs = p.map(q => q[1]); return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), p]; });
  const k = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2));
  let inside = 0;
  for (let i = 0; i < k; i++) {
    const t = (i + 0.5) / k, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    if (boxes.some(b => x > b[0] && x < b[2] && z > b[1] && z < b[3] && pointInRing(x, z, b[4]))) inside++;
  }
  return inside / k;
}
let boxes = null;

function graph(data) {
  if (G) return G;
  const n = data.graph.n, e = data.graph.e, N = n.length / 2;
  const adj = Array.from({ length: N }, () => []);
  for (let i = 0; i < e.length; i += 2) {
    const a = e[i], b = e[i + 1];
    // OSM draws corridors as paths too. Indoor metres cost eight times as much, so routes go round unless there's no other way
    const w = Math.hypot(n[a * 2] - n[b * 2], n[a * 2 + 1] - n[b * 2 + 1]) * (1 + 7 * indoors(data, n[a * 2], n[a * 2 + 1], n[b * 2], n[b * 2 + 1]));
    adj[a].push(b, w); adj[b].push(a, w);
  }
  // connected components, so start/end snap onto the same network
  const comp = new Int32Array(N).fill(-1), size = [];
  for (let s = 0; s < N; s++) {
    if (comp[s] >= 0) continue;
    const id = size.length, stack = [s];
    let k = 0;
    comp[s] = id;
    while (stack.length) {
      const u = stack.pop(); k++;
      for (let j = 0; j < adj[u].length; j += 2) if (comp[adj[u][j]] < 0) { comp[adj[u][j]] = id; stack.push(adj[u][j]); }
    }
    size.push(k);
  }
  G = { n, adj, comp, size, N };
  return G;
}

function nearest(g, x, z, comp = -1) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < g.N; i++) {
    if (comp >= 0 && g.comp[i] !== comp) continue;
    if (comp < 0 && g.size[g.comp[i]] < 20) continue; // ignore tiny isolated fragments
    const d = (g.n[i * 2] - x) ** 2 + (g.n[i * 2 + 1] - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** A* shortest path. Returns [[x,z], ...] from (x0,z0) to (x1,z1) via the path network, or null. */
export function findRoute(data, x0, z0, x1, z1) {
  const g = graph(data);
  const s = nearest(g, x0, z0);
  if (s < 0) return null;
  const t = nearest(g, x1, z1, g.comp[s]);
  const H = i => Math.hypot(g.n[i * 2] - g.n[t * 2], g.n[i * 2 + 1] - g.n[t * 2 + 1]);
  const gs = new Float64Array(g.N).fill(Infinity), prev = new Int32Array(g.N).fill(-1);
  const heap = [[H(s), s]];
  gs[s] = 0;
  const push = it => { heap.push(it); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= it[0]) break; heap[i] = heap[p]; heap[p] = it; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [, u] = pop();
    if (u === t) break;
    for (let j = 0; j < g.adj[u].length; j += 2) {
      const w = g.adj[u][j], nd = gs[u] + g.adj[u][j + 1];
      if (nd < gs[w]) { gs[w] = nd; prev[w] = u; push([nd + H(w), w]); }
    }
  }
  if (s !== t && prev[t] < 0) return null;
  const pts = [];
  for (let u = t; u >= 0; u = prev[u]) pts.push([g.n[u * 2], g.n[u * 2 + 1]]);
  pts.reverse();
  const out = [[x0, z0], ...pts, [x1, z1]];
  joinPath(out); out.reverse(); joinPath(out); out.reverse();
  return out;
}

/** Joins the path at the closest point rather than its nearest junction, so a route never starts by going backwards. */
function joinPath(r) {
  if (r.length < 4) return;
  const [p, a, b] = r, dx = b[0] - a[0], dz = b[1] - a[1];
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1);
  if (t > 0) r[1] = [a[0] + dx * Math.min(t, 1), a[1] + dz * Math.min(t, 1)];
}

// ---------- route display ----------
let routeMesh = null, routeMat = null, routePins = [];
export let currentRoute = null;

export function showRoute(points, from, to) {
  clearRoute();
  const out = { pos: [], idx: [], uv: [] };
  const len = ribbon(points, 2.2, 0.28, out, true);
  routeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xffb444) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float edge = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        float chevron = fract((vUv.x - abs(vUv.y - 0.5) * 2.2) / 5.0 - uTime * 0.9);  // moving arrows show direction
        float a = edge * (0.7 + 0.3 * step(0.55, chevron));
        gl_FragColor = vec4(mix(uColor, vec3(1.0), step(0.55, chevron) * 0.35), a);
      }`,
  });
  routeMesh = new THREE.Mesh(toGeo(out), routeMat);
  routeMesh.renderOrder = 5;
  ctx.scene.add(routeMesh);
  for (const [p, cls, txt] of [[points[0], 'start', from], [points[points.length - 1], 'end', to]]) {
    const el = document.createElement('div');
    el.className = 'pin ' + cls;
    el.textContent = txt;
    const o = new CSS2DObject(el);
    o.center.set(0.5, 1);
    o.position.set(p[0], (ctx.surfaceAt?.(p[0], p[1]) ?? 0) + 1, p[1]);
    ctx.scene.add(o);
    routePins.push(o);
  }
  currentRoute = { points, len };
  return len;
}

export function clearRoute() {
  if (routeMesh) { ctx.scene.remove(routeMesh); routeMesh.geometry.dispose(); routeMat.dispose(); }
  routePins.forEach(o => { ctx.scene.remove(o); o.element.remove(); });
  routeMesh = null; routePins = []; currentRoute = null;
}

export function updateRoute(dt) {
  if (routeMat) routeMat.uniforms.uTime.value += dt;
}
