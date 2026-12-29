// Gentle snowfall: one draw call of points, animated entirely on the GPU.
// Flakes live in a box that wraps around the camera, so the cost is constant wherever you look.
import * as THREE from 'three';

let mat, points;

export function createSnow(scene, count) {
  const R = 70, H = 60; // half-width and height of the wrapping box (metres)
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() * 2 - 1) * R;
    pos[i * 3 + 1] = Math.random() * H;
    pos[i * 3 + 2] = (Math.random() * 2 - 1) * R;
    rnd[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
  mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uR: { value: R }, uH: { value: H },
      uSize: { value: 0.07 / Math.tan(THREE.MathUtils.degToRad(25)) }, uOpacity: { value: 0.9 },
      uScale: { value: innerHeight / 2 * Math.min(devicePixelRatio, 2) },
    },
    vertexShader: /* glsl */`
      attribute float rnd;
      uniform float uTime, uR, uH, uSize, uScale;
      uniform vec3 uCam;
      varying float vA;
      void main() {
        vec3 p = position;
        float fall = uTime * (0.7 + rnd * 0.6);                  // 0.7–1.3 m/s, like real light snow
        p.x += sin(uTime * 0.5 + rnd * 40.0) * 1.2 + uTime * 0.35; // drift + light breeze
        p.z += cos(uTime * 0.4 + rnd * 25.0) * 1.0;
        p.y -= fall;
        // wrap into a box centred on the camera
        vec3 w;
        w.xz = uCam.xz + mod(p.xz - uCam.xz + uR, 2.0 * uR) - uR;
        w.y  = uCam.y  + mod(p.y  - uCam.y  + uH * 0.5, uH) - uH * 0.5;
        vec4 mv = modelViewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = clamp(uSize * (0.6 + rnd * 0.8) * uScale / max(d, 1.0), 1.0, 14.0);
        vA = smoothstep(uR, uR * 0.4, d) * smoothstep(1.5, 5.0, d); // fade at box edge and right at the lens
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity;
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, r) * vA * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.82, 0.85, 0.9), a); // kept below the bloom threshold
      }`,
  });
  points = new THREE.Points(geo, mat);
  points.frustumCulled = false; // positions are computed in the shader
  points.renderOrder = 10;
  scene.add(points);
  addEventListener('resize', () => (mat.uniforms.uScale.value = innerHeight / 2 * Math.min(devicePixelRatio, 2)));
  return points;
}

export function updateSnow(dt, camera) {
  if (!points?.visible) return;
  mat.uniforms.uTime.value += dt;
  mat.uniforms.uCam.value.copy(camera.position);
}

export function setSnowVisible(on) {
  if (points) points.visible = on;
}
