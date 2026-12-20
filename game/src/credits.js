// The credits roll: a quiet overlay the pilot can call up from the title
// screen with the camera key. It draws its own dimming veil, a slowly
// breathing field of stars, and the names of the crew who tuned every
// lift coefficient by hand.
//
// drawCredits(ctx, width, height, t) — t is the world clock in seconds, used
// only to drive the star twinkle; the layout itself never moves.

const VEIL = 'rgba(10,10,16,0.78)';
const GOLD = '#ffb54d';
const INK = 'rgba(242,233,216,0.85)';
const MONO = 'ui-monospace, monospace';

const SUBTITLE = 'a bush-flying evening over three valleys';

// The crew, one line each. Kept to plain text so the roll stays legible at
// 13px over the dimmed world.
const ROLL = [
  'flight model — hand-tuned lift, drag and stall',
  'terrain — three valleys shaped seed by seed',
  'instrument panel — needles drawn one pixel at a time',
  'sound design — engine drones recorded off a creaking fan',
  'weather systems — gusts that argue with the rudder',
  'QA — four hundred landings, two wheels kept',
];

// Deterministic RNG so the star field is identical on every boot: a tiny
// mulberry32, seeded from the credits' own fixed salt.
function starRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Build the star table once: position, size, base brightness and twinkle
// phase per star. Fresh list lazily on first call.
let stars = null;
function makeStars(width, height) {
  const rng = starRng(0x5eed17);
  const list = [];
  for (let i = 0; i < 40; i += 1) {
    list.push({
      x: rng() * width,
      y: rng() * height * 0.85,
      r: 0.6 + rng() * 1.3,
      base: 0.25 + rng() * 0.45,
      phase: rng() * Math.PI * 2,
      speed: 0.4 + rng() * 0.9,
    });
  }
  return list;
}

// One twinkle frame: brightness eases between the star's base and full
// white on a slow sine, so the field breathes rather than blinks.
function starAlpha(star, t) {
  const wobble = 0.5 + 0.5 * Math.sin(t * star.speed * 2.2 + star.phase);
  return star.base + wobble * (1 - star.base);
}

export function drawCredits(ctx, width, height, t) {
  if (!stars) stars = makeStars(width, height);

  // Dim the world behind the roll.
  ctx.save();
  ctx.fillStyle = VEIL;
  ctx.fillRect(0, 0, width, height);

  // Stars live only in the upper sky band, behind the text.
  for (const star of stars) {
    ctx.globalAlpha = starAlpha(star, t);
    ctx.fillStyle = '#f6e7c8';
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Layout: title block above a centred roll, hint pinned to the bottom.
  ctx.textAlign = 'center';
  const cx = width / 2;

  ctx.fillStyle = GOLD;
  ctx.font = `bold 34px ${MONO}`;
  ctx.fillText('KESTREL SORTIES', cx, height * 0.22);

  ctx.fillStyle = INK;
  ctx.font = `15px ${MONO}`;
  ctx.fillText(SUBTITLE, cx, height * 0.28);

  // The roll itself: centred as a whole around the screen's midpoint.
  const blockCenter = height * 0.52;
  const firstLine = blockCenter - ((ROLL.length - 1) * 26) / 2;
  ctx.fillStyle = INK;
  ctx.font = `13px ${MONO}`;
  ROLL.forEach((line, i) => {
    ctx.fillText(line, cx, firstLine + i * 26);
  });

  ctx.fillStyle = GOLD;
  ctx.font = `12px ${MONO}`;
  ctx.fillText('ENTER — back to the hangar', cx, height - 34);

  ctx.restore();
}
