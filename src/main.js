// pulsr as a kinetic light sculpture in a hall. WebGPU only.
import plan from './hall/plan.json';
import { Color, FogExp2, Group, HalfFloatType, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGPURenderer } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSound } from './sound.js';
import { createCords } from './hall/cords.js';
import { createRoom, LABEL_NAME, ROOM_FILES } from './hall/room.js';
import { createIntro } from './intro.js';
import { createLights } from './hall/lights.js';
import { createFinish } from './hall/finish.js';
import { createDebug } from './debug.js';
import { createShare } from './share.js';
import { createWalk } from './walk.js';
import { createSpace } from './space.js';
import { createTune } from './tune.js';
import { createTransport } from './transport.js';
import { createEditor } from './editor.js';
import { createSteer } from './steer.js';
import { fetchOpeningSounds } from './patterns/opening-sounds.js';

// Densities offered in the debug panel.
const DENSITIES = [0.5, 0.75, 1, 1.5, 2];
// Left to itself the page picks its own density to hold its frame rate: between these, in
// steps of this much, and never more than the screen has pixels for. Where it settles is
// kept for the next visit.
const AUTO = { least: 0.5, most: 2, step: 0.125, start: 1 };
const SETTLED = 'pulsr-hall.density';
// Frames drawn a second at most, whatever the screen refreshes at.
const MOST_FPS = 60;
// On a screen that goes brighter than white, how many times white the cords are shown at
// where they burn brightest. The screen shows as much of it as it can.
const PEAK = 5;
// A thing's shaders are compiled the first time it is drawn, which stalls that frame. So
// for this many frames at the start everything is drawn, in view or not, while the
// opening screen is still up.
const REHEARSAL_FRAMES = 6;
// The page a click on the wall label opens, and how near it the visitor has to stand, in
// metres.
const LABEL_OPENS = 'https://github.com/1337raspberry';
const LABEL_REACH = 4;
// Seconds between the visitor coming in and the opening pattern being played: time to see
// the cords hanging flat and to take a few steps.
const OPENING_AFTER_SEC = 2;
// The page is ready to be come into once it has drawn this many frames in a row on time
// (a frame is late past this many milliseconds), or this many seconds have gone by on a
// machine that never does. Its sounds are waited for no longer than the last of these.
const READY = { steadyFrames: 90, lateMs: 1.5 * (1000 / 60), atMostSec: 20, soundsAtMostSec: 15 };

// Where the choice to go past white is kept between visits.
const PAST_WHITE = 'pulsr-hall.hdr';
// What the settings panel opens on, by group: the names shown, or true for a whole group.
// The rest waits behind "all the sliders".
const BRIEF = {
  sound: ['volume', 'room simulation'],
  ridge: ['speed'],
  cords: ['warmth'],
  light: ['day', 'cast', 'exposure'],
  sculpture: ['winch lines'],
  'baked light': true,
  screen: true,
  effects: true,
};
// How close to a wall a walker gets, in metres, and how far ahead the camera turns about
// when walking is switched off.
const WALL_CLEAR = 0.3;
const ORBIT_REACH = 4;
// The hall is drawn in units of its own, this much of a metre each, and set in the scene
// at that scale, so that the scene itself is in metres.
const SCALE = plan.scale;
// How high a standing person's eyes are, in the hall's units.
const EYE = 2 / SCALE;
// Places to stand: where the camera is and what it looks at, in the hall's units.
const END = plan.room.long / 2;
const VIEWS = Object.fromEntries(Object.entries({
  door: { from: [3, EYE, END - 1.5], at: [-0.5, 4.2, -4] },
  side: { from: [-13, EYE, 2], at: [2, 3.6, -7] },
  under: { from: [1.5, 2.2, 9.5], at: [0, 4.6, -8] },
  high: { from: [12, 11, END - 1], at: [0, 3, -4] },
  horns: { from: [0, EYE, -9], at: [0, 5.4, -END] },
  back: { from: [-11, EYE, 2 - END], at: [4, 4.5, 6] },
  label: { from: [-12.6, EYE - 0.6, END - 8], at: [-15, 4.5, END - 10.5] },
  plaque: { from: [-11, EYE, END - 6.5], at: [-15, 4.4, END - 10.5] },
  bench: { from: [-10.2, EYE, 1.5], at: [-13.2, 1.3, -1.5] },
  beams: { from: [5, EYE, 7], at: [-3, 14.6, 1] },
  floor: { from: [6, EYE, 12], at: [3, 0, 8] },
  mouth: { from: [6.5, 5.6, -15], at: [9, 6.2, -24] },
  exit: { from: [1.5, EYE, END - 11], at: [0, 5, END] },
  sign: { from: [0.4, 9.2, END - 4.5], at: [0, 10.6, END] },
  foot: { from: [-6, 3, END - 5], at: [-9, 0, END] },
}).map(([name, { from, at }]) => [name, { from: from.map((n) => n * SCALE), at: at.map((n) => n * SCALE) }]));

// What the address asks for: `still` holds the demo at that many seconds for a
// repeatable picture, `view` picks where to stand, `day` is the daylight from 0 to 1,
// and `bounce=0` or `blend=0` leave a part of the finish out, to see what it costs. The picture
// keeps to an ordinary screen's range unless going past white is switched on in the panel;
// `hdr=1` starts with it on, whatever the screen says, `hdr=0` leaves the switch out, and
// `peak` is how far past.
const asked = new URLSearchParams(location.search);
const number = (name, fallback) => (asked.has(name) && Number.isFinite(+asked.get(name)) ? +asked.get(name) : fallback);
const still = asked.has('still') ? number('still', 20) : null;
const settings = { day: number('day', 0.18), glow: number('glow', 1), lamps: number('lamps', 1), exposure: number('exposure', 1), peak: number('peak', PEAK) };

// Called when the page cannot start, to clear the way for saying why.
let halted = () => document.getElementById('intro')?.remove();

async function start() {
  // The page opens on a screen that waits for everything and is then clicked through;
  // a still has none, and `intro=0` leaves it out. The opening pattern is played as the
  // visitor comes in (`opening=0` leaves that out), and its sounds are asked for at once,
  // beside the hall's own loading.
  const opens = still === null && asked.get('opening') !== '0';
  let entered = () => {};
  const intro = still === null && asked.get('intro') !== '0'
    ? createIntro({ parts: ['hall', 'picture', 'sound'], onEnter: () => entered() })
    : (document.getElementById('intro').remove(), null);
  halted = () => intro?.drop();
  const sounds = opens ? fetchOpeningSounds() : [];
  let fetched = 0;
  // A share for Strudel itself, beside one for each sound.
  const soundAlong = (made) => intro?.progress('sound', (fetched + (made ? 1 : 0)) / (sounds.length + 1), 'loading the music');
  sounds.forEach((each) => each.then(() => { fetched++; soundAlong(false); }));
  intro?.progress('hall', 0, 'loading the hall');
  if (!navigator.gpu) throw new Error('This needs WebGPU, which this browser does not have.');
  // A screen that can go brighter than white is given a canvas that can say so, but the
  // picture stays inside an ordinary screen's range until that is asked for: it is made to
  // look right on any screen, and going past white is an extra. The choice is kept.
  const bright = asked.get('hdr') === '1' || (window.matchMedia('(dynamic-range: high)').matches && asked.get('hdr') !== '0');
  let pastWhite = asked.get('hdr') === '1';
  if (bright && !asked.has('hdr')) {
    try { pastWhite = localStorage.getItem(PAST_WHITE) === '1'; } catch { /* nothing kept */ }
  }
  const renderer = new WebGPURenderer({ antialias: false, ...(bright ? { outputType: HalfFloatType } : {}) });
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) throw new Error('This needs WebGPU, which this browser does not have.');
  // The density asked for, or null for the page to pick its own.
  let chosen = asked.has('density') ? number('density', 1) : null;
  let settled = AUTO.start;
  try { settled = Number(localStorage.getItem(SETTLED)) || AUTO.start; } catch { /* nothing kept */ }
  const steer = createSteer({
    levels: Array.from({ length: Math.round((AUTO.most - AUTO.least) / AUTO.step) + 1 }, (_, i) => AUTO.least + i * AUTO.step),
    most: () => Math.min(AUTO.most, window.devicePixelRatio),
    start: settled,
    wanted: 1000 / MOST_FPS,
  });
  const fit = () => {
    renderer.setPixelRatio(chosen ?? steer.level);
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  fit();
  document.body.prepend(renderer.domElement);

  const scene = new Scene();
  const sky = new Color(0.5, 0.66, 1);
  const haze = new Color(0.03, 0.03, 0.035);
  scene.background = sky.clone().multiplyScalar(settings.day * 3);
  scene.fog = new FogExp2(haze.clone().multiplyScalar(0.4 + settings.day), 0.006 / SCALE);

  const camera = new PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 100);
  const view = VIEWS[asked.get('view')] ?? VIEWS.door;
  camera.position.set(...view.from);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...view.at);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.53;
  controls.update();
  // The hall is walked round; `orbit=1`, a still or the panel's switch turn the camera
  // about a point instead, from anywhere in the room.
  const walk = createWalk(camera, renderer.domElement, {
    bounds: { x: (plan.room.wide / 2 - plan.room.pierDeep) * SCALE - WALL_CLEAR, z: (plan.room.long / 2) * SCALE - WALL_CLEAR },
  });
  const ORBIT_FOV = camera.fov;
  const walking = (yes) => {
    controls.enabled = !yes;
    document.body.classList.toggle('walking', yes);
    if (yes) {
      walk.start();
    } else {
      walk.stop();
      camera.fov = ORBIT_FOV;
      camera.updateProjectionMatrix();
      controls.target.copy(camera.position).add(camera.getWorldDirection(controls.target.clone()).multiplyScalar(ORBIT_REACH));
      controls.update();
    }
  };
  walking(still === null && asked.get('orbit') !== '1');

  // The music comes out of the two horns: where each mouth is and the way it points.
  const space = createSpace({
    horns: [-1, 1].map((side) => {
      const at = [(side * plan.horns.apart) / 2, plan.horns.high, -plan.room.long / 2].map((n) => n * SCALE);
      const towards = new Vector3(...plan.horns.aim.map((n) => n * SCALE)).sub(new Vector3(...at)).normalize();
      return { at, towards: towards.toArray() };
    }),
  });
  const ahead = new Vector3();
  const up = new Vector3();
  // Until there is sound the cords hang flat; a still, or `demo=1`, has the silent demo.
  const sound = createSound({ outlet: space.outlet, demo: still !== null || asked.get('demo') === '1' });
  const cords = createCords(sound.history, { ceiling: plan.cords.rig });
  let files = 0;
  const room = await createRoom({ tint: cords.tint, onFile: () => intro?.progress('hall', ++files / (ROOM_FILES + 1), 'loading the hall') });
  const lights = createLights(room);
  const world = new Group();
  world.scale.setScalar(SCALE);
  // The cord bank hangs back from the middle of the room, leaving more floor by the door.
  cords.cords.position.z = cords.winches.position.z = -plan.cords.back;
  world.add(room.group, cords.cords, cords.winches);
  scene.add(world);
  cords.glow.value = settings.glow;
  cords.winches.visible = asked.get('lines') !== '0';

  // The finish is built again whenever one of its parts is switched.
  const exposure = uniform(settings.exposure);
  const peak = uniform(pastWhite ? settings.peak : 1);
  const parts = { exposure, peak, bounce: asked.get('bounce') === '1', blend: asked.get('blend') !== '0', glow: asked.get('bloom') !== '0', mirror: asked.get('mirror') !== '0' };
  let finish = createFinish(renderer, scene, camera, parts);
  const refinish = () => {
    finish.pipeline.dispose?.();
    finish = createFinish(renderer, scene, camera, parts);
    window.hall.finish = finish;
  };
  room.reflect(parts.mirror);

  // The look's sliders, with what follows from each of the light's settings.
  const tune = createTune({
    sound, cords, settings, scale: SCALE,
    changed(key) {
      if (key === 'day') {
        scene.background.copy(sky).multiplyScalar(settings.day * 3);
        scene.fog.color.copy(haze).multiplyScalar(0.4 + settings.day);
      } else if (key === 'glow') cords.glow.value = settings.glow;
      else if (key === 'exposure') exposure.value = settings.exposure;
      else if (key === 'peak' && pastWhite) peak.value = settings.peak;
    },
  }).map((group) => (group.title === 'light' && !bright ? { ...group, sliders: group.sliders.filter((slider) => slider.name !== 'peak') } : group));

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    fit();
  });

  // The clock the ridge runs on: the page's own, or a made-up one for a still.
  let clock = 0;
  if (still !== null) {
    document.body.classList.add('still');
    for (let t = 0; t <= still; t += 1 / 60) sound.advance(t);
    clock = still;
  }

  const part = (key, name, note, after) => ({ name, note, get: () => parts[key], set: (yes) => { parts[key] = yes; after(); } });
  const light = (name, note, key = name) => ({ name, note, get: () => lights.on[key], set: (yes) => { lights.on[key] = yes; } });
  const shown = (name, note, object) => ({ name, note, get: () => object.visible, set: (yes) => { object.visible = yes; } });
  const size = renderer.getDrawingBufferSize.bind(renderer);
  const debug = createDebug({
    densities: DENSITIES,
    brief: BRIEF,
    density: { chosen: () => chosen, set: (value) => { chosen = value; fit(); } },
    groups: [
      { title: 'walk', switches: [{ name: 'on foot', note: 'off: orbit', get: () => walk.on, set: walking }, ...walk.switches], sliders: walk.sliders },
      { title: 'sound', switches: space.switches, sliders: space.sliders },
      ...tune,
      { title: 'sculpture', switches: [shown('cords', `${cords.cords.count}`, cords.cords), shown('winch lines', 'to the rig', cords.winches)] },
      { title: 'baked light', switches: [light('day', 'sun and sky'), light('cords', `${lights.parts} parts`), light('uplights', 'under the horns', 'lamps')] },
      { title: 'screen', switches: [bright ? { name: 'HDR', note: 'cords past white', at: false, get: () => pastWhite, set: (yes) => { pastWhite = yes; peak.value = yes ? settings.peak : 1; try { localStorage.setItem(PAST_WHITE, yes ? '1' : '0'); } catch { /* not kept */ } } } : { name: 'HDR', note: 'not on this screen/browser', off: true, get: () => false, set: () => {} }] },
      { title: 'effects', switches: [part('bounce', 'raytracing', 'screen-space (ssgi)', refinish), part('blend', 'antialiasing', 'traa', refinish), part('glow', 'bloom', 'glow', refinish), part('mirror', 'shiny floor', 'mirror', () => room.reflect(parts.mirror))] },
    ],
    facts: () => {
      const drawn = size(sizeNow);
      const info = renderer.info.render;
      return [
        `${drawn.x} × ${drawn.y} drawn (${(drawn.x * drawn.y / 1e6).toFixed(2)} MP)`,
        `window ${window.innerWidth} × ${window.innerHeight}, screen ${window.devicePixelRatio}×, drawn at ${renderer.getPixelRatio().toFixed(2)}×`,
        `${info.drawCalls} draws, ${(info.triangles / 1000).toFixed(0)}k triangles, ${info.lines} lines`,
        chosen === null ? `auto density: ${steer.level}×, holding ${(1000 / steer.target).toFixed(0)} fps` : `density fixed at ${chosen}×`,
        'no live lights: the room is baked',
        space.delay ? `sound out: ${(space.delay.base * 1000).toFixed(1)} ms in the browser + ${(space.delay.output * 1000).toFixed(1)} ms in the device` : 'sound out: nothing playing yet',
        pastWhite ? `HDR on: cords up to ×${peak.value} white` : bright ? 'HDR off: nothing past white (the screen could)' : 'ordinary screen: nothing past white',
      ];
    },
  });
  const sizeNow = new Vector2();

  const paces = [];
  let before = performance.now();
  let frames = 0;
  // The screen may refresh faster than frames are wanted: those in between are passed over.
  // Refreshes come a little early or late, so a frame within this many milliseconds of
  // being due is drawn.
  const SLACK_MS = 4;
  const every = still === null && asked.get('uncapped') !== '1' ? 1000 / MOST_FPS : 0;
  let due = 0;
  let opening = null;
  // The wall label opens its link, from near enough. A page may not open a tab of its own
  // accord without the browser's pop-up blocker having a say, so the link is a real one,
  // which the visitor's own click follows. With the pointer free, it lies unseen over the
  // whole picture for as long as the pointer is on the card. While the mouse is held for
  // looking round no click can reach a link, so a click with the middle of the view on the
  // card gives the mouse back and shows the link to be clicked.
  const label = scene.getObjectByName(LABEL_NAME);
  const sight = new Raycaster();
  sight.far = LABEL_REACH;
  const dot = document.getElementById('dot');
  const link = document.getElementById('link');
  link.href = LABEL_OPENS;
  link.firstElementChild.textContent = `${LABEL_OPENS.replace('https://', '')} \u2197`;
  const middle = new Vector2(0, 0);
  const pointed = new Vector2();
  const onLabel = (event) => {
    if (!label || !walk.on) return false;
    if (walk.locked()) sight.setFromCamera(middle, camera);
    else if (event) {
      const box = renderer.domElement.getBoundingClientRect();
      pointed.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
      sight.setFromCamera(pointed, camera);
    } else return false;
    return sight.intersectObject(label, false).length > 0;
  };
  const linkShown = () => link.classList.contains('shown');
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    if (!linkShown()) link.classList.toggle('over', !walk.locked() && onLabel(event));
  });
  // Heard before the walker's own click, which would take the mouse for looking round.
  renderer.domElement.addEventListener('click', (event) => {
    if (linkShown()) { link.classList.remove('shown'); return; }
    // A finger's tap on the card shows the link to be tapped.
    if (walk.touched) { if (onLabel(event)) link.classList.add('shown'); return; }
    if (!walk.locked() || !onLabel()) return;
    event.stopImmediatePropagation();
    document.exitPointerLock();
    link.classList.add('shown');
  }, { capture: true });
  link.addEventListener('click', () => link.classList.remove('shown', 'over'));
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') link.classList.remove('shown'); });
  // Everything in the scene is drawn at first, whichever way the camera faces (see
  // REHEARSAL_FRAMES), and then only what is in view again.
  const unculled = [];
  scene.traverse((thing) => { if (thing.frustumCulled) { thing.frustumCulled = false; unculled.push(thing); } });
  // Whether the hall has been given anything to listen to.
  const listening = () => sound.kind !== 'none';
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    if (now < due - SLACK_MS) return;
    due = Math.max(due, now - SLACK_MS) + every;
    paces.push(now - before);
    const gap = now - before;
    if (paces.length > 240) paces.shift();
    before = now;
    if (still === null) clock = now / 1000;
    opening?.frame(gap, now);
    // Fewer pixels when frames come late, more when there is time to spare.
    if (chosen === null && every > 0 && steer.frame(gap, now) !== null) {
      fit();
      try { localStorage.setItem(SETTLED, String(steer.level)); } catch { /* not kept */ }
    }
    sound.advance(clock);
    cords.update(sound.ridge);
    lights.update(sound.history, settings);
    if (walk.on) walk.update(gap / 1000);
    else controls.update();
    dot.classList.toggle('over', onLabel());
    space.hear(camera, ahead, up);
    finish.pipeline.render();
    frames++;
    if (frames === REHEARSAL_FRAMES) for (const thing of unculled.splice(0)) thing.frustumCulled = true;
    debug.frame(gap, performance.now() - now);
  });

  const said = document.getElementById('said');
  const picker = document.getElementById('picker');
  const listen = async (to, payload) => {
    const result = await sound.listen(to, payload);
    said.textContent = result.ok ? { test: 'test signal', mic: 'microphone', files: 'files', dropped: 'files', pattern: 'pattern', screen: 'desktop audio' }[to] : `no sound (${result.why})`;
    return result;
  };
  // X stops whatever is sounding, files or a pattern, and the opening if it has yet to start.
  let hushed = false;
  const hush = () => {
    hushed = true;
    editor.strudel?.stop();
    sound.listen('none');
    said.textContent = 'sound stopped';
  };
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyX' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest?.('input[type=text], textarea, [contenteditable]')) return;
    hush();
  });
  // The button a touch screen has in place of X: it stops what is sounding, and with
  // nothing sounding plays the pattern again.
  const toggle = document.getElementById('sound');
  const sounding = () => listening() || !!editor.strudel?.playing;
  toggle.addEventListener('click', async () => {
    toggle.blur();
    if (sounding()) return hush();
    hushed = false;
    await sound.audio();
    said.textContent = (await editor.start()) ? 'pattern' : said.textContent;
  });
  setInterval(() => { toggle.textContent = sounding() ? '\u25a0 stop' : '\u25b6 play'; }, 250);
  for (const button of document.querySelectorAll('[data-listen]')) {
    button.addEventListener('click', () => {
      if (button.dataset.listen === 'files') picker.click();
      else listen(button.dataset.listen);
    });
  }
  picker.addEventListener('change', () => {
    if (picker.files.length) listen('files', picker.files);
    // Emptied, so that picking the same file again is still a change.
    picker.value = '';
  });
  createTransport({ files: sound.files, listen });
  createShare({ button: document.getElementById('sharing'), listen });
  const editor = createEditor({ sound, listen, button: document.getElementById('patterns'), onLeave: () => walk.lock() });

  // What is waited for before the visitor is asked in: Strudel and the opening's sounds,
  // and then a steady run of frames, counted once those are in so that making them does
  // not break it.
  intro?.progress('hall', 1, 'loading the music');
  const waited = (promise, seconds) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, seconds * 1000))]);
  const music = opens
    ? waited(Promise.all([editor.make().then(() => soundAlong(true)), ...sounds]), READY.soundsAtMostSec)
    : Promise.resolve();
  const steadily = new Promise((resolve) => {
    music.then(() => {
      intro?.progress('sound', 1, 'warming up');
      const from = performance.now();
      let steady = 0;
      opening = {
        frame(gap, now) {
          steady = gap < READY.lateMs ? steady + 1 : 0;
          intro?.progress('picture', steady / READY.steadyFrames);
          if (steady < READY.steadyFrames && now - from < READY.atMostSec * 1000) return;
          opening = null;
          resolve();
        },
      };
    });
  });
  // Coming in: the mouse is taken for looking round and the sound is woken, both inside
  // the click, which is what lets a page do either. The opening pattern follows a little after.
  const begin = async () => {
    if (!opens) return;
    // Asked for inside the click, so that the sound may run when its time comes.
    const context = await sound.audio();
    setTimeout(() => {
      if (context.state === 'running' && !hushed && !listening() && !editor.strudel?.playing) editor.start();
    }, OPENING_AFTER_SEC * 1000);
  };
  entered = () => { walk.lock(); begin(); };
  steadily.then(() => (intro ? intro.ready() : begin()));

  // For the console and for the tools that take stills and timings.
  window.hall = {
    renderer, scene, camera, controls, walk, space, sound, settings, finish, tune, editor, views: VIEWS,
    frames: () => frames,
    // Mean and worst milliseconds between the last frames drawn.
    pace: () => ({ mean: paces.reduce((sum, ms) => sum + ms, 0) / Math.max(paces.length, 1), worst: Math.max(...paces), frames: paces.length }),
    stand(name) {
      if (walk.on) return walk.stand(VIEWS[name].from, VIEWS[name].at);
      camera.position.set(...VIEWS[name].from);
      controls.target.set(...VIEWS[name].at);
      controls.update();
    },
  };
}

start().catch((error) => {
  console.error(error);
  halted();
  const note = document.getElementById('note');
  note.style.display = 'grid';
  note.textContent = error.message;
});
