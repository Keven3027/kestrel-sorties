// The valley: a heightfield along x built from seeded noise, flattened where
// each runway sits, plus the parallax backdrop (far ridges, sea, clouds) the
// renderer draws behind it. One sample function decides the ground everywhere.

import { makeNoise1d, makeRng } from './rng.js';
import { WORLD } from './config.js';

const RUNWAYS = [
  { start: WORLD.runway.start, end: WORLD.runway.start + WORLD.runway.length, level: 24 },
  { start: 9200, end: 10100, level: 40 },
  { start: 17200, end: 18100, level: 18 },
];

export function runwayAt(x) {
  for (const r of RUNWAYS) if (x >= r.start - 60 && x <= r.end + 60) return r;
  return null;
}

export function runways() { return RUNWAYS; }

const baseNoise = makeNoise1d(20261220);
const detailNoise = makeNoise1d(777001);
const farNoiseA = makeNoise1d(424242);
const farNoiseB = makeNoise1d(999777);

// Ground height at world x. Runway flats override the noise; blending keeps the
// shoulders smooth so approaches read as valleys opening onto a strip.
export function groundAt(x) {
  const r = runwayAt(x);
  const broad = (baseNoise(x * 0.00042) - 0.5) * 2 * WORLD.ridgeMax * 0.6;
  const ridge = Math.pow(Math.max(0, baseNoise(x * 0.0011 + 500) - 0.42), 1.6) * 430;
  const detail = (detailNoise(x * 0.006) - 0.5) * 26;
  let h = broad + ridge + detail + 90;
  if (r) {
    // Ease the noise into the strip over 140 m on each shoulder.
    const inside = Math.min(x - (r.start - 140), (r.end + 140) - x) / 140;
    const blend = Math.max(0, Math.min(1, inside));
    h = h * (1 - blend) + r.level * blend;
  } else {
    // Near-shoulder smoothing: check the closest runway influence without flat core.
    for (const rr of RUNWAYS) {
      const d = Math.min(Math.abs(x - (rr.start - 140)), Math.abs(x - (rr.end + 140)));
      if (d < 120) {
        const w = 1 - d / 120;
        const shoulderH = (baseNoise((rr.start - 150) * 0.0011 + 500) - 0.42);
        const target = rr.level + Math.max(0, shoulderH) * 900 * 0.3;
        h = h * (1 - w * 0.45) + target * w * 0.45;
      }
    }
  }
  return Math.max(WORLD.valleyMin, h);
}

// Slope under the wheels, for touchdown checks and rolling.
export function slopeAt(x) {
  const d = 6;
  return (groundAt(x + d) - groundAt(x - d)) / (2 * d);
}

export function isOverRunway(x) {
  const r = runwayAt(x);
  return r !== null && x >= r.start && x <= r.end;
}

// Scattered scenery: trees near the strips, huts, rock spires inland.
export function makeScenery(seed) {
  const rng = makeRng(seed);
  const trees = [];
  const huts = [];
  const spires = [];
  for (let i = 0; i < 420; i += 1) {
    const x = rng() * WORLD.length;
    const g = groundAt(x);
    if (g > 60 && g < 360 && rng() < 0.8) trees.push({ x, y: g, h: 14 + rng() * 26, lean: (rng() - 0.5) * 0.2 });
  }
  for (let i = 0; i < 26; i += 1) {
    const x = rng() * WORLD.length;
    const r = runwayAt(x);
    if (!r && groundAt(x) < 200) huts.push({ x, y: groundAt(x), w: 18 + rng() * 14, h: 10 + rng() * 8 });
  }
  for (let i = 0; i < 40; i += 1) {
    const x = rng() * WORLD.length;
    const g = groundAt(x);
    if (g > 260) spires.push({ x, y: g, h: 40 + rng() * 90 });
  }
  return { trees, huts, spires };
}

// Clouds live in their own slow layer; each is an ellipse cluster.
export function makeClouds(seed, count) {
  const rng = makeRng(seed + 5);
  const clouds = [];
  for (let i = 0; i < count; i += 1) {
    clouds.push({
      x: rng() * WORLD.length,
      y: 420 + rng() * 520,
      scale: 0.8 + rng() * 2.4,
      blobs: 3 + Math.floor(rng() * 3),
      drift: 3 + rng() * 7,
    });
  }
  return clouds;
}

export function farRidge(x, which) {
  // Two silhouette ranges the renderer draws behind the valley floor.
  if (which === 0) return 140 + farNoiseA(x * 0.00035) * 340;
  return 60 + farNoiseB(x * 0.00052) * 200;
}
