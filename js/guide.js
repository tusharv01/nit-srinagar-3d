// Following a route: distances along it, where it turns, and the instruction panel. Shared by My location and the ride.
const $ = id => document.getElementById(id);

/** Wraps route points [[x, z], ...] so positions can be asked for by distance. Headings: atan2(dx, dz). */
export function line(points) {
  const p = points.filter((q, i) => !i || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 0.05);
  const at0 = [0];
  for (let i = 1; i < p.length; i++) at0.push(at0[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const length = at0[at0.length - 1];
  const at = s => {
    s = Math.max(0, Math.min(length, s));
    let i = 1;
    while (i < p.length - 1 && at0[i] < s) i++;
    if (p.length < 2) return p[0];
    const k = (s - at0[i - 1]) / (at0[i] - at0[i - 1]);
    return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k];
  };
  const heading = (s, reach = 4) => { const a = at(s - reach), b = at(s + reach); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
  /** Nearest place on the route to a point, at or after `from` metres (a little slack for GPS noise). */
  const project = (x, z, from = 0) => {
    let best = { s: 0, d: Infinity };
    for (let i = 1; i < p.length; i++) {
      if (at0[i] < from - 15) continue;
      const dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1], L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - p[i - 1][0]) * dx + (z - p[i - 1][1]) * dz) / L2));
      const d = Math.hypot(p[i - 1][0] + dx * t - x, p[i - 1][1] + dz * t - z);
      if (d < best.d - 0.01) best = { s: at0[i - 1] + Math.sqrt(L2) * t, d };
    }
    return best;
  };
  // turns: how much the direction changes within 9 m either side of a bend; the sharpest point of each bend counts
  const turns = [];
  for (let i = 1; i < p.length - 1; i++) {
    const s = at0[i], a = at(s - 9), b = at(s + 9), c = p[i];
    let d = Math.atan2(b[0] - c[0], b[1] - c[1]) - Math.atan2(c[0] - a[0], c[1] - a[1]);
    d = Math.atan2(Math.sin(d), Math.cos(d)); // x east, z south, seen from above: positive = to the left
    if (Math.abs(d) < 0.6) continue;
    const last = turns[turns.length - 1];
    if (last && s - last.s < 14) { if (Math.abs(d) > Math.abs(last.d)) Object.assign(last, { s, d }); } else turns.push({ s, d });
  }
  return { length, at, heading, project, turns };
}

/** What to do next at `s` metres along a route. */
export function instruction(route, s) {
  const t = route.turns.find(q => q.s > s + 1), left = route.length - s;
  if (!t || t.s > route.length - 6) return { icon: 'on', text: left > 25 ? `Go straight for ${round(left)} m` : 'Almost there' };
  const icon = Math.abs(t.d) > 2.6 ? 'back' : t.d > 0 ? 'left' : 'right';
  const verb = icon === 'back' ? 'turn round' : `turn ${icon}`, d = t.s - s;
  return { icon, text: d < 9 ? verb[0].toUpperCase() + verb.slice(1) : `In ${round(d)} m, ${verb}` };
}
const round = m => (m > 50 ? Math.round(m / 10) * 10 : Math.max(5, Math.round(m / 5) * 5));

const ICON = { on: 'M12 21V4M5 11l7-7 7 7', left: 'M19 20v-7a4 4 0 0 0-4-4H5M10 4L5 9l5 5', right: 'M5 20v-7a4 4 0 0 1 4-4h10M14 4l5 5-5 5', back: 'M6 21V9a5 5 0 0 1 10 0v7M11 12l5 5 5-5' };

/** The instruction panel; null hides it. Text goes in as text, never as HTML. */
export function showGuide(g) {
  const el = $('guide');
  el.classList.toggle('hidden', !g);
  if (!g) return;
  el.querySelector('path').setAttribute('d', ICON[g.icon] ?? ICON.on);
  el.querySelector('b').textContent = g.text;
  el.querySelector('span').textContent = g.sub;
  $('guide-stop').onclick = g.onStop;
}
