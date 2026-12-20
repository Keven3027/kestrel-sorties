// Entry point: one canvas, one world, one loop. ?shot=<name>&seed=<n> renders a
// staged scene for the screenshot tool; otherwise the game runs with rAF timing
// clamped so a stall never teleports the plane.

import { listen, keys } from './input.js';
import { World } from './world.js';
import { stageShot } from './shots.js';
import { FIELD } from './config.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = FIELD.width;
canvas.height = FIELD.height;

listen();

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 1) || 1;
const world = new World(seed);

function fit() {
  const scale = Math.min(window.innerWidth / FIELD.width, window.innerHeight / FIELD.height);
  canvas.style.width = `${Math.round(FIELD.width * scale)}px`;
  canvas.style.height = `${Math.round(FIELD.height * scale)}px`;
}
window.addEventListener('resize', fit);
fit();

let last = performance.now();

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.12) dt = 0.12;
  world.readHands(dt);
  world.update(dt);
  world.draw(ctx);
  requestAnimationFrame(frame);
}

const shot = params.get('shot');
if (shot) {
  const result = stageShot(shot, world, seed);
  world.screen = result.screen;
  world.warmCamera();
  world.draw(ctx);
  // Signal readiness for the screenshot harness.
  window.__shotReady = true;
  window.__shotMeta = result;
} else {
  requestAnimationFrame(frame);
}
