// The sound of the campus: wind, birds, crickets, rain, the fountain, footsteps and vehicles. Everything is made here from
// noise and simple tones, so there are no files to load and no recordings to credit. Browsers allow sound only after a tap
// or key press: it starts when the visitor first walks or flies, or with the speaker button, and the choice is remembered.
import { avatar, onWay } from './avatar.js';
import { getMode } from './controls.js';
import { surfaceAt } from './terrain.js';
import { weather } from './weather.js';

const R = (a, b) => a + Math.random() * (b - a), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Builds the instruments on an audio context (a live one, or an offline one for testing). All times are in its seconds. */
export function makeCampus(ctx, out = ctx.destination) {
  const master = ctx.createGain(), limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -14; limit.ratio.value = 6;
  master.gain.value = 0; master.connect(limit).connect(out);

  // two loops of noise that everything airy is cut from: white, and brown (deep, like wind)
  const noise = brown => {
    const n = ctx.sampleRate * 5, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0, v = 0; i < n; i++) { const w = Math.random() * 2 - 1; v = brown ? (v + 0.02 * w) / 1.02 : w; d[i] = brown ? v * 3.5 : v; }
    const f = Math.floor(ctx.sampleRate * 0.1); // blend the end into the beginning, so the loop has no click
    for (let i = 0; i < f; i++) d[n - f + i] = d[n - f + i] * (1 - i / f) + d[i] * (i / f);
    return Object.assign(b, { from: 0.1 });
  };
  const white = noise(false), brown = noise(true);
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filter = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const pan = (x, to) => { if (!ctx.createStereoPanner) return to; const p = ctx.createStereoPanner(); p.pan.value = x; p.connect(to); return p; };
  const loop = (buffer, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.loopStart = buffer.from; s.playbackRate.value = rate; s.connect(to); s.start(0, R(0.1, 4)); return s; };
  /** One pass of a level that rises, holds and falls: [time, level] pairs. */
  const shape = (param, t, pts) => { param.setValueAtTime(pts[0][1], t); for (const [dt, v] of pts.slice(1)) param.linearRampToValueAtTime(v, t + dt); };
  const ease = (param, v, t, k = 0.25) => param.setTargetAtTime(v, t, k);

  // ---- always running, turned up and down ----
  const windG = gain(0, master), windF = filter('lowpass', 420, 0.6, filter('highpass', 95, 0.5, windG)); loop(brown, windF); loop(brown, pan(0.5, windF), 0.83);
  const hissG = gain(0, master), hissF = filter('bandpass', 1500, 0.5, hissG); loop(white, hissF);             // air in the trees, or in your ears at speed
  const rainG = gain(0, master); loop(white, filter('highpass', 900, 0.3, filter('lowpass', 7500, 0.3, rainG)));
  const waterG = gain(0, master); loop(white, filter('bandpass', 1150, 0.7, waterG)); loop(white, filter('bandpass', 2900, 1.4, waterG), 0.7);
  const tyreG = gain(0, master), tyreF = filter('lowpass', 500, 0.4, tyreG); loop(white, tyreF);
  // motorbike: a low, uneven note with many overtones, through a filter that opens with the revs
  const bikeG = gain(0, master), bikeF = filter('lowpass', 300, 1.2, bikeG), bike = [1, 0.5, 1.503].map((k, i) => { const o = ctx.createOscillator(); o.type = i === 1 ? 'square' : 'sawtooth'; o.frequency.value = 45 * k; o.connect(gain([0.5, 0.35, 0.16][i], bikeF)); o.start(); return [o, k]; });
  // electric car: a soft hum that rises with speed
  const carG = gain(0, master), car = [1, 2.01, 3.98].map((k, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 90 * k; o.connect(gain([0.6, 0.3, 0.1][i], carG)); o.start(); return [o, k]; });

  // ---- single sounds ----
  const birdBus = gain(1, master), nightBus = gain(1, master), stepBus = gain(1, master);
  /** A whistled note: frequency points [time, Hz] and a level. */
  function whistle(t, hz, level, to, wobble = 0) {
    const o = ctx.createOscillator(), g = gain(0, to), end = hz[hz.length - 1][0];
    o.type = 'sine'; shape(o.frequency, t, hz);
    shape(g.gain, t, [[0, 0], [Math.min(0.02, end * 0.3), level], [end * 0.7, level * 0.7], [end, 0]]);
    if (wobble) { const w = ctx.createOscillator(), d = gain(wobble, o.frequency); w.frequency.value = 27; w.connect(d); w.start(t); w.stop(t + end); }
    o.connect(g); o.start(t); o.stop(t + end + 0.02);
  }
  const BIRDS = {
    sparrow(t, v, to) { const f = R(3300, 4300); for (let i = 0, n = R(2, 6) | 0; i < n; i++, t += R(0.16, 0.34)) whistle(t, [[0, f * 1.18], [0.03, f * 1.3], [0.09, f * R(0.85, 0.95)]], v * 0.5, to); },
    bulbul(t, v, to) { const f = R(1750, 2250); for (const k of [1, 1.26, 1.12, 1.42].slice(0, R(3, 5) | 0)) { whistle(t, [[0, f * k * 0.92], [0.05, f * k], [0.15, f * k * 0.96]], v * 0.8, to); t += R(0.16, 0.22); } },
    dove(t, v, to) { const f = R(430, 500); for (const [d, k] of [[0.22, 1], [0.42, 1.07], [0.34, 0.98]]) { whistle(t, [[0, f * k * 0.94], [d * 0.4, f * k], [d, f * k * 0.95]], v * 0.9, to); t += d + 0.1; } },
    kite(t, v, to) { const f = R(2500, 2900); whistle(t, [[0, f * 0.95], [0.12, f * 1.08], [1.1, f * 0.8]], v * 0.45, to, 120); },
    crow(t, v, to) {
      for (let i = 0, n = R(2, 4) | 0; i < n; i++, t += R(0.42, 0.6)) {
        const o = ctx.createOscillator(), g = gain(0, filter('bandpass', 1350, 1.6, to)); o.type = 'sawtooth';
        shape(o.frequency, t, [[0, 430], [0.06, 520], [0.24, 400]]); shape(g.gain, t, [[0, 0], [0.03, v * 0.9], [0.16, v * 0.7], [0.25, 0]]);
        o.connect(g); o.start(t); o.stop(t + 0.3);
      }
    },
  };
  function burst(t, type, f, q, level, len, to, rise = 0.004) {
    const s = ctx.createBufferSource(), g = gain(0, to); s.buffer = white; s.connect(filter(type, f, q, g));
    shape(g.gain, t, [[0, 0], [rise, level], [len, 0]]); s.start(t, R(0.1, 4)); s.stop(t + len + 0.02);
  }
  /** One footstep. ground: snow, hard, grass or leaves. */
  function foot(t, ground, side, hard) {
    const to = pan(side * 0.18, stepBus), v = 0.55 + 0.45 * hard;
    if (ground === 'snow') for (let i = 0; i < 7; i++) burst(t + i * R(0.009, 0.017), 'bandpass', R(900, 2600), 1.6, v * R(0.12, 0.3), R(0.02, 0.05), to, 0.003);
    else if (ground === 'leaves') { for (let i = 0; i < 8; i++) burst(t + R(0, 0.13), 'highpass', R(1800, 4200), 0.8, v * R(0.05, 0.16), R(0.012, 0.035), to, 0.002); }
    else if (ground === 'grass') burst(t, 'bandpass', R(1500, 2100), 0.6, v * 0.13, 0.11, to, 0.025);
    else { burst(t, 'bandpass', R(1500, 2100), 0.9, v * 0.2, 0.035, to, 0.002); burst(t + 0.045, 'bandpass', 900, 0.8, v * 0.09, 0.04, to); }
    const o = ctx.createOscillator(), g = gain(0, to); // the weight of the body
    shape(o.frequency, t, [[0, 120], [0.07, 55]]); shape(g.gain, t, [[0, 0], [0.008, v * (ground === 'hard' ? 0.26 : 0.16)], [0.09, 0]]);
    o.connect(g); o.start(t); o.stop(t + 0.12);
  }

  const next = { bird: 1.2, cricket: 0.6, tick: 0, gust: 0, glide: 0 }, crickets = [0, 1, 2].map(i => ({ f: 4050 + i * 260, to: pan([-0.7, 0.15, 0.75][i], nightBus) }));
  let gust = 0.5, step = null;
  /**
   * What is heard from time t on. s: season, hour, weather, height above the ground (m), day 0..1, onfoot/ride, v (m/s), step (phase of
   * the walk), ground, fountain (distance in m, or null when it is off), inside the campus or up in the air: `near` 0..1.
   */
  function update(t, s) {
    const cold = s.season === 'winter' || s.season === 'dry', near = 1 / (1 + (s.height / 70) ** 2), speed = Math.abs(s.v), wet = s.weather === 'rain';
    const glide = t < next.glide ? () => {} : ease; // levels glide, so ten changes a second are plenty
    if (t >= next.glide) next.glide = t + 0.1;
    if (t > next.gust) { next.gust = t + R(2, 5); gust = R(0.25, 1); }
    glide(windG.gain, (0.1 + 0.16 * gust) * (wet ? 1.5 : s.weather === 'fog' ? 0.45 : 1) * (0.65 + 0.5 * clamp(s.height / 150)) + 0.08 * clamp(speed / 30), t, 1.1);
    glide(windF.frequency, 260 + 330 * gust + 14 * speed, t, 1.1);
    glide(hissG.gain, (cold ? 0.004 : 0.013) * gust * near + 0.05 * clamp(speed / 30) ** 1.5, t, 0.8);
    glide(rainG.gain, wet ? 0.085 : 0, t, 0.6);
    glide(waterG.gain, s.fountain === null ? 0 : 0.17 / (1 + (s.fountain / 9) ** 2), t, 0.3);

    // birds sing by day, most in spring and at sunrise, least in winter and rain
    if (t > next.bird) {
      const dawn = s.hour > 5 && s.hour < 9 ? 1.6 : 1, busy = { spring: 1.5, summer: 1.15, autumn: 0.75, winter: 0.4, dry: 0.45 }[s.season] * dawn * s.day * (wet ? 0.12 : s.weather === 'fog' ? 0.5 : 1);
      next.bird = t + R(0.7, 3.4) / Math.max(0.15, busy);
      if (near > 0.08 && Math.random() < busy * 2) {
        const kinds = cold ? ['crow', 'crow', 'sparrow', 'kite'] : ['sparrow', 'sparrow', 'bulbul', 'bulbul', 'dove', 'kite', 'crow'], far = R(0.2, 1);
        BIRDS[kinds[Math.random() * kinds.length | 0]](t + 0.02, 0.14 * far * near, pan(R(-0.9, 0.9), far < 0.5 ? filter('lowpass', 3200, 0.5, birdBus) : birdBus));
      }
    }
    // crickets on warm nights
    if (t > next.cricket) {
      next.cricket = t + R(0.35, 0.6);
      if (!cold && s.day < 0.25 && !wet && near > 0.1) for (const c of crickets) if (Math.random() < 0.75) { const a = t + R(0, 0.25); for (let i = 0; i < 4; i++) whistle(a + i * 0.045, [[0, c.f], [0.03, c.f]], 0.02 * near * (1 - s.day), c.to); }
    }
    // footsteps: a foot lands twice in every turn of the walk
    const n = Math.floor((s.step - Math.PI / 2) / Math.PI);
    if (s.ride === 'foot' && !s.air && step !== null && n !== step && speed > 0.6) foot(t, s.ground, n % 2 ? 1 : -1, clamp(speed / 9));
    if (s.landed) foot(t, s.ground, 0, 1);
    step = n;

    // vehicles
    const riding = s.ride !== 'foot' && s.ride !== null, gear = speed < 1 ? 0 : Math.min(4, speed / 8 | 0), revs = clamp((speed - gear * 8) / 8) * 0.75 + (gear ? 0.25 : 0);
    glide(tyreG.gain, riding ? { cycle: 0.05, superbike: 0.06, supercar: 0.1 }[s.ride] * clamp(speed / 14) * (s.ground === 'hard' ? 1 : 1.5) : 0, t, 0.12);
    glide(tyreF.frequency, 350 + 45 * speed, t, 0.15);
    glide(bikeG.gain, s.ride === 'superbike' ? 0.085 + 0.075 * revs : 0, t, 0.12);
    glide(bikeF.frequency, 520 + 1900 * revs, t, 0.12);
    for (const [o, k] of bike) glide(o.frequency, (58 + 125 * revs + gear * 8) * k, t, 0.09);
    glide(carG.gain, s.ride === 'supercar' ? 0.012 + 0.05 * clamp(speed / 20) : 0, t, 0.15);
    for (const [o, k] of car) glide(o.frequency, (95 + 13 * speed) * k, t, 0.15);
    if (s.ride === 'cycle' && speed > 0.8) { // the freewheel ticks
      for (next.tick = Math.max(next.tick, t); next.tick < t + 0.12; next.tick += 1 / clamp(speed * 3.2, 4, 26)) burst(next.tick, 'bandpass', 4200, 5, s.coasting ? 0.16 : 0.035, 0.012, master, 0.001);
    }
  }
  return { update, volume: (v, t, k = 0.4) => ease(master.gain, v, t, k) };
}

// ---------- in the map ----------
const LEVEL = 0.85, $ = id => document.getElementById(id);
let audio = null, campus = null, on = false, up = 0, fountain = null, look = () => ({}), told = () => {};
const saved = () => { try { return localStorage.getItem('sound'); } catch { return null; } };

function set(want, remember = true) {
  if (remember) try { localStorage.setItem('sound', want ? '1' : '0'); } catch { /* private window */ }
  if (want && !audio) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { told('This browser cannot play sound.'); return; }
    audio = new Ctx(); campus = makeCampus(audio);
  }
  on = want;
  if (audio) { if (on) audio.resume(); campus.volume(on ? LEVEL : 0, audio.currentTime, on ? 0.7 : 0.12); if (!on) setTimeout(() => { if (!on) audio.suspend(); }, 700); }
  $('v-sound').classList.toggle('on', on);
  $('v-sound').title = $('v-sound').ariaLabel = on ? 'Sound off (U)' : 'Sound on (U)';
}

/** info(): { season, hour, camera }; say(text) shows a hint. */
export function initSound(data, info, say) {
  look = info; told = say;
  fountain = data.pois.find(p => p.n === 'Fountain') ?? null;
  const flip = () => { set(!on); say(on ? 'Sound on' : 'Sound off'); };
  $('v-sound').onclick = () => { flip(); $('v-sound').blur(); };
  addEventListener('keydown', e => { if (e.code === 'KeyU' && !e.repeat && !e.metaKey && !e.ctrlKey && !['INPUT', 'SELECT'].includes(e.target.tagName)) flip(); });
  // The first tap or key press in Walk or Fly brings the sound up, unless it was turned off before.
  const wake = () => { if (saved() === '0' || on) return stop(); if (getMode() !== 'orbit' || saved() === '1') { set(true, false); stop(); } };
  const stop = () => { for (const ev of ['click', 'keyup', 'touchend']) removeEventListener(ev, wake); };
  for (const ev of ['click', 'keyup', 'touchend']) addEventListener(ev, wake);
  document.addEventListener('visibilitychange', () => { if (audio && on) document.hidden ? audio.suspend() : audio.resume(); });
}

let wait = 0, v0 = 0;
export function updateSound(dt) {
  if (!on || !audio || audio.state !== 'running') return;
  const me = avatar.state, walking = getMode() === 'walk';
  const landed = walking && up > 0 && me.up === 0;
  up = walking ? me.up : 0;
  if ((wait -= dt) > 0 && !landed) return;
  wait = 0.03;
  const { season, hour, day, camera } = look(), p = camera.position, x = walking ? me.x : p.x, z = walking ? me.z : p.z, way = onWay(x, z, 0.5);
  const height = walking ? 0 : Math.max(0, p.y - surfaceAt(p.x, p.z)), v = walking ? me.v : 0;
  campus.update(audio.currentTime + 0.01, {
    season, hour, day, height, v, landed, weather: weather.kind,
    ride: walking ? me.ride : null, step: me.step, air: me.up > 0, coasting: Math.abs(v) <= Math.abs(v0) + 0.002,
    ground: way ? 'hard' : season === 'winter' ? 'snow' : season === 'autumn' ? 'leaves' : 'grass',
    fountain: fountain && season !== 'winter' && season !== 'dry' ? Math.hypot(fountain.x - x, fountain.z - z, height) : null,
  });
  v0 = v;
}
