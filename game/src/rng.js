// A tiny seeded generator so every replay, screenshot and autoplay sortie sees
// the same valley. mulberry32: small, fast, good enough distribution for scenery.

export function makeRng(seed) {
  let a = (seed | 0) >>> 0;
  if (a === 0) a = 0x9e3779b9;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise in 1D, seeded: ridgelines and clouds sample this.
export function makeNoise1d(seed) {
  const rng = makeRng(seed);
  const table = [];
  for (let i = 0; i < 4096; i += 1) table.push(rng());
  return function noise(x) {
    const xi = Math.floor(x);
    const f = x - xi;
    const a = table[((xi % 4096) + 4096) % 4096];
    const b = table[(((xi + 1) % 4096) + 4096) % 4096];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}
