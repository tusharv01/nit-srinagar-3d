// The extra-light picture for phones with an entry-level graphics chip, such as the Adreno 610 in a Redmi Note 11.
// Open the map with ?lite to see it on any device.
import * as THREE from 'three';

// Entry-level chips of the last years: Adreno 3xx-5xx and 60x-61x, Mali-4xx, -T, -G31, -G5x, and PowerVR.
const WEAK = /adreno[^0-9]*([345]\d\d|6[01]\d)\b|mali-(4\d\d|t\d+|g31|g5\d)\b|powervr|videocore/i;

/** Does this device need the light picture? */
export function isWeak(renderer) {
  if (new URLSearchParams(location.search).has('lite')) return true;
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  return WEAK.test(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '') || (navigator.deviceMemory ?? 8) <= 2;
}

const done = new WeakSet();
/**
 * Gives matt surfaces the simple Lambert shading in place of the physical one: no reflections, far less work per pixel.
 * The material objects stay the same, so everything that changes their colour or glow later still works.
 * Must run before they are first drawn. Water, metal and car paint keep their reflections.
 */
export function simplify(object) {
  object.traverse(o => {
    if (!o.material) return;
    for (const m of [].concat(o.material)) {
      if (done.has(m)) continue;
      done.add(m);
      for (const k of ['map', 'normalMap', 'emissiveMap', 'bumpMap']) if (m[k]?.anisotropy > 2) m[k].anisotropy = 2;
      if (m.type !== 'MeshStandardMaterial' || m.metalness > 0.5 || m.roughness < 0.15) continue;
      const before = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.type = 'MeshLambertMaterial';
      m.isMeshStandardMaterial = false;
      m.isMeshLambertMaterial = true;
      m.onBeforeCompile = (sh, r) => {
        if (!sh.fragmentShader.includes('#define LAMBERT')) { before.call(m, sh, r); return; } // a copy of the material that is still physical
        // our own shader pieces (focus.js) hook on to the roughness step, which Lambert does not have
        sh.fragmentShader = sh.fragmentShader.replace('#include <specularmap_fragment>', '#include <specularmap_fragment>\nfloat roughnessFactor = 1.0;\n#include <roughnessmap_fragment>');
        before.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '');
      };
      m.customProgramCacheKey = () => 'lite' + key;
    }
  });
}

/** Clouds from fewer layers of noise: the sky fills half the picture. */
export function lightSky(sky) {
  sky.material.fragmentShader = sky.material.fragmentShader
    .replace('i < 5; i++', 'i < 3; i++')
    .replace('d + 0.35 * ( cFbm( q * 2.1 + 4.0 ) - 0.5 )', 'd + 0.12');
}
