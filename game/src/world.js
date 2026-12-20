// The world: screens and rules.
//
// World is a small state machine over SCREENS (config.js):
//
//   TITLE --enter--> BRIEFING --enter--> PLAY --touchdown--> LANDED
//      ^                  ^  |              |                   |
//      |                  |  +--left/right-+ (sortie select)   +--enter--> BRIEFING
//      |                  +-------- start sortie 1..3            (same for CRASHED)
//      +-- PLAY --out-of-time/terrain/over-G--> CRASHED
//
// It owns the plane, the mission, the clock and the pilot's hands. One call to
// step() advances physics, mission logic, sound and particles together, and one
// call to draw() paints the whole frame: world pass, HUD, then the screen
// overlay matching the current state.

import { SCREENS, STEP, FIELD, FLIGHT } from './config.js';
import { freshPlane, step as planeStep, airspeed, altitude } from './aircraft.js';
import { buildMission, missionProgress, landingVerdict } from './missions.js';
import { makeScenery, makeClouds, runwayAt, groundAt } from './terrain.js';
import * as particles from './particles.js';
import * as audio from './audio.js';
import { makeCamera, updateCamera, render, w2s } from './render.js';
import { drawHud, drawCockpit } from './hud.js';
import { keys } from './input.js';
import { makeWeather } from './weather.js';
import { newStats } from './stats.js';
import { currentHint } from './tutorial.js';
import { drawCredits } from './credits.js';

const MISSION_COUNT = 3;

export class World {
  constructor(seed) {
    this.seed = seed || 1;
    this.view = { width: FIELD.width, height: FIELD.height };
    this.cam = makeCamera(this.view);
    this.screen = SCREENS.TITLE;
    this.clock = 0;
    this.score = 0;
    this.briefIndex = 0;
    this.cockpit = false;
    this.creditsShown = false;
    this.windLabel = 'CALM';
    this.throttleHand = 0;
    this.braking = false;
    this.missionIndex = 0;
    this.message = null;
    this.messageT = 0;
    this.landVerdict = null;
    this.weather = makeWeather(this.seed, this.missionIndex);
    this.stats = newStats();
    this.resetRun(true);
  }

  // Rebuild the run: fresh airframe and mission world. `full` wipes the score
  // too — used at construction, while beginSortie keeps it across sorties.
  resetRun(full) {
    this.plane = freshPlane();
    this.mission = buildMission(this.missionIndex, this.seed);
    this.scenery = makeScenery(this.seed + this.missionIndex * 13);
    this.clouds = makeClouds(this.seed + 3, 26);
    this.clock = 0;
    this.throttleHand = 0;
    this.braking = false;
    this.landVerdict = null;
    if (full) this.score = 0;
    // Park the camera behind the parked plane.
    this.cam.x = this.plane.x - 260;
    this.cam.y = this.plane.y + 120;
    this.cam.scale = 1;
  }

  // One-line HUD summary of mission state. Mission 2 counts beacons; mission 3
  // pairs ring count with crate status; the rest is a plain ring tally.
  missionProgressView() {
    const p = missionProgress(this.mission, this.plane);
    let label;
    if (this.mission.id === 2) {
      label = `BEACONS ${p.done}/${p.total}`;
    } else if (this.mission.target && this.mission.target.kind === 'drop') {
      label = `RINGS ${p.done - (this.mission.target.done ? 1 : 0)}/${this.mission.rings.length}  ${this.mission.target.done ? 'CRATE DELIVERED' : 'CRATE ABOARD'}`;
    } else {
      label = `RINGS ${p.done}/${p.total}`;
    }
    return { ...p, label };
  }

  // ---- Simulation ----
  step(dt, elevator, auto) {
    if (this.screen !== SCREENS.PLAY) return;
    this.clock += dt;
    const ev = planeStep(this.plane, elevator, dt, this);
    // Wind nudges the airframe only while airborne; stats mirror the sortie.
    this.weather.update(dt);
    this.weather.apply(this.plane, dt);
    this.stats.recordG(this.plane.gForce);
    if (this.plane.gForce > 3) this.stats.recordOverload(dt);
    this.stats.recordClimbRate(this.plane.vy);
    this.stats.recordDistance(this.plane.vx * dt);
    if (ev.stallWarn && !auto) audio.sfx.stall();
    if (ev.crash) {
      this.crash();
      return;
    }
    if (ev.touchdown) {
      this.stats.recordTouch(Math.abs(this.plane.vy), Math.abs(this.plane.vx));
      audio.sfx.touchdown(ev.touchdown === 2);
      this.flash(ev.touchdown === 2 ? 'HARD CONTACT' : 'WHEELS DOWN');
    }
    // Mission ring passes chime.
    const before = missionProgress(this.mission, this.plane).done;
    this._lastProgress = this._lastProgress === undefined ? before : this._lastProgress;
    if (before > this._lastProgress) {
      audio.sfx.ring(1 + Math.min(0.6, before * 0.08));
      this._lastProgress = before;
    }
    // Wounded engine smoke.
    if (this.plane.damage > 55) particles.smoke(this.plane.x - 16, this.plane.y + 2);
    particles.update(null, dt);
    if (!this.plane.destroyed) {
      audio.setEngine(this.plane.throttle, airspeed(this.plane), !this.plane.onGround);
    } else audio.quiet();
    // Time out: the sortie fails when the clock runs dry.
    if (this.clock > this.mission.timeLimit) {
      this.screen = SCREENS.CRASHED;
      this.message = 'OUT OF TIME';
      audio.quiet();
    }
    // Landed and stopped: wrap up the sortie with a verdict.
    if (this.plane.onGround && Math.abs(this.plane.vx) < 2.2 && this.plane.groundedTime > 1.6) {
      const strip = runwayAt(this.plane.x);
      this.stats.recordTouch(Math.abs(this.plane.vy), Math.abs(this.plane.vx));
      this.landVerdict = landingVerdict(this.plane, strip !== null && this.plane.x >= strip.start && this.plane.x <= strip.end);
      this.screen = SCREENS.LANDED;
      this.score += this.landVerdict.ok ? Math.round(400 - this.plane.damage * 3) : 0;
      audio.quiet();
    }
  }

  crash() {
    this.screen = SCREENS.CRASHED;
    this.plane.destroyed = true;
    audio.sfx.crash();
    particles.debris(this.plane.x, groundAt(this.plane.x));
    for (let i = 0; i < 26; i += 1) particles.fire(this.plane.x, groundAt(this.plane.x) + 2);
    audio.quiet();
  }

  flash(text) {
    this.message = text;
    this.messageT = 2.2;
  }

  // ---- Pilot inputs (human) ----
  // One handler per screen state; readHands dispatches on this.screen. Taps are
  // flushed at the end of every frame so a press is consumed exactly once.
  readHands(dt) {
    switch (this.screen) {
      case SCREENS.TITLE: this.handleTitle(); break;
      case SCREENS.BRIEFING: this.handleBriefing(); break;
      case SCREENS.PLAY: this.handlePlay(dt); break;
      case SCREENS.LANDED:
      case SCREENS.CRASHED: this.handleVerdict(); break;
    }
    keys.flushTaps();
  }

  handleTitle() {
    if (keys.tapped('camera')) this.creditsShown = !this.creditsShown;
    if (keys.tapped('enter')) {
      this.screen = SCREENS.BRIEFING;
      audio.resume();
    }
  }

  handleBriefing() {
    // Wrap around both directions so the pilot can cycle the three sorties.
    if (keys.tapped('left')) this.briefIndex = (this.briefIndex + MISSION_COUNT - 1) % MISSION_COUNT;
    if (keys.tapped('right')) this.briefIndex = (this.briefIndex + 1) % MISSION_COUNT;
    if (keys.tapped('enter')) this.beginSortie(this.briefIndex);
  }

  handlePlay(dt) {
    if (keys.tapped('camera')) {
      this.cockpit = !this.cockpit;
      audio.sfx.tick();
    }
    if (keys.tapped('mute')) audio.toggleMute();
    // Throttle is a rate lever: it eases between 0 and 1 while the axis is held.
    this.throttleHand = Math.max(0, Math.min(1, this.throttleHand + keys.throttleAxis() * dt * 0.7));
    this.braking = keys.held('brake');
    this.step(dt, keys.axis(), false);
  }

  handleVerdict() {
    if (keys.tapped('enter') || keys.tapped('restart')) {
      this.screen = SCREENS.BRIEFING;
    }
  }

  beginSortie(index) {
    this.missionIndex = index;
    this.weather = makeWeather(this.seed, index);
    this.stats = newStats();
    this.resetRun(false);
    this.screen = SCREENS.PLAY;
    this._lastProgress = undefined;
    audio.resume();
    this.flash(this.mission.name);
  }

  // ---- Frame ----
  update(dt) {
    if (this.messageT > 0) this.messageT -= dt;
    if (this.screen === SCREENS.CRASHED && Math.random() < 0.35) {
      particles.fire(this.plane.x, groundAt(this.plane.x) + 2);
      particles.smoke(this.plane.x, groundAt(this.plane.x) + 6);
    }
    particles.update(null, dt);
  }

  // Settle the camera onto the plane before a still frame (screenshots).
  warmCamera(iterations) {
    const n = iterations || 120;
    for (let i = 0; i < n; i += 1) updateCamera(this.cam, this.plane, 1 / 30, this.cockpit ? 'cockpit' : 'chase');
  }

  draw(ctx) {
    updateCamera(this.cam, this.plane, 1 / 60, this.cockpit ? 'cockpit' : 'chase');
    this.view.lead = 130;
    this.view.missionProgress = this.missionProgressView();
    this.view.cameraLabel = this.cockpit ? 'CAM COCKPIT [C] to switch' : 'CAM CHASE [C] to switch';
    this.view.windLabel = this.weather.label();
    this.view.hint = currentHint(this);
    render(ctx, this.cam, this);
    // HUD lives on every in-flight and verdict screen, but never on the menus.
    if (this.screen === SCREENS.PLAY || this.screen === SCREENS.CRASHED || this.screen === SCREENS.LANDED) {
      drawHud(ctx, this.view, this.plane, this.mission, this.clock);
      if (this.cockpit && this.screen === SCREENS.PLAY) drawCockpit(ctx, this.view, this.plane);
    }
    this.drawOverlays(ctx);
  }

  drawParticles(ctx, cam) {
    particles.draw(null, ctx, cam);
  }

  drawOverlays(ctx) {
    ctx.save();
    // A transient toast (mission name, touchdown grade) floats above anything.
    if (this.message && this.messageT > 0) {
      ctx.globalAlpha = Math.min(1, this.messageT);
      ctx.fillStyle = '#ffb54d';
      ctx.font = 'bold 26px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(this.message, this.view.width / 2, this.view.height * 0.24);
      ctx.globalAlpha = 1;
    }
    if (this.screen === SCREENS.TITLE) this.drawTitle(ctx);
    if (this.screen === SCREENS.BRIEFING) this.drawBriefing(ctx);
    if (this.screen === SCREENS.LANDED) this.drawLanded(ctx);
    if (this.screen === SCREENS.CRASHED) this.drawCrashed(ctx);
    ctx.restore();
  }

  // The attract screen: parked plane under the golden-hour sky, title card and
  // the one control line a fresh pilot needs.
  drawTitle(ctx) {
    const v = this.view;
    ctx.fillStyle = 'rgba(10,10,16,0.62)';
    ctx.fillRect(0, 0, v.width, v.height);
    ctx.fillStyle = '#ffb54d';
    ctx.font = 'bold 58px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('KESTREL SORTIES', v.width / 2, v.height * 0.34);
    ctx.fillStyle = '#f2e9d8';
    ctx.font = '16px ui-monospace, monospace';
    ctx.fillText('a bush-flying evening: three valleys, three jobs, land them all', v.width / 2, v.height * 0.41);
    ctx.fillStyle = '#ffb54d';
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillText('ENTER — to the flight office', v.width / 2, v.height * 0.62);
    ctx.fillStyle = 'rgba(242,233,216,0.7)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText('← → pitch    ↑ ↓ throttle    SPACE brakes    C camera    M sound    C — credits', v.width / 2, v.height * 0.70);
    if (this.creditsShown) drawCredits(ctx, v.width, v.height, this.clock);
  }

  // The flight office: pick a sortie, see the airframe state carried over.
  drawBriefing(ctx) {
    const v = this.view;
    ctx.fillStyle = 'rgba(10,10,16,0.58)';
    ctx.fillRect(0, 0, v.width, v.height);
    const m = buildMission(this.briefIndex, this.seed);
    ctx.fillStyle = '#ffb54d';
    ctx.font = 'bold 30px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FLIGHT OFFICE', v.width / 2, v.height * 0.20);
    ctx.fillStyle = '#f2e9d8';
    ctx.font = 'bold 22px ui-monospace, monospace';
    ctx.fillText(m.name, v.width / 2, v.height * 0.30);
    ctx.font = '15px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(242,233,216,0.92)';
    ctx.fillText(m.brief, v.width / 2, v.height * 0.38);
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillStyle = '#ffb54d';
    ctx.fillText(`← → choose sortie   ENTER fly   ·   sortie ${this.briefIndex + 1} of ${MISSION_COUNT}`, v.width / 2, v.height * 0.47);
    // Fuel and damage state carried between sorties.
    ctx.fillStyle = 'rgba(242,233,216,0.6)';
    ctx.fillText(`airframe ${this.plane.damage < 1 ? 'sound' : `${Math.round(this.plane.damage)}% dented`}   ·   fuel topped up`, v.width / 2, v.height * 0.52);
  }

  // Post-flight verdict after a clean touchdown and stop.
  drawLanded(ctx) {
    const v = this.view;
    ctx.fillStyle = 'rgba(10,10,16,0.55)';
    ctx.fillRect(0, v.height * 0.30, v.width, v.height * 0.42);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7ce38b';
    ctx.font = 'bold 34px ui-monospace, monospace';
    ctx.fillText('SORTIE COMPLETE', v.width / 2, v.height * 0.40);
    ctx.fillStyle = '#f2e9d8';
    ctx.font = '16px ui-monospace, monospace';
    const p = this.missionProgressView();
    const note = this.landVerdict ? this.landVerdict.note : '';
    const grade = this.landVerdict ? this.landVerdict.grade : '-';
    ctx.fillText(`${p.label}   ·   landing: ${note} (grade ${grade})   ·   score ${this.score}`, v.width / 2, v.height * 0.48);
    ctx.fillStyle = '#ffb54d';
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillText('ENTER — back to the flight office', v.width / 2, v.height * 0.58);
    // Per-sortie telemetry, stacked under the verdict copy.
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(242,233,216,0.8)';
    const lines = this.stats ? this.stats.summary().lines : [];
    lines.forEach((line, i) => {
      ctx.fillText(line, v.width / 2, v.height * 0.62 + i * 16);
    });
  }

  // Post-flight verdict after the airframe is written off.
  drawCrashed(ctx) {
    const v = this.view;
    ctx.fillStyle = 'rgba(40,8,8,0.45)';
    ctx.fillRect(0, v.height * 0.30, v.width, v.height * 0.42);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff6a5e';
    ctx.font = 'bold 34px ui-monospace, monospace';
    ctx.fillText('WRECKED', v.width / 2, v.height * 0.40);
    ctx.fillStyle = '#f2e9d8';
    ctx.font = '16px ui-monospace, monospace';
    ctx.fillText(this.message || 'the valley keeps what hits it', v.width / 2, v.height * 0.48);
    ctx.fillStyle = '#ffb54d';
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillText('ENTER — back to the flight office', v.width / 2, v.height * 0.58);
  }
}
