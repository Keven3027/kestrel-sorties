// The instrument panel: round airspeed and altitude gauges, a heading tape,
// throttle and fuel bars, vertical speed and a warning lamp row — drawn to read
// like a bush plane's six-pack in golden light, amber characters on smoked
// glass. The panel is the same in both cameras; the cockpit adds the pitch ladder.

import { FLIGHT } from './config.js';

const GLASS = 'rgba(16,18,24,0.72)';
const FACE = '#0d0f15';
const AMBER = '#ffb54d';
const AMBER_DIM = 'rgba(255,181,77,0.45)';
const GREEN = '#7ce38b';
const RED = '#ff6a5e';
const WHITE = '#f2e9d8';
const NEEDLE = '#ff8f3d';

function roundGauge(ctx, cx, cy, r, label, value, vmin, vmax, unit, redline) {
  ctx.save();
  // Bezel and glass
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = GLASS; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#3a3428'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r - 5, 0, Math.PI * 2);
  ctx.fillStyle = FACE; ctx.fill();

  // Scale from 210° to -30° (aviation style: low on the left, high on the right).
  const a0 = Math.PI * 1.17, a1 = Math.PI * -0.17;
  const ticks = 10;
  ctx.lineWidth = 1.4;
  for (let i = 0; i <= ticks; i += 1) {
    const t = i / ticks;
    const ang = a0 + (a1 - a0) * t;
    const big = i % 2 === 0;
    const len = big ? r * 0.16 : r * 0.08;
    ctx.strokeStyle = big ? AMBER_DIM : 'rgba(255,181,77,0.25)';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * (r - 8), cy - Math.sin(ang) * (r - 8));
    ctx.lineTo(cx + Math.cos(ang) * (r - 8 - len), cy - Math.sin(ang) * (r - 8 - len));
    ctx.stroke();
    if (big) {
      const val = vmin + (vmax - vmin) * t;
      ctx.fillStyle = AMBER_DIM;
      ctx.font = `9px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(String(Math.round(val)), cx + Math.cos(ang) * (r - 24), cy - Math.sin(ang) * (r - 24) + 3);
    }
  }
  // Red arc if the gauge has a redline.
  if (redline !== undefined) {
    const t = (redline - vmin) / (vmax - vmin);
    if (t > 0 && t <= 1) {
      const ang = a0 + (a1 - a0) * t;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 8, -ang, -a1, false);
      ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.stroke();
    }
  }

  // Needle.
  const tv = Math.max(0, Math.min(1, (value - vmin) / (vmax - vmin)));
  const ang = a0 + (a1 - a0) * tv;
  ctx.strokeStyle = NEEDLE; ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(ang) * r * 0.16, cy + Math.sin(ang) * r * 0.16);
  ctx.lineTo(cx + Math.cos(ang) * (r - 12), cy - Math.sin(ang) * (r - 12));
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = '#2a2620'; ctx.fill(); ctx.strokeStyle = '#584d38'; ctx.lineWidth = 1; ctx.stroke();

  // Label.
  ctx.fillStyle = AMBER;
  ctx.font = `bold 10px ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.fillStyle = WHITE;
  ctx.font = `bold 12px ui-monospace, monospace`;
  ctx.fillText(`${Math.round(value)}${unit || ''}`, cx, cy + r * 0.34);
  ctx.restore();
}

function bar(ctx, x, y, w, h, frac, label, value, color) {
  ctx.save();
  ctx.fillStyle = GLASS;
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  ctx.strokeStyle = '#3a3428'; ctx.lineWidth = 2;
  ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
  ctx.fillStyle = FACE;
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = color || AMBER;
  ctx.fillRect(x, y + h * (1 - frac), w, h * frac);
  // Tick marks
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  for (let i = 1; i < 4; i += 1) {
    const yy = y + (h * i) / 4;
    ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke();
  }
  ctx.fillStyle = AMBER;
  ctx.font = '9px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = WHITE;
  ctx.fillText(value, x + w, y - 8);
  ctx.restore();
}

export function drawHud(ctx, view, plane, mission, clock) {
  const W = view.width, H = view.height;
  const speed = Math.hypot(plane.vx, plane.vy);
  const alt = plane.y - 0; // metres above sea datum
  const agl = plane.y - (plane.groundRef || 0);
  const vs = plane.vy;
  const heading = ((Math.atan2(plane.vy, plane.vx) * 180 / Math.PI + 360) % 360);
  const course = Math.round((plane.vx >= 0 ? 90 + plane.pitch * 57 : 270) % 360);

  ctx.save();
  ctx.font = '11px ui-monospace, monospace';

  // -- Heading tape, top centre.
  const tapeW = 340, tapeX = W / 2 - tapeW / 2, tapeY = 26;
  ctx.fillStyle = GLASS;
  ctx.fillRect(tapeX, tapeY - 12, tapeW, 40);
  ctx.strokeStyle = '#3a3428'; ctx.lineWidth = 1.6;
  ctx.strokeRect(tapeX, tapeY - 12, tapeW, 40);
  const deg = ((plane.pitch * 57.3) % 30 + 30) % 30;
  const span = 60;
  for (let d = -span / 2; d <= span / 2; d += 5) {
    const rel = d + deg;
    const x = tapeX + tapeW / 2 + (d / span) * tapeW;
    const major = ((rel % 30) + 30) % 30 < 0.5 || Math.abs(rel % 30 - 30) < 0.5;
    ctx.strokeStyle = major ? AMBER : AMBER_DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x, tapeY + 6); ctx.lineTo(x, tapeY + (major ? 18 : 12)); ctx.stroke();
    if (major) {
      ctx.fillStyle = AMBER_DIM;
      ctx.textAlign = 'center';
      ctx.fillText(String(Math.round(((course + d) % 360 + 360) % 360)).padStart(3, '0'), x, tapeY + 2);
    }
  }
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(W / 2, tapeY + 30);
  ctx.lineTo(W / 2 - 5, tapeY + 24);
  ctx.lineTo(W / 2 + 5, tapeY + 24);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = WHITE;
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText(`HDG ${String(Math.round(course)).padStart(3, '0')}°`, W / 2, tapeY + 52);

  // -- Gauges, bottom corners.
  roundGauge(ctx, 96, H - 118, 62, 'AIRSPD', speed, 0, 140, '', FLIGHT.vne);
  roundGauge(ctx, W - 96, H - 118, 62, 'ALT', alt, 0, 1200, 'm');

  // -- Vertical speed and G, right stack above the altimeter.
  bar(ctx, W - 178, H - 238, 26, 64, Math.max(0, Math.min(1, (vs + 20) / 40)), 'V/S', `${vs >= 0 ? '+' : ''}${Math.round(vs)}`, vs < -8 ? RED : GREEN);
  bar(ctx, W - 138, H - 238, 26, 64, Math.min(1, plane.gForce / 5), 'G', plane.gForce.toFixed(1), plane.gForce > 4.5 ? RED : AMBER);

  // -- Throttle and fuel, left stack above the airspeed gauge.
  bar(ctx, 52, H - 238, 26, 64, plane.throttle, 'THR', `${Math.round(plane.throttle * 100)}%`, AMBER);
  bar(ctx, 92, H - 238, 26, 64, plane.fuel / FLIGHT.fuelCapacity, 'FUEL', `${Math.round(plane.fuel)}`, plane.fuel < 18 ? RED : GREEN);

  // -- Airframe damage strip under the heading tape.
  const dx = W / 2 - 110, dy = H - 46, dw = 220;
  bar(ctx, dx, dy, dw, 10, plane.damage / 100, 'AIRFRAME', plane.damage < 1 ? 'OK' : `${Math.round(plane.damage)}%`, plane.damage > 40 ? RED : plane.damage > 15 ? '#ffca66' : GREEN);

  // -- Mission tracker, top left.
  const prog = view.missionProgress || { done: 0, total: 1, label: '' };
  ctx.textAlign = 'left';
  ctx.fillStyle = GLASS;
  ctx.fillRect(22, 22, 268, 76);
  ctx.strokeStyle = '#3a3428'; ctx.strokeRect(22, 22, 268, 76);
  ctx.fillStyle = AMBER;
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.fillText(mission ? mission.name : '', 34, 42);
  ctx.fillStyle = WHITE;
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText(prog.label, 34, 60);
  ctx.fillStyle = AMBER_DIM;
  const remain = Math.max(0, (mission ? mission.timeLimit : 0) - clock);
  ctx.fillText(`T-${Math.floor(remain / 60)}:${String(Math.floor(remain % 60)).padStart(2, '0')}   WIND ${view.windLabel || 'CALM'}`, 34, 78);

  // -- Warning lamps, top right.
  const lamps = [
    { on: plane.stalled, text: 'STALL', color: RED },
    { on: plane.fuel < 15, text: 'FUEL', color: '#ffca66' },
    { on: plane.damage > 30, text: 'DMG', color: '#ffca66' },
    { on: speed > FLIGHT.vne, text: 'OVERSPD', color: RED },
    { on: agl < 40 && vs < -6 && !plane.onGround, text: 'TERRAIN', color: RED },
  ];
  let lx = W - 30;
  ctx.textAlign = 'right';
  for (const lamp of lamps) {
    if (!lamp.on) continue;
    ctx.fillStyle = lamp.color;
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText(`▸ ${lamp.text}`, lx, 64);
    lx -= 84;
  }

  // -- Takeoff hint for a fresh pilot: on the ground, power on, not yet at
  // rotation speed. A gentle pulse so it catches the eye without shouting.
  if (plane.onGround && plane.throttle > 0.25 && speed < FLIGHT.rotateSpeed) {
    ctx.save();
    ctx.globalAlpha = 0.7 + 0.3 * Math.sin(clock * 4);
    ctx.fillStyle = AMBER;
    ctx.font = 'bold 15px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`FULL THROTTLE — PULL BACK AT ${Math.round(FLIGHT.rotateSpeed)} M/S`, W / 2, H * 0.56);
    ctx.restore();
  }

  // -- Camera mode + hints, very bottom.
  ctx.fillStyle = AMBER_DIM;
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(view.cameraLabel, W / 2, H - 8);
  ctx.restore();
}

// The cockpit overlay: pitch ladder, centre reticle, canopy frame corners.
export function drawCockpit(ctx, view, plane) {
  const W = view.width, H = view.height;
  ctx.save();
  // Canopy frame: dark corners with rivets.
  ctx.fillStyle = 'rgba(24,20,16,0.9)';
  const c = 46;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(c * 2.6, 0); ctx.lineTo(0, c * 1.7); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, 0); ctx.lineTo(W - c * 2.6, 0); ctx.lineTo(W, c * 1.7); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(c * 2.2, H); ctx.lineTo(0, H - c * 1.3); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, H); ctx.lineTo(W - c * 2.2, H); ctx.lineTo(W, H - c * 1.3); ctx.fill();

  // Pitch ladder centred on the flight path.
  const fpaDeg = Math.atan2(plane.vy, Math.abs(plane.vx)) * 57.3;
  const pitchDeg = plane.pitch * 57.3;
  const cy = H * 0.44;
  const step = 34;
  ctx.strokeStyle = 'rgba(242,233,216,0.85)';
  ctx.lineWidth = 1.6;
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'left';
  for (let d = -40; d <= 40; d += 10) {
    const y = cy + (pitchDeg - fpaDeg - d) * 3.4;
    if (y < 60 || y > H - 60) continue;
    const w = d === 0 ? 90 : 56;
    ctx.beginPath();
    ctx.moveTo(W / 2 - w, y); ctx.lineTo(W / 2 - 14, y);
    ctx.moveTo(W / 2 + 14, y); ctx.lineTo(W / 2 + w, y);
    if (d !== 0) {
      ctx.moveTo(W / 2 - w, y); ctx.lineTo(W / 2 - w, y + (d > 0 ? 7 : -7));
      ctx.moveTo(W / 2 + w, y); ctx.lineTo(W / 2 + w, y + (d > 0 ? 7 : -7));
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(242,233,216,0.6)';
    ctx.fillText(String(d), W / 2 + w + 5, y + 3);
  }
  // Reticle.
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 12, cy); ctx.lineTo(W / 2 - 4, cy);
  ctx.moveTo(W / 2 + 4, cy); ctx.lineTo(W / 2 + 12, cy);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, cy, 2, 0, Math.PI * 2);
  ctx.fillStyle = AMBER; ctx.fill();
  ctx.restore();
}
