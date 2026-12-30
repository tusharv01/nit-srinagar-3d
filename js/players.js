// Games on the sports grounds: football, cricket, basketball, tennis, badminton, volleyball and runners on the track.
// Decoration, like the people in life.js: the games are simple simulations that never keep score.
// Everything happens in a ground's own frame (u along it, v across, metres; see `fields` in landmarks.js).
// All players share one jointed figure, drawn as a dozen instanced parts.
import * as THREE from 'three';
import { crowd, Pack, sight } from './crowd.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fields, selfLit } from './landmarks.js';
import { surfaceAt } from './terrain.js';
import { blobMaterial, tint } from './life.js';

const rng = s => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const R = rng(4242), rand = (a, b) => a + (b - a) * R(), pick = a => a[Math.floor(R() * a.length)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, dist = (a, b) => Math.hypot(a.u - b.u, a.v - b.v);

const players = [], games = [], parts = {};
let mats = [], group, balls, blobs, ballBlobs, cold = true, dark = false, wet = false, vis;

// ---------- players ----------
const SKIN = [0xd3a37e, 0xc99873, 0xdfb692, 0xb9835c];
function player(g, u, v, kit, o = {}) {
  const p = { g, u, v, tu: u, tv: v, max: 4, sp: 0, h: rand(0, 6), face: null, ph: rand(0, 6), act: null, t: 0, dur: 1, crouch: 0.12, jump: 0, kit, w: false, size: rand(0.95, 1.03), skin: pick(SKIN), ...o };
  if (p.w) { p.size *= 0.94; p.scarf = R() < 0.5; }
  players.push(p); g.players.push(p);
  return p;
}
const go = (p, u, v, max = 4) => { p.tu = u; p.tv = v; p.max = max; };
const act = (p, name, dur) => { p.act = name; p.t = 0; p.dur = dur; };

function move(p, dt) {
  const du = p.tu - p.u, dv = p.tv - p.v, d = Math.hypot(du, dv);
  const want = d < 0.08 ? 0 : Math.min(p.max, d * 2.6);
  p.sp += clamp(want - p.sp, -11 * dt, 7 * dt);
  if (d > 0.01) { const s = Math.min(d, p.sp * dt) / d; p.u += du * s; p.v += dv * s; }
  let a = null;
  if (p.face && (p.sp < 2.6 || p.lock)) { a = Math.atan2(p.face.v - p.v, p.face.u - p.u) - (p.side ?? 0); } else if (p.sp > 0.3) a = Math.atan2(dv, du);
  if (a !== null) { // turn towards it, in world terms (0 = +z, as in life.js)
    a = Math.PI / 2 - (a + p.g.fr.ang);
    const e = a - p.h;
    p.h += Math.atan2(Math.sin(e), Math.cos(e)) * Math.min(1, dt * 9);
  }
  p.ph += dt * (1.6 + p.sp * 1.75);
  if (p.act && (p.t += dt) > p.dur) p.act = null;
}

// ---------- ball ----------
/** Sends the ball to (u, v, h) in T seconds; `apex` is how far the arc rises above the straight line. */
function fly(b, u, v, h, T, apex = 0, o = {}) { Object.assign(b, { a: { u: b.u, v: b.v, h: b.h }, z: { u, v, h }, s: 0, T, apex, bounce: 0, floor: b.r, ease: 1, live: true }, o); }
function flight(b, dt) { // true on arrival
  if (!b.live) return false;
  b.s = Math.min(1, b.s + dt / b.T);
  const s = 1 - (1 - b.s) ** b.ease, { a, z } = b;
  b.u = mix(a.u, z.u, s); b.v = mix(a.v, z.v, s);
  if (b.bounce && s < b.bounce) { const q = s / b.bounce; b.h = mix(a.h, b.floor, q) + 4 * b.apex * q * (1 - q); }
  else if (b.bounce) { const q = (s - b.bounce) / (1 - b.bounce); b.h = mix(b.floor, z.h, q) + 4 * (b.floor > 0.5 ? 0.06 : 0.3) * q * (1 - q); }
  else b.h = mix(a.h, z.h, s) + 4 * b.apex * s * (1 - s);
  if (b.s < 1) return false;
  b.live = false;
  return true;
}
function game(f, name, colour, r) {
  const g = { f, fr: f.fr, y: f.y, name, players: [], wait: 0, ball: { u: 0, v: 0, h: 0.1, r, colour, live: false } };
  games.push(g);
  return g;
}
const nearest = (l, q) => l.reduce((m, p) => (dist(p, q) < dist(m, q) ? p : m));

// ---------- tennis, badminton, volleyball ----------
const KITS = [0xf4f4f0, 0x1f4e9c, 0xb3262e, 0xe3a72f, 0x1f7a4d, 0x24272e, 0x6b3f8f, 0xd8622c];
function rally(f, perSide) {
  const k = f.kind, tt = k === 'tabletennis', g = game(f, k, k === 'tennis' ? 0xd6ec3a : k === 'volleyball' ? 0xf4d23c : 0xffffff, k === 'volleyball' ? 0.115 : tt ? 0.026 : 0.055), hl = f.L / 2, hw = f.W / 2, b = g.ball;
  const homes = k === 'volleyball' ? [[2.2, 0], [2.4, -3], [2.4, 3], [6.4, 0], [6.2, -3.1], [6.2, 3.1]].slice(0, perSide) : perSide === 2 ? [[2.5, 0.6], [5, -0.6]] : [[k === 'tennis' ? hl + 0.4 : tt ? 2 : 3.6, 0]];
  const k0 = Math.floor(R() * KITS.length), k1 = k0 + 1 + Math.floor(R() * (KITS.length - 1)); // never the same colour
  const women = k !== 'tennis' && R() < 0.45, sides = [1, -1].map(s => {
    const kit = KITS[(s > 0 ? k0 : k1) % KITS.length];
    return homes.map(([u, v]) => player(g, s * u, s * v, { top: kit, low: 0x24304a }, { s, hu: s * u, hv: s * v, racket: k !== 'volleyball', paddle: tt, w: women, crouch: 0.3, face: b }));
  });
  let side = 0, hitter = sides[0][0], touch = 0, left = 0, phase = 'dead', swung = false;
  const reach = tt ? 1.05 : k === 'tennis' ? 0.95 : k === 'badminton' ? 2.15 : 2.2;
  const settle = () => sides.flat().forEach(p => { if (p !== hitter) go(p, p.hu + rand(-0.4, 0.4) * (tt ? 0.3 : 1), p.hv + rand(-0.4, 0.4), 3.4); });
  function send() { // the hitter plays the ball
    const s = sides[side][0].s;
    left--;
    if (k === 'volleyball' && touch < 2 && left > 0) { // dig, set, then over the net
      touch++;
      const mates = sides[side].filter(p => p !== hitter), at = touch === 1 ? { u: s * 1.3, v: rand(-1, 1) } : { u: s * 1.1, v: rand(-3.2, 3.2) };
      hitter = nearest(mates, at);
      fly(b, at.u, at.v, touch === 1 ? 2.05 : 2.75, touch === 1 ? 1.35 : 1.15, touch === 1 ? 2.4 : 1.7);
      go(hitter, at.u + s * 0.35, at.v, 5);
      swung = false; settle();
      return;
    }
    const to = { u: -s * (k === 'volleyball' ? rand(4, hl - 1) : tt ? rand(1.6, 1.8) : k === 'tennis' ? rand(hl - 2.5, hl + 0.6) : rand(2.6, hl - 0.9)), v: rand(-0.72, 0.72) * hw };
    side = 1 - side; touch = 0;
    hitter = nearest(sides[side], to);
    const miss = left <= 0, h = miss ? b.r : k === 'volleyball' ? 0.95 : reach, smash = k === 'badminton' && R() < 0.25;
    if (tt) fly(b, miss ? to.u * 1.7 : to.u, to.v, h, 0.62, 0.22, miss ? { apex: 0.7 } : { bounce: 0.74, floor: 0.79 });
    else if (k === 'tennis') fly(b, to.u, to.v, h, rand(1.15, 1.4), 1.35, { bounce: miss ? 0 : 0.74 });
    else if (k === 'badminton') fly(b, to.u, to.v, h, smash ? 0.6 : rand(1.05, 1.35), smash ? 0.25 : rand(1.2, 2.4), { ease: 1.6 });
    else fly(b, to.u, to.v, h, b.h > 2.5 ? 0.62 : 1.5, b.h > 2.5 ? 0.35 : 2.6);
    if (miss) go(hitter, mix(hitter.u, to.u, 0.6), mix(hitter.v, to.v, 0.6), 4); // just out of reach
    else go(hitter, to.u - s * 0.45, to.v + (k === 'volleyball' ? 0 : 0.4), 5.5);
    swung = false; settle();
  }
  g.step = dt => {
    if (phase === 'dead') {
      if ((g.wait -= dt) > 0) return;
      side = R() < 0.5 ? 0 : 1; hitter = pick(sides[side]); left = Math.floor(rand(5, 13)) * (k === 'volleyball' ? 2 : 1); touch = 2;
      const s = hitter.s;
      go(hitter, s * (k === 'badminton' ? 2.3 : tt ? 2 : hl + 0.2), k === 'badminton' ? 0.6 * s : hw * 0.45 * s, 3);
      settle(); phase = 'serve'; g.wait = 2.6;
    } else if (phase === 'serve') { // ball in the server's hand
      b.u = hitter.u - hitter.s * 0.3; b.v = hitter.v + 0.2; b.h = 1.05;
      if ((g.wait -= dt) < 0.25 && !hitter.act) act(hitter, 'smash', 0.5);
      if (g.wait <= 0) { b.h = k === 'badminton' || tt ? 1.1 : 2.3; send(); phase = 'rally'; }
    } else {
      const remain = b.T * (1 - b.s);
      if (!swung && left > 0 && remain < 0.24) {
        swung = true;
        if (k === 'volleyball') { act(hitter, touch === 0 ? 'dig' : touch === 1 ? 'set' : 'smash', 0.5); if (touch === 2) hitter.jump = 0.5; } else act(hitter, k === 'badminton' ? 'smash' : 'drive', 0.42);
      }
      if (flight(b, dt)) { if (left > 0) send(); else { phase = 'dead'; g.wait = rand(1.5, 2.8); hitter = sides[0][0]; } }
    }
  };
}

// ---------- basketball ----------
function basketball(f, n) {
  const g = game(f, 'basketball', 0xd9702b, 0.13), hl = f.L / 2, hw = f.W / 2, b = g.ball, kits = [[0xb3262e, 0x1f4e9c], [0xe3a72f, 0x24272e], [0xf4f4f0, 0x1f7a4d]][games.length % 3];
  const teams = [0, 1].map(t => Array.from({ length: n }, (_, i) => player(g, rand(-3, 3), (i - n / 2) * 2, { top: kits[t], low: kits[t] }, { max: 5, crouch: 0.28 })));
  let off = 0, man = teams[0][0], timer = 3, passes = 3, phase = 'play', shift = 0;
  const hoop = () => ({ u: (off ? -1 : 1) * (hl - 1.575), v: 0 });
  function spread() {
    const H = hoop(), d = off ? -1 : 1;
    teams[off].forEach((p, i) => {
      const a = mix(-1.25, 1.25, n > 1 ? i / (n - 1) : 0.5) + rand(-0.2, 0.2), r = rand(3.6, 6.8);
      go(p, H.u - d * Math.cos(a) * r, clamp(Math.sin(a) * r, -hw + 0.7, hw - 0.7), 4.8);
    });
  }
  function turnover(q) { off = 1 - off; man = nearest(teams[off], q); passes = Math.floor(rand(2, 5)); timer = 3.4; phase = 'fetch'; spread(); }
  spread();
  g.step = dt => {
    const H = hoop();
    teams[off].forEach((p, i) => { // defenders stay between their man and the basket
      const q = teams[1 - off][i];
      go(q, mix(p.u, H.u, 0.27), mix(p.v, H.v, 0.27), 4.7); q.face = p; q.guard = true;
      p.guard = false; p.face = p === man ? H : b;
    });
    if ((shift -= dt) < 0) { shift = rand(2.2, 3.6); if (phase === 'play') spread(); }
    if (phase === 'fetch') { // run to the loose ball
      go(man, b.u, b.v, 5.5);
      if (dist(man, b) < 0.75) { phase = 'play'; spread(); }
    } else if (phase === 'play') {
      const w = man.ph * 1.15, c = Math.cos(man.h), s = Math.sin(man.h), ang = f.fr.ang; // dribbled at the right hand
      const wx = s * 0.36 - c * 0.3, wz = c * 0.36 + s * 0.3;
      b.u = man.u + wx * Math.cos(ang) + wz * Math.sin(ang); b.v = man.v - wx * Math.sin(ang) + wz * Math.cos(ang);
      b.h = 0.14 + 0.72 * Math.abs(Math.cos(w)); man.dribble = b.h;
      if ((timer -= dt) > 0) return;
      man.dribble = 0; b.h = 1.4;
      if (passes-- > 0 || dist(man, H) > 7.6) {
        const to = pick(teams[off].filter(p => p !== man)), d = dist(man, to);
        act(man, 'push', 0.4); go(to, to.u, to.v, 1.5);
        fly(b, to.u, to.v, 1.3, d / 9 + 0.12, 0.2); man = to; phase = 'pass';
      } else { act(man, 'shoot', 0.75); man.jump = 0.35; b.h = 2.3; b.u = man.u; b.v = man.v; fly(b, H.u, 0, 3.12, 0.55 + dist(man, H) * 0.075, 1.3); phase = 'shot'; }
    } else if (flight(b, dt)) {
      if (phase === 'pass') { b.u = man.u; b.v = man.v; phase = 'play'; timer = rand(0.8, 1.9); }
      else if (phase === 'shot') { if (R() < 0.55) fly(b, H.u, 0.05, 0.14, 0.55); else fly(b, H.u - Math.sign(H.u) * rand(1.2, 2.6), rand(-2, 2), 1.5, 0.75, 0.7); phase = 'drop'; }
      else turnover(b);
    }
  };
}

// ---------- football ----------
const FORMATION = [[-0.95, 0], [-0.6, -0.27], [-0.6, 0.27], [-0.12, 0], [0.3, -0.35], [0.3, 0.35], [-0.12, -0.6], [-0.55, -0.72], [-0.55, 0.72], [-0.12, 0.6], [0.42, 0]]; // [towards the other goal, across]
function football(f, n) {
  const g = game(f, 'football', 0xffffff, 0.15), hl = f.L / 2, hw = f.W / 2, b = g.ball;
  g.lit = true;
  const kits = [{ top: 0xc22b30, low: 0xf2f2ee }, { top: 0x2457b0, low: 0x1b2540 }];
  const teams = [1, -1].map((d, t) => FORMATION.slice(0, n).map(([a, c], i) => player(g, d * a * hl, c * hw, i ? kits[t] : { top: t ? 0xe7a62d : 0x2f9e62, low: 0x24272e }, { d, a, c, team: t, keeper: !i, crouch: 0.16 })));
  const all = teams.flat();
  let man = teams[0][3], phase = 'play', timer = 1.5, target = null;
  g.step = dt => {
    const chase = nearest(teams[1 - man.team].filter(p => !p.keeper), b);
    for (const p of all) {
      p.face = b;
      if (phase === 'goal') continue;
      if (phase === 'kickoff') { if (p === man) go(p, -p.d * 0.5, 0, 5); else go(p, p.keeper ? -p.d * (hl - 1.2) : p.d * Math.min(p.a * hl, -2), p.c * hw * 0.9, 4.5); continue; }
      if (p.keeper) { if (target !== p) go(p, -p.d * (hl - 1.2 - Math.max(0, p.d * b.u) * 0.12), clamp(b.v * 0.16, -2.6, 2.6), 3.5); continue; }
      if (p === man && phase === 'play') continue;
      if (p === target) continue;
      const push = p.team === man.team ? 5 : -4; // the side with the ball steps up, the other drops back
      go(p, clamp(p.d * (p.a * hl * 0.8 + push) + b.u * 0.42, -hl + 3, hl - 3), clamp(p.c * hw * 0.92 + b.v * 0.22, -hw + 1, hw - 1), p.team === man.team ? 4.6 : 4.4);
    }
    if (phase === 'play' || phase === 'pass') go(chase, b.u - man.d * -1.1, b.v, 5.2); // the nearest opponent closes down the ball
    if (phase === 'play') {
      const goal = man.d * hl;
      if (!man.keeper) go(man, clamp(man.u + man.d * 6, -hl + 4, hl - 4), clamp(man.v + Math.sin(man.ph * 0.13) * 3 - man.v * 0.12, -hw + 2, hw - 2), 4.3);
      man.face = null;
      const c = Math.sin(man.h), s = Math.cos(man.h), an = f.fr.ang, k = 0.5 + 0.22 * Math.sin(man.ph);
      b.u = man.u + (c * Math.cos(an) + s * Math.sin(an)) * k; b.v = man.v + (-c * Math.sin(an) + s * Math.cos(an)) * k; b.h = b.r;
      if ((timer -= dt) > 0) return;
      const away = Math.hypot(goal - man.u, man.v);
      act(man, 'kick', 0.45);
      if (away < 24) {
        const on = R() < 0.25; g.scored = on; target = teams[1 - man.team][0];
        const v = rand(-3.1, 3.1);
        fly(b, on ? goal + man.d * 0.6 : goal - man.d * 1.1, v, rand(0.3, 1.7), away / 21 + 0.1, 0.5);
        go(target, target.u, on ? -v * 0.5 : v, 5.5); if (!on) act(target, 'set', 0.9);
        phase = 'shot'; return;
      }
      const mates = teams[man.team].filter(p => p !== man && !p.keeper && dist(p, man) > 7 && dist(p, man) < (man.keeper ? 60 : 38));
      const to = mates.length ? mates.map(p => ({ p, w: man.d * (p.u - man.u) + rand(0, 26) })).sort((x, y) => y.w - x.w)[0].p : pick(teams[man.team].filter(p => p !== man && !p.keeper));
      const d = dist(man, to), long = d > 24;
      const at = { u: clamp(to.u + man.d * 2.5, -hl + 2, hl - 2), v: clamp(to.v, -hw + 1, hw - 1) };
      fly(b, at.u, at.v, b.r, d / (long ? 17 : 14) + 0.25, long ? d * 0.12 : 0, { ease: long ? 1 : 1.25 });
      target = to; go(to, at.u, at.v, 6); phase = 'pass';
    } else if (phase === 'pass') {
      if (!flight(b, dt)) return;
      const foe = nearest(teams[1 - man.team], b);
      man = dist(foe, b) < 2.4 && R() < 0.6 ? foe : nearest(teams[man.team], b);
      target = null; phase = 'play'; timer = rand(0.7, 2.1);
    } else if (phase === 'shot') {
      if (!flight(b, dt)) return;
      if (g.scored) { phase = 'goal'; timer = 3.5; b.h = b.r; teams[man.team].forEach(p => { if (!p.keeper) { go(p, man.u - man.d * 4 + rand(-2.5, 2.5), man.v * 0.7 + rand(-2.5, 2.5), 5); act(p, 'cheer', 3.2); } }); } else { man = target; target = null; phase = 'play'; timer = 2; }
    } else if (phase === 'kickoff') {
      if (dist(man, b) < 0.8 && man.sp < 0.6) { phase = 'play'; timer = 0.4; }
    } else if ((timer -= dt) < 0) { // kick-off by the side that conceded
      man = teams[1 - man.team][3]; target = null; phase = 'kickoff'; b.u = b.v = 0;
    }
  };
}

// ---------- cricket ----------
function cricket(f) {
  const g = game(f, 'cricket', 0xb01e28, 0.06), b = g.ball, field = { top: 0x1d4f91, low: 0x1d4f91, cap: 0x16386a }, bat = { top: 0x8c1f2b, low: 0x8c1f2b, cap: 0x5d1019 }, ump = { top: 0xf2f0ea, low: 0x22242a, cap: 0xf2f0ea };
  const spots = [[-16, 0], [-17.5, -3.2], [-8, -24], [9, -25], [27, -10], [26, 11], [3, 25], [-39, 18], [-37, -21], [46, 15]];
  const men = spots.map(([u, v], i) => player(g, u, v, field, { hu: u, hv: v, face: b, crouch: i < 2 ? 0.62 : 0.3, pads: !i }));
  const keeper = men[0], bowler = player(g, 27, -1.2, field, { crouch: 0.1 }), wicket = { u: -10.06, v: 0 };
  // batters stand side-on: `side` turns the body a quarter away from what they face
  const striker = player(g, -9.1, 0.45, bat, { bat: true, pads: true, face: bowler, side: -Math.PI / 2, crouch: 0.3 }), partner = player(g, 8.9, 1.7, bat, { bat: true, pads: true, face: wicket, crouch: 0.12 });
  player(g, 13.5, 0.4, ump, { face: wicket, crouch: 0.03 }); player(g, -9.5, 21.5, ump, { face: wicket, crouch: 0.03 });
  g.ground = true;
  let phase = 'back', timer = 5, chaser = null, swung = false, running = false;
  const field_ = () => [...men, bowler];
  g.step = dt => {
    if (phase === 'back') {
      b.u = bowler.u; b.v = bowler.v - 0.25; b.h = 0.85; b.show = bowler.sp < 0.4;
      go(bowler, 27, -1.2, 2.6); bowler.face = wicket;
      men.forEach(p => go(p, p.hu, p.hv, 2.4));
      go(striker, -9.1, 0.45, 2.5); go(partner, 8.9, 1.7, 2.5);
      if ((timer -= dt) < 0 && Math.abs(bowler.u - 27) < 0.4) { phase = 'run'; go(bowler, 10, -1.2, 6); }
    } else if (phase === 'run') {
      b.u = bowler.u; b.v = bowler.v - 0.25; b.h = bowler.act ? 1 + 1.25 * Math.min(1, bowler.t / 0.32) : 1; // comes up with the arm
      if (bowler.u < 13.2 && !bowler.act) { act(bowler, 'bowl', 0.6); bowler.jump = 0.3; }
      if (bowler.u < 11.4) { b.h = 2.1; fly(b, -8.7, 0.1, 0.6, 0.78, 0.35, { bounce: 0.72 }); phase = 'ball'; swung = false; }
    } else if (phase === 'ball') {
      go(bowler, 6.5, -1.6, 3);
      if (!swung && b.T * (1 - b.s) < 0.24) { swung = true; act(striker, 'bat', 0.55); }
      if (!flight(b, dt)) return;
      if (R() < 0.14) { fly(b, keeper.u + 0.4, keeper.v, 0.8, 0.28); act(keeper, 'dig', 0.6); chaser = keeper; phase = 'field'; running = false; return; }
      const a = rand(-2.2, 2.2), d = rand(16, 48), lofted = R() < 0.22, to = { u: -9 + Math.cos(a) * d, v: Math.sin(a) * d };
      fly(b, to.u, to.v, b.r, d / (lofted ? 15 : 13) + 0.4, lofted ? d * 0.2 : 0.12, { ease: lofted ? 1 : 1.5 });
      chaser = nearest(field_(), to); go(chaser, to.u, to.v, 6.6); go(keeper, -10.9, 0, 4);
      if (chaser === keeper) go(keeper, to.u, to.v, 6);
      running = d > 28; if (running) { go(striker, 8.9, 1.2, 5.6); go(partner, -8.9, -1.1, 5.6); }
      phase = 'field';
    } else if (phase === 'field') {
      if (running && striker.u > 8.3) { running = false; go(striker, -9.1, 0.45, 5.6); go(partner, 8.9, 1.7, 5.6); } // back for the second
      if (b.live && !flight(b, dt)) return;
      if (dist(chaser, b) > 0.9) { go(chaser, b.u, b.v, 6.6); return; }
      const end = chaser === keeper ? bowler : keeper, d = Math.max(4, dist(chaser, end));
      act(chaser, 'smash', 0.5); b.h = 1.7; fly(b, end.u, end.v, 1.1, d / 19 + 0.25, d * 0.07);
      if (end === keeper) go(keeper, keeper.u, keeper.v, 1);
      phase = 'throw';
    } else if (flight(b, dt)) { phase = 'back'; timer = 2.5; }
  };
}

// ---------- runners ----------
function track(f, n) {
  const g = game(f, 'track', 0, 0);
  g.lit = true; g.noBall = true;
  for (let i = 0; i < n; i++) {
    const r = f.r + 0.2 + f.lane * (i % 6 + 0.5), len = 4 * f.S + 2 * Math.PI * r;
    player(g, 0, 0, { top: KITS[(i * 3 + 1) % KITS.length], low: 0x1f222b }, { r, len, s: rand(0, len), v0: rand(3.1, 5.6), w: i % 3 === 1, crouch: 0.05 });
  }
  g.step = dt => {
    for (const p of g.players) { // anticlockwise, as in athletics
      p.s = (p.s - p.v0 * dt + p.len) % p.len; p.sp = p.v0; p.ph += dt * (1.6 + p.sp * 1.75);
      const at = s => {
        s = (s + p.len) % p.len;
        const { S } = f, r = p.r, arc = Math.PI * r;
        if (s < 2 * S) return [-S + s, -r];
        if ((s -= 2 * S) < arc) return [S + r * Math.cos(s / r - Math.PI / 2), r * Math.sin(s / r - Math.PI / 2)];
        if ((s -= arc) < 2 * S) return [S - s, r];
        s -= 2 * S; return [-S + r * Math.cos(s / r + Math.PI / 2), r * Math.sin(s / r + Math.PI / 2)];
      };
      const [u1, v1] = at(p.s - 0.5); [p.u, p.v] = at(p.s);
      p.h = Math.PI / 2 - (Math.atan2(v1 - p.v, u1 - p.u) + f.fr.ang);
    }
  };
}

// ---------- the figure ----------
const oval = (rt, rb, h, y) => new THREE.CylinderGeometry(rt, rb, h, 12).scale(1, 1, 0.62).translate(0, y, 0);
const limb = (a, b, len) => mergeGeometries([new THREE.CylinderGeometry(a, b, len, 8).translate(0, -len / 2, 0), new THREE.SphereGeometry(a, 8, 5)]);
const HIP = 0.92, THIGH = 0.44, SHIN = 0.43, ARM = 0.28;

function figure(n) {
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), mixed = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true, side: THREE.DoubleSide });
  mats = [cloth, mixed].map(selfLit);
  const part = (k, g, m = cloth) => { const i = new THREE.InstancedMesh(g, m, n); parts[k] = new Pack(i, n); group.add(i); };
  // relative to the hips
  part('torso', mergeGeometries([oval(0.205, 0.168, 0.5, 0.25), new THREE.SphereGeometry(0.2, 12, 5, 0, 6.3, 0, 1.6).scale(1.06, 0.42, 0.66).translate(0, 0.49, 0)]));
  part('hips', oval(0.17, 0.182, 0.2, -0.02));
  part('head', mergeGeometries([new THREE.SphereGeometry(0.108, 12, 9).scale(0.92, 1.16, 1).translate(0, 0.71, 0), new THREE.CylinderGeometry(0.05, 0.06, 0.12, 8).translate(0, 0.58, 0), new THREE.SphereGeometry(0.02, 6, 5).translate(0, 0.705, 0.106)]));
  part('hair', new THREE.SphereGeometry(0.12, 12, 7, 0, 6.3, 0, 1.75).scale(0.95, 1.05, 1.04).rotateX(-0.4).translate(0, 0.735, -0.012));
  part('tail', new THREE.CylinderGeometry(0.035, 0.015, 0.26, 7).rotateX(0.5).translate(0, 0.66, -0.17));
  part('scarf', mergeGeometries([new THREE.SphereGeometry(0.13, 14, 9, 0, 6.3, 0.88, Math.PI - 0.88).rotateX(Math.PI / 2).scale(0.92, 1.14, 1).translate(0, 0.715, -0.01), oval(0.085, 0.13, 0.1, 0.57)]));
  part('cap', mergeGeometries([new THREE.SphereGeometry(0.13, 12, 6, 0, 6.3, 0, 1.5).scale(0.95, 0.95, 1.03).translate(0, 0.755, -0.006), new THREE.CylinderGeometry(0.095, 0.095, 0.016, 12, 1, false, -1.5, 3).translate(0, 0.77, 0.1)]));
  for (const s of 'LR') {
    part('thigh' + s, limb(0.092, 0.07, THIGH));
    part('shin' + s, mergeGeometries([tint(limb(0.064, 0.045, SHIN), 0xffffff), tint(new THREE.BoxGeometry(0.084, 0.07, 0.25).translate(0, -SHIN - 0.005, 0.055), 0x2b2d33)]), mixed);
    part('pad' + s, new THREE.CylinderGeometry(0.095, 0.08, 0.5, 9, 1, true, -1.7, 3.4).translate(0, -0.16, 0.01));
    part('arm' + s, limb(0.066, 0.055, ARM));
    part('fore' + s, limb(0.047, 0.036, 0.26));
    part('hand' + s, new THREE.SphereGeometry(0.042, 7, 6).scale(0.8, 1.3, 1).translate(0, -0.29, 0));
  }
  // held in the right hand, pointing away along the forearm
  part('racket', mergeGeometries([tint(new THREE.CylinderGeometry(0.014, 0.017, 0.36, 6).translate(0, -0.46, 0), 0x24272e), tint(new THREE.TorusGeometry(0.12, 0.011, 5, 18).scale(1, 1.25, 1).translate(0, -0.78, 0), 0xd2362f), tint(new THREE.CircleGeometry(0.115, 14).scale(1, 1.25, 1).translate(0, -0.78, 0), 0xe9ebe6)]), mixed);
  part('bat', mergeGeometries([tint(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 7).translate(0, -0.4, 0), 0x30343c), tint(new THREE.BoxGeometry(0.11, 0.56, 0.05).translate(0, -0.82, 0), 0xdcc08c)]), mixed);
}

const M = new THREE.Matrix4(), B = new THREE.Matrix4(), K = new THREE.Matrix4(), J = new THREE.Matrix4(), E = new THREE.Euler(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), PADDLE = new THREE.Matrix4().makeScale(0.62, 0.42, 0.62).setPosition(0, -0.17, 0);

function pose(p, i, shown) {
  const f = p.g.fr, [x, z] = f.to(p.u, p.v);
  const onSquare = Math.abs(p.u) < p.g.f.L / 2 && Math.abs(p.v) < p.g.f.W / 2;
  const y = p.g.ground && !onSquare ? surfaceAt(x, z) + 0.02 : p.g.y;
  if (!shown) { for (const k in parts) parts[k].setMatrixAt(i, ZERO); blobs.setMatrixAt(i, ZERO); return; }

  // running and standing
  const v = p.sp, A = clamp(0.12 * v + 0.12, 0, 0.85) * clamp(v * 2, 0, 1), s = Math.sin(p.ph), c = Math.cos(p.ph), idle = 1 - clamp(v / 2, 0, 1);
  const cr = p.crouch * idle + 0.1 * (1 - idle) + 0.03 * Math.sin(p.ph) * idle;
  let thL = -A * s - cr, thR = A * s - cr, knL = 2 * cr + 1.45 * A * Math.max(0, c), knR = 2 * cr + 1.45 * A * Math.max(0, -c);
  let shL = A * 0.95 * s, shR = -A * 0.95 * s, zL = 0.14, zR = -0.14, elL = -0.3 - A * 1.25, elR = elL, lean = 0.03 * v + cr * 0.55, hop = 0;
  if (p.racket && idle > 0.4) { shR = -0.75; elR = -1.0; shL = -0.55; elL = -0.9; }
  if (p.guard && idle > 0.3) { zL = 1.05; zR = -1.05; shL = shR = -0.5; elL = elR = -0.5; }
  if (p.bat && idle > 0.4) { shL = shR = -0.55; zL = -0.42; zR = 0.42; elL = elR = -0.25; }
  if (p.dribble) { shR = -0.5 - p.dribble * 0.5; elR = -0.55 - p.dribble * 0.5; }

  if (p.act) {
    const k = clamp(p.t / p.dur, 0, 1), sw = k * k * (3 - 2 * k), arc = Math.sin(k * Math.PI);
    if (p.act === 'smash') { shR = mix(-3.5, -0.5, sw); elR = mix(-1.5, -0.1, Math.min(1, sw * 1.6)); shL = mix(-2.1, 0.3, sw); lean += 0.25 * sw - 0.1; }
    else if (p.act === 'drive') { shR = mix(0.5, -1.5, sw); zR = mix(-1.0, 0.7, sw); elR = -0.15; lean += 0.1; }
    else if (p.act === 'kick') { thR = mix(0.8, -1.1, sw); knR = mix(1.4, 0.1, Math.min(1, sw * 1.5)); zL = 0.7; shL = -0.4; }
    else if (p.act === 'bowl') { shR = mix(0.4, 5.7, sw); elR = 0; shL = mix(-2.6, 0.7, sw); lean += 0.45 * sw; }
    else if (p.act === 'bat') { zL = mix(-1.3, 1.6, sw); zR = mix(-0.6, 2.1, sw); shL = shR = -0.75; elL = elR = -0.1; }
    else if (p.act === 'shoot' || p.act === 'set') { shL = shR = mix(-1.6, -2.9, Math.min(1, k * 2)); elL = elR = mix(-1.5, -0.15, Math.min(1, k * 2)); zL = 0.1; zR = -0.1; }
    else if (p.act === 'push') { shL = shR = -1.35; elL = elR = mix(-1.6, -0.1, sw); }
    else if (p.act === 'dig') { shL = shR = -0.95; elL = elR = 0; zL = -0.3; zR = 0.3; thL -= 0.4; thR -= 0.4; knL += 0.8; knR += 0.8; lean += 0.3; }
    else if (p.act === 'cheer') { shL = shR = -2.9; elL = elR = -0.2; zL = 0.35; zR = -0.35; hop = 0.16 * Math.abs(Math.sin(p.t * 6)); }
    if (p.jump) hop = p.jump * arc;
  } else p.jump = 0;

  // stand on the lower foot
  const foot = (t, k) => THIGH * Math.cos(t) + SHIN * Math.cos(t + k), hip = Math.max(foot(thL, knL), foot(thR, knR)) + 0.045;
  M.compose(P.set(x, y + hop, z), Q.setFromAxisAngle(UP, p.h), S.setScalar(p.size));
  B.makeRotationX(lean).setPosition(0, hip, 0).premultiply(M);
  for (const k of ['torso', 'hips', 'head']) parts[k].setMatrixAt(i, B);
  parts.hair.setMatrixAt(i, p.scarf ? ZERO : B); parts.scarf.setMatrixAt(i, p.scarf ? B : ZERO);
  parts.tail.setMatrixAt(i, p.w && !p.scarf ? B : ZERO); parts.cap.setMatrixAt(i, p.kit.cap ? B : ZERO);
  for (const [k, sx, th, kn, sh, zz, el] of [['L', 1, thL, knL, shL, zL, elL], ['R', -1, thR, knR, shR, zR, elR]]) {
    K.makeRotationX(th).setPosition(sx * 0.088, hip - 0.02, 0).premultiply(M); parts['thigh' + k].setMatrixAt(i, K);
    J.makeRotationX(kn).setPosition(0, -THIGH, 0).premultiply(K); parts['shin' + k].setMatrixAt(i, J); parts['pad' + k].setMatrixAt(i, p.pads ? J : ZERO);
    K.makeRotationFromEuler(E.set(sh, 0, zz, 'ZXY')).setPosition(sx * 0.205, 0.46, 0).premultiply(B); parts['arm' + k].setMatrixAt(i, K);
    J.makeRotationX(el).setPosition(0, -ARM, 0).premultiply(K); parts['fore' + k].setMatrixAt(i, J); parts['hand' + k].setMatrixAt(i, J);
    if (k === 'R') { if (p.paddle) K.copy(J).multiply(PADDLE); parts.racket.setMatrixAt(i, p.paddle ? K : p.racket ? J : ZERO); parts.bat.setMatrixAt(i, p.bat ? J : ZERO); }
  }
  blobs.setMatrixAt(i, M.compose(P.set(x, y + 0.035, z), Q, S.set(0.95, 1, 0.95)));
}

/** Summer: shorts and short sleeves. Winter, and women's kit all year: long sleeves and track trousers. */
function kits() {
  const c = new THREE.Color();
  players.forEach((p, i) => {
    const long = cold || p.w || p.g.name === 'cricket', { top, low, cap } = p.kit, legs = cold && p.g.name !== 'cricket' ? 0x20242e : low;
    const col = { torso: top, hips: legs, head: p.skin, hair: 0x17120f, tail: 0x17120f, scarf: 0x23262f, cap: cap ?? 0xffffff, racket: 0xffffff, bat: 0xffffff };
    for (const s of 'LR') Object.assign(col, { ['thigh' + s]: legs, ['shin' + s]: long ? legs : p.g.name === 'football' ? top : p.skin, ['pad' + s]: 0xf4f3ee, ['arm' + s]: top, ['fore' + s]: long ? top : p.skin, ['hand' + s]: p.bat || (p.keeper && cold) ? 0xf4f3ee : p.skin });
    for (const k in parts) parts[k].setColorAt(i, c.set(col[k]));
  });
  for (const k in parts) parts[k].instanceColor.needsUpdate = true;
}

// ---------- set-up and every frame ----------
export function buildPlayers(scene, scale = 1) {
  if (!scale) return;
  const small = scale < 1;
  for (const f of fields) {
    if (small && f.nth > 0) continue; // phones: one game on each block of courts
    if (f.kind === 'football') football(f, small ? 7 : 11);
    else if (f.kind === 'track') track(f, small ? 4 : 7);
    else if (f.kind === 'cricket') cricket(f);
    else if (f.kind === 'basketball') basketball(f, small ? 3 : 4);
    else rally(f, f.kind === 'volleyball' ? (small ? 4 : 6) : f.kind === 'badminton' && f.nth % 2 === 0 ? 2 : 1);
  }
  if (!players.length) return;
  group = new THREE.Group(); group.name = 'players';
  scene.add(group);
  figure(players.length);
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), bm = blobMaterial();
  blobs = new THREE.InstancedMesh(quad, bm, players.length); ballBlobs = new THREE.InstancedMesh(quad, bm, games.length);
  balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9), new THREE.MeshStandardMaterial({ roughness: 0.6 }), games.length);
  for (const m of [blobs, ballBlobs, balls]) { m.frustumCulled = false; group.add(m); }
  games.forEach((g, i) => balls.setColorAt(i, new THREE.Color(g.ball.colour)));
  games.forEach(g => { g.n0 = players.indexOf(g.players[0]); });
  kits();
}

export function updatePlayers(dt, camera) {
  if (!group) return;
  group.visible = camera.position.y < 700;
  if (!group.visible || dt <= 0) return;
  vis ??= new Uint8Array(players.length);
  const sees = sight(camera, 650);
  games.forEach((g, i) => {
    const on = g.lit || !(dark || (wet && g.name !== 'tabletennis')), [cx, cz] = g.fr.to(0, 0);
    if (g.shown === on && (!on || !g.players.length || Math.hypot(cx - camera.position.x, cz - camera.position.z, camera.position.y) > 650 * crowd.reach + 60)) return; // too far to see them move
    g.shown = on;
    if (on) { g.step(dt); if (g.name !== 'track') for (const p of g.players) move(p, dt); }
    g.players.forEach((p, k) => { const [x, z] = g.fr.to(p.u, p.v); if ((vis[g.n0 + k] = on && sees(x, g.y, z, 2.6) ? 1 : 0)) pose(p, g.n0 + k, on); });
    const b = g.ball, seen = on && !g.noBall, [x, z] = g.fr.to(b.u, b.v);
    const y = g.ground && (Math.abs(b.u) > g.f.L / 2 || Math.abs(b.v) > g.f.W / 2) ? surfaceAt(x, z) + 0.02 : g.y;
    balls.setMatrixAt(i, seen ? M.compose(P.set(x, y + Math.max(b.r, b.h), z), Q.identity(), S.setScalar(b.r)) : ZERO);
    ballBlobs.setMatrixAt(i, seen ? M.compose(P.set(x, y + 0.04, z), Q, S.setScalar(b.r * 4)) : ZERO);
  });
  for (const k in parts) parts[k].flush(vis, players.length);
  for (const m of [blobs, ballBlobs, balls]) m.instanceMatrix.needsUpdate = true;
}

export function setPlayersSeason(s) { const c = s === 'winter' || s === 'dry'; if (c !== cold) { cold = c; if (group) kits(); } }
/** Courts and the cricket ground empty after dark and in rain; the floodlit stadium stays in use, and the tent stays dry. */
export function setPlayersSky(night, rain) {
  dark = night > 0.7; wet = rain;
  for (const m of mats) m.emissiveIntensity = clamp((night - 0.6) / 0.4, 0, 1) * 0.5; // under the floodlights
}
export const playerStats = () => games.map(g => ({ game: g.name, players: g.players.length, at: g.fr.to(0, 0).map(Math.round), shown: g.shown, sim: g })); // sim: the live game, for checks from the console
