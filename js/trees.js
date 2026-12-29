// Leafy tree crowns, drawn by code: leaf textures painted on canvas and crowns built from many small leaf cards.
//
// A crown is an opaque dark core (so you never see straight through a tree) wrapped in cards showing a spray of
// leaves. Card normals point away from the crown's middle, so light rolls over the tree as one soft shape.
// All crowns are "unit" trees; world.js scales and places them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** A spray of leaves on transparent ground. The bottom-left corner is a solid patch, used by the core. */
export function leafTexture(kind) {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true }), r = rng(kind.length * 97 + 5);
  const grey = v => `rgb(${v * 0.98 | 0},${v | 0},${v * 0.9 | 0})`; // near-neutral: the season sets the hue
  if (kind === 'deodar') { // drooping twigs with needles on both sides, fanning out from the bottom middle
    for (let i = 0; i < 26; i++) {
      const a = (i / 25 - 0.5) * 2.3 + (r() - 0.5) * 0.15, L = S * (0.72 + r() * 0.24);
      const dx = Math.sin(a), dy = -Math.cos(a), v = 130 + r() * 115;
      g.strokeStyle = grey(v); g.lineWidth = 2.6; g.lineCap = 'round';
      for (let t = 0.12; t < 1; t += 0.045) {
        const x = S / 2 + dx * L * t, y = S * 0.98 + dy * L * t, n = 15 * (1.15 - t);
        g.beginPath();
        g.moveTo(x - dy * n + dx * n * 0.8, y + dx * n + dy * n * 0.8);
        g.lineTo(x, y);
        g.lineTo(x + dy * n + dx * n * 0.8, y - dx * n + dy * n * 0.8);
        g.stroke();
      }
    }
  } else {
    const chinar = kind === 'chinar', n = chinar ? 120 : 190;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * S * 0.41, size = chinar ? 15 + r() * 10 : 9 + r() * 6;
      g.save();
      g.translate(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d);
      g.rotate(r() * 6.28);
      g.fillStyle = grey(125 + 120 * (i / n) * (0.75 + r() * 0.25)); // later leaves lie on top and catch more light
      g.beginPath();
      if (chinar) { // five-lobed palmate leaf
        for (let k = 0; k <= 10; k++) {
          const t = (k / 10 - 0.5) * 4.4, q = size * (k % 2 ? 1 - Math.abs(k - 5) * 0.07 : 0.52);
          k ? g.lineTo(Math.sin(t) * q, -Math.cos(t) * q) : g.moveTo(Math.sin(t) * q, -Math.cos(t) * q);
        }
        g.lineTo(0, size * 0.45);
      } else g.ellipse(0, 0, size * 0.55, size, 0, 0, 6.3);
      g.closePath(); g.fill();
      g.restore();
    }
  }
  g.fillStyle = grey(150); g.fillRect(0, S - 10, 10, 10);
  // give see-through pixels the leaf colour too, otherwise mipmaps grow dark fringes
  const px = g.getImageData(0, 0, S, S).data;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 8) { px[i] = 170; px[i + 1] = 174; px[i + 2] = 156; }
  const up = new Uint8Array(px.length); // canvas rows run downwards, texture rows upwards
  for (let y = 0; y < S; y++) up.set(px.subarray(y * S * 4, (y + 1) * S * 4), (S - 1 - y) * S * 4);
  const t = new THREE.DataTexture(up, S, S);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const paint = (g, f) => { // vertex colour from position: inner and lower leaves are shaded
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};
const core = (g, shade) => {
  g = g.index ? g.toNonIndexed() : g;
  g.attributes.uv.array.fill(0.015); // the texture's solid patch
  return paint(g, () => shade);
};
/** Keeps leaf cards clear of the solid patch in the texture's corner. */
const offPatch = g => { const u = g.attributes.uv; for (let i = 0; i < u.array.length; i++) u.array[i] = 0.06 + u.array[i] * 0.94; return g; };

/** Replaces a card's flat normals with ones pointing out of the crown. */
const roundNormals = (g, cy, up) => {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i) - cy + up, p.getZ(i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
};

export function crownGeometry(kind) {
  const r = rng(kind.length * 31 + 7), parts = [];
  if (kind === 'deodar') { // whorls of drooping boughs up a tapering stem, unit radius, from y = -0.75 to 1.6
    const T = 15;
    for (let i = 0; i < T; i++) {
      const t = i / (T - 1), y = -0.6 + Math.pow(t, 0.9) * 1.95, R = 1.0 * (1 - t) + 0.16, n = Math.round(9 - t * 4);
      for (let k = 0; k < n; k++) {
        const a = (k + (i % 2) * 0.5 + r() * 0.3) / n * 6.283, W = R * 0.95 + 0.1;
        const g = new THREE.PlaneGeometry(W, R).translate(0, R / 2, 0); // the fan grows from its bottom edge
        g.rotateX(Math.PI / 2 + 0.36 + t * 0.75 + r() * 0.15).rotateY(a).translate(0, y + 0.12, 0);
        const m = offPatch(g.toNonIndexed());
        roundNormals(m, y, 0.45);
        parts.push(paint(m, (x, yy, z) => 0.8 + 0.6 * Math.min(1, Math.hypot(x, z) / R)));
      }
    }
    parts.push(core(new THREE.ConeGeometry(0.55, 2.2, 8, 1, true).translate(0, 0.42, 0), 0.6));
  } else {
    const chinar = kind === 'chinar', n = chinar ? 64 : 54, size = chinar ? 0.78 : 0.52;
    const A = chinar ? 0.8 : 0.36, B = chinar ? 0.82 : 1.12; // where the cards sit: half-width, half-height
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * i + 1) / n, a = i * 2.39996, q = Math.sqrt(1 - y * y), k = 0.82 + r() * 0.25;
      const s = size * (0.8 + r() * 0.45);
      const g = new THREE.PlaneGeometry(s, s);
      g.rotateZ(r() * 6.28).rotateX((r() - 0.5) * 1.5 - y * 0.8).rotateY(Math.PI / 2 - a + (r() - 0.5) * 1.5);
      g.translate(Math.cos(a) * q * A * k, y * B * k, Math.sin(a) * q * A * k);
      const m = offPatch(g.toNonIndexed());
      roundNormals(m, 0, 0.12);
      parts.push(paint(m, (x, yy, z) => 0.62 + 0.2 * Math.min(1, Math.hypot(x / A, z / A)) + 0.22 * yy / B));
    }
    parts.push(core(new THREE.IcosahedronGeometry(1, 1).scale(A * 0.82, B * 0.84, A * 0.82), 0.5));
  }
  return mergeGeometries(parts.map(g => { g.deleteAttribute('uv1'); return g; }));
}
