// Particles: exhaust puffs, dust on the wheels, impact debris, splash, and the
// smoke trail a wounded engine leaves. A single pooled array keeps the frame
// cost flat; dead particles are recycled, not reallocated.

const POOL = 420;
const parts = [];
let cursor = 0;

for (let i = 0; i < POOL; i += 1) {
  parts.push({ live: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, color: '#fff', kind: 'puff' });
}

function spawn(x, y, vx, vy, life, size, color, kind) {
  const p = parts[cursor];
  cursor = (cursor + 1) % POOL;
  p.live = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
  p.life = life; p.maxLife = life; p.size = size; p.color = color; p.kind = kind;
}

export function exhaust(x, y, intensity) {
  if (Math.random() > intensity * 0.55) return;
  spawn(x - 14, y - 2, -28 - Math.random() * 20, (Math.random() - 0.5) * 6, 0.8, 2.2 + Math.random() * 2, 'rgba(70,62,58,0.30)', 'puff');
}

export function dust(x, y, intensity) {
  if (Math.random() > intensity) return;
  spawn(x, y, -30 - Math.random() * 40, 4 + Math.random() * 12, 1.1, 3 + Math.random() * 4, 'rgba(196,168,120,0.34)', 'puff');
}

export function smoke(x, y) {
  spawn(x, y, (Math.random() - 0.5) * 14, 10 + Math.random() * 14, 1.6, 4 + Math.random() * 6, 'rgba(40,38,36,0.4)', 'puff');
}

export function fire(x, y) {
  spawn(x, y, (Math.random() - 0.5) * 60, 10 + Math.random() * 50, 0.7, 6 + Math.random() * 8, Math.random() < 0.5 ? '#ff9a3c' : '#ffd166', 'fire');
}

export function debris(x, y) {
  for (let i = 0; i < 22; i += 1) {
    spawn(x, y + 4, (Math.random() - 0.5) * 180, 30 + Math.random() * 120, 1.4 + Math.random(), 2 + Math.random() * 3, '#5c5148', 'chip');
  }
}

export function update(list, dt) {
  for (const p of parts) {
    if (!p.live) continue;
    p.life -= dt;
    if (p.life <= 0) { p.live = false; continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'chip') p.vy -= 220 * dt;
    if (p.kind === 'puff') { p.vx *= (1 - dt * 0.7); p.vy += 6 * dt; }
    if (p.kind === 'fire') p.vy += 40 * dt;
  }
}

export function draw(list, ctx, cam) {
  for (const p of parts) {
    if (!p.live) continue;
    const sx = (p.x - cam.x) * cam.scale;
    const sy = cam.groundY - (p.y - cam.y) * cam.scale;
    const a = Math.max(0, p.life / p.maxLife);
    if (p.kind === 'fire') {
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(sx, sy, p.size * (0.6 + a * 0.6), 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'chip') {
      ctx.globalAlpha = Math.min(1, a * 2);
      ctx.fillStyle = p.color;
      ctx.fillRect(sx, sy, p.size, p.size);
    } else {
      ctx.globalAlpha = a * 0.8;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(sx, sy, p.size * (2 - a), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

export function active() {
  let n = 0;
  for (const p of parts) if (p.live) n += 1;
  return n;
}
