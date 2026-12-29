// Campus focus: seen from above, everything outside the college turns into a dim, hazy grey map while the campus
// keeps its full colour (the idea is from NIT Jalandhar's Campus Verse). At street level the colours are natural.
import * as THREE from 'three';

const uniforms = { uFocus: { value: 0 }, uFocusMask: { value: null }, uFocusBox: { value: new THREE.Vector4() }, uFocusTone: { value: new THREE.Color(0.78, 0.8, 0.8) } };
const ghosts = [];

/** Draws the campus outline into a small mask: white inside, black outside, soft at the edge. */
export function initFocus(ring) {
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]), pad = 30, S = 1024;
  const x0 = Math.min(...xs) - pad, z0 = Math.min(...zs) - pad, w = Math.max(...xs) + pad - x0, h = Math.max(...zs) + pad - z0;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineJoin = 'round'; g.shadowColor = '#fff'; g.shadowBlur = 5;
  g.beginPath();
  for (const [x, z] of ring) g.lineTo((x - x0) / w * S, (z - z0) / h * S);
  g.closePath(); g.fill(); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  uniforms.uFocusMask.value = t;
  uniforms.uFocusBox.value.set(x0, z0, w, h);
}

/** Makes a material fade to the grey map outside the campus. strength: 1 = fully, 0 = not at all. */
export function addFocus(mat, strength = 1) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFocus;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 fw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            fw = instanceMatrix * fw;
          #endif
          vFocus = (modelMatrix * fw).xz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFocus;\nuniform float uFocus;\nuniform sampler2D uFocusMask;\nuniform vec4 uFocusBox;\nuniform vec3 uFocusTone;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        { float d = length(vFocus), out1 = 1.0 - texture2D(uFocusMask, (vFocus - uFocusBox.xy) / uFocusBox.zw).r;
          float k = out1 * uFocus * ${strength.toFixed(2)} * (1.0 - 0.75 * smoothstep(1500.0, 5000.0, d)); // the mountains keep their colour
          float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          vec3 grey = mix(l * uFocusTone, uFocusTone * 0.2, 0.15 + 0.4 * smoothstep(350.0, 1500.0, d));  // less contrast, hazier with distance
          diffuseColor.rgb = mix(diffuseColor.rgb, grey, k);
          roughnessFactor = mix(roughnessFactor, 1.0, k * 0.8); }`);
  };
  mat.customProgramCacheKey = () => 'focus' + strength + key;
  return mat;
}

/** Flat things that only show on the grey map, e.g. the outlines of neighbouring buildings. */
export function addGhost(mat, opacity) { ghosts.push([mat, opacity]); mat.transparent = true; mat.opacity = 0; mat.depthWrite = false; return mat; }

/** f: 0 = street level … 1 = seen from above */
export function setFocus(f) {
  uniforms.uFocus.value = f;
  for (const [m, o] of ghosts) { m.opacity = o * f; m.visible = f > 0.01; }
}
export function setFocusSeason(s) { uniforms.uFocusTone.value.set(...(s === 'winter' ? [0.36, 0.39, 0.43] : s === 'dry' || s === 'autumn' ? [0.5, 0.48, 0.45] : [0.5, 0.52, 0.5])); }
