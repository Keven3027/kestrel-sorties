// Sound, synthesised: a two-oscillator engine hum whose pitch tracks rpm, a
// filtered-noise windbed that rises with airspeed, and short one-shot blips for
// rings, touchdown, stalls and crashes. No files, no network, all WebAudio.

let ctx = null;
let engine = null;
let wind = null;
let master = null;
let muted = false;

// No window (a Node-side test harness): every call becomes a safe no-op.
const HAS_AUDIO = typeof window !== 'undefined' && typeof window.document !== 'undefined';

function ensure() {
  if (!HAS_AUDIO) return null;
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(ctx.destination);

  // Engine: saw at rpm pitch + sub sine an octave down, through a lowpass.
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = 55;
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = 28;
  const engFilter = ctx.createBiquadFilter();
  engFilter.type = 'lowpass';
  engFilter.frequency.value = 420;
  const engGain = ctx.createGain();
  engGain.gain.value = 0;
  osc.connect(engFilter); sub.connect(engFilter);
  engFilter.connect(engGain); engGain.connect(master);
  osc.start(); sub.start();
  engine = { osc, sub, gain: engGain, filter: engFilter };

  // Wind: looping noise buffer through a bandpass that opens with speed.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i += 1) {
    const white = Math.random() * 2 - 1;
    last = 0.98 * last + 0.02 * white;
    data[i] = last * 3.2;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buf; noise.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 900;
  windFilter.Q.value = 0.6;
  const windGain = ctx.createGain();
  windGain.gain.value = 0;
  noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
  noise.start();
  wind = { gain: windGain, filter: windFilter };
  return ctx;
}

export function resume() { const c = ensure(); if (c && c.state === 'suspended') c.resume(); }

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.55;
  return muted;
}

// Called every frame with the flight model's state.
export function setEngine(throttle, speed, airborne) {
  const c = ensure(); if (!c || !engine) return;
  const t = c.currentTime;
  const rpm = 0.25 + throttle * 0.75;
  engine.osc.frequency.setTargetAtTime(48 + rpm * 84, t, 0.08);
  engine.sub.frequency.setTargetAtTime(24 + rpm * 42, t, 0.08);
  engine.filter.frequency.setTargetAtTime(260 + rpm * 640, t, 0.1);
  engine.gain.gain.setTargetAtTime(airborne ? 0.10 + throttle * 0.14 : 0.06 + throttle * 0.10, t, 0.15);
  if (wind) {
    wind.gain.gain.setTargetAtTime(Math.min(0.16, speed / 900), t, 0.2);
    wind.filter.frequency.setTargetAtTime(500 + speed * 9, t, 0.2);
  }
}

export function quiet() {
  if (!engine) return;
  const t = ctx.currentTime;
  engine.gain.gain.setTargetAtTime(0.03, t, 0.3);
  if (wind) wind.gain.gain.setTargetAtTime(0.01, t, 0.3);
}

function blip(freq, dur, type, vol, slide) {
  const c = ensure(); if (!c || muted) return;
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

export const sfx = {
  ring(pitch) { blip(660 * (pitch || 1), 0.28, 'triangle', 0.30, 990 * (pitch || 1)); },
  touchdown(hard) { blip(hard ? 90 : 140, hard ? 0.30 : 0.16, 'square', hard ? 0.34 : 0.18, 45); },
  stall() { blip(880, 0.09, 'square', 0.16, 880); },
  crash() {
    blip(70, 0.9, 'sawtooth', 0.4, 28);
    blip(120, 0.5, 'square', 0.25, 40);
  },
  chime() { blip(523, 0.16, 'sine', 0.2, 784); },
  tick() { blip(1200, 0.05, 'sine', 0.10); },
};
