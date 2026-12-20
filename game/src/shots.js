// The screenshot scenes behind ?shot=title|play|cockpit|landing|end. Each one
// drives the real rules forward from a fresh sortie for a fixed number of
// steps, flown by a small autopilot, so every frame is what an honest sortie
// looks like and the same seed gives the same frame. No scene paints anything
// itself: they only position the world and let World.draw do the work.

import { STEP, SCREENS, FIELD } from './config.js';
import { groundAt } from './terrain.js';
import { airspeed } from './aircraft.js';

const TITLE_SECONDS = 4;
const PLAY_SECONDS = 34;
const LANDING_SECONDS = 58;
const END_SECONDS = 6;

// ---- Autopilots --------------------------------------------------------------
//
// All three are built around the same speed discipline: below the white band
// the priority is energy (nose down, power up), above it the priority is the
// flight path. Elevator return is clamped to [-1, 1] before it reaches the
// physics step; throttle is written straight onto world.throttleHand.

// Cruise to the rings. The three speed bands shape the elevator authority:
//   below 36 m/s — near-stall recovery: level or dive (the ground floor decides
//     how much dive is safe), never trade height for nothing;
//   36–44 m/s — gentle nose-down to accelerate, no chasing of the ring line;
//   above 44 m/s — normal pursuit: pitch toward the ring, capped while still
//     slow (58) and floor-checked against the terrain ahead.
function ringAutopilot(world) {
  const p = world.plane;
  const m = world.mission;
  // First unpassed ring ahead; fall back to the last ring so the return leg
  // still aims somewhere sensible.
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

// Glide the approach to the nearest strip. Three speed bands again, in the
// opposite order from cruise: fast and high bleeds with idle (0.22–0.4),
// 38–52 m/s rides the glide slope, below 38 m/s the recovery ladder takes
// over — same rule as cruise, because a slow approach dives first too.
function approachAutopilot(world) {
  const p = world.plane;
  const m = world.mission;
  // The strips the freight sorties end on, in x order matching mission id.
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

// Ground roll to a clean climb-out. Speed bands: rotate at 38 (the physics
// step refuses earlier), hold 0.1 pitch under 60 m/s so the climb stays
// shallow while slow, then level to accelerate until 130 m of height buys
// back freedom before the ring pilot takes over.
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

// ---- Scene runners -----------------------------------------------------------

// Advance the world `seconds` of fixed steps through `pilot`, stopping early
// if the rules leave PLAY (crash or verdict) so the frame stays honest.
function runFor(world, seconds, pilot) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i += 1) {
    world.step(STEP, pilot(world), true);
    if (world.screen !== SCREENS.PLAY) break;
  }
}

// Every scene starts from the same fresh sortie in the flight office.
function freshSortie(world) {
  world.missionIndex = 0;
  world.resetRun(true);
  world.screen = SCREENS.PLAY;
  world.clock = 0;
  world._lastProgress = undefined;
  world.cockpit = false;
}

// One scene function per ?shot= value, table-dispatched by stageShot.
const SCENES = {
  play: scenePlay,
  cockpit: sceneCockpit,
  landing: sceneLanding,
  end: sceneEnd,
  title: sceneTitle,
};

// Roll, rotate, and thread the first rings of the valley run.
function scenePlay(world, seed) {
  runFor(world, 26, takeoffAutopilot);
  runFor(world, PLAY_SECONDS, ringAutopilot);
  world.cockpit = false;
  return { screen: world.screen, seed };
}

// The instrument view mid-mission: a short full-power climb to gain the
// height the cockpit framing wants, then cruise on the ring autopilot.
function sceneCockpit(world, seed) {
  runFor(world, 6, () => { world.throttleHand = 1; return -0.4; });
  runFor(world, 26, ringAutopilot);
  world.cockpit = true;
  return { screen: world.screen, seed };
}

// The touchdown roll: wheels on strip two, brakes on, dust behind. The world
// rules run forward from exactly that state, so the frame is honest.
function sceneLanding(world, seed) {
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
  // Brake long enough for the roll to reach the stop-and-verdict check.
  runFor(world, 10, () => 0);
  world.braking = false;
  return { screen: world.screen, seed };
}

// Fly the whole sortie out to a verdict screen (crash or landing).
function sceneEnd(world, seed) {
  runFor(world, 18, () => { world.throttleHand = 1; return 0.35; });
  runFor(world, 120, ringAutopilot);
  return { screen: world.screen, seed };
}

// The title card over a parked plane at golden hour; only the clock ticks so
// the scene stays still apart from whatever drifts with time.
function sceneTitle(world, seed) {
  world.screen = SCREENS.TITLE;
  for (let i = 0; i < TITLE_SECONDS / STEP; i += 1) { world.clock += STEP; }
  return { screen: SCREENS.TITLE, seed };
}

export function stageShot(name, world, seed) {
  freshSortie(world);
  const scene = SCENES[name] || sceneTitle;
  return scene(world, seed);
}
