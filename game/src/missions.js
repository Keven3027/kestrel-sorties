// Sorties: what the pilot is asked to do, and how the game scores it. Three
// mission shapes — ring runs, a timed cargo hop, and a low-level rescue sweep —
// each ending with a landing back on a strip, because a sortie ends when the
// wheels stop, not when the last target falls.

import { WORLD } from './config.js';
import { groundAt } from './terrain.js';

const RING_GAP = 250;

export function buildMission(missionId, seed) {
  const rngSeed = seed * 31 + missionId * 977;
  if (missionId === 0) {
    // Ring run: a rising then descending chain through the first valley.
    const rings = [];
    let x = WORLD.runway.start + WORLD.runway.length + 260;
    let y = groundAt(x) + 120;
    for (let i = 0; i < 9; i += 1) {
      rings.push({ x, y, r: 26, passed: false });
      x += RING_GAP + (i % 3) * 40;
      const g = groundAt(x + RING_GAP);
      y = Math.max(g + 70, Math.min(g + 280, y + (i < 4 ? 48 : -44)));
    }
    return {
      id: 0, name: 'VALLEY RING RUN',
      brief: 'Thread every ring over Gold creek valley, then bring her home to strip one.',
      rings, target: null, timeLimit: 260,
    };
  }
  if (missionId === 1) {
    // Cargo hop: cross the range, drop over the homestead, land on strip two.
    const targetX = 12800;
    const rings = [];
    let x = WORLD.runway.start + WORLD.runway.length + 200;
    let y = groundAt(x) + 180;
    for (let i = 0; i < 6; i += 1) {
      rings.push({ x, y, r: 30, passed: false });
      x += 460; y = groundAt(x) + 150 + i * 24;
    }
    return {
      id: 1, name: 'HIGH RANGE FREIGHT',
      brief: 'Climb the pass with the crate, drop it over the homestead marker, land at strip two.',
      rings, target: { x: targetX, y: groundAt(targetX) + 40, kind: 'drop' }, timeLimit: 300,
    };
  }
  // Rescue sweep: hug the terrain past three beacon sites, then land long.
  const sites = [];
  for (let i = 0; i < 3; i += 1) {
    const x = 5400 + i * 3100;
    sites.push({ x, y: groundAt(x), found: false });
  }
  return {
    id: 2, name: 'CREEK RESCUE SWEEP',
    brief: 'Sweep low over three creek beacons below 60 metres, then put her down on strip three.',
    rings: [], sites, target: null, timeLimit: 340,
  };
}

export function missionProgress(mission, plane) {
  let done = 0, total = 0;
  if (mission.id === 2) {
    total = mission.sites.length;
    for (const s of mission.sites) {
      if (!s.found && Math.abs(plane.x - s.x) < 70 && altitudeOk(plane, s)) {
        s.found = true;
      }
      if (s.found) done += 1;
    }
    return { done, total, landed: true };
  }
  total = mission.rings.length + (mission.target ? 1 : 0);
  for (const r of mission.rings) {
    if (!r.passed && Math.abs(plane.x - r.x) < 24 && Math.abs(plane.y - r.y) < r.r) {
      r.passed = true;
    }
    if (r.passed) done += 1;
  }
  if (mission.target && mission.target.kind === 'drop') {
    const t = mission.target;
    if (!t.done && Math.abs(plane.x - t.x) < 60 && plane.y - groundAt(plane.x) < 150) t.done = true;
    if (t.done) done += 1;
  }
  return { done, total, landed: true };
}

function altitudeOk(plane, site) {
  return plane.y - site.y < 60;
}

// The landing leg: score a touchdown on any strip after the mission work is done.
export function landingVerdict(plane, onStrip) {
  if (!onStrip) return { ok: false, note: 'OFF-FIELD', grade: 'D' };
  const vy = Math.abs(plane.vy);
  const speed = Math.hypot(plane.vx, plane.vy);
  const damage = plane.damage;
  if (damage === 0 && vy < 3.4 && speed < 60) return { ok: true, note: 'FEATHER TOUCH', grade: 'A' };
  if (vy < 5.5 && damage < 12) return { ok: true, note: 'SMOOTH', grade: 'A' };
  if (vy < 7 && damage < 30) return { ok: true, note: 'FIRM', grade: 'B' };
  if (damage < 55) return { ok: true, note: 'HARD — INSPECTION DUE', grade: 'C' };
  return { ok: true, note: 'PANELS CRACKED', grade: 'C' };
}
