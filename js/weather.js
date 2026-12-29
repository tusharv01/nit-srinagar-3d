// Weather: what each kind does to light, sky and fog, the falling rain, and the live reading for the campus.
// Snowfall itself is in snow.js. main.js applies the light values in updateSun().
import * as THREE from 'three';

// sun, ambient: light multipliers. cover: cloud threshold (lower = more cloud, null = the season's own).
// grey: how far the sky fades to flat cloud. fog: [near, far] in metres.
export const KINDS = {
  clear:  { label: 'Clear',  sun: 1,    ambient: 1,    cover: null, grey: 0,    fog: [1800, 13000] },
  cloudy: { label: 'Cloudy', sun: 0.35, ambient: 1.35, cover: 0.24, grey: 0.5,  fog: [1200, 10000] },
  rain:   { label: 'Rain',   sun: 0.16, ambient: 0.95, cover: 0.12, grey: 0.75, fog: [60, 2600] },
  fog:    { label: 'Fog',    sun: 0.2,  ambient: 1.3,  cover: 0.2,  grey: 1,    fog: [2, 105] },
  snow:   { label: 'Snow',   sun: 1,    ambient: 1,    cover: null, grey: 0,    fog: [1800, 13000] },
};
export const weather = { kind: 'snow', cover: null }; // cover: measured cloud, only set while live

let rain, mat;

/** Rain streaks in a box that wraps round the camera, like the snow: one draw call, animated on the GPU. */
export function createRain(scene, count) {
  const pos = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const p = [Math.random() * 60, Math.random() * 40, Math.random() * 60];
    pos.set(p, i * 6); pos.set(p, i * 6 + 3);
    end[i * 2 + 1] = 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('end', new THREE.BufferAttribute(end, 1));
  mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uLight: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float end;
      uniform float uTime;
      uniform vec3 uCam;
      varying float vA;
      void main() {
        vec3 fall = vec3(1.1, -9.0, 0.4), p = position + fall * uTime, w;
        w.xz = uCam.xz + mod(p.xz - uCam.xz + 30.0, 60.0) - 30.0;
        w.y = uCam.y + mod(p.y - uCam.y + 20.0, 40.0) - 20.0;
        w -= normalize(fall) * end * 0.75;
        vec4 mv = modelViewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mv;
        vA = smoothstep(30.0, 10.0, -mv.z) * smoothstep(0.8, 3.0, -mv.z) * (1.0 - end * 0.8);
      }`,
    fragmentShader: 'uniform float uLight; varying float vA; void main() { gl_FragColor = vec4(vec3(0.72, 0.78, 0.86) * uLight, vA * 0.75); }',
  });
  rain = new THREE.LineSegments(geo, mat);
  rain.frustumCulled = false;
  rain.renderOrder = 10;
  rain.visible = false;
  scene.add(rain);
}

/** @param day 0..1 daylight, so rain isn't bright white at night */
export function setRain(on, day) {
  rain.visible = on;
  mat.uniforms.uLight.value = 0.25 + 0.75 * day;
}

/** viewDist: distance to what an orbiting camera looks at. Fog opens up with it, or the overview would be blank. */
export function updateWeather(dt, camera, fog, viewDist) {
  const [near, far] = KINDS[weather.kind].fog;
  if (weather.kind === 'fog') { fog.near = near + viewDist * 0.06; fog.far = far + viewDist * 1.25; }
  else { fog.near = near; fog.far = far; }
  if (!rain.visible) return;
  mat.uniforms.uTime.value += dt;
  mat.uniforms.uCam.value.copy(camera.position);
}

/** WMO weather code -> one of our kinds. */
function kindOf(code) {
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  return code === 3 ? 'cloudy' : 'clear';
}

/** Clock time and season at the campus (IST), whatever time zone the visitor is in. */
export function campusNow() {
  const d = new Date(Date.now() + 5.5 * 3600e3), m = d.getUTCMonth();
  return { hour: d.getUTCHours() + d.getUTCMinutes() / 60, season: m === 11 || m < 2 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn' };
}

/** Present weather at the campus. The request holds only the campus position, nothing about the visitor. */
export async function fetchWeather([lat, lon]) {
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,cloud_cover,snow_depth`,
    { signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error('weather service: ' + r.status);
  const c = (await r.json()).current;
  const kind = kindOf(c.weather_code);
  return { kind, temp: Math.round(c.temperature_2m), cover: 0.62 - 0.38 * (c.cloud_cover / 100), snow: kind === 'snow' || c.snow_depth > 0.02 };
}
