// The painter. One camera drives everything so the chase and cockpit views
// share a single world pass, in this order:
//
//   sky group    — gradient sky, sun with haze, parallax cloud layer
//   terrain group— two far ridgelines + sea glint, the valley ground,
//                  scenery (trees, huts, spires), the grass strips
//   entity group — mission art (rings / drop target / beacons), particles,
//                  the aircraft itself
//   HUD support  — the cockpit cowl, drawn only when the pilot is inboard
//
// Coordinate systems, once and for all:
//   · world space has y growing UPWARD (sea level 0, ridges positive);
//   · screen space has y growing DOWNWARD (0 at the top of the canvas);
//   · cam.groundY is the horizon anchor: the screen y where the camera's own
//     world height (cam.y) projects. w2s() is the only place that flips the
//     axis, so nothing else in this file should ever negate a y by hand.

import { SKY, FIELD } from './config.js';
import { groundAt, runways, farRidge } from './terrain.js';
import { exhaust, dust, smoke, fire } from './particles.js';
import { airspeed } from './aircraft.js';

// Build the camera that frames the plane: chase keeps it left of centre with
// speed lead; cockpit pins it at the windscreen and looks further ahead.
export function makeCamera(view) {
  return { x: 0, y: 200, scale: 1, groundY: FIELD.height * 0.62, mode: 'chase', view };
}

export function updateCamera(cam, plane, dt, mode) {
  const v = cam.view;
  cam.mode = mode;
  const lead = mode === 'cockpit' ? 320 : (cam.view.lead || 130) + Math.min(140, plane.vx * 0.45);
  const targetX = plane.x + Math.max(60, lead);
  const targetY = plane.y;
  cam.x += (targetX - cam.x) * Math.min(1, dt * 5.2);
  cam.y += (targetY - cam.y) * Math.min(1, dt * 3.4);
  const zoom = mode === 'cockpit' ? 1.9 : 1;
  cam.scale += (zoom - cam.scale) * Math.min(1, dt * 2.2);
  cam.groundY = mode === 'cockpit' ? v.height * 0.5 : v.height * 0.62;
}

// World (wx, wy) → screen pixels. The anchor: the camera's world height sits
// at cam.groundY on screen; everything else is offset from there, flipped so
// higher world y means smaller screen y. Chase frames the plane at 36% width,
// cockpit centres it.
export function w2s(cam, wx, wy) {
  return {
    x: (wx - cam.x) * cam.scale + (cam.mode === 'cockpit' ? cam.view.width / 2 : cam.view.width * 0.36),
    y: cam.groundY - (wy - cam.y) * cam.scale,
  };
}

// ---- Top-level pipeline -----------------------------------------------------

export function render(ctx, cam, world) {
  const v = cam.view;
  const plane = world.plane;
  // Sky group.
  drawSky(ctx, v);
  drawSun(ctx, v);
  drawClouds(ctx, cam, world.clouds, v);
  // Terrain group.
  drawFarRidges(ctx, cam, v);
  drawTerrain(ctx, cam, v);
  drawScenery(ctx, cam, world.scenery);
  drawStrips(ctx, cam, v);
  // Entity group.
  if (world.mission) drawMissionArt(ctx, cam, world);
  drawParticles(ctx, cam, world);
  // In cockpit view the airframe would block the windscreen; keep drawing the
  // wreck even there so a crash is never invisible.
  if (cam.mode !== 'cockpit' && (!plane.destroyed || world.screen === 'crashed')) drawPlane(ctx, cam, plane, world);
  // HUD support.
  if (world.cockpit) drawCowl(ctx, v, plane);
}

// ---- Sky group ---------------------------------------------------------------

function drawSky(ctx, v) {
  const g = ctx.createLinearGradient(0, 0, 0, v.height);
  // Seven stops keep the golden-hour ramp smooth; the extra blends kill the
  // banding the old five-stop gradient showed across the mid sky.
  g.addColorStop(0, SKY.top);
  g.addColorStop(0.26, '#52496e');
  g.addColorStop(0.52, SKY.mid);
  g.addColorStop(0.63, '#b1746a');
  g.addColorStop(0.74, SKY.horizon);
  g.addColorStop(0.82, SKY.haze);
  g.addColorStop(1, SKY.sea);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, v.width, v.height);
}

function drawSun(ctx, v) {
  const sx = v.width * 0.78, sy = v.height * 0.30;
  const halo = ctx.createRadialGradient(sx, sy, 10, sx, sy, 190);
  halo.addColorStop(0, 'rgba(255,214,150,0.55)');
  halo.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sx - 200, sy - 200, 400, 400);
  ctx.beginPath(); ctx.arc(sx, sy, 34, 0, Math.PI * 2);
  ctx.fillStyle = SKY.sun; ctx.fill();
  ctx.beginPath(); ctx.arc(sx, sy, 22, 0, Math.PI * 2);
  ctx.fillStyle = SKY.sunCore; ctx.fill();
}

function drawClouds(ctx, cam, clouds, v) {
  for (const c of clouds) {
    // Clouds drift with a parallax factor: nearer clouds move faster.
    const depth = 0.35 + (c.y - 420) / 520 * 0.5;
    const x = (c.x * depth + cam.x * (1 - depth));
    const s = w2s({ ...cam, x }, c.y);
    if (s.x < -260 || s.x > v.width + 260) continue;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(c.scale * (0.7 + depth * 0.5), c.scale * (0.7 + depth * 0.5));
    ctx.fillStyle = 'rgba(255,199,150,0.34)';
    for (let i = 0; i < c.blobs; i += 1) {
      ctx.beginPath();
      ctx.ellipse(i * 34 - (c.blobs - 1) * 17, Math.sin(i * 2.1) * 8, 46 - i * 6, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ---- Terrain group -----------------------------------------------------------

function drawFarRidges(ctx, cam, v) {
  for (let which = 0; which < 2; which += 1) {
    const depth = which === 0 ? 0.25 : 0.45;
    const tint = which === 0 ? 'rgba(122,95,134,0.85)' : 'rgba(90,74,102,0.9)';
    ctx.fillStyle = tint;
    ctx.beginPath();
    ctx.moveTo(0, v.height);
    const step = 14;
    for (let px = 0; px <= v.width + step; px += step) {
      const wx = cam.x * depth + px / cam.scale;
      const y = v.height * (which === 0 ? 0.56 : 0.63) - farRidge(wx, which) * (0.9 - depth);
      ctx.lineTo(px, y);
    }
    ctx.lineTo(v.width, v.height);
    ctx.closePath();
    ctx.fill();
    // Sea glint band under the far ridges.
    if (which === 1) {
      const band = ctx.createLinearGradient(0, v.height * 0.74, 0, v.height * 0.84);
      band.addColorStop(0, 'rgba(232,164,105,0.36)');
      band.addColorStop(1, 'rgba(49,69,107,0.9)');
      ctx.fillStyle = band;
      ctx.fillRect(0, v.height * 0.74, v.width, v.height * 0.10);
    }
  }
}

function drawTerrain(ctx, cam, v) {
  ctx.beginPath();
  ctx.moveTo(0, v.height);
  const step = 4;
  let first = true;
  for (let px = -step; px <= v.width + step; px += step) {
    const wx = cam.x + (px - v.width * 0.36) / cam.scale;
    const s = w2s(cam, wx, groundAt(wx));
    if (first) { ctx.moveTo(px, Math.max(s.y, -50)); first = false; }
    else ctx.lineTo(px, Math.max(s.y, -50));
  }
  ctx.lineTo(v.width, v.height);
  ctx.closePath();
  const gg = ctx.createLinearGradient(0, v.height * 0.3, 0, v.height);
  gg.addColorStop(0, '#8a6a48');
  gg.addColorStop(0.35, '#6d5539');
  gg.addColorStop(1, '#3d3226');
  ctx.fillStyle = gg;
  ctx.fill();
  // Ridge stroke so the silhouette reads at dusk.
  ctx.strokeStyle = 'rgba(255,190,120,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawScenery(ctx, cam, scenery) {
  drawTrees(ctx, cam, scenery.trees);
  drawHuts(ctx, cam, scenery.huts);
  drawSpires(ctx, cam, scenery.spires);
}

function drawTrees(ctx, cam, trees) {
  for (const t of trees) {
    const s = w2s(cam, t.x, t.y);
    if (s.x < -20 || s.x > cam.view.width + 20) continue;
    ctx.strokeStyle = '#3a2f22';
    ctx.lineWidth = 2 * cam.scale;
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + t.lean * 10 * cam.scale, s.y - t.h * cam.scale); ctx.stroke();
    ctx.fillStyle = 'rgba(64,74,48,0.95)';
    ctx.beginPath();
    ctx.ellipse(s.x + t.lean * 8 * cam.scale, s.y - t.h * cam.scale, 7 * cam.scale, 9 * cam.scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHuts(ctx, cam, huts) {
  for (const hut of huts) {
    const s = w2s(cam, hut.x, hut.y);
    if (s.x < -30 || s.x > cam.view.width + 30) continue;
    ctx.fillStyle = '#4a3c2e';
    ctx.fillRect(s.x - hut.w * cam.scale / 2, s.y - hut.h * cam.scale, hut.w * cam.scale, hut.h * cam.scale);
    ctx.fillStyle = '#2e2418';
    ctx.beginPath();
    ctx.moveTo(s.x - hut.w * cam.scale / 2 - 3, s.y - hut.h * cam.scale);
    ctx.lineTo(s.x, s.y - (hut.h + 8) * cam.scale);
    ctx.lineTo(s.x + hut.w * cam.scale / 2 + 3, s.y - hut.h * cam.scale);
    ctx.fill();
  }
}

function drawSpires(ctx, cam, spires) {
  for (const sp of spires) {
    const s = w2s(cam, sp.x, sp.y);
    if (s.x < -30 || s.x > cam.view.width + 30) continue;
    ctx.fillStyle = 'rgba(70,58,48,0.9)';
    ctx.beginPath();
    ctx.moveTo(s.x - 8 * cam.scale, s.y);
    ctx.lineTo(s.x, s.y - sp.h * cam.scale);
    ctx.lineTo(s.x + 9 * cam.scale, s.y);
    ctx.fill();
  }
}

function drawStrips(ctx, cam, v) {
  for (const r of runways()) {
    const a = w2s(cam, r.start, 24);
    const b = w2s(cam, r.end, 24);
    if (b.x < -80 || a.x > v.width + 80) continue;
    drawStrip(ctx, cam, a, b);
  }
}

// One grass strip: asphalt slab, edge lines, centreline dashes, threshold bars,
// lanterns, and a label once the camera is close enough to read it.
function drawStrip(ctx, cam, a, b) {
  const top = a.y;
  const h = Math.max(7, 12 * cam.scale);
  // Asphalt slab, clearly darker than the ground, with pale edge lines.
  ctx.fillStyle = '#242220';
  ctx.fillRect(a.x, top - h, b.x - a.x, h + 10);
  ctx.strokeStyle = 'rgba(245,236,214,0.95)';
  ctx.lineWidth = Math.max(1.4, 2 * cam.scale);
  ctx.beginPath();
  ctx.moveTo(a.x, top - h); ctx.lineTo(b.x, top - h);
  ctx.moveTo(a.x, top + 2); ctx.lineTo(b.x, top + 2);
  ctx.stroke();
  // Centreline dashes.
  ctx.strokeStyle = 'rgba(240,230,210,0.85)';
  ctx.lineWidth = Math.max(1, 1.6 * cam.scale);
  ctx.setLineDash([10 * cam.scale, 8 * cam.scale]);
  ctx.beginPath();
  ctx.moveTo(a.x + 4, top - h / 2);
  ctx.lineTo(b.x - 4, top - h / 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Threshold bars and numbers.
  ctx.strokeStyle = 'rgba(240,230,210,0.8)';
  for (const [edge, dirn] of [[a.x, 1], [b.x, -1]]) {
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(edge + dirn * 3, top - h + i * 3);
      ctx.lineTo(edge + dirn * 10, top - h + i * 3);
      ctx.stroke();
    }
  }
  // Beacon lanterns.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(a.x, top - h - 3, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x, top - h - 3, 2.4, 0, Math.PI * 2); ctx.fill();
  if (cam.scale > 0.9) {
    ctx.fillStyle = 'rgba(240,230,210,0.7)';
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('STRIP', (a.x + b.x) / 2, top - h - 6);
  }
}

// ---- Entity group ------------------------------------------------------------

function drawMissionArt(ctx, cam, world) {
  drawRings(ctx, cam, world);
  drawDropTarget(ctx, cam, world);
  drawBeacons(ctx, cam, world);
}

function drawRings(ctx, cam, world) {
  const m = world.mission;
  // Rings: two concentric hoops, a gate in the sky. Drawn 15% larger than the
  // physical gate so they read clearly against the valley backdrop.
  for (const r of m.rings) {
    const s = w2s(cam, r.x, r.y);
    if (s.x < -60 || s.x > cam.view.width + 60) continue;
    const R = r.r * cam.scale * 1.15;
    const passed = r.passed;
    ctx.strokeStyle = passed ? 'rgba(124,227,139,0.75)' : 'rgba(255,181,77,0.95)';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, R * 0.35, R, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = passed ? 'rgba(124,227,139,0.28)' : 'rgba(255,181,77,0.38)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, R * 0.28, R * 0.82, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (!passed) {
      // A number above each ring: the order to take them.
      const idx = m.rings.indexOf(r) + 1;
      ctx.fillStyle = 'rgba(255,181,77,0.85)';
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(idx), s.x, s.y - R - 8);
    }
  }
}

function drawDropTarget(ctx, cam, world) {
  const t = world.mission.target;
  if (!t || t.kind !== 'drop') return;
  const s = w2s(cam, t.x, t.y);
  if (s.x <= -40 || s.x >= cam.view.width + 40) return;
  ctx.strokeStyle = t.done ? 'rgba(124,227,139,0.8)' : 'rgba(255,106,94,0.9)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(s.x - 16, s.y); ctx.lineTo(s.x + 16, s.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - 26); ctx.lineTo(s.x, s.y - 4);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y - 30, 5, 0, Math.PI * 2);
  ctx.fillStyle = t.done ? '#7ce38b' : '#ff6a5e';
  ctx.fill();
  ctx.fillStyle = 'rgba(255,181,77,0.9)';
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('HOMESTEAD — DROP', s.x, s.y + 14);
}

function drawBeacons(ctx, cam, world) {
  const m = world.mission;
  if (!m.sites) return;
  // Rescue beacons: ground circles that blink until found.
  for (const site of m.sites) {
    const s = w2s(cam, site.x, site.y);
    if (s.x < -40 || s.x > cam.view.width + 40) continue;
    const blink = site.found ? 0.5 : (Math.sin(world.clock * 6) + 1) / 2;
    ctx.strokeStyle = site.found ? 'rgba(124,227,139,0.8)' : `rgba(255,106,94,${0.4 + blink * 0.6})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y - 4, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - 4); ctx.lineTo(s.x, s.y - 24 - blink * 6);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(s.x, s.y - 28 - blink * 6, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = site.found ? '#7ce38b' : '#ff6a5e';
    ctx.fill();
  }
}

function drawParticles(ctx, cam, world) {
  // Delegated, not imported: particles draws itself through the camera, and
  // routing through the world avoids a module cycle between the two files.
  world.drawParticles(ctx, cam);
}

// The aircraft: wreck, or a live taildragger built from small parts.
function drawPlane(ctx, cam, plane, world) {
  const s = w2s(cam, plane.x, plane.y);
  const sc = cam.scale;
  ctx.save();
  ctx.translate(s.x, s.y);
  // Cockpit view paints its own cowl; the hull would only block the screen.
  const drawPitch = cam.mode === 'cockpit' ? 0 : -plane.pitch;
  ctx.rotate(drawPitch);
  ctx.scale(sc * 1.55, sc * 1.55);

  if (plane.destroyed) {
    drawWreck(ctx);
    ctx.restore();
    return;
  }

  emitTrail(ctx, cam, plane, world);
  drawFuselage(ctx);
  drawWing(ctx);
  drawGear(ctx);
  drawProp(ctx, plane);
  ctx.restore();
}

// Nose-down hull with a smoke smudge; the fire particles carry the rest.
function drawWreck(ctx) {
  ctx.rotate(0.5);
  ctx.fillStyle = '#3c332b';
  ctx.fillRect(-18, -4, 30, 8);
  ctx.fillStyle = '#2e2620';
  ctx.beginPath(); ctx.moveTo(12, -4); ctx.lineTo(26, 0); ctx.lineTo(12, 4); ctx.fill();
}

// Engine trail: smoke when dented, exhaust always, dust only while rolling.
function emitTrail(ctx, cam, plane, world) {
  if (plane.damage > 35 && Math.random() < 0.5) smoke(plane.x - 16, plane.y + 2);
  exhaust(plane.x - 14, plane.y + 1, 0.4 + plane.throttle * 0.8);
  if (plane.onGround && Math.abs(plane.vx) > 6) dust(plane.x - 10, plane.y - groundAt(plane.x) > 0 ? plane.y - 1.2 : plane.y, 0.7);
}

// Fuselage, tail boom and fin, belly stripe, cockpit glazing.
function drawFuselage(ctx) {
  ctx.fillStyle = '#c65f3d';
  rounded(ctx, -16, -5, 34, 10, 5);
  ctx.fill();
  ctx.fillStyle = '#8f3f26';
  ctx.fillRect(-14, 1, 30, 4);
  ctx.fillStyle = '#a9502f';
  ctx.beginPath();
  ctx.moveTo(-16, -4); ctx.lineTo(-28, -12); ctx.lineTo(-28, 0); ctx.lineTo(-16, 5);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8b25f';
  ctx.fillRect(-29, -14, 3, 10);
  ctx.fillStyle = '#ffd9a0';
  ctx.beginPath();
  ctx.moveTo(2, -5); ctx.lineTo(9, -9); ctx.lineTo(14, -5);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(50,40,60,0.85)';
  ctx.beginPath();
  ctx.moveTo(6, -5.4); ctx.lineTo(10, -7.6); ctx.lineTo(13, -5.4);
  ctx.closePath(); ctx.fill();
}

// High wing above the cabin, with one strut down to the hull.
function drawWing(ctx) {
  ctx.fillStyle = '#d97a4a';
  ctx.fillRect(-4, -12, 26, 4);
  ctx.strokeStyle = '#8f4a28';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(2, -8); ctx.lineTo(4, -5); ctx.stroke();
}

// Taildragger gear: two main legs forward, tailskid implied by the hull.
function drawGear(ctx) {
  ctx.strokeStyle = '#2e2620';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(4, 5); ctx.lineTo(7, 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(-6, 10); ctx.stroke();
  ctx.fillStyle = '#1c1814';
  ctx.beginPath(); ctx.arc(7, 11, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-6, 11, 2.2, 0, Math.PI * 2); ctx.fill();
}

// Prop: a blurred disc when running, visible blades when idle.
function drawProp(ctx, plane) {
  const spinning = plane.throttle > 0.02 && !plane.destroyed;
  if (spinning) {
    ctx.fillStyle = 'rgba(240,230,215,0.28)';
    ctx.beginPath(); ctx.ellipse(19, 0, 3, 11, 0, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = '#4a3c30';
    ctx.lineWidth = 2;
    const a = plane.propAngle;
    ctx.beginPath();
    ctx.moveTo(19, Math.sin(a) * 11); ctx.lineTo(19, -Math.sin(a) * 11);
    ctx.stroke();
  }
  ctx.fillStyle = '#5c5148';
  ctx.beginPath(); ctx.arc(19.5, 0, 2.4, 0, Math.PI * 2); ctx.fill();
}

// ---- HUD support -------------------------------------------------------------

// Cockpit cowl: the nose silhouette hugging the bottom of the windscreen.
function drawCowl(ctx, v, plane) {
  ctx.save();
  ctx.fillStyle = 'rgba(126,63,38,0.96)';
  ctx.beginPath();
  ctx.moveTo(0, v.height);
  ctx.lineTo(0, v.height * 0.86);
  ctx.quadraticCurveTo(v.width * 0.18, v.height * 0.80, v.width * 0.30, v.height * 0.84);
  ctx.lineTo(v.width * 0.30, v.height);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(v.width, v.height);
  ctx.lineTo(v.width, v.height * 0.84);
  ctx.quadraticCurveTo(v.width * 0.85, v.height * 0.79, v.width * 0.72, v.height * 0.83);
  ctx.lineTo(v.width * 0.72, v.height);
  ctx.fill();
  // Prop arc across the top of the cowl nose.
  ctx.strokeStyle = 'rgba(240,230,215,0.25)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(v.width * 0.30, v.height * 0.84, 6, 64, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// ---- Shared helpers ----------------------------------------------------------

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
