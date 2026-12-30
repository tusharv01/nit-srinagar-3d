// Real blades of grass on the lawns round the camera. One patch of tufts wraps round the viewer as they move; the graphics
// card places each tuft on the slope, takes its colour from the painted ground, and leaves out paths, courts and buildings.
import * as THREE from 'three';
import { wind } from './trees.js';

const SPAN = 46;
let mesh, uniforms, season = 'summer', tall = 0.13;

function bladeTexture() {
  const W = 512, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); let s = 77; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = 'rgb(150,150,150)';
  for (let i = 0; i < 95; i++) {
    const x = 6 + r() * (W - 12), h = H * (0.45 + r() * 0.52), lean = (r() - 0.5) * 34, w = 2.6 + r() * 2.8, v = 150 + r() * 95, d = g.createLinearGradient(0, H, 0, H - h);
    d.addColorStop(0, `rgb(${v * 0.72},${v * 0.74},${v * 0.66})`); d.addColorStop(1, `rgb(${v},${v},${v * 0.88})`); g.fillStyle = d;
    g.beginPath(); g.moveTo(x - w, H); g.quadraticCurveTo(x - w * 0.7 + lean * 0.3, H - h * 0.6, x + lean, H - h); g.quadraticCurveTo(x + w * 0.8 + lean * 0.3, H - h * 0.55, x + w, H); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** ground: {texture, box: [x0, z0, w, h]}, mask: {texture, box}, near: the fine height grid. */
export function buildGrass(scene, { ground, mask, near }, count, smooth) {
  const H = new Float32Array(near.nx * near.nz * 4); // heights as a texture, blended exactly like heightAt()
  near.h.forEach((h, i) => { H[i * 4] = h; });
  const heights = new THREE.DataTexture(H, near.nx, near.nz, THREE.RGBAFormat, THREE.FloatType);
  heights.needsUpdate = true;
  const geo = new THREE.InstancedBufferGeometry(), pos = [], uv = [], nor = [], idx = [];
  for (let k = 0; k < 3; k++) { // three crossed cards
    const a = k * 1.0472, x = Math.cos(a) * 0.4, z = Math.sin(a) * 0.4, b = k * 4, ox = -Math.sin(a) * 0.09 * (k - 1), oz = Math.cos(a) * 0.09 * (k - 1);
    pos.push(-x + ox, 0, -z + oz, x + ox, 0, z + oz, x + ox, 1, z + oz, -x + ox, 1, -z + oz);
    uv.push(k * 0.33, 0, k * 0.33 + 0.62, 0, k * 0.33 + 0.62, 1, k * 0.33, 1); for (let i = 0; i < 4; i++) nor.push(0, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  const off = new Float32Array(count * 4); for (let i = 0; i < off.length; i++) off[i] = Math.random();
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); geo.instanceCount = count;
  uniforms = { uEye: { value: new THREE.Vector3() }, uGround: { value: ground.texture }, uGBox: { value: new THREE.Vector4(...ground.box) }, uMask: { value: mask.texture }, uMBox: { value: new THREE.Vector4(...mask.box) }, uHeights: { value: heights }, uHGrid: { value: new THREE.Vector4(near.x0, near.z0, near.dx, near.dz) }, uWind: wind.time, uTall: { value: 0.2 } };
  const mat = new THREE.MeshStandardMaterial({ map: bladeTexture(), roughness: 1, side: THREE.DoubleSide, alphaToCoverage: smooth });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aOff; uniform vec3 uEye; uniform sampler2D uGround, uMask, uHeights; uniform vec4 uGBox, uMBox, uHGrid; uniform float uWind, uTall; varying vec3 vTint;
        float hAt( ivec2 c ) { return texelFetch( uHeights, clamp( c, ivec2( 0 ), textureSize( uHeights, 0 ) - 1 ), 0 ).r; }
        float ground( vec2 p ) { vec2 g = ( p - uHGrid.xy ) / uHGrid.zw, i = floor( g ), f = g - i; ivec2 c = ivec2( i );
          return mix( mix( hAt( c ), hAt( c + ivec2( 1, 0 ) ), f.x ), mix( hAt( c + ivec2( 0, 1 ) ), hAt( c + ivec2( 1, 1 ) ), f.x ), f.y ); }`)
      .replace('#include <begin_vertex>', `
        vec2 at = aOff.xy * ${SPAN.toFixed(1)}; at = uEye.xz + mod( at - uEye.xz + ${(SPAN / 2).toFixed(1)}, ${SPAN.toFixed(1)} ) - ${(SPAN / 2).toFixed(1)};
        float away = distance( at, uEye.xz ), lawn = texture2D( uMask, ( at - uMBox.xy ) / uMBox.zw ).r;
        vec4 g0 = textureLod( uGround, vec2( ( at.x - uGBox.x ) / uGBox.z, 1.0 - ( at.y - uGBox.y ) / uGBox.w ), 1.0 );
        float tall = uTall * ( 0.65 + 0.7 * aOff.w ) * lawn * smoothstep( ${(SPAN / 2).toFixed(1)}, ${(SPAN * 0.3).toFixed(1)}, away );
        if ( lawn < 0.12 ) tall = 0.0;
        float ca = cos( aOff.z * 6.283 ), sa = sin( aOff.z * 6.283 ), sway = ( sin( uWind * 1.9 + at.x * 0.35 + at.y * 0.21 ) + 0.5 * sin( uWind * 4.3 + at.x * 1.3 ) ) * 0.035;
        vec3 transformed = vec3( position.x * ca - position.z * sa, 0.0, position.x * sa + position.z * ca ) * ( tall > 0.001 ? 1.0 : 0.0 );
        transformed.xz += at + position.y * tall * 4.0 * vec2( sway, sway * 0.6 );
        transformed.y = ground( transformed.xz ) + ( position.y * tall - 0.012 );
        vTint = g0.rgb * ( 0.86 + 0.3 * aOff.z );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;')
      .replace('#include <map_fragment>', `vec4 blade = texture2D( map, vMapUv ); diffuseColor.rgb = vTint * blade.rgb * 2.7;
        diffuseColor.a = clamp( ( blade.a - 0.4 ) / max( fwidth( blade.a ), 0.0001 ) + 0.5, 0.0, 1.0 ); if ( diffuseColor.a < ${smooth ? '0.05' : '0.5'} ) discard;`)
      .replace('#include <opaque_fragment>', `gl_FragColor = vec4( outgoingLight, ${smooth ? 'diffuseColor.a' : '1.0'} );`);
  };
  mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.visible = false; mesh.name = 'grass';
  scene.add(mesh);
}

/** y0: height of the ground under the camera. Blades only matter close to the ground, and lie under the snow in winter. */
export function updateGrass(camera, y0) {
  if (!mesh) return;
  const up = camera.position.y - y0, low = 1 - THREE.MathUtils.smoothstep(up, 5, 15); // from above, single blades would look like scattered sticks
  mesh.visible = season !== 'winter' && low > 0.01;
  uniforms.uTall.value = tall * low;
  if (!mesh.visible) return;
  const e = uniforms.uEye.value; camera.getWorldDirection(e); // centre the patch a little ahead of the viewer
  const l = Math.hypot(e.x, e.z) || 1; e.set(camera.position.x + e.x / l * SPAN * 0.3, camera.position.y, camera.position.z + e.z / l * SPAN * 0.3);
}
/** share: how many of the blades to draw, 0 … 1. */
export function thinGrass(share) { if (mesh) mesh.geometry.instanceCount = Math.round(mesh.geometry.attributes.aOff.count * share); }
export function setGrassSeason(s) { season = s; tall = { spring: 0.12, summer: 0.13, autumn: 0.105, dry: 0.085 }[s] ?? 0; }
