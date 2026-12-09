// Sliders for the look: how the sound is shaped into a row, how the cords hang and glow,
// and the light in the hall. What is set is kept between visits.
import { SPEED, PARAMS } from './ridge/params.js';
import { LOOK, WINCH } from './hall/cords.js';
import { SURFACE } from './hall/room.js';

// Where the look is kept between visits.
const KEPT = 'pulsr-hall.look';
// The cords' colour from white to amber as `warmth` goes from 0 to 1: what is taken off
// green and blue at 1.
const AMBER = [0.4, 0.77];

// Each slider: its group, name, range, and what it does. `at` is where it starts.
const ridge = (name, min, max, step, note, unit = '') => ({ group: 'ridge', name, at: PARAMS[name], min, max, step, unit, note, to: ({ sound }, value) => sound.ridge.setParams({ [name]: value }) });
const cord = (name, key, min, max, step, note, unit = '') => ({ group: 'cords', name, at: LOOK[key].value, min, max, step, unit, note, to: (_, value) => { LOOK[key].value = value; } });

const winch = (name, key, min, max, step, note, unit = '') => ({ group: 'winches', name, at: WINCH[key].value, min, max, step, unit, note, to: (_, value) => { WINCH[key].value = value; } });

// Each switch: its group, name, and what it does. `at` is how it starts. A slider with a
// `when` is only offered while the switch it names is that way.
const EVEN = 'cords.even glow';
const SWITCHES = [
  { group: 'cords', name: 'even glow', note: 'one level a cord', at: false, to: (_, yes) => { LOOK.even.value = yes ? 1 : 0; } },
];

const SLIDERS = (scale, cords) => [
  { group: 'ridge', name: 'speed', at: SPEED, min: 1, max: 120, step: 1, unit: '/s', note: 'rows cut a second: how fast the shape travels back through the cords', to: ({ sound }, value) => sound.ridge.setParams({ rowMs: 1000 / value }) },
  ridge('attack', 0.01, 1, 0.01, 'how quickly a cord jumps up when the music gets louder'),
  ridge('decay', 0.01, 1, 0.01, 'how quickly a cord falls back when the music gets quieter'),
  ridge('gain', 0.1, 5, 0.05, 'overall boost to how strongly the cords react', '×'),
  ridge('gamma', 0.3, 10, 0.1, 'contrast: higher flattens quiet sounds so only loud ones stand out'),
  ridge('floorCut', 0, 0.98, 0.01, 'ignores anything quieter than this, so background hiss stays flat'),
  ridge('spread', 0, 8, 0.1, 'how far each peak bleeds into its neighbours, making peaks wider'),
  ridge('smooth', 0, 1, 0.01, 'rounds off sharp corners along a cord'),
  ridge('grain', 0, 1, 0.01, 'adds roughness to the peaks'),
  ridge('noise', 0, 1, 0.01, 'adds a slight wiggle to the flat parts of a cord'),
  ridge('span', 0.05, 1, 0.01, "how much of each cord's width the music fills"),
  ridge('edgeTaper', 0, 0.5, 0.01, "how gently peaks shrink towards the two ends of the music's span"),
  ridge('axisCurve', 0.2, 2.5, 0.01, 'bends the bass-to-treble axis: lower gives the bass more room'),

  { ...cord('rest', 'rest', 0.2 / scale, 2.5 / scale, 0.01, 'height the cords hang at with no sound'), show: scale, unit: ' m' },
  { ...cord('lift', 'lift', 0, 3 / scale, 0.01, 'how far the loudest sound lifts a cord'), show: scale, unit: ' m' },
  { ...cord('thick', 'radius', 0.004, 0.12, 0.001, "a cord's radius"), show: scale * 1000, unit: ' mm' },
  { ...cord('glow low', 'glowRest', 0, 4, 0.01, 'how brightly a cord burns at rest'), when: [EVEN, false] },
  { ...cord('glow high', 'glowPeak', 0, 40, 0.1, 'how brightly a cord burns at its highest'), when: [EVEN, false] },
  { ...cord('glow bend', 'glowCurve', 0.3, 5, 0.05, 'higher keeps the glow to the peaks'), when: [EVEN, false] },
  { ...cord('glow', 'glowEven', 0, 40, 0.1, 'how brightly the cords burn'), when: [EVEN, true] },
  { group: 'cords', name: 'warmth', at: 0.8, min: 0, max: 1, step: 0.01, unit: '', note: "the light's colour, from white to amber", to: ({ cords }, value) => { cords.tint.value.setRGB(1, 1 - AMBER[0] * value, 1 - AMBER[1] * value); } },

  { group: 'winches', name: 'per cord', at: cords.winches.count / cords.cords.count, min: cords.counts[0], max: cords.counts[cords.counts.length - 1], step: 1, unit: '', note: 'winch lines on each cord, of the counts that space evenly: 64 is one for each band of the sound', to: ({ cords }, value) => cords.hang(value) },
  { ...winch('thick', 'radius', 0.0005, 0.03, 0.0005, "a winch line's radius"), show: scale * 1000, unit: ' mm' },
  winch('solid', 'opacity', 0, 1, 0.01, 'how solid a winch line is, from unseen to opaque'),
  winch('tone', 'tone', 0, 8, 0.05, "how bright a winch line's own grey is", '×'),
  winch('catch', 'catch', 0, 1, 0.01, "how much of its cord's light a line's foot catches"),
  { ...winch('reach', 'reach', 0.05, 3, 0.01, "how far up a line its cord's light reaches"), show: scale, unit: ' m' },

  { group: 'surfaces', name: 'relief', at: SURFACE.relief.value, min: 0, max: 4, step: 0.05, unit: '×', note: 'how strongly the light picks out grooves, holes and grain', to: (_, value) => { SURFACE.relief.value = value; } },
  { group: 'surfaces', name: 'depth', at: SURFACE.depth.value, min: 0, max: 8, step: 0.1, unit: '×', note: 'how many times its true depth the relief of concrete, steel and the door is drawn at', to: (_, value) => { SURFACE.depth.value = value; } },
  { group: 'surfaces', name: 'wood', at: SURFACE.wood.value, min: 0, max: 8, step: 0.1, unit: '×', note: "how many times its true depth the wood's grain is drawn at", to: (_, value) => { SURFACE.wood.value = value; } },
  { group: 'surfaces', name: 'sheen', at: SURFACE.sheen.value, min: 0, max: 6, step: 0.05, unit: '×', note: 'how strongly concrete, timber and steel shine towards the light', to: (_, value) => { SURFACE.sheen.value = value; } },

  { group: 'light', name: 'day', key: 'day', min: 0, max: 1, step: 0.01, unit: '', note: 'daylight through the roof, from night to full day' },
  { group: 'light', name: 'cast', key: 'glow', min: 0, max: 4, step: 0.01, unit: '×', note: "the cords' light, on themselves and on the room" },
  { group: 'light', name: 'uplights', key: 'lamps', min: 0, max: 3, step: 0.01, unit: '×', note: 'the strips under the horns' },
  { group: 'light', name: 'exposure', key: 'exposure', min: 0.1, max: 5, step: 0.01, unit: '×', note: 'how bright the whole picture is' },
  { group: 'light', name: 'peak', key: 'peak', min: 1, max: 16, step: 0.1, unit: '×', note: "on a screen that goes past white, how far past the brightest things go" },
];

// `settings` holds day, glow, lamps, exposure and peak, and `changed(key)` is told when
// one of them moves. Returns the panel's groups of sliders.
export function createTune({ sound, cords, settings, changed, scale }) {
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}'); } catch { /* nothing kept */ }
  const values = {};
  const keep = () => { try { localStorage.setItem(KEPT, JSON.stringify(values)); } catch { /* not kept */ } };
  const context = { sound, cords };

  const groups = new Map();
  const group = (title) => {
    if (!groups.has(title)) groups.set(title, { title, switches: [], sliders: [] });
    return groups.get(title);
  };
  for (const item of SWITCHES) {
    const id = `${item.group}.${item.name}`;
    const put = (yes) => { values[id] = yes; item.to(context, yes); };
    put(typeof kept[id] === 'boolean' ? kept[id] : item.at);
    group(item.group).switches.push({ name: item.name, note: item.note, at: item.at, get: () => values[id], set: (yes) => { put(yes); keep(); } });
  }
  for (const slider of SLIDERS(scale, cords)) {
    const id = `${slider.group}.${slider.name}`;
    const start = slider.key ? settings[slider.key] : slider.at;
    const put = (value) => {
      values[id] = value;
      // A slider that can only take some values says which it took.
      if (slider.key) { settings[slider.key] = value; changed(slider.key); } else values[id] = slider.to(context, value) ?? value;
    };
    values[id] = start;
    // What was kept is put on, unless the address asked for this setting itself.
    if (Number.isFinite(kept[id]) && !(slider.key && new URLSearchParams(location.search).has(slider.key))) {
      put(Math.min(Math.max(kept[id], slider.min), slider.max));
    }
    const shown = slider.show ?? 1;
    group(slider.group).sliders.push({
      name: slider.name, note: slider.note, unit: slider.unit,
      offered: () => !slider.when || values[slider.when[0]] === slider.when[1],
      min: slider.min * shown, max: slider.max * shown, step: slider.step * shown,
      get: () => values[id] * shown,
      set: (value) => { put(value / shown); keep(); },
      reset: () => { put(start); keep(); },
    });
  }
  return [...groups.values()];
}
