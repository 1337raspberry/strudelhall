// The sculpture: a bank of glowing cords hung across the hall, one for each row of the
// ridge. A cord does not travel. The shape passes from each cord to the one behind it,
// as motors would hand it on, so the wave still runs to the back of the bank.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  FloatType,
  InstancedMesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  NearestFilter,
  RedFormat,
} from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  float,
  instanceIndex,
  int,
  ivec2,
  max,
  min,
  mix,
  modelScale,
  modelViewMatrix,
  normalLocal,
  normalize,
  positionPrevious,
  screenSize,
  select,
  sin,
  textureLoad,
  uniform,
  uniformArray,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import plan from './plan.json';

// Cords in the bank, front to back.
export const CORDS = plan.cords.count;
// Metres between one cord and the next.
export const SPACING = plan.cords.spacing;
// Metres a cord spans from end to end.
export const SPAN = plan.cords.span;
// Metres above the floor a cord hangs at rest, and how far the loudest sound lifts it.
export const REST = plan.cords.rest;
export const LIFT = plan.cords.lift;
// Radius of a cord, in metres, and the sides of its cross-section.
const RADIUS = 0.028;
const SIDES = 6;
// A winch line every this many points along a cord, as the page opens.
const HANG_EVERY = plan.cords.hangEvery;
// The fewest and the most winch lines a cord can be given.
const HANGS = [8, 128];
// Radius of a winch line, in the hall's units, and the sides of its cross-section.
const LINE_RADIUS = 0.009;
const LINE_SIDES = 4;
// The least radius a winch line is drawn at, in pixels: a thinner one is drawn this wide and
// fainter by as much, so that a far line fades instead of flickering between pixels.
const LINE_LEAST_PX = 0.5;
// How see-through a winch line is, 0 to 1, how bright its own grey is, how much of its
// cord's light its foot catches, and how far up it that light reaches, in the hall's units.
const LINE_OPACITY = 0.5;
const LINE_TONE = 0.15;
const LINE_CATCH = 0.78;
const LINE_REACH = 0.3;
// Light a cord gives off at rest and at its highest, in the picture's own units.
const GLOW_REST = 1;
const GLOW_PEAK = 13;
// The power a cord's height is raised to for its glow: higher keeps the glow to the peaks.
const GLOW_CURVE = 1.6;
// How the cords hang and glow, each of which can be changed as the page runs: the height
// they rest at and the most they lift, in the hall's units, their radius, and their glow.
export const LOOK = {
  rest: uniform(REST),
  lift: uniform(LIFT),
  radius: uniform(RADIUS),
  glowRest: uniform(GLOW_REST),
  glowPeak: uniform(GLOW_PEAK),
  glowCurve: uniform(GLOW_CURVE),
  // 1 when a cord glows at one level from end to end, as one lamp feeding it would, and
  // how brightly the loudest cord then burns.
  even: uniform(0),
  glowEven: uniform(GLOW_PEAK),
};
// How the winch lines are drawn, each of which can be changed as the page runs.
export const WINCH = {
  radius: uniform(LINE_RADIUS),
  opacity: uniform(LINE_OPACITY),
  tone: uniform(LINE_TONE),
  catch: uniform(LINE_CATCH),
  reach: uniform(LINE_REACH),
};
// A cord that glows evenly has one setting, its brightness: the share of it a silent cord
// keeps and the power its heights are raised to are fixed.
const EVEN_REST = GLOW_REST / GLOW_PEAK;
const EVEN_CURVE = GLOW_CURVE;
// The least height a cord's glow is worked out from.
const FLAT = 1e-6;

// Z of the cord at the front of the bank; the rest stand behind it.
export const FRONT = ((CORDS - 1) * SPACING) / 2;

export function createCords(history, { ceiling }) {
  const width = history.width;
  const capacity = history.capacity;

  // This frame's rows, and last frame's for the motion vectors the anti-aliasing needs.
  const make = (data) => {
    const texture = new DataTexture(data, history.width, history.height, RedFormat, FloatType);
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const before = new Float32Array(history.data.length);
  const now = { texture: make(history.data), newest: uniform(0, 'int'), phase: uniform(0) };
  const then = { texture: make(before), newest: uniform(0, 'int'), phase: uniform(0) };

  const tint = uniform(new Color(1, 0.68, 0.384));
  const glow = uniform(1);

  // Texture row of the row cut `back` rows ago; anything newer than the newest is the live row.
  const rowOf = (state, back) =>
    select(back.lessThan(0), int(0), int(1).add(state.newest.sub(back).add(capacity).mod(capacity)));
  // A row's height at point `j`, eased over its neighbours as a cord's own stiffness would.
  const along = (state, row, j) => {
    const at = (offset) => textureLoad(state.texture, ivec2(clamp(j.add(offset), 0, width - 1), row)).x;
    return at(-1).mul(0.25).add(at(0).mul(0.5)).add(at(1).mul(0.25));
  };
  // Height, 0 to 1, of cord `cord` at point `j`. The first cord is the live row; each
  // other is on its way from the row it held to the row the cord in front held.
  const heightOf = (state, cord, j) => {
    const held = along(state, rowOf(state, cord.sub(1)), j);
    const next = along(state, rowOf(state, cord.sub(2)), j);
    return select(cord.equal(0), along(state, int(0), j), mix(held, next, state.phase));
  };
  // Each cord's glow when it is even from end to end: the mean of what its points would give.
  const evenly = new Array(CORDS).fill(0);
  const evens = uniformArray(evenly, 'float');
  // How far a point at height `h` on cord `cord` is from its dimmest glow to its brightest.
  // How brightly a point at height `h` burns, on a cord whose even level is `level`.
  const brightOf = (h, level) => mix(
    mix(LOOK.glowRest, LOOK.glowPeak, h.max(FLAT).pow(LOOK.glowCurve)),
    LOOK.glowEven.mul(mix(EVEN_REST, 1, level)),
    LOOK.even,
  );
  const xOf = (j) => float(j).div(width - 1).sub(0.5).mul(SPAN);
  const zOf = (cord) => float(FRONT).sub(float(cord).mul(SPACING));

  // The cords: one tube, drawn once per cord.
  const rings = width;
  const points = rings * SIDES;
  const alongIx = new Float32Array(points);
  const ringAngle = new Float32Array(points);
  const index = [];
  for (let j = 0; j < rings; j++) {
    for (let s = 0; s < SIDES; s++) {
      alongIx[j * SIDES + s] = j;
      ringAngle[j * SIDES + s] = (s / SIDES) * Math.PI * 2;
      if (j === rings - 1) continue;
      const a = j * SIDES + s;
      const b = j * SIDES + ((s + 1) % SIDES);
      index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
  }
  const tube = new BufferGeometry();
  tube.setAttribute('position', new BufferAttribute(new Float32Array(points * 3), 3));
  tube.setAttribute('normal', new BufferAttribute(new Float32Array(points * 3), 3));
  tube.setAttribute('alongIx', new BufferAttribute(alongIx, 1));
  tube.setAttribute('ringAngle', new BufferAttribute(ringAngle, 1));
  tube.setIndex(index);

  const lifted = varying(float(0), 'cordLift');
  const level = varying(float(0), 'cordLevel');
  const skin = new MeshStandardNodeMaterial();
  skin.positionNode = Fn(() => {
    const j = int(attribute('alongIx', 'float'));
    const cord = int(instanceIndex);
    const h = heightOf(now, cord, j);
    const slope = heightOf(now, cord, j.add(1)).sub(heightOf(now, cord, j.sub(1))).mul(LOOK.lift);
    const run = normalize(vec3((2 * SPAN) / (width - 1), slope, 0));
    const up = vec3(run.y.negate(), run.x, 0);
    const angle = attribute('ringAngle', 'float');
    const out = up.mul(cos(angle)).add(vec3(0, 0, 1).mul(sin(angle)));
    normalLocal.assign(out);
    lifted.assign(h);
    level.assign(evens.element(cord));
    const x = xOf(j);
    const z = zOf(cord);
    const rim = out.mul(LOOK.radius);
    positionPrevious.assign(vec3(x, heightOf(then, cord, j).mul(LOOK.lift).add(LOOK.rest), z).add(rim));
    return vec3(x, h.mul(LOOK.lift).add(LOOK.rest), z).add(rim);
  })();
  skin.colorNode = vec3(0.12);
  skin.roughnessNode = float(1);
  skin.metalnessNode = float(0);
  // A dying sound leaves heights too small for a GPU's power function (down to 1e-45), which
  // can answer with no number at all, drawn as a black speck: anything that small is flat.
  skin.emissiveNode = tint.mul(brightOf(lifted, level)).mul(glow);

  const cords = new InstancedMesh(tube, skin, CORDS);
  cords.frustumCulled = false;

  // The winch lines: from the rig down to each cord, evenly along it. One thin tube, drawn
  // once per line; how many a cord has can change, so the most there could be are made.
  const counts = [];
  for (let every = 1; every < width; every++) {
    const per = (width - 1) / every + 1;
    if (Number.isInteger(per) && per >= HANGS[0] && per <= HANGS[1]) counts.push(per);
  }
  counts.sort((a, b) => a - b);
  const per = uniform(0, 'int');
  const every = uniform(0, 'int');
  const corners = LINE_SIDES * 2;
  const lineTip = new Float32Array(corners);
  const lineAngle = new Float32Array(corners);
  const lineIndex = [];
  for (let s = 0; s < LINE_SIDES; s++) {
    for (let tip = 0; tip < 2; tip++) {
      lineTip[s * 2 + tip] = tip;
      lineAngle[s * 2 + tip] = (s / LINE_SIDES) * Math.PI * 2;
    }
    const top = s * 2;
    const next = ((s + 1) % LINE_SIDES) * 2;
    lineIndex.push(top + 1, top, next + 1, next + 1, top, next);
  }
  const line = new BufferGeometry();
  line.setAttribute('position', new BufferAttribute(new Float32Array(corners * 3), 3));
  line.setAttribute('tipIx', new BufferAttribute(lineTip, 1));
  line.setAttribute('ringAngle', new BufferAttribute(lineAngle, 1));
  line.setIndex(lineIndex);

  // How much of its width a line is drawn at, how far a point is above the cord, and how
  // far the cord under it is from its dimmest glow to its brightest.
  const thin = varying(float(1), 'lineThin');
  const above = varying(float(0), 'lineAbove');
  const under = varying(float(0), 'lineUnder');
  const wire = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  wire.positionNode = Fn(() => {
    const cord = int(instanceIndex).div(per);
    const j = min(int(instanceIndex).mod(per).mul(every), int(width - 1));
    const tip = attribute('tipIx', 'float');
    const angle = attribute('ringAngle', 'float');
    const x = xOf(j);
    const z = zOf(cord);
    const h = heightOf(now, cord, j);
    const foot = h.mul(LOOK.lift).add(LOOK.rest);
    const centre = vec3(x, mix(float(ceiling), foot, tip), z);
    // A pixel's size at the line's distance, in the units the line is made in.
    const far = modelViewMatrix.mul(vec4(centre, 1)).z.negate().max(0.01);
    const pixel = far.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y)).div(modelScale.x);
    const radius = max(WINCH.radius, pixel.mul(LINE_LEAST_PX));
    const rim = vec3(cos(angle), 0, sin(angle)).mul(radius);
    thin.assign(WINCH.radius.div(radius));
    above.assign(float(ceiling).sub(foot).mul(tip.oneMinus()));
    under.assign(brightOf(h, evens.element(cord)));
    positionPrevious.assign(vec3(x, mix(float(ceiling), heightOf(then, cord, j).mul(LOOK.lift).add(LOOK.rest), tip), z).add(rim));
    return centre.add(rim);
  })();
  const caught = tint.mul(under).mul(glow).mul(WINCH.catch)
    .div(above.div(WINCH.reach).pow2().add(1));
  wire.colorNode = vec3(0.16, 0.15, 0.14).mul(WINCH.tone).add(caught);
  wire.opacityNode = WINCH.opacity.mul(thin);
  const winches = new InstancedMesh(line, wire, CORDS * counts[counts.length - 1]);
  winches.frustumCulled = false;

  // Gives each cord the count on offer nearest to `count` winch lines, and returns it.
  function hang(count) {
    const nearest = counts.reduce((best, each) => (Math.abs(each - count) < Math.abs(best - count) ? each : best));
    per.value = nearest;
    every.value = (width - 1) / (nearest - 1);
    winches.count = CORDS * nearest;
    return nearest;
  }
  hang(Math.floor((width - 1) / HANG_EVERY) + 1);

  // Row of the history's data that was cut `back` rows ago, as `rowOf` finds it.
  const rowAt = (back) => (back < 0 ? 0 : 1 + ((((history.newest - back) % capacity) + capacity) % capacity)) * width;
  // Works out each cord's even glow from this frame's rows.
  function even(phase) {
    for (let c = 0; c < CORDS; c++) {
      const held = rowAt(c - 1);
      const next = c === 0 ? held : rowAt(c - 2);
      let sum = 0;
      let count = 0;
      for (let j = 0; j < width; j += 2, count++) {
        const h = history.data[held + j] + (history.data[next + j] - history.data[held + j]) * phase;
        sum += Math.max(h, FLAT) ** EVEN_CURVE;
      }
      evenly[c] = sum / count;
    }
  }
  // Takes this frame's rows. Call after the history has been brought up to date.
  // What the rows held when they were last taken.
  const taken = new Float32Array(history.data);
  function update(ridge) {
    then.newest.value = now.newest.value;
    then.phase.value = now.phase.value;
    before.set(taken);
    then.texture.needsUpdate = true;
    taken.set(history.data);
    now.newest.value = history.newest;
    now.phase.value = ridge.phase;
    now.texture.needsUpdate = true;
    if (LOOK.even.value > 0) even(ridge.phase);
  }

  return { cords, winches, update, tint, glow, hang, counts };
}

// How brightly each part of the bank is lit, for the lamps that stand in for the cords'
// light on the hall: `across` by `deep` parts, each the mean lift (0 to 1) of its points
// and the mean glow that goes with it. Fills and returns `out`.
export function measure(history, across, deep, out) {
  const width = history.width;
  const capacity = history.capacity;
  const perPart = CORDS / deep;
  const evenly = LOOK.even.value > 0;
  for (let d = 0; d < deep; d++) {
    for (let a = 0; a < across; a++) {
      let lift = 0;
      let light = 0;
      let count = 0;
      const from = Math.floor((a / across) * width);
      const to = Math.floor(((a + 1) / across) * width);
      for (let c = Math.floor(d * perPart); c < (d + 1) * perPart; c += 2) {
        const back = c - 1;
        const row = back < 0 ? 0 : 1 + ((((history.newest - back) % capacity) + capacity) % capacity);
        for (let j = from; j < to; j += 6) {
          const h = history.data[row * width + j];
          lift += h;
          light += evenly
            ? LOOK.glowEven.value * (EVEN_REST + (1 - EVEN_REST) * Math.max(h, 0) ** EVEN_CURVE)
            : LOOK.glowRest.value + (LOOK.glowPeak.value - LOOK.glowRest.value) * Math.max(h, 0) ** LOOK.glowCurve.value;
          count++;
        }
      }
      const part = out[d * across + a];
      part.lift = lift / count;
      part.light = light / count;
    }
    // Cords that glow evenly light every part across the bank alike.
    if (evenly) {
      let mean = 0;
      for (let a = 0; a < across; a++) mean += out[d * across + a].light / across;
      for (let a = 0; a < across; a++) out[d * across + a].light = mean;
    }
  }
  return out;
}
