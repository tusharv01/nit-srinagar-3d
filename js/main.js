// Entry: renderer & quality tier, sky and sun, post-processing, render loop
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FinishPass, installFinish, lightShadows } from './post.js';
import { initTerrain, buildTerrain, setTerrainSeason, groundInfo, heightAt, updateWater } from './terrain.js';
import { buildWorld, setWorldSeason, setWet, setNight, updateLOD, updateFountains, quality, lodGroups } from './world.js';
import { updateForest, wind } from './trees.js';
import { buildGrass, setGrassSeason, updateGrass, thinGrass } from './grass.js';
import { planParks } from './park.js';
import { buildLandmarks, updateFlag, setLandmarksNight, updateLandmarks } from './landmarks.js';
import { initControls, updateControls, getMode, getOrbit } from './controls.js';
import { avatar, initAvatar, setAvatarNight } from './avatar.js';
import { initUI, updateUI, hint, openLinked } from './ui.js';
import { KINDS, weather, createRain, setRain, updateWeather, fetchWeather, campusNow } from './weather.js';
import { initRide, updateRide } from './ride.js';
import { updateLocate } from './locate.js';
import { initFocus } from './focus.js';
import { buildLife, setLifeNight, setLifeSeason, updateLife } from './life.js';
import { buildPlayers, setPlayersSeason, setPlayersSky, updatePlayers } from './players.js';
import { initView, maybeOpening, updateView } from './view.js';
import { batchStatic, lightenFine } from './batch.js';
import { crowd } from './crowd.js';
import { initSound, updateSound } from './sound.js';
import { isWeak, lightSky, simplify } from './lite.js';
import { createSnow, updateSnow, setSnowVisible } from './snow.js';

const $ = id => document.getElementById(id);
const progress = (p, msg) => { $('loadbar').style.width = p + '%'; if (msg) $('loadmsg').textContent = msg; };
const frame = () => new Promise(r => setTimeout(r, 16)); // yield so the progress bar paints; works in background tabs too

// ---- quality tier: phones/tablets get fewer pixels, smaller shadow map, no bloom, less snow ----
const MOBILE = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const Q = MOBILE
  ? { ratio: Math.min(devicePixelRatio, 1.25), shadow: 1536, bloom: false, flakes: 2500, drops: 1800, groundTex: 2048, life: 0.5, grass: 5000 }
  : { ratio: Math.min(devicePixelRatio, 1.75), shadow: 4096, bloom: true, flakes: 7000, drops: 5000, groundTex: 4096, life: 1, grass: 24000 };
document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

const renderer = new THREE.WebGLRenderer({ antialias: !Q.bloom, powerPreference: 'high-performance' });
const LITE = MOBILE && isWeak(renderer); // entry-level graphics chip
if (LITE) Object.assign(Q, { ratio: Math.min(devicePixelRatio, 1), shadow: 1024, flakes: 1000, drops: 900, life: 0.3, grass: 1800 });
renderer.setPixelRatio(Q.ratio);
renderer.setSize(innerWidth, innerHeight);
installFinish();
if (MOBILE) lightShadows();
renderer.toneMapping = THREE.CustomToneMapping; // ACES film curve plus our colour finish (post.js)
renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // the campus is static: redraw shadows only when something changed (see loop)
const dirtyShadows = () => { renderer.shadowMap.needsUpdate = true; };
addEventListener('shadows-dirty', dirtyShadows);
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 60000);
scene.fog = new THREE.Fog(0xbfd3e0, 1800, 13000);

// ---- post-processing, desktop only: bloom makes lit windows and lamps glow; post.js adds contact shadows, haze and light shafts ----
let composer = null, bloom = null, finish = null;
if (Q.bloom) {
  const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(innerWidth, innerHeight) });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(Q.ratio);
  composer.addPass(new RenderPass(scene, camera));
  // Bloom is only for lit windows and lamps, so updateSun fades it in at dusk and switches the pass off by day.
  // (In daylight the sky and white walls are far brighter than any threshold and would wash the scene out.)
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.5, 0.45, 1.05);
  composer.addPass(bloom);
  finish = new FinishPass(camera);
  composer.addPass(finish);
}

// ---- sky & sun ----
const sky = new Sky();
sky.scale.setScalar(50000);
const su = sky.material.uniforms;
su.turbidity.value = 4; su.rayleigh.value = 1.4; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
// The Sky model is pure black after sunset: add a deep-blue night gradient with stars
su.uNight = { value: 0 };
su.uTime = { value: 0 };
su.uCover = { value: 0.5 };   // lower = more cloud
su.uCloudLit = { value: new THREE.Color() };
su.uCloudDark = { value: new THREE.Color() };
su.uGrey = { value: 0 };      // 1 = flat overcast or fog
su.uGreyCol = { value: new THREE.Color() };
su.uTone = { value: new THREE.Color(1, 1, 1) }; // the model bleaches the sky when the sun is high; this keeps it blue
sky.material.fragmentShader = sky.material.fragmentShader
  .replace('void main() {', `uniform float uNight, uTime, uCover, uGrey;
    uniform vec3 uCloudLit, uCloudDark, uGreyCol, uTone;
    float cHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float cNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x), mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), f.x), f.y);
    }
    float cFbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * cNoise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
    void main() {`)
  .replace('gl_FragColor = vec4( retColor, 1.0 );', `
    vec3 nd = normalize( vWorldPosition - cameraPosition );
    vec3 cell = floor( nd * 170.0 );
    float h = fract( sin( dot( cell, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
    float star = step( 0.9982, h ) * smoothstep( 0.45, 0.05, length( fract( nd * 170.0 ) - 0.5 ) ) * smoothstep( 0.05, 0.3, nd.y );
    vec3 nightSky = mix( vec3( 0.10, 0.15, 0.26 ), vec3( 0.02, 0.035, 0.09 ), smoothstep( 0.0, 0.5, nd.y ) );
    vec3 skyCol = retColor * mix( vec3( 1.0 ), uTone, 0.55 + 0.45 * smoothstep( 0.0, 0.35, nd.y ) ) + uNight * ( nightSky + star * 1.6 );
    if ( nd.y > 0.01 ) { // drifting cumulus on a flat layer overhead, thinning out into the haze at the horizon
      vec2 q = nd.xz / ( nd.y + 0.16 ) * 1.5 + uTime * vec2( 0.006, 0.0025 );
      float d = cFbm( q ), body = smoothstep( uCover, uCover + 0.2, d );
      float thick = smoothstep( uCover, uCover + 0.38, d + 0.35 * ( cFbm( q * 2.1 + 4.0 ) - 0.5 ) );
      skyCol = mix( skyCol, mix( uCloudLit, uCloudDark, thick * 0.75 ), body * smoothstep( 0.01, 0.16, nd.y ) * 0.92 );
    }
    skyCol = mix( skyCol, uGreyCol, uGrey * mix( 1.0, 0.8, smoothstep( 0.0, 0.7, nd.y ) ) );
    gl_FragColor = vec4( skyCol, 1.0 );`);
if (LITE) lightSky(sky);
scene.add(sky);

const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
let S = 0;
/** The shadow map covers `half` metres each way: the whole campus from above, less but sharper at street level. */
function shadowSpan(half) {
  if (half === S) return;
  S = half;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 3000 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.6 * Math.max(S, 330) / 420; // less than this draws stripes on snow in low sun
  dirtyShadows();
}
shadowSpan(MOBILE ? 300 : 420);
sun.shadow.bias = -0.0005;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5b5a48, 0.9);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0x9db8e8, 0); // soft shadowless moonlight so night shapes stay readable
moon.position.set(-600, 900, 500);
scene.add(moon);

const pmrem = new THREE.PMREMGenerator(renderer);
const skyScene = new THREE.Scene();
const skyForEnv = new Sky();
skyForEnv.scale.setScalar(1000);
skyScene.add(skyForEnv);
let envRT = null;

const LAT = 34.12;
const SEASON_DAY = { spring: 100, summer: 182, autumn: 309, winter: 15, dry: 15 };
let origin, live = '', lodT = 1;
let season = 'winter', hour = 16.9; // default: a winter late afternoon, low warm sun and the first window lights
const sunDir = new THREE.Vector3(), DAY_SKY = new THREE.Color(0xcfe3ff), fogDay = new THREE.Color();
let envTimer = 0;

const SOLAR = (74.84 - 82.5) / 15; // Srinagar's sun runs half an hour behind Indian Standard Time
/** Solar elevation/azimuth for Srinagar at `hour` (IST); drives light colour, sky, fog and window lights. */
function updateSun(rebuildEnv = true) {
  const N = SEASON_DAY[season];
  const decl = THREE.MathUtils.degToRad(-23.44 * Math.cos(2 * Math.PI / 365 * (N + 10)));
  const phi = THREE.MathUtils.degToRad(LAT);
  const H = THREE.MathUtils.degToRad(15 * (hour + SOLAR - 12));
  const el = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
  su.sunPosition.value.copy(sunDir);
  const winter = season === 'winter', W = KINDS[weather.kind];
  su.turbidity.value = winter ? 6 : 4;          // hazier, softer winter light
  su.rayleigh.value = winter ? 1.1 : 1.4;
  skyForEnv.material.uniforms.sunPosition.value.copy(sunDir);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) skyForEnv.material.uniforms[k].value = su[k].value;

  const day = THREE.MathUtils.smoothstep(el, -0.08, 0.25);
  const warm = 1 - THREE.MathUtils.smoothstep(el, 0.02, 0.4);
  sun.intensity = (winter ? 2.7 : 3.5) * day * W.sun;
  sun.color.setRGB(1, 1 - warm * 0.35, 1 - warm * 0.6);
  hemi.intensity = (0.45 + 0.42 * day) * W.ambient;
  if (LITE) hemi.intensity += (0.8 + day * (1.1 + 4.2 * Math.max(0, sunDir.y) ** 2)) * (1 - 0.45 * W.grey); // stands in for the light of the sky picture; measured to match it
  hemi.color.set(0x7f9bd6).lerp(DAY_SKY, day);
  hemi.groundColor.set(winter ? 0x9aa3ad : 0x5b5a48); // snow bounces cool light back up
  renderer.toneMappingExposure = 0.42 + (winter ? 0.2 : 0.14) * day;
  const n = 1 - THREE.MathUtils.smoothstep(el, -0.04, 0.2);
  fogDay.setRGB(0.75 - warm * 0.1, 0.82 - warm * 0.15, 0.9 - warm * 0.2);
  scene.fog.color.setRGB(0.1, 0.15, 0.26).lerp(fogDay, day);
  if (W.grey) { // flat light: sky and distance share one grey
    fogDay.setRGB(0.56, 0.61, 0.67).multiplyScalar((weather.kind === 'fog' ? 1.25 : 1) * (0.12 + 0.88 * day));
    scene.fog.color.lerp(fogDay, 0.4 + 0.6 * W.grey);
  }
  su.uGrey.value = W.grey;
  su.uGreyCol.value.copy(scene.fog.color);
  setRain(weather.kind === 'rain', day);
  moon.intensity = 0.9 * (1 - day);
  su.uNight.value = 1 - day;
  { const k = THREE.MathUtils.smoothstep(el, 0.15, 0.7); su.uTone.value.setRGB(1 - 0.62 * k, 1 - 0.42 * k, 1 - 0.1 * k); }
  su.uCover.value = weather.cover ?? W.cover ?? { spring: 0.44, summer: 0.47, autumn: 0.5, winter: 0.38, dry: 0.44 }[season];
  su.uCloudLit.value.setRGB(1, 1 - warm * 0.22, 1 - warm * 0.42).multiplyScalar(0.06 + 1.5 * day);
  su.uCloudDark.value.setRGB(0.62 - warm * 0.05, 0.67 - warm * 0.16, 0.76 - warm * 0.2).multiplyScalar(0.05 + 1.1 * day);
  setLifeNight(n, weather.kind === 'rain');
  setAvatarNight(n);
  wind.force.value = weather.kind === 'rain' ? 2 : weather.kind === 'fog' ? 0.4 : 1;
  if (finish) {
    const L = finish.look, dim = (1 - 0.8 * W.grey) * day;
    L.sunDir.value.copy(sunDir); L.sunCol.value.copy(sun.color).multiplyScalar(0.55 * dim * (0.5 + warm));
    L.hazeCol.value.copy(scene.fog.color).multiplyScalar(0.95); L.haze.value = weather.kind === 'fog' ? 0 : (winter ? 0.0006 : 0.00042) * (1 + warm * 0.9);
    L.shafts.value = dim * (0.35 + 1.3 * warm) * (el > -0.03 ? 1 : 0); L.ao.value = 0.95;
  }
  setPlayersSky(n, weather.kind === 'rain');
  if (bloom) { bloom.strength = 0.5 * n; bloom.enabled = n > 0.1; }
  dirtyShadows();
  setNight(n); // windows & lamps come on as the sun gets low
  setLandmarksNight(n); // stadium floodlights, gate lamps

  if (rebuildEnv) {
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(skyScene);
    scene.environment = envRT.texture;
      }
  scene.environmentIntensity = (0.2 + 0.38 * day) * (1 - 0.45 * W.grey);
  const mins = Math.round(hour * 60), hh = Math.floor(mins / 60), mm = mins % 60;
  $('clock').textContent = `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'} · ${season === 'dry' ? 'Winter' : season[0].toUpperCase() + season.slice(1)}${live ? ` · ${live}` : ''}`;
}

function setSeason(s) {
  season = s;
  setTerrainSeason(s);
  setWorldSeason(s);
  setGrassSeason(s);
  setLifeSeason(s);
  setPlayersSeason(s);
  $('season').value = s;
  $('weather').querySelector('[value=snow]').disabled = s !== 'winter';
  setWeather(weather.kind === 'snow' && s !== 'winter' ? 'clear' : weather.kind, weather.cover);
}

function setWeather(kind, cover = null) {
  Object.assign(weather, { kind, cover });
  $('weather').value = kind;
  setSnowVisible(kind === 'snow');
  setWet(kind === 'rain');
  updateSun();
}

// ---- live: the campus as it is now (time, season, weather). Any manual change ends it. ----
let liveTimer = 0, liveRun = 0;
function endLive() {
  clearInterval(liveTimer);
  liveTimer = 0; liveRun++;
  if (live) { live = ''; weather.cover = null; }
  $('live').classList.remove('on');
}
async function goLive() {
  endLive();
  const run = liveRun;
  $('live').classList.add('on');
  let now = campusNow(), w = null;
  try { w = await fetchWeather(origin); } catch (e) { console.warn(e); }
  if (run !== liveRun) return; // something was changed while we waited
  now = campusNow();
  hour = now.hour;
  live = w ? `${w.kind === 'clear' && w.cover < 0.5 ? 'Some cloud' : KINDS[w.kind].label}, ${String(w.temp).replace('-', '−')}°C` : 'Live time';
  weather.kind = w?.kind ?? 'clear'; weather.cover = w?.cover ?? null;
  const s = w?.snow && now.season !== 'summer' ? 'winter' : now.season === 'winter' && w ? 'dry' : now.season;
  if (s !== season || s === 'winter') setSeason(s); else setWeather(weather.kind, weather.cover);
  $('time').value = hour;
  if (!w) hint("Couldn't reach the weather service, so this is the present time only.");
  let mins = 0;
  liveTimer = setInterval(() => {
    if (++mins % 15 === 0) { goLive(); return; }
    hour = campusNow().hour; $('time').value = hour; updateSun(mins % 5 === 0);
  }, 60000);
}

// ---- adaptive resolution: keep ~50 fps by trading pixels, never below 0.75x ----
// If even the lowest setting is no faster, pixels are not the problem (a 30 fps screen or battery saver): go back to sharp.
// Called before drawing, never after: a new size wipes the canvas, and the screen would blink black.
let ratio = Q.ratio, slow = 0, fast = 0, pace = 0, paceFull = 0, locked = false, settle = 1.5, patience = 240;
function adapt(dt) {
  if (MOBILE) { ease(dt); return; }
  if (locked) return;
  if ((settle -= dt) > 0) return; // the first moments are always uneven, while shaders and the avatar load
  pace += (dt - pace) * 0.05;
  if (dt > 1 / 40) { slow++; fast = 0; } else if (dt < 1 / 58) { fast++; slow = 0; }
  if (slow > 40 && ratio > 0.75) { if (ratio === Q.ratio) paceFull = pace; ratio = Math.max(0.75, ratio - 0.35); applyRatio(); slow = 0; patience *= 3; } // few, large steps, and slower to try again each time
  else if (slow > 80 && pace > paceFull * 0.88) { ratio = Q.ratio; locked = true; applyRatio(); }
  if (fast > patience && ratio < Q.ratio) { ratio = Math.min(Q.ratio, ratio + 0.35); applyRatio(); fast = 0; }
}
// Phones: step down for good (a phone only gets slower as it warms up), first in sharpness, then to an even 30 pictures a second,
// which looks calmer than a rate that keeps jumping between 25 and 50.
const RATIOS = LITE ? [0.8, 0.65] : [1, 0.8];
let hitch = 0, gap = LITE ? 14 : 9; // ms that must pass between two pictures; 9 keeps 120 Hz screens at 60, 14 also makes an even 45 of 90 Hz
function ease(dt) {
  if ((settle -= dt) > 0) return;
  hitch = dt > 0.09 ? hitch + 1 : 0;
  if (hitch && hitch < 4) return;                 // a single hitch, such as something loading, says nothing
  pace += (dt - pace) * 0.04;
  if ((slow = pace > (LITE ? 1 / 38 : 1 / 44) ? slow + dt : 0) < 1.2) return;
  const next = ratio < 0.9 && pace < 1 / 29 ? 0 : RATIOS.find(r => r < ratio); // an even 30 is within reach: no need for a softer picture
  slow = 0; settle = 1; pace = 1 / 60;
  if (next) { ratio = next; applyRatio(); }
  else if (gap < 30) { gap = 30; settle = Infinity; }
}
let lastTick = 0;
/** The screen asks for a picture; phones skip some of these. */
function tick(now) {
  if (MOBILE) { if (now - lastTick < gap) return; lastTick = now; }
  loop();
}
function applyRatio() {
  const full = ratio === Q.ratio; // a slower computer also gets half the grass blades and lighter edge smoothing, which hardly show
  thinGrass(full ? 1 : 0.5);
  if (composer) composer.renderTarget1.samples = composer.renderTarget2.samples = full ? 4 : 2;
  renderer.setPixelRatio(ratio);
  composer?.setPixelRatio(ratio);
  composer?.setSize(innerWidth, innerHeight);
}

/** Gets an object's shaders ready in the background, so that nothing stands still when it is first drawn. */
async function warm(object) {
  if (LITE) simplify(object);
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(composer?.renderTarget1 ?? null); // shaders differ with where they draw to
  const ready = renderer.compileAsync(object, camera, scene);
  renderer.setRenderTarget(before);
  await Promise.race([ready, new Promise(r => setTimeout(r, 12000))]);
}
/** The same for something that arrives later: its pictures too, one per frame, so the view keeps moving. */
async function warmLate(object) {
  const maps = new Set();
  object.traverse(o => { if (o.isMesh) for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap']) if (o.material[k]) maps.add(o.material[k]); });
  for (const m of maps) { renderer.initTexture(m); await frame(); }
  await warm(object);
}

// ---- boot ----
async function boot() {
  progress(10, 'Loading map data…');
  const data = await (await fetch('data/campus.json', { cache: 'no-cache' })).json(); // revalidate: picks up rebuilds
  performance.mark('t0');
  origin = data.origin;
  initTerrain(data);
  initFocus(data.campus);
  progress(30, 'Shaping the valley…');
  await frame();
  buildTerrain(scene, renderer, Q.groundTex);
  buildGrass(scene, groundInfo(), Q.grass, true);
  performance.mark('terrain');
  progress(55, 'Raising buildings…');
  await frame();
  quality.low = MOBILE;
  planParks(data);
  buildWorld(data, scene, renderer);
  buildLandmarks(data, scene);
  if (MOBILE) { crowd.reach = 0.28; batchStatic(scene); lightenFine(scene, g => lodGroups.push(g)); }
  buildLife(data, scene, Q.life);
  buildPlayers(scene, Q.life);
  performance.mark('world');
  createSnow(scene, Q.flakes);
  createRain(scene, Q.drops);
  progress(80, 'Planting chinars…');
  await frame();

  initControls(camera, renderer.domElement);
  initAvatar(data, scene, camera, warmLate);
  initUI({ data, scene, camera, renderer });
  initRide(scene);
  initView({ data, camera, renderer, draw });
  initSound(data, () => ({ season, hour, day: 1 - su.uNight.value, camera }), hint);
  $('time').value = hour;
  setSeason(season);
  performance.mark('season');
  $('time').addEventListener('input', e => {
    endLive();
    hour = +e.target.value;
    updateSun(false);
    clearTimeout(envTimer);
    envTimer = setTimeout(() => updateSun(true), 150); // rebuilding the sky reflection is the slow part
  });
  $('season').addEventListener('change', e => { endLive(); if (e.target.value === 'winter') weather.kind = 'snow'; setSeason(e.target.value); });
  $('weather').addEventListener('change', e => { endLive(); setWeather(e.target.value); });
  $('live').onclick = () => (liveTimer ? (endLive(), updateSun()) : goLive());

  for (const [a, b] of [['t0', 'terrain'], ['terrain', 'world'], ['world', 'season']]) performance.measure(b, a, b);
  progress(90, 'Lighting the campus…');
  await frame();
  await warm(scene);
  loop(); // the first picture sends everything to the graphics card, still behind the loading screen
  progress(100, 'Ready');
  setTimeout(() => $('loader').classList.add('done'), 250);
  renderer.setAnimationLoop(tick);
  maybeOpening();
  openLinked();
  if (new URLSearchParams(location.search).has('debug')) window.campus3d = { THREE, renderer, scene, camera, loop, draw, finish, composer, get ratio() { return ratio; } }; // ?debug: inspect from the console
}

const draw = () => (composer ? composer.render() : renderer.render(scene, camera));
const clock = new THREE.Clock();
const focus = new THREE.Vector3(), lightX = new THREE.Vector3(), lightY = new THREE.Vector3();
let shadowAge = 1;
const litFrom = new THREE.Vector3();
function loop() {
  const dt = Math.min(clock.getDelta(), 0.1);
  adapt(dt);
  updateRide(dt);
  updateLocate(dt, camera);
  updateControls(dt);
  // from high up nothing is close: a farther near plane gives the depth buffer enough precision to keep roads from flickering through the ground
  const near = Math.max(0.5, Math.min(8, (camera.position.y - heightAt(camera.position.x, camera.position.z) - 30) * 0.05));
  if (Math.abs(near - camera.near) > camera.near * 0.02) { camera.near = near; camera.updateProjectionMatrix(); }
  // shadow frustum follows what the user is looking at; snapped to texels to avoid shimmering
  const orbit = getOrbit();
  shadowSpan(MOBILE ? (orbit.enabled ? 300 : 170) : orbit.enabled ? 420 : camera.position.y < 45 ? 190 : 420);
  focus.copy(orbit.enabled ? orbit.target : camera.position);
  const texel = (2 * S) / sun.shadow.mapSize.x, snap = texel * Math.ceil(20 / texel); // move in ~20 m steps, along the shadow map's own axes
  lightX.set(sunDir.z, 0, -sunDir.x).normalize(); lightY.crossVectors(sunDir, lightX).normalize();
  const u = Math.round(focus.dot(lightX) / snap) * snap, v = Math.round(focus.dot(lightY) / snap) * snap, d = Math.round(focus.dot(sunDir) / 20) * 20;
  focus.set(0, 0, 0).addScaledVector(lightX, u).addScaledVector(lightY, v).addScaledVector(sunDir, d);
  shadowAge += dt;
  const move = (!focus.equals(sun.target.position) || !litFrom.equals(sunDir)) && (!MOBILE || shadowAge > (LITE ? 0.8 : 0.35)); // phones: not on every step of a quick pan
  if (move) { dirtyShadows(); shadowAge = 0; }
  if (move) { litFrom.copy(sunDir); sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 1500); }
  if ((lodT += dt) > 0.25) { lodT = 0; if (updateLOD(camera.position) && !MOBILE) dirtyShadows(); }
  updateForest(dt, camera);
  updateGrass(camera, heightAt(camera.position.x, camera.position.z));
  updateWater(dt, camera.position.y);
  updateSnow(dt, camera);
  updateWeather(dt, camera, scene.fog, getMode() === 'orbit' ? camera.position.distanceTo(orbit.target) : 0);
  updateFountains(dt);
  su.uTime.value += dt;
  updateLife(dt, camera, avatar.visitor);
  updatePlayers(dt, camera);
  updateFlag(dt);
  updateView();
  updateLandmarks(camera);
  updateUI(dt);
  updateSound(dt);
  draw();
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer?.setSize(innerWidth, innerHeight);
});

boot().catch(err => {
  console.error(err);
  progress(100, 'Failed to load: ' + err.message);
});
