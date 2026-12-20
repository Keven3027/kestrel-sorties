// The airplane: a simplified longitudinal flight model (thrust, lift with a
// stall, drag, gravity), wheel contact with the strips, structural damage, and
// the paint job — a taildragger bush plane drawn in code, prop disc included.
//
// Angles are radians, speeds metres per second, world y grows upward. The
// angle of attack is the difference between where the nose points (pitch) and
// where the plane actually travels (flight path angle): everything about lift
// and stall follows from that single subtraction. The `world` argument carries
// the pilot's left hand (throttleHand, braking) — this file never imports the
// world module, because the world imports this one.

import { FLIGHT, WORLD } from './config.js';
import { groundAt, slopeAt, isOverRunway } from './terrain.js';

export function freshPlane() {
  return {
    x: WORLD.runway.start + 60,
    y: groundAt(WORLD.runway.start + 60) + 1.4,
    vx: 0, vy: 0,
    pitch: 0,
    pitchRate: 0,
    throttle: 0,
    onGround: true,
    wheelsRolling: 0,
    fuel: FLIGHT.fuelCapacity,
    damage: 0,
    destroyed: false,
    propAngle: 0,
    gForce: 1,
    stalled: false,
    stallTimer: 0,
    groundedTime: 0,
    airTime: 0,
  };
}

export function airspeed(p) { return Math.hypot(p.vx, p.vy); }
export function flightPath(p) { return Math.atan2(p.vy, Math.max(1e-6, p.vx)); }
export function altitude(p) { return p.y - groundAt(p.x); }

// Lift curve of the wing, cl = f(angle of attack), in three pieces:
//
//   · linear regime — a straight lift slope (CL rises with aoa); the 14.5 is
//     the slope × reference scale folded together so callers can use cl·v²
//     directly as lift.
//   · past stallAoA — the wing lets go: CL drops to stallLift and decays
//     further as aoa deepens (floored at 25% so lift never reverses). This is
//     the stall fallback: raising the nose past the critical angle *loses*
//     lift instead of gaining it.
//   · negative aoa beyond -0.9·stallAoA — the inverted mirror, a weaker
//     negative lift so pushing over hard also bleeds lift.
function liftCoefficient(aoa) {
  const s = FLIGHT.stallAoA;
  if (aoa > s) return FLIGHT.stallLift * Math.max(0.25, 1 - (aoa - s) * 2.2);
  if (aoa < -s * 0.9) return -0.5 * Math.max(0.3, 1 - Math.abs(aoa + s * 0.9) * 2.0);
  return FLIGHT.liftSlope * aoa * 14.5;
}

// Drag budget, all scaled by v² so it dies off quickly as the plane slows:
//   drag0 · v²            — parasite drag (form + skin friction);
//   inducedDrag · cl² · v² — the price of making lift, growing with the
//     square of CL: slow flight needs a big aoa, so drag balloons exactly
//     when the wing is near stall; the 0.24 folds wing geometry into it;
//   |elevator| · 2.2      — control deflection, a flat trim penalty.
function drag(v, cl, elevator) {
  return FLIGHT.drag0 * v * v + FLIGHT.inducedDrag * cl * cl * v * v * 0.24 + Math.abs(elevator) * 2.2;
}

// One physics step. `elevator` in [-1, 1], `world` carries the throttle hand
// and brake state, dt in seconds. Returns events the world reacts to
// (touchdown hard/soft, crash, stall warning).
export function step(p, elevator, dt, world) {
  const events = { touchdown: 0, crash: false, stallWarn: false };
  if (p.destroyed) return events;

  // Throttle lever eases toward the pilot's hand.
  p.throttle += (world.throttleHand - p.throttle) * Math.min(1, dt * 2.4);
  p.throttle = Math.max(0, Math.min(1, p.throttle));

  // Fuel: burn scales with the lever; empty means the engine quits.
  const burn = p.throttle < 0.25 ? FLIGHT.burnIdle : p.throttle < 0.75 ? FLIGHT.burnCruise : FLIGHT.burnFull;
  p.fuel = Math.max(0, p.fuel - burn * dt);
  const thrust = p.fuel > 0 ? p.throttle * FLIGHT.maxThrust : 0;

  return p.onGround
    ? groundRoll(p, elevator, dt, thrust, world, events)
    : airborneStep(p, elevator, dt, thrust, world, events);
}

// ---- Wheels on the dirt ------------------------------------------------------

// The ground roll: thrust vs rolling friction and brakes, rotate when the
// elevator pulls up at speed; runway slope nudges acceleration. Lift is
// ignored here — a bush plane either rotates cleanly or stays planted.
function groundRoll(p, elevator, dt, thrust, world, events) {
  const slope = slopeAt(p.x);
  const speed = Math.abs(p.vx);
  const braking = world.braking ? FLIGHT.brake : 0;
  const accel = thrust / FLIGHT.mass - FLIGHT.rollFriction * 2.2 - braking - slope * 9.81 * 0.55;
  p.vx += accel * dt;
  // Idling to a stop: snap to zero so the plane never creeps backwards.
  if (p.vx < 0 && speed < 1 && thrust === 0) p.vx = 0;
  p.vy = 0;
  p.y = groundAt(p.x) + 1.4;
  // The nose settles back down unless the elevator is holding it.
  p.pitch *= (1 - dt * 6);
  const canRotate = speed > FLIGHT.rotateSpeed;
  const pulling = elevator > 0.25;
  if (canRotate && pulling) {
    p.onGround = false;
    p.vy = 3.2;
    p.pitch = 0.16;
    p.pitchRate = 0.1;
    events.touchdown = 0;
  }
  p.wheelsRolling = speed;
  p.groundedTime += dt;
  p.airTime = 0;
  p.gForce = 1;
  p.propAngle += (2 + p.throttle * 38) * dt;
  // Roll off a runway end into grass: bumpy drag.
  if (!isOverRunway(p.x) && speed > 4) p.vx -= p.vx * dt * 0.5;
  p.stalled = false;
  return events;
}

// ---- In the air ---------------------------------------------------------------

function airborneStep(p, elevator, dt, thrust, world, events) {
  rotate(p, elevator, dt);
  const forces = integrate(p, elevator, dt, thrust);
  handleStall(p, forces.v, forces.aoa, dt, events);

  // Out of fuel: the prop winds down and glide becomes the whole game.
  if (p.fuel <= 0) p.throttle = Math.max(0, p.throttle - dt * 0.6);

  advance(p, dt);
  touchGround(p, forces.v, world, events);
  wear(p, dt);
  return events;
}

// Elevator authority grows with airspeed (the airfoil needs flow); the rate
// eases toward the commanded one so the nose feels weighted, and the pitch is
// clamped to the airframe's physical range.
function rotate(p, elevator, dt) {
  const eff = 0.4 + 0.6 * Math.min(1, airspeed(p) / 60);
  const target = elevator * FLIGHT.pitchRate * eff;
  p.pitchRate += (target - p.pitchRate) * Math.min(1, dt * 5.5);
  p.pitch += p.pitchRate * dt;
  if (p.pitch > 1.25) p.pitch = 1.25;
  if (p.pitch < -1.0) p.pitch = -1.0;
}

// Force balance along and across the flight path, then integrate velocity.
// Thrust acts along the nose, drag along the flight path, lift perpendicular
// to it, gravity straight down. Returns the values the stall and touchdown
// checks need again (speed, angle of attack).
function integrate(p, elevator, dt, thrust) {
  const v = airspeed(p);
  const fpa = flightPath(p);
  const aoa = p.pitch - fpa;
  const cl = liftCoefficient(aoa);
  const lift = cl * v * v;
  const dragForce = drag(v, cl, elevator);
  const ax = (thrust * Math.cos(p.pitch) - dragForce * Math.cos(fpa) - lift * Math.sin(fpa)) / FLIGHT.mass;
  const ay = (thrust * Math.sin(p.pitch) - dragForce * Math.sin(fpa) + lift * Math.cos(fpa)) / FLIGHT.mass - 9.81;
  p.vx += ax * dt;
  p.vy += ay * dt;
  p.gForce = Math.abs(lift / (FLIGHT.mass * 9.81)) || 1;
  p.airTime += dt;
  p.propAngle += (2 + p.throttle * 44) * dt;
  return { v, aoa };
}

// Stall bookkeeping: below the corner speed with a demanding aoa, the wing
// lets go — vy bleeds extra fast below the stall speed proper, and a nose-down
// couple follows after a short grace window so a fresh stall gives the pilot a
// beat to lower the aoa before the wing bites down.
function handleStall(p, v, aoa, dt, events) {
  const nearStall = v < FLIGHT.stallSpeed + 6 && aoa > FLIGHT.stallAoA * 0.8;
  p.stalled = v < FLIGHT.stallSpeed || nearStall;
  if (p.stalled) {
    p.stallTimer += dt;
    events.stallWarn = true;
    p.vy -= 6.5 * dt * (v < FLIGHT.stallSpeed ? 2.2 : 1);
    if (p.stallTimer > 0.6) p.pitch -= 0.4 * dt;
  } else {
    p.stallTimer = Math.max(0, p.stallTimer - dt * 2);
  }
}

function advance(p, dt) {
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (p.x > WORLD.length) p.x -= WORLD.length;
  if (p.x < 0) p.x += WORLD.length;
}

// Ground contact: terrain or strip. Judge the vertical speed and attitude —
// the same touchdown can be a landing, a hard dented arrival, or a wreck.
function touchGround(p, v, world, events) {
  const g = groundAt(p.x);
  if (p.y > g + 1.4) return;
  const vy = p.vy;
  const onStrip = isOverRunway(p.x);
  const slope = slopeAt(p.x);
  const tooRough = !onStrip && v > 26;
  const flatEnough = Math.abs(p.pitch) < 0.42 && (onStrip || Math.abs(slope) < 0.22);
  if (vy < -FLIGHT.crashVy || tooRough || !flatEnough) {
    p.destroyed = true;
    events.crash = true;
    p.y = g + 1.4;
    return;
  }
  p.onGround = true;
  p.y = g + 1.4;
  p.pitch = Math.atan(slope) * 0.4;
  p.pitchRate = 0;
  p.groundedTime = 0;
  if (vy < -FLIGHT.hardVy) {
    p.damage = Math.min(100, p.damage + Math.round((-vy - FLIGHT.hardVy) * 7));
    events.touchdown = 2;
  } else events.touchdown = 1;
  if (!onStrip) p.vx *= 0.5;
  // Chop the lever after any touchdown so the rollout never re-spins the prop.
  world.throttleHand = Math.min(world.throttleHand, 0.35);
}

// Airframe wear from over-G; a fully dented airframe is a write-off.
function wear(p, dt) {
  if (p.gForce > 4.5) p.damage = Math.min(100, p.damage + (p.gForce - 4.5) * dt * 3.5);
  if (p.damage >= 100) p.destroyed = true;
}
