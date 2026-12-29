// Small 2D geometry helpers on [x, z] rings

export function pointInRing(x, z, ring) {
  let r = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) r = !r;
  }
  return r;
}

export function bbox(ring) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, z] of ring) {
    if (x < a) a = x; if (z < b) b = z; if (x > c) c = x; if (z > d) d = z;
  }
  return [a, b, c, d];
}

export function ringArea(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return s / 2;
}

/** Minimum-area oriented rectangle of a ring: {cx, cz, len, wid, ang} with len >= wid, ang = direction of len. */
export function orientedBox(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % ring.length];
    const ang = Math.atan2(z2 - z1, x2 - x1);
    const c = Math.cos(ang), s = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of ring) {
      const u = x * c + z * s, v = -x * s + z * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const a = (u1 - u0) * (v1 - v0);
    if (!best || a < best.a) {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      best = { a, cx: um * c - vm * s, cz: um * s + vm * c, du: u1 - u0, dv: v1 - v0, ang };
    }
  }
  const { cx, cz, du, dv, ang, a } = best;
  return du >= dv ? { cx, cz, len: du, wid: dv, ang, area: a } : { cx, cz, len: dv, wid: du, ang: ang + Math.PI / 2, area: a };
}

export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
