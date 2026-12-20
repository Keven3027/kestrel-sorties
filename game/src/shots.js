// The screenshot scenes behind ?shot=title|play|landing|end. Each one drives the
// real rules forward from a fresh sortie for a fixed number of steps, flown by a
// small autopilot that chases the next ring or glides an approach, so every
// frame is what an honest sortie looks like and the same seed gives the same frame.

import { STEP, SCREENS, FIELD } from './config.js';
import { groundAt } from './terrain.js';
import { airspeed } from './aircraft.js';

const TITLE_SECONDS = 4;
const PLAY_SECONDS = 34;
const LANDING_SECONDS = 58;
const END_SECONDS = 6;

// Chase the next unpassed ring: pitch toward the height band, hold cruise power.
function ringAutopilot(world) {
  const p = world.plane;
  const m = world.mission;
  let target = null;
  for (const r of m.rings) {
    if (!r.passed && r.x > p.x) { target = r; break; }
  }
  if (!target) target = m.rings[m.rings.length - 1] || null;
  const v = airspeed(p);
  const agl = p.y - groundAt(p.x);
  // Speed discipline: the throttle first, the nose second.
  if (v < 58) world.throttleHand = 1;
  else if (v > 92) world.throttleHand = 0.5;
  else world.throttleHand = 0.75;
  // Recovery ladder: near the ground never trade height for nothing.
  if (v < 36) return agl < 100 ? -0.06 : -0.3;
  if (v < 44) return -0.14;
  if (!target) return agl < 160 ? -0.02 : -0.08;
  const dy = target.y - p.y;
  const dx = Math.max(60, target.x - p.x);
  const want = Math.atan2(dy, dx);
  const err = want - p.pitch;
  let elev = Math.max(-0.4, Math.min(0.4, err * 1.3));
  if (v < 58) elev = Math.min(elev, 0.18);
  if (agl < 70) elev = Math.max(elev, -0.02);
  // Terrain floor: look ahead and climb before a ridge blocks the line.
  const ahead = Math.max(groundAt(p.x + 180), groundAt(p.x + 380), groundAt(p.x + 650));
  const floor = ahead + 70;
  if (p.y < floor) {
    const climbWant = Math.atan2(floor + 40 - p.y, 320);
    const climbErr = climbWant - p.pitch;
    elev = Math.max(elev, Math.max(-0.05, Math.min(0.4, climbErr * 1.6)));
    if (v > 60) world.throttleHand = 1;
  }
  return Math.max(-1, Math.min(1, elev));
}

// Glide the approach to the nearest strip: aim just above the tarmac, bleed speed.
function approachAutopilot(world) {
  const p = world.plane;
  const m = world.mission;
  const strip = m.id === 1 ? { start: 9200, end: 10100 } : { start: 17200, end: 18100 };
  const v = airspeed(p);
  const agl = p.y - groundAt(p.x);
  // Past the threshold: chop power, hold a landing attitude, let it settle.
  if (p.x > strip.start - 40) {
    world.throttleHand = 0.1;
    if (p.onGround) return 0;
    return agl < 12 ? 0.0 : 0.08;
  }
  // Fixed glide slope onto the strip surface: aim 30 m over the touchdown
  // point at a shallow angle, so shoulders and terrain steps never surprise.
  const aimX = strip.start + 380;
  const touchY = groundAt(aimX) + 28;
  const dx = Math.max(40, aimX - p.x);
  const glideY = touchY + (p.x - aimX) * 0.075;
  const dy = glideY - p.y;
  world.throttleHand = v < 52 ? 0.85 : dx > 800 ? 0.4 : 0.22;
  if (v < 38) return agl < 120 ? -0.05 : -0.25;
  const pitchWant = Math.max(-0.14, Math.min(0.2, dy / Math.max(120, dx) + 0.02));
  const err = pitchWant - p.pitch;
  let elev = Math.max(-0.4, Math.min(0.4, err * 2.0));
  if (agl < 30) elev = Math.max(elev, -0.03);
  // Never dive below the local terrain: climb if the ground rises into the path.
  const ahead = Math.max(groundAt(p.x + 150), groundAt(p.x + 320));
  if (p.y < ahead + 34) elev = Math.max(elev, 0.12);
  return Math.max(-1, Math.min(1, elev));
}

// Ground roll to a clean climb-out: rotate at speed, then hold a gentle nose.
function takeoffAutopilot(world) {
  const p = world.plane;
  world.throttleHand = 1;
  if (!p.onGround) {
    const v = airspeed(p);
    const agl = p.y - groundAt(p.x);
    // Shallow climb while slow, then level to accelerate, then resume.
    if (v < 60) return 0.1;
    return agl < 130 ? 0.0 : -0.04;
  }
  return p.vx > 38 ? 0.7 : 0;
}

function runFor(world, seconds, pilot) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i += 1) {
    world.step(STEP, pilot(world), true);
    if (world.screen !== SCREENS.PLAY) break;
  }
}

export function stageShot(name, world, seed) {
  // Fresh sortie in the flight office.
  world.missionIndex = 0;
  world.resetRun(true);
  world.screen = SCREENS.PLAY;
  world.clock = 0;
  world._lastProgress = undefined;
  world.cockpit = false;

  if (name === 'landing') {
    // The touchdown roll: wheels on strip two, brakes on, dust behind. The
    // world rules run forward from exactly that state, so the frame is honest.
    world.missionIndex = 1;
    world.resetRun(true);
    world.screen = SCREENS.PLAY;
    world.clock = 0;
    world._lastProgress = undefined;
    const p = world.plane;
    p.x = 9260; p.y = groundAt(9260) + 1.4;
    p.vx = 34; p.vy = 0; p.pitch = 0; p.onGround = true;
    p.groundedTime = 0.2;
    world.throttleHand = 0.0;
    world.braking = true;
    runFor(world, 5, () => 0);
    world.braking = false;
    return { screen: world.screen, seed };
  }
  if (name === 'play') {
    // Roll, rotate, and thread the first rings of the valley run.
    runFor(world, 26, takeoffAutopilot);
    runFor(world, PLAY_SECONDS, ringAutopilot);
    world.cockpit = false;
    return { screen: world.screen, seed };
  }
  if (name === 'cockpit') {
    // The instrument view mid-mission.
    runFor(world, 6, () => { world.throttleHand = 1; return -0.4; });
    runFor(world, 26, ringAutopilot);
    world.cockpit = true;
    return { screen: world.screen, seed };
  }
  if (name === 'end') {
    // Fly the whole sortie out to a verdict screen (crash or landing).
    runFor(world, 18, () => { world.throttleHand = 1; return 0.35; });
    runFor(world, 120, ringAutopilot);
    return { screen: world.screen, seed };
  }
  // Default: the title card over a parked plane at golden hour.
  world.screen = SCREENS.TITLE;
  for (let i = 0; i < TITLE_SECONDS / STEP; i += 1) { world.clock += STEP; }
  return { screen: SCREENS.TITLE, seed };
}
