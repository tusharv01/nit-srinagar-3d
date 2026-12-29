// Fine surface texture for lawns and roads, laid over their colour by world position (no UVs needed).
// The textures average to mid-grey, so mipmapping fades the grain out by itself with distance.
import * as THREE from 'three';

const S = 512;
const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const grainAmount = { value: 1 }; // turned down in winter: snow is smoother than grass

function texture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), r = rng(kind === 'grass' ? 11 : 23);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  const wrap = (x, y, m, draw) => { for (const i of [-S, 0, S]) for (const j of [-S, 0, S]) if (x + i > -m && x + i < S + m && y + j > -m && y + j < S + m) draw(x + i, y + j); };
  if (kind === 'grass') {
    for (let i = 0; i < 9000; i++) { // short blades, light and dark in equal number
      const a = r() * 6.28, l = 5 + r() * 9, v = r() < 0.5 ? 255 : 0;
      g.strokeStyle = `rgba(${v},${v},${v},${0.12 + r() * 0.2})`; g.lineWidth = 1 + r() * 1.2;
      wrap(r() * S, r() * S, 16, (x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); });
    }
  } else {
    for (let i = 0; i < 26000; i++) { // stone chips
      const v = r() < 0.5 ? 255 : 0;
      g.fillStyle = `rgba(${v},${v},${v},${0.1 + r() * 0.25})`;
      const q = 1 + r() * 2; g.fillRect(r() * S, r() * S, q, q);
    }
    for (let i = 0; i < 26; i++) { // worn patches
      const q = 20 + r() * 50, v = i % 2 ? 255 : 0;
      wrap(r() * S, r() * S, 70, (x, y) => { const d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, `rgba(${v},${v},${v},0.13)`); d.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = d; g.fillRect(x - q, y - q, 2 * q, 2 * q); });
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** size = metres one texture tile covers, strength = contrast. */
export function addGrain(mat, kind, size, strength) {
  const tex = { value: texture(kind) };
  mat.onBeforeCompile = sh => {
    sh.uniforms.uGrain = tex;
    sh.uniforms.uGrainAmt = grainAmount;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGrain;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGrain;\nuniform sampler2D uGrain;\nuniform float uGrainAmt;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { // two sizes at an angle to each other, so the tiles don't show
          float g1 = texture2D(uGrain, vGrain / ${size.toFixed(2)}).r - 0.5;
          float g2 = texture2D(uGrain, mat2(0.8, -0.6, 0.6, 0.8) * vGrain / ${(size * 6.3).toFixed(2)}).r - 0.5;
          diffuseColor.rgb *= 1.0 + uGrainAmt * ${strength.toFixed(2)} * (g1 * 1.2 + g2);
        }`);
  };
  mat.customProgramCacheKey = () => 'grain' + size + strength;
  return mat;
}
