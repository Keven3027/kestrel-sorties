// Weather layer: steady crosswind component plus gust pulses.
// Pure math, no imports — everything derives from a numeric seed.

function mulberry(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cheap value noise: hash an integer lattice point, smooth between neighbours.
function lattice(rand, i) {
  const n = Math.sin(i * 127.1 + rand * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function smoothNoise(rand, x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = lattice(rand, i);
  const b = lattice(rand, i + 1);
  return a + (b - a) * u;
}

const PRESETS = {
  0: { base: 0, gust: 0, label: 'CALM' },
  1: { base: 3, gust: 0.6, label: 'WIND 3 M/S' },
  2: { base: 6, gust: 1.0, label: 'WIND 6 GUSTING' },
};

export function makeWeather(seed, missionId) {
  const preset = PRESETS[missionId] || PRESETS[0];
  const rand = mulberry((seed >>> 0) ^ (missionId * 0x9e3779b9));
  const noiseSeed = rand() * 1000;
  const gustSeed = rand() * 1000;

  // Direction: +1 means wind pushes toward +x (tailwind-ish), -1 the other way.
  const dir = rand() < 0.5 ? 1 : -1;

  // Internal gust envelope, decays toward 0 and gets re-excited by noise spikes.
  let gustEnergy = 0;
  let gustLevel = 0;

  function update(dt) {
    if (preset.base === 0) {
      gustLevel = 0;
      return;
    }
    // Slowly varying gust potential from layered noise.
    const t = performance.now() * 0.001;
    const slow = smoothNoise(noiseSeed, t * 0.35);
    const fast = smoothNoise(gustSeed, t * 1.7);
    // Spike detector: when fast noise jumps, dump energy into the gust.
    const spike = Math.max(0, fast - 0.62) * 3.2;
    gustEnergy += (spike + slow * 0.25) * dt * 2.4;
    gustEnergy = Math.max(0, gustEnergy - dt * 1.1);
    gustEnergy = Math.min(gustEnergy, 1.4);
    // Smooth the visible level so apply() does not jitter.
    const target = Math.min(1, gustEnergy);
    gustLevel += (target - gustLevel) * Math.min(1, dt * 3.5);
  }

  function apply(plane, dt) {
    if (plane.onGround || preset.base === 0) return;
    // Steady push, capped well below autopilot-breaking thresholds.
    const steady = dir * preset.base * 0.06;
    // Gust adds a bump on both axes, strongest near the gust peak.
    const g = gustLevel;
    const gx = dir * g * preset.gust * 1.5;
    const gy = (smoothNoise(gustSeed, performance.now() * 0.001) - 0.5) * g * preset.gust * 1.2;
    // Hard cap on total specific force (m/s^2).
    let ax = steady + gx;
    let ay = gy;
    const mag = Math.hypot(ax, ay);
    if (mag > 2.5) {
      ax = (ax / mag) * 2.5;
      ay = (ay / mag) * 2.5;
    }
    plane.vx += ax * dt;
    plane.vy += ay * dt;
  }

  function gustNow() {
    return Math.max(0, Math.min(1, gustLevel));
  }

  function label() {
    if (preset.base === 0) return preset.label;
    return gustNow() > 0.45 ? preset.label + ' +' : preset.label;
  }

  function direction() {
    return dir;
  }

  return { update, apply, label, direction, gustNow };
}
