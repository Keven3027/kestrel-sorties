// Per-sortie telemetry: G loads, climb performance, touchdown quality, distance.
// Values are fed in by the engine via small record* calls; summary() formats them.

function gradeFromTouch(vy, speed) {
  if (vy < 1.2 && speed < 62) return 'BUTTER';
  if (vy < 2.6 && speed < 74) return 'SMOOTH';
  if (vy < 4.5) return 'FIRM';
  return 'HARD';
}

export function newStats() {
  let maxG = 0;
  let overloadTime = 0; // seconds spent above G > 3
  let maxClimb = 0; // best vy, m/s
  let touchVy = null;
  let touchSpeed = null;
  let distance = 0; // metres flown, fed as dx chunks

  return {
    recordG(g) {
      const v = typeof g === 'number' && isFinite(g) ? Math.abs(g) : 0;
      if (v > maxG) maxG = v;
    },
    recordOverload(dt) {
      overloadTime += typeof dt === 'number' && dt > 0 ? dt : 0;
    },
    recordClimbRate(vy) {
      const v = typeof vy === 'number' && isFinite(vy) ? vy : 0;
      if (v > maxClimb) maxClimb = v;
    },
    recordTouch(vy, speed) {
      // First contact defines the touchdown; later calls (e.g. the stop
      // check) only fill in when no contact event was seen.
      if (touchVy !== null) return;
      touchVy = Math.abs(typeof vy === 'number' && isFinite(vy) ? vy : 0);
      touchSpeed = Math.abs(typeof speed === 'number' && isFinite(speed) ? speed : 0);
    },
    recordDistance(dx) {
      if (typeof dx === 'number' && isFinite(dx)) distance += Math.abs(dx);
    },
    summary() {
      const lines = [];
      lines.push('MAX G ' + maxG.toFixed(1));
      lines.push('G>3 TIME ' + overloadTime.toFixed(1) + 'S');
      lines.push('BEST CLIMB ' + maxClimb.toFixed(0) + ' M/S');
      if (distance > 0) {
        lines.push('DISTANCE ' + (distance / 1000).toFixed(1) + ' KM');
      }
      if (touchVy !== null) {
        lines.push('TOUCHDOWN ' + touchVy.toFixed(1) + ' M/S @ ' + Math.round(touchSpeed) + ' M/S');
      }
      const grade = touchVy === null ? '—' : gradeFromTouch(touchVy, touchSpeed);
      return { lines, grade };
    },
  };
}
