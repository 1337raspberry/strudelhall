// Walking round the hall at eye height. A click on the picture takes the mouse for looking
// about (Esc gives it back; dragging looks about too); W A S D or the arrow keys walk,
// shift runs and space jumps. The walker is kept inside the walls.
//
// On a touch screen a thumb put down on the left half of the picture is a stick, which
// shows where it landed: pushed a little it walks, pushed to its edge it runs. A finger
// dragged anywhere else turns the head. There is no jumping by touch.
//
// Off the floor the walker moves as in Quake's CPM physics. A push only adds pace up to a
// limit measured along the push itself, so pushing across the way one is going while
// turning into it adds pace with no top (strafe jumping). Sideways alone turns sharply,
// forwards alone bends the jump the way the head faces, and a push against the motion
// stops it quickly. A jump taken on the frame of landing skips the floor's drag, so pace
// carries from one jump to the next (bunny hopping).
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
  jump: { value: 0.9, min: 0, max: 3, step: 0.05, unit: ' m', note: 'height of a jump; 0 for none' },
  gravity: { value: 20, min: 5, max: 40, step: 0.5, unit: ' m/s²', note: 'pull back down to the floor' },
  air: { value: 150, min: 0, max: 300, step: 5, unit: '', note: 'air control: how hard forwards alone bends a jump toward where the head faces' },
  hop: { value: 1, min: 0, max: 1, step: 1, unit: '', note: 'space held jumps again on landing' },
};
// The parts of the feel shown as switches, with the names they go by.
const SWITCHES = { hop: 'hold to hop' };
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
// Pace gained in the air each second, as a share of the pace pushed for: along the motion,
// against it, and with a sideways push alone.
const AIR_GAIN = 1;
const AIR_STOP = 2.5;
const STRAFE_GAIN = 70;
// The limit a sideways push alone adds pace up to, as a share of the pace on the floor.
const STRAFE_REACH = 30 / 320;
// How far the head sinks on landing for each m/s of the fall, the most it sinks, and the
// time it takes to come back up.
const SINK = 0.012;
const SINK_MOST = 0.12;
const SINK_SEC = 0.12;

// Radians the head turns for each pixel a finger is dragged, at a look of 1.
const TOUCH_TURN = 0.005;
// How far the stick is pushed to its edge, in pixels; the share of that under which it is
// at rest, and the share at which walking pace is reached. Past that it rises to a run.
const STICK_PX = 56;
const STICK_REST = 0.12;
const STICK_WALK = 0.7;

const STYLE = `
#stick { position: fixed; width: ${STICK_PX * 2}px; height: ${STICK_PX * 2}px; margin: -${STICK_PX}px 0 0 -${STICK_PX}px; border-radius: 50%;
  border: 1px solid rgba(255, 233, 207, 0.28); background: rgba(12, 10, 9, 0.22); pointer-events: none; display: none; }
#stick.held { display: block; }
#stick i { position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; background: rgba(255, 233, 207, 0.32); }
`;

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
  // Height of the feet above the floor, how fast they are rising, and whether they are off it.
  let up = 0;
  let lift = 0;
  let aloft = false;
  let sunk = 0;
  // Whether space is down, and whether it has been pressed since the last jump.
  const leap = { held: false, fresh: false };
  let walked = 0;
  let on = false;
  let dragging = false;

  // The stick under a thumb and the finger that turns the head: which touch each is, where
  // it was, and for the stick how far it is pushed each way, from -1 to 1.
  const stick = { id: null, fromX: 0, fromY: 0, x: 0, y: 0 };
  const gaze = { id: null, x: 0, y: 0 };
  // Whether the picture was last touched with a finger, which has no use for the mouse.
  let touched = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  const pad = Object.assign(document.createElement('div'), { id: 'stick' });
  const knob = pad.appendChild(document.createElement('i'));
  document.body.append(pad);
  element.style.touchAction = 'none';
  const letGo = () => {
    stick.id = gaze.id = null;
    stick.x = stick.y = 0;
    pad.classList.remove('held');
  };
  const onTouch = (event) => {
    touched = true;
    if (!on) return;
    event.preventDefault();
    if (stick.id === null && event.clientX < window.innerWidth / 2) {
      Object.assign(stick, { id: event.pointerId, fromX: event.clientX, fromY: event.clientY, x: 0, y: 0 });
      pad.style.left = `${event.clientX}px`;
      pad.style.top = `${event.clientY}px`;
      knob.style.transform = '';
      pad.classList.add('held');
    } else if (gaze.id === null) {
      Object.assign(gaze, { id: event.pointerId, x: event.clientX, y: event.clientY });
    }
  };
  const onTouchMove = (event) => {
    if (event.pointerId === stick.id) {
      let x = (event.clientX - stick.fromX) / STICK_PX;
      let y = (event.clientY - stick.fromY) / STICK_PX;
      const far = Math.hypot(x, y);
      if (far > 1) { x /= far; y /= far; }
      stick.x = x;
      stick.y = y;
      knob.style.transform = `translate(${x * STICK_PX}px, ${y * STICK_PX}px)`;
    } else if (event.pointerId === gaze.id) {
      asked.turn -= (event.clientX - gaze.x) * TOUCH_TURN * feel.look;
      asked.tip = MathUtils.clamp(asked.tip - (event.clientY - gaze.y) * TOUCH_TURN * feel.look, -TIP_MOST, TIP_MOST);
      gaze.x = event.clientX;
      gaze.y = event.clientY;
    }
  };
  const onTouchEnd = (event) => {
    if (event.pointerId === stick.id) {
      stick.id = null;
      stick.x = stick.y = 0;
      pad.classList.remove('held');
    } else if (event.pointerId === gaze.id) gaze.id = null;
  };

  const locked = () => document.pointerLockElement === element;
  const onMove = (event) => {
    if (event.pointerType === 'touch') { onTouchMove(event); return; }
    if (!on || !(locked() || dragging)) return;
    asked.turn -= event.movementX * TURN * feel.look;
    asked.tip = MathUtils.clamp(asked.tip - event.movementY * TURN * feel.look, -TIP_MOST, TIP_MOST);
  };
  element.addEventListener('click', () => { if (on && !touched && !locked()) element.requestPointerLock?.()?.catch?.(() => {}); });
  element.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') { onTouch(event); return; }
    touched = false;
    dragging = true;
  });
  window.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') onTouchEnd(event);
    else dragging = false;
  });
  window.addEventListener('pointercancel', onTouchEnd);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('keydown', (event) => {
    if (!on || event.metaKey || event.ctrlKey || event.altKey || typing(event)) return;
    if (event.code in KEYS) { down.add(event.code); event.preventDefault(); }
    if (event.code === 'Space') {
      if (!event.repeat) leap.held = leap.fresh = true;
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    down.delete(event.code);
    if (event.code === 'Space') leap.held = leap.fresh = false;
  });
  window.addEventListener('blur', () => { down.clear(); leap.held = leap.fresh = false; letGo(); });
  let running = false;
  window.addEventListener('keydown', (event) => { if (event.key === 'Shift') running = true; });
  window.addEventListener('keyup', (event) => { if (event.key === 'Shift') running = false; });

  // Stands the walker at a place, facing a point.
  function stand(from, at) {
    feet.x = from[0];
    feet.z = from[2];
    pace.x = pace.z = 0;
    up = lift = sunk = 0;
    aloft = false;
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
    up = lift = sunk = 0;
    aloft = false;
    asked.turn = facing.turn = Math.atan2(-ahead.x, -ahead.z);
    asked.tip = facing.tip = MathUtils.clamp(Math.asin(MathUtils.clamp(ahead.y, -1, 1)), -TIP_MOST, TIP_MOST);
  }

  function stop() {
    on = false;
    down.clear();
    leap.held = leap.fresh = false;
    letGo();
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
    let top = feel.speed * (running ? feel.run : 1);
    // With no key down the stick is what pushes, and how far it is pushed sets the pace.
    if (!across && !along) {
      const far = Math.hypot(stick.x, stick.y);
      if (far > STICK_REST) {
        across = stick.x;
        along = stick.y;
        top = far < STICK_WALK
          ? feel.speed * (far - STICK_REST) / (STICK_WALK - STICK_REST)
          : feel.speed * (1 + (feel.run - 1) * (far - STICK_WALK) / (1 - STICK_WALK));
      }
    }
    const length = Math.hypot(across, along) || 1;
    const sin = Math.sin(facing.turn);
    const cos = Math.cos(facing.turn);
    // The way the keys push, as a direction on the floor (nothing when no key is down).
    const push = { x: (across * cos + along * sin) / length, z: (along * cos - across * sin) / length };

    // Space held on the floor jumps before the floor can slow the walker.
    if (!aloft && leap.held && (feel.hop || leap.fresh) && feel.jump > 0) {
      lift = Math.sqrt(2 * feel.gravity * feel.jump);
      aloft = true;
      leap.fresh = false;
    }
    if (aloft) {
      if (across || along) {
        const going = pace.x * push.x + pace.z * push.z;
        const sideways = across !== 0 && along === 0;
        const reach = sideways ? top * STRAFE_REACH : top;
        const gain = sideways ? STRAFE_GAIN : going < 0 ? AIR_STOP : AIR_GAIN;
        const add = Math.min(gain * step * reach, reach - going);
        if (add > 0) { pace.x += push.x * add; pace.z += push.z * add; }
        // Forwards or backwards alone turns the motion toward the push and keeps its pace.
        const speed = Math.hypot(pace.x, pace.z);
        if (across === 0 && speed > 0) {
          const dot = (pace.x * push.x + pace.z * push.z) / speed;
          if (dot > 0) {
            const bend = feel.air * dot * dot * step * (top / 10);
            const x = pace.x + push.x * bend;
            const z = pace.z + push.z * bend;
            const size = Math.hypot(x, z);
            pace.x = (x / size) * speed;
            pace.z = (z / size) * speed;
          }
        }
      }
      lift -= feel.gravity * step;
      up += lift * step;
      if (up <= 0) {
        sunk = Math.min(sunk - lift * SINK, SINK_MOST);
        up = lift = 0;
        aloft = false;
      }
    } else {
      const gain = follow(feel.ease);
      pace.x += (push.x * top - pace.x) * gain;
      pace.z += (push.z * top - pace.z) * gain;
    }
    sunk *= Math.exp(-step / SINK_SEC);

    const before = { ...feet };
    feet.x = MathUtils.clamp(feet.x + pace.x * step, -bounds.x, bounds.x);
    feet.z = MathUtils.clamp(feet.z + pace.z * step, -bounds.z, bounds.z);
    // Against a wall the walker slides along it and keeps no pace into it.
    if (Math.abs(feet.x) === bounds.x) pace.x = 0;
    if (Math.abs(feet.z) === bounds.z) pace.z = 0;
    if (!aloft) walked += Math.hypot(feet.x - before.x, feet.z - before.z);

    const moving = Math.min(Math.hypot(pace.x, pace.z) / Math.max(feel.speed, 0.01), 1);
    const rise = aloft ? 0 : Math.abs(Math.sin((walked / STRIDE) * Math.PI)) * BOB_HIGH * feel.bob * moving;
    camera.position.set(feet.x, feel.head + up + rise - sunk, feet.z);
    camera.rotation.set(facing.tip, facing.turn, 0);
    if (camera.fov !== feel.fov) {
      camera.fov = feel.fov;
      camera.updateProjectionMatrix();
    }
  }

  // The feel as sliders for a panel: each can be read, set and put back as it came.
  const sliders = Object.entries(FEEL).filter(([name]) => !(name in SWITCHES)).map(([name, range]) => ({
    name, ...range,
    get: () => feel[name],
    set: (value) => { feel[name] = value; keep(); },
    reset: () => { feel[name] = range.value; keep(); },
  }));
  const switches = Object.entries(SWITCHES).map(([name, title]) => ({
    name: title, note: FEEL[name].note,
    get: () => feel[name] > 0,
    set: (yes) => { feel[name] = yes ? 1 : 0; keep(); },
  }));

  // Takes the mouse for looking about, where the browser allows it without a click.
  const lock = () => { if (on && !touched && !locked()) element.requestPointerLock?.()?.catch?.(() => {}); };

  return {
    feel, sliders, switches, stand, start, stop, update, lock, locked,
    get on() { return on; },
    // Whether the picture was last touched with a finger and not a mouse.
    get touched() { return touched; },
    // Pace over the floor in m/s, and the height of the feet above it.
    get pace() { return Math.hypot(pace.x, pace.z); },
    get up() { return up; },
  };
}
