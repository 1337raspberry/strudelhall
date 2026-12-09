// Light in the hall. None of it is worked out as the page runs: the room's light was
// baked ahead of time, and this only says how much of each baked part is on. The cord
// bank is cut into parts, and each part's share follows how brightly its cords burn.
import { measure } from './cords.js';
import plan from './plan.json';

const ACROSS = plan.cords.partsAcross;
const DEEP = plan.cords.partsDeep;
// What a part's baked light is scaled by for each unit of its cords' glow: the baked part
// is a slab of light, and the cords in it are a small share of that slab's surface.
const PART_GAIN = 1.1;
// What the baked daylight is scaled by at full day.
const DAY_GAIN = 3;
// What the baked uplights are scaled by when fully on.
const LAMP_GAIN = 0.6;

export function createLights(room) {
  const parts = Array.from({ length: ACROSS * DEEP }, () => ({ lift: 0, light: 0 }));
  // Which lights are on, for finding out what each one adds.
  const on = { day: true, cords: true, lamps: true };

  // `day` is 0 for night and 1 for full daylight; `glow` scales the cords' light and `lamps`
  // the uplights under the horns.
  function update(history, { day, glow, lamps }) {
    room.lamps.value = on.lamps ? lamps * LAMP_GAIN : 0;
    room.daylight.value = on.day ? day * DAY_GAIN : 0;
    measure(history, ACROSS, DEEP, parts);
    parts.forEach((part, i) => {
      room.glows[i >> 2].value.setComponent(i & 3, on.cords ? part.light * PART_GAIN * glow : 0);
    });
  }

  return { update, on, parts: parts.length };
}
