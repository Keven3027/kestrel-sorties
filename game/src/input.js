// Keyboard: one listener, a pressed-set, and the helpers the game reads each
// frame. Keys never auto-repeat into the world state; the loop polls instead.

const pressed = new Set();
const justPressed = new Set();

const CODES = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'brake',
  KeyC: 'camera',
  KeyE: 'engine',
  KeyM: 'mute',
  KeyR: 'restart',
  Enter: 'enter',
  ShiftLeft: 'boost',
};

export function listen() {
  window.addEventListener('keydown', (e) => {
    const name = CODES[e.code];
    if (!name) return;
    if (['up', 'down', 'left', 'right', 'brake', 'space'].includes(name)) e.preventDefault();
    if (!pressed.has(name)) justPressed.add(name);
    pressed.add(name);
  });
  window.addEventListener('keyup', (e) => {
    const name = CODES[e.code];
    if (name) pressed.delete(name);
  });
  window.addEventListener('blur', () => pressed.clear());
}

export const keys = {
  held: (name) => pressed.has(name),
  tapped: (name) => justPressed.has(name),
  axis: () => (pressed.has('right') ? 1 : 0) - (pressed.has('left') ? 1 : 0),
  throttleAxis: () => (pressed.has('up') ? 1 : 0) - (pressed.has('down') ? 1 : 0),
  flushTaps() { justPressed.clear(); },
};
