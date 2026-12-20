// One-line contextual coaching for new pilots, derived purely from world state.
// currentHint(world) returns a string or null; null means "say nothing".

const HINTS = {
  roll: {
    text: 'HOLD FULL THROTTLE — PULL BACK PAST 38 M/S',
    detail: 'Rotate gently once you pass rotation speed; climbing too early bleeds speed.',
  },
  climb: {
    text: 'EASE INTO THE CLIMB — KEEP THE NOSE STEADY',
    detail: 'Small pitch corrections win. Let the altimeter settle before chasing a heading.',
  },
  slow: {
    text: 'SPEED LOW — NOSE DOWN, THROTTLE UP',
    detail: 'Trading altitude for airspeed is fine; stalling is not. Watch the G meter.',
  },
  cruise: {
    text: 'CRUISE SET — SCAN ALTITUDE AND HEADING',
    detail: 'Trim the nose, breathe, and start planning your descent toward the strip.',
  },
  descent: {
    text: 'SET UP FINAL — SHALLOW APPROACH',
    detail: 'Aim to cross the threshold low and slow, wings level, throttle ready.',
  },
};

function fmt(w) {
  return w && w.plane ? w.plane : null;
}

export function currentHint(world) {
  if (!world) return null;
  const screen = world.screen;
  if (screen !== 'play') return null; // landed / crashed / title / briefing: silent
  const plane = fmt(world);
  if (!plane) return null;

  const airTime = typeof plane.airTime === 'number' ? plane.airTime : 0;
  const speed = Math.hypot(plane.vx || 0, plane.vy || 0);

  if (plane.onGround) {
    // Ground roll until rotation speed.
    if (speed < 38) return HINTS.roll.text;
    return null;
  }

  if (airTime < 6) return HINTS.climb.text;

  if (speed < 45) return HINTS.slow.text;

  // Very light guidance so the line is never empty mid-flight.
  const alt = typeof plane.altitude === 'number' ? plane.altitude : plane.y || 0;
  if (alt > 900) return HINTS.descent.text;
  return HINTS.cruise.text;
}

// Longer companion copy, used if a caller wants the two-line version.
export function currentHintDetail(world) {
  const plane = fmt(world);
  if (!plane) return null;
  const speed = Math.hypot(plane.vx || 0, plane.vy || 0);
  const airTime = typeof plane.airTime === 'number' ? plane.airTime : 0;
  if (world.screen !== 'play') return null;
  if (plane.onGround && speed < 38) return HINTS.roll.detail;
  if (!plane.onGround && airTime < 6) return HINTS.climb.detail;
  if (!plane.onGround && speed < 45) return HINTS.slow.detail;
  return null;
}
