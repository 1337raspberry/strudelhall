// What the hall is made of: cast concrete, laminated timber, blackened steel. Each is
// worked out from where a point is in the room, with no pictures to fetch. A surface is
// its colour, the height of its relief in metres (how far a point stands out of the flat
// face) and how glossy it is, from 0 (chalk) to 1 (polish).
import {
  abs,
  cameraPosition,
  cross,
  dFdx,
  dFdy,
  float,
  floor,
  fract,
  fwidth,
  max,
  min,
  mix,
  mx_cell_noise_float,
  mx_fractal_noise_float,
  mx_noise_float,
  normalView,
  normalWorld,
  normalize,
  positionView,
  positionWorld,
  select,
  sign,
  sin,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl';

// Size of the panels the concrete was cast against, in metres: their length and height.
const PANEL = [2, 1];
// Width of the groove between two panels, and how deep it is, in metres.
const SEAM = [0.004, 0.003];
// Radius of a tie hole (where a bolt held the two sides of the mould together), the radius
// of the dished cone round it and how deep each goes, in metres. A panel has six.
const TIE = { hole: 0.011, cone: 0.026, deep: 0.012, dish: 0.004 };
// How far one panel can stand proud of the next, in metres.
const LIP = 0.0012;
// Metres from the eye inside which the finest detail (sand, pits, wood fibre) is drawn in
// full, and beyond which it is left out: further off it is smaller than a pixel and only
// flickers.
const CLOSE = [2.5, 8];
// Thickness of one layer of a laminated beam, and the width of a bench's planks, in metres.
const LAYER = 0.045;
const PLANK = 0.11;
// Width of a year's growth in the timber, in metres.
const RING = 0.007;
// Height above the floor, in metres, over which timber is a beam and under which a bench.
const BEAMS_FROM = 2;
// The timber's relief, in metres: how far the hard late wood of a ring stands over the soft
// early wood worn away between, how deep the fibres' furrows are, how far one layer can
// stand proud of the next, and the width and depth of the groove where two layers meet.
const GRAIN = { ring: 0.0035, fibre: 0.0022, lip: 0.002, groove: [0.004, 0.006] };
// A door leaf, in metres: the gap down the middle where the two meet, the height of the
// steel plate along its foot, and the slot of wired glass (its middle, measured from the
// meeting edge and from the floor, and half its width and height).
const LEAF = { gap: 0.012, plate: 0.24, glass: [0.2, 1.52], half: [0.065, 0.42], bead: 0.02 };
// Spacing of the wires in the glass, in metres.
const WIRE = 0.0125;

const p = positionWorld;
// 1 close to the eye, 0 far from it.
const close = smoothstep(CLOSE[1], CLOSE[0], p.sub(cameraPosition).length());
const toUnit = (noise) => noise.mul(0.5).add(0.5);

// The normal of a surface whose relief is `height` metres, as the eye sees it: the flat
// face's own, tipped by how the height changes from one pixel to the next.
export function tipped(height) {
  const acrossX = dFdx(positionView);
  const acrossY = dFdy(positionView);
  const r1 = cross(acrossY, normalView);
  const r2 = cross(normalView, acrossX);
  const det = acrossX.dot(r1);
  const slope = sign(det).mul(dFdx(height).mul(r1).add(dFdy(height).mul(r2)));
  return normalize(abs(det).mul(normalView).sub(slope));
}

// Concrete cast against smooth panels: each panel a shade of its own and a hair proud of
// its neighbours, a groove between them, six tie holes a panel, clouds of lighter and
// darker grey from the pour, pits where air was caught, and streaks where water has run
// down the walls. `panels: false` is a single smooth casting.
export function concrete(tone, { panels = true } = {}) {
  const level = abs(normalWorld.y).greaterThan(0.5);
  const u = select(level, p.x, p.x.add(p.z));
  const v = select(level, p.z, p.y);
  const upright = select(level, float(0), float(1));

  const cloud = mx_fractal_noise_float(p.mul(0.9), 3, 2, 0.5);
  const blotch = mx_noise_float(p.mul(vec3(3, 5, 3)));
  const swell = mx_noise_float(p.mul(2.5));
  const clusters = smoothstep(-0.1, 0.5, mx_noise_float(p.mul(3.3).add(40)));
  const pits = smoothstep(0.5, 0.72, mx_noise_float(p.mul(85))).mul(clusters).mul(close);
  const sand = mx_noise_float(p.mul(700)).mul(close);
  // Streaks start under the roof and at the grooves, and thin out on the way down.
  const run = smoothstep(0.2, 0.75, mx_noise_float(vec3(u.mul(4.5), v.mul(0.3), 3)));
  const fine = toUnit(mx_noise_float(vec3(u.mul(30), v.mul(1.2), 9)));
  const streak = run.mul(mix(0.5, 1, fine)).mul(smoothstep(0.8, 4.6, p.y)).mul(upright);
  const damp = smoothstep(0.45, 0, p.y.add(blotch.mul(0.12))).mul(upright);

  let shade = cloud.mul(0.11).add(1)
    .mul(blotch.mul(0.035).add(1))
    .mul(sand.mul(0.04).add(1))
    .mul(pits.mul(-0.4).add(1))
    .mul(streak.mul(-0.13).add(1))
    .mul(damp.mul(-0.16).add(1));
  let height = swell.mul(0.0012).add(pits.mul(-0.0015)).add(sand.mul(0.00012));
  let gloss = float(0.24).mul(pits.oneMinus()).mul(streak.mul(-0.4).add(1));

  if (panels) {
    const at = vec2(u.div(PANEL[0]), v.div(PANEL[1]));
    const cell = fract(at);
    const own = mx_cell_noise_float(vec3(floor(at), 7.3));
    const toEdge = min(min(cell.x, cell.x.oneMinus()).mul(PANEL[0]), min(cell.y, cell.y.oneMinus()).mul(PANEL[1]));
    const groove = smoothstep(SEAM[0], 0, toEdge);
    // Metres from the nearest tie hole's middle: three along a panel, two up it.
    const toTie = fract(cell.mul(vec2(3, 2))).sub(0.5).mul(vec2(PANEL[0] / 3, PANEL[1] / 2)).length();
    const hole = smoothstep(TIE.hole, TIE.hole * 0.6, toTie).mul(upright);
    const dish = smoothstep(TIE.cone, TIE.hole, toTie).mul(upright);
    // A hole weeps a little: a short dark trail below it.
    const below = fract(cell.y.mul(2)).sub(0.5).mul(PANEL[1] / 2);
    const across = fract(cell.x.mul(3)).sub(0.5).mul(PANEL[0] / 3);
    const weep = smoothstep(0.02, 0.004, abs(across)).mul(smoothstep(-0.3, 0, below)).mul(smoothstep(0.004, -0.004, below)).mul(upright);
    shade = shade
      .mul(own.mul(0.09).add(0.955))
      .mul(groove.mul(-0.4).add(1))
      .mul(dish.mul(-0.12).add(1))
      .mul(hole.mul(-0.75).add(1))
      .mul(weep.mul(-0.1).add(1));
    height = height
      .add(own.sub(0.5).mul(2 * LIP))
      .sub(groove.mul(SEAM[1]))
      .sub(dish.mul(TIE.dish))
      .sub(hole.mul(TIE.deep));
    gloss = gloss.mul(groove.oneMinus()).mul(hole.oneMinus());
  }
  return { colour: vec3(1, 0.985, 0.96).mul(tone).mul(shade), height, gloss };
}

// Timber in layers glued one on another: laminated beams overhead, planks on the benches.
// Each layer is cut from a different part of a different tree, so its growth rings sit
// round a middle of its own and it has its own shade.
export function timber(tone) {
  const beam = p.y.greaterThan(BEAMS_FROM);
  // Along the grain, up the stack of layers, and across it.
  const along = select(beam, p.x, p.z);
  const stack = select(beam, p.y, p.x);
  const other = select(beam, p.z, p.y);
  const thick = select(beam, float(LAYER), float(PLANK));
  // A beam's layers are in lengths, joined end to end at a different place in each.
  const layer = floor(stack.div(thick));
  const length = floor(along.div(3.1).add(mx_cell_noise_float(vec2(layer, 5)).mul(7)));
  const own = mx_cell_noise_float(vec3(layer, length, 3));
  const other2 = mx_cell_noise_float(vec3(layer, length, 11));
  const within = fract(stack.div(thick));
  const toJoin = min(within, within.oneMinus()).mul(thick);
  const glue = smoothstep(0.0011, 0, toJoin);
  const groove = smoothstep(GRAIN.groove[0], 0, toJoin);

  // The rings, seen where this layer was cut through them: circles round the tree's
  // middle, which runs along the grain and wanders a little.
  const from = vec2(within.sub(0.5).mul(thick).add(own.sub(0.5).mul(0.16)), other.add(other2.sub(0.5).mul(0.22)));
  const seed = layer.mul(13.7).add(length.mul(5.3));
  const wander = mx_noise_float(vec3(along.mul(0.5), from.mul(5)).add(seed)).mul(0.008)
    .add(mx_noise_float(vec3(along.mul(0.12), seed, 1)).mul(0.02));
  const ring = from.length().add(wander).div(RING);
  // Rings thinner than a pixel are left as their mean shade.
  const sharp = smoothstep(0.7, 0.25, fwidth(ring));
  const late = mix(0.25, toUnit(sin(ring.mul(Math.PI * 2))).pow(5), sharp);
  const fibre = mx_noise_float(vec3(along.mul(9), stack.mul(600), other.mul(600))).mul(close);
  // Longer, deeper furrows that show from further off.
  const furrow = mx_noise_float(vec3(along.mul(2.5), stack.mul(140), other.mul(140)).add(seed));
  const figure = mx_noise_float(vec3(along.mul(1.3), stack.mul(9), other.mul(9)).add(seed));

  const shade = mix(1.07, 0.74, late)
    .mul(own.mul(0.26).add(0.87))
    .mul(figure.mul(0.06).add(1))
    .mul(fibre.mul(0.07).add(1))
    .mul(furrow.mul(0.05).add(1))
    .mul(groove.mul(-0.25).add(1))
    .mul(glue.mul(-0.45).add(1));
  // Late wood is redder as well as darker.
  const hue = mix(vec3(1, 1, 1), vec3(1.04, 0.9, 0.74), late);
  const height = late.mul(GRAIN.ring)
    .add(fibre.mul(GRAIN.fibre * 0.5)).add(furrow.mul(GRAIN.fibre))
    .add(own.sub(0.5).mul(2 * GRAIN.lip))
    .sub(groove.mul(GRAIN.groove[1]));
  const gloss = float(0.34).mul(late.mul(0.3).add(0.8)).mul(glue.oneMinus());
  return { colour: vec3(...tone).mul(hue).mul(shade), height, gloss };
}

// Blackened steel: near black, mottled blue and brown where the scale formed unevenly.
export function steel(tone) {
  const mottle = mx_fractal_noise_float(p.mul(7), 3, 2, 0.5);
  const scale = mx_noise_float(p.mul(60)).mul(close);
  const colour = vec3(...tone).mul(mottle.mul(0.35).add(1)).mul(mix(vec3(0.9, 0.97, 1.12), vec3(1.12, 1, 0.88), toUnit(mottle)));
  return { colour, height: scale.mul(0.00025), gloss: float(0.55).add(mottle.mul(0.12)) };
}

// One flat colour with a gloss: lacquered doors, brass, a printed board.
export const plain = (tone, gloss = 0.2) => ({ colour: vec3(...tone), height: null, gloss: float(gloss) });

// A leaf of a steel fire door: paint with the faint pebbling a roller leaves, a brushed
// steel plate along the foot where feet and trolleys meet it, and a slot of wired glass
// in a raised bead, dark because the corridor behind is unlit.
// `scale` is how many times the size it is drawn at here the door stands, from the floor up.
export function door(tone, scale = 1) {
  const u = abs(p.x).div(scale).sub(LEAF.gap);
  const v = p.y.div(scale);
  // Metres outside the glass slot's edge; less than nothing is inside it.
  const out = max(abs(u.sub(LEAF.glass[0])).sub(LEAF.half[0]), abs(v.sub(LEAF.glass[1])).sub(LEAF.half[1]));
  const glass = smoothstep(0.001, -0.001, out);
  const bead = smoothstep(-0.001, 0.001, out).mul(smoothstep(LEAF.bead, LEAF.bead - 0.003, out));
  const cell = fract(vec2(u, v).div(WIRE)).sub(0.5);
  const wire = smoothstep(0.0011, 0.0004, min(abs(cell.x), abs(cell.y)).mul(WIRE)).mul(close);
  const plate = smoothstep(LEAF.plate + 0.001, LEAF.plate - 0.001, v);
  const brushed = mx_noise_float(vec3(u.mul(3), v.mul(700), 2)).mul(close);
  const peel = mx_noise_float(p.mul(vec3(260, 260, 1))).mul(close);
  const wear = toUnit(mx_noise_float(vec3(u.mul(6), v.mul(2), 5)));

  const paint = vec3(...tone).mul(peel.mul(0.05).add(1)).mul(mix(0.9, 1.06, wear)).mul(bead.mul(-0.12).add(1));
  const steelPlate = vec3(0.3, 0.3, 0.31).mul(brushed.mul(0.12).add(1));
  const pane = vec3(0.01, 0.014, 0.013).add(wire.mul(0.035));
  const colour = mix(mix(paint, steelPlate, plate), pane, glass);
  const height = bead.mul(0.006).sub(glass.mul(0.004)).add(plate.mul(0.0015)).add(peel.mul(0.00008)).add(brushed.mul(plate).mul(0.00005));
  const gloss = mix(mix(float(0.42), float(0.75), plate), float(0.95), glass);
  return { colour, height, gloss };
}
