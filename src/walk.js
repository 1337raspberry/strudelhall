// Walking round the hall at eye height. A click on the picture takes the mouse for looking
// about (Esc gives it back; dragging looks about too); W A S D or the arrow keys walk, and
// shift runs. The walker is kept inside the walls.
import { MathUtils, Vector3 } from 'three/webgpu';

// How the walk feels, each with the range its slider runs over.
export const FEEL = {
  fov: { value: 55, min: 20, max: 100, step: 1, unit: '°', note: 'field of view, top to bottom' },
  head: { value: 2, min: 0.8, max: 2.4, step: 0.01, unit: ' m', note: 'eye height' },
  speed: { value: 3, min: 0.3, max: 6, step: 0.1, unit: ' m/s', note: 'walking pace' },
  run: { value: 2.4, min: 1, max: 6, step: 0.1, unit: '×', note: 'pace with shift held' },
  ease: { value: 0.18, min: 0, max: 1, step: 0.01, unit: ' s', note: 'time to get up to pace and to stop' },
  look: { value: 1, min: 0.2, max: 3, step: 0.05, unit: '×', note: 'how far the mouse turns the head' },
  smooth: { value: 0.04, min: 0, max: 0.4, step: 0.005, unit: ' s', note: 'how long the head takes to follow the mouse' },
  bob: { value: 0.5, min: 0, max: 2, step: 0.05, unit: '×', note: 'rise and fall of the head with each step' },
};
// Where the feel is kept between visits.
const KEPT = 'pulsr-hall.walk.2';
// Radians the head turns for each pixel the mouse moves, at a look of 1.
const TURN = 0.0022;
// How far up and down the head tips, in radians.
const TIP_MOST = Math.PI * 0.49;
// Length of a stride in metres, and how far the head rises in one at a bob of 1.
const STRIDE = 1.5;
const BOB_HIGH = 0.035;
// The longest step in time taken at once, in seconds, so a stall is not a leap.
const STEP_MOST = 0.1;

const KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

// Whether a key was pressed while writing in a box, where it is not for walking.
const typing = (event) => !!event.target.closest?.('input[type=text], textarea, [contenteditable]');

// `bounds` is how far from the middle of the room the walker may get: { x, z }.
export function createWalk(camera, element, { bounds }) {
  const feel = Object.fromEntries(Object.entries(FEEL).map(([name, { value }]) => [name, value]));
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}');
    for (const name of Object.keys(feel)) {
      // A pace kept from when the walk was slower by default is let go.
      if (name === 'speed' && kept[name] === 1.4) continue;
      if (Number.isFinite(kept[name])) feel[name] = MathUtils.clamp(kept[name], FEEL[name].min, FEEL[name].max);
    }
  } catch { /* nothing kept, or nothing that can be read */ }
  const keep = () => { try { localStorage.setItem(KEPT, JSON.stringify(feel)); } catch { /* not kept */ } };

  const feet = { x: camera.position.x, z: camera.position.z };
  const pace = { x: 0, z: 0 };
  // Where the head is asked to face, and where it faces now.
  const asked = { turn: 0, tip: 0 };
  const facing = { turn: 0, tip: 0 };
  const down = new Set();
  let walked = 0;
  let on = false;
  let dragging = false;

  const locked = () => document.pointerLockElement === element;
  const onMove = (event) => {
    if (!on || !(locked() || dragging)) return;
    asked.turn -= event.movementX * TURN * feel.look;
    asked.tip = MathUtils.clamp(asked.tip - event.movementY * TURN * feel.look, -TIP_MOST, TIP_MOST);
  };
  element.addEventListener('click', () => { if (on && !locked()) element.requestPointerLock?.()?.catch?.(() => {}); });
  element.addEventListener('pointerdown', () => { dragging = true; });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('pointermove', onMove);
  window.addEventListener('keydown', (event) => {
    if (!on || event.metaKey || event.ctrlKey || event.altKey || typing(event)) return;
    if (event.code in KEYS) { down.add(event.code); event.preventDefault(); }
  });
  window.addEventListener('keyup', (event) => down.delete(event.code));
  window.addEventListener('blur', () => down.clear());
  let running = false;
  window.addEventListener('keydown', (event) => { if (event.key === 'Shift') running = true; });
  window.addEventListener('keyup', (event) => { if (event.key === 'Shift') running = false; });

  // Stands the walker at a place, facing a point.
  function stand(from, at) {
    feet.x = from[0];
    feet.z = from[2];
    pace.x = pace.z = 0;
    const dx = at[0] - from[0];
    const dy = at[1] - feel.head;
    const dz = at[2] - from[2];
    asked.turn = facing.turn = Math.atan2(-dx, -dz);
    asked.tip = facing.tip = MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -TIP_MOST, TIP_MOST);
  }

  function start() {
    on = true;
    // The walker starts where the camera is, facing the way it faces.
    const ahead = camera.getWorldDirection(new Vector3());
    camera.rotation.order = 'YXZ';
    feet.x = MathUtils.clamp(camera.position.x, -bounds.x, bounds.x);
    feet.z = MathUtils.clamp(camera.position.z, -bounds.z, bounds.z);
    pace.x = pace.z = 0;
    asked.turn = facing.turn = Math.atan2(-ahead.x, -ahead.z);
    asked.tip = facing.tip = MathUtils.clamp(Math.asin(MathUtils.clamp(ahead.y, -1, 1)), -TIP_MOST, TIP_MOST);
  }

  function stop() {
    on = false;
    down.clear();
    if (locked()) document.exitPointerLock();
  }

  // Moves the walker on by `dt` seconds and puts the camera at their eyes.
  function update(dt) {
    if (!on) return;
    const step = Math.min(dt, STEP_MOST);
    const follow = (tau) => (tau > 0 ? 1 - Math.exp(-step / tau) : 1);
    facing.turn += (asked.turn - facing.turn) * follow(feel.smooth);
    facing.tip += (asked.tip - facing.tip) * follow(feel.smooth);

    let across = 0;
    let along = 0;
    for (const code of down) { across += KEYS[code][0]; along += KEYS[code][1]; }
    const length = Math.hypot(across, along) || 1;
    const top = feel.speed * (running ? feel.run : 1);
    const sin = Math.sin(facing.turn);
    const cos = Math.cos(facing.turn);
    const wanted = { x: ((across * cos + along * sin) / length) * top, z: ((along * cos - across * sin) / length) * top };
    const gain = follow(feel.ease);
    pace.x += (wanted.x - pace.x) * gain;
    pace.z += (wanted.z - pace.z) * gain;

    const before = { ...feet };
    feet.x = MathUtils.clamp(feet.x + pace.x * step, -bounds.x, bounds.x);
    feet.z = MathUtils.clamp(feet.z + pace.z * step, -bounds.z, bounds.z);
    // Against a wall the walker slides along it and keeps no pace into it.
    if (Math.abs(feet.x) === bounds.x) pace.x = 0;
    if (Math.abs(feet.z) === bounds.z) pace.z = 0;
    walked += Math.hypot(feet.x - before.x, feet.z - before.z);

    const moving = Math.min(Math.hypot(pace.x, pace.z) / Math.max(feel.speed, 0.01), 1);
    const rise = Math.abs(Math.sin((walked / STRIDE) * Math.PI)) * BOB_HIGH * feel.bob * moving;
    camera.position.set(feet.x, feel.head + rise, feet.z);
    camera.rotation.set(facing.tip, facing.turn, 0);
    if (camera.fov !== feel.fov) {
      camera.fov = feel.fov;
      camera.updateProjectionMatrix();
    }
  }

  // The feel as sliders for a panel: each can be read, set and put back as it came.
  const sliders = Object.entries(FEEL).map(([name, range]) => ({
    name, ...range,
    get: () => feel[name],
    set: (value) => { feel[name] = value; keep(); },
    reset: () => { feel[name] = range.value; keep(); },
  }));

  // Takes the mouse for looking about, where the browser allows it without a click.
  const lock = () => { if (on && !locked()) element.requestPointerLock?.()?.catch?.(() => {}); };

  return { feel, sliders, stand, start, stop, update, lock, get on() { return on; }, locked };
}
