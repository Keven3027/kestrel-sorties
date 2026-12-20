// Toplevel tuning for Kestrel Sorties: every number the flight model, the world
// generator and the renderer share, named for what it does. Nothing here reads
// anything else, so this file stays the first thing a new pilot tunes.

export const WORLD = {
  // Metres per world unit along x. The sortie map stretches this far, then wraps.
  length: 24000,
  // Ground level (y grows upward in world space; the screen flips it).
  seaLevel: 0,
  // The tallest the generated ridges reach, and how deep valleys fall.
  ridgeMax: 380,
  valleyMin: -80,
  // Where each island's runway starts (x) and how long it is.
  runway: { start: 400, length: 900 },
};

export const SKY = {
  // Golden-hour palette: high sky to horizon, sea, haze band, sun.
  top: '#2a3357',
  mid: '#7a5f86',
  horizon: '#e88a4f',
  haze: '#f4b26a',
  sun: '#ffd9a0',
  sunCore: '#fff3d9',
  sea: '#31456b',
  seaGlint: '#e8a469',
};

export const FLIGHT = {
  // Mass (tonnes-ish), engine thrust at full throttle, drag coefficients.
  mass: 9.0,
  maxThrust: 30.0,
  drag0: 0.0052,
  inducedDrag: 0.055,
  // Wing: lift slope and where it stalls.
  liftSlope: 0.062,
  stallAoA: 0.31,
  stallLift: 0.72,
  // Rolling friction on wheels, brake strength, tyre grip during taxi.
  rollFriction: 0.12,
  brake: 4.2,
  // Speeds: rotation (liftoff), approach target, stall warning band.
  rotateSpeed: 38,
  approachSpeed: 52,
  stallSpeed: 30,
  vne: 118,
  // Pitch rate under full elevator, and how the elevator fades near stall.
  pitchRate: 0.78,
  // Damage: crash on impact above this vertical speed, dent the airframe below it.
  crashVy: 15.5,
  hardVy: 7.0,
  // Fuel burn per second at idle / cruise / full throttle.
  burnIdle: 0.020,
  burnCruise: 0.052,
  burnFull: 0.115,
  fuelCapacity: 100,
};

export const CAMERA = {
  // Chase camera: plane sits this far from the left edge, lookahead by speed.
  lead: 0.62,
  offsetXPct: 0.34,
  offsetYPct: 0.46,
  smooth: 0.14,
  // Cockpit camera look-ahead is shorter.
  cockpitLead: 0.35,
};

export const SCREENS = {
  TITLE: 'title',
  BRIEFING: 'briefing',
  PLAY: 'play',
  LANDED: 'landed',
  CRASHED: 'crashed',
};

export const STEP = 1 / 120;

export const FIELD = {
  width: 1280,
  height: 720,
};
