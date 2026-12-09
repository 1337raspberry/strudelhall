// The hall: a long concrete room with a roof light down its middle and a polished floor.
// Its shape and its light are made ahead of time in Blender (blender/bake_hall.py). The
// light comes as pictures laid over the room: one of the daylight, and one for each part
// of the cord bank, saying what that part lights when it glows. The page adds them up,
// each part by how brightly its cords burn at that moment.
import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  LatheGeometry,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
} from 'three/webgpu';
import {
  cameraPosition,
  cameraViewMatrix,
  clamp,
  float,
  fract,
  fwidth,
  luminance,
  max,
  min,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalView,
  normalWorld,
  normalize,
  positionLocal,
  positionViewDirection,
  positionWorld,
  reflector,
  select,
  sign,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import plan from './plan.json';
import { FRONT, LIFT, REST, SPACING, SPAN } from './cords.js';
import { concrete, door, plain, steel, tipped, timber } from './surfaces.js';

export const WIDE = plan.room.wide;
export const LONG = plan.room.long;
export const HIGH = plan.room.high;
// Parts the cord bank is cut into for its light, across and front to back.
export const PARTS = plan.cords.partsAcross * plan.cords.partsDeep;
// Metres to one of the hall's own units.
const S = plan.scale;
// How the hall's surfaces answer the light, each of which can be changed as the page runs:
// how strongly their relief is shaded, how strongly they shine, and how many times its true
// depth the relief is drawn at.
// The name of the wall label's card in the scene, by which the page finds it.
export const LABEL_NAME = 'label';
export const SURFACE = { relief: uniform(1.85), sheen: uniform(1), depth: uniform(2.3), wood: uniform(0.5) };
// The least and most a surface's relief can change the light on it.
const RELIEF_RANGE = [0.4, 1.8];
// How tight the shine of the dullest and of the glossiest surface is (a power), and how
// much of the light falling on a surface its shine gives back.
const SHINE_TIGHT = [3, 40];
const SHINE = 0.5;
// How much a surface seen edge on shines whatever the light's direction, against its shine
// towards the light.
const SKIM = 0.6;
// One metre, in the hall's own units, for things the size of a person.
const M = 1 / S;
// How far outside the room the dark shell round it stands, in the hall's units: past the
// backs of the horns.
const SHELL = 6;
// How bright the fire exit sign's face is, as many times white.
const SIGN_GLOW = 2.2;
// The wall label, from the plan: how far along the wall from the door it hangs and how
// high its middle is, its width and height, and how far it stands off the wall, in metres.
const LABEL = plan.label;
// The door is drawn to a person's size and then made this many times as wide and as high,
// from the floor up. D is the hall's units to a metre of that drawing.
const DOOR_SCALE = plan.door.scale;
const D = M * DOOR_SCALE;
// The door as drawn, in metres: how high a leaf is, and half the width, the height and the
// depth of the frame round the two.
const DRAWN = { leaf: 2.3, frame: [1, 2.5, 0.16] };
// The picture light over the label: how far above the label's top edge and how far out
// from the wall its lamp is, in metres; the half angles, in degrees, inside which its beam
// is full and outside which there is none; its strength and its colour.
const LAMP = { above: 0.2, out: 0.13, beam: [22, 50], strength: 0.2, tone: [1, 0.86, 0.66] };
// Metres from the eye inside which the floor's finest speckle is drawn, and beyond which not.
const SPECKLE = [2, 7];
// Size of the slabs the floor's joints mark out, in metres across and along the room:
// eight across it and thirteen along.
const BAY = [1.25, 16 / 13];
// A joint between slabs: half its width and its depth, in metres, and how many times that
// depth its edges are lit as, so that they still read from across the room.
const JOINT = { half: 0.005, deep: 0.004, drawn: 3 };
// Share of the floor's mirror picture drawn, against the size of the window.
const MIRROR_SCALE = 0.5;
// Samples taken at each pixel of the mirror picture where an edge crosses it: the cords
// are thin in it, and drawn with one their reflections come out in steps.
const MIRROR_SAMPLES = 4;
// How bright an uplight's own strip is, for each unit of the light it gives.
const STRIP_GLOW = 5;

const load = (loader, url) => new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
// The files the room is made from: its model, the day's and the uplights' light, and the cords'.
export const ROOM_FILES = 3 + PARTS / 4;

// `onFile()` is called as each of the room's files comes in.
export async function createRoom({ tint, onFile = () => {} }) {
  const load = (loader, url) => new Promise((resolve, reject) => loader.load(url, (got) => { onFile(); resolve(got); }, undefined, reject));
  const base = import.meta.env.BASE_URL + 'bake/';
  const exr = new EXRLoader();
  const [model, day, lampLight, ...banks] = await Promise.all([
    load(new GLTFLoader(), base + 'hall.glb'),
    load(exr, base + 'day.exr'),
    load(exr, base + 'lamps.exr'),
    ...Array.from({ length: PARTS / 4 }, (_, i) => load(exr, base + `cords${i}.exr`)),
  ]);
  for (const picture of [day, lampLight, ...banks]) {
    picture.minFilter = LinearFilter;
    picture.magFilter = LinearFilter;
    picture.generateMipmaps = false;
  }

  // How much of each baked light is on: the daylight, the uplights under the horns, and each
  // part of the bank, four to a uniform.
  const daylight = uniform(1);
  const lamps = uniform(1);
  const lampTone = vec3(...plan.uplights.tone);
  const glows = banks.map(() => uniform(new Vector4()));
  // Blender's pictures start at the bottom, the model's UVs at the top.
  const where = vec2(uv().x, float(1).sub(uv().y));
  let cordLight = float(0);
  banks.forEach((picture, i) => {
    cordLight = cordLight.add(texture(picture, where).dot(glows[i]));
  });
  const fromDay = texture(day, where).rgb.mul(daylight);
  const fromCords = tint.mul(cordLight);
  // What falls on a surface, as the brightness a white one would show.
  const fromLamps = lampTone.mul(texture(lampLight, where).r).mul(lamps);
  // The label's picture light is not in the bake: its pool on the wall is worked out here,
  // a cone from the lamp that falls off with the square of the distance.
  const lampAt = vec3((-WIDE / 2) * S + LAMP.out, LABEL.high + LABEL.size[1] / 2 + LAMP.above, (LONG / 2) * S - LABEL.fromDoor);
  const lampAim = normalize(vec3((-WIDE / 2) * S, LABEL.high - LABEL.size[1] * 0.2, (LONG / 2) * S - LABEL.fromDoor).sub(lampAt));
  const fromLamp = positionWorld.sub(lampAt);
  const lampFar = fromLamp.length().max(0.05);
  const inBeam = smoothstep(Math.cos((LAMP.beam[1] * Math.PI) / 180), Math.cos((LAMP.beam[0] * Math.PI) / 180), fromLamp.div(lampFar).dot(lampAim));
  const fromPicture = vec3(...LAMP.tone).mul(inBeam).mul(max(normalWorld.dot(fromLamp.div(lampFar).negate()), 0)).mul(LAMP.strength).div(lampFar.mul(lampFar));
  const light = fromDay.add(fromCords).add(fromLamps).add(fromPicture);

  // The baked light says how much falls on a point but not from where. Where each light
  // is is known, though: the roof light overhead, each part of the bank, the strips under
  // the horns. `aim` is the way to them from a point, each by its share of the light there:
  // long where one light rules, short where they come from all sides.
  const p = positionWorld;
  const towards = (x, y, z) => normalize(vec3(x, y, z).sub(p));
  let pull = towards(0, (HIGH + 2) * S, p.z).mul(luminance(fromDay));
  const across = plan.cords.partsAcross;
  const perPart = plan.cords.count / plan.cords.partsDeep;
  const partX = vec4(...Array.from({ length: across }, (_, a) => ((a + 0.5) / across - 0.5) * SPAN * S));
  banks.forEach((picture, d) => {
    const each = texture(picture, where).mul(glows[d]);
    const sum = each.dot(vec4(1));
    const z = (FRONT - (d + 0.5) * perPart * SPACING - plan.cords.back) * S;
    pull = pull.add(towards(each.dot(partX).div(max(sum, 1e-5)), (REST + LIFT * 0.4) * S, z).mul(sum).mul(luminance(tint)));
  });
  pull = pull.add(towards(sign(p.x).mul((plan.horns.apart / 2) * S), 0, (-LONG / 2 + plan.uplights.out) * S).mul(luminance(fromLamps)));
  const aim = cameraViewMatrix.mul(vec4(pull.div(max(luminance(light), 1e-4)), 0)).xyz;

  // A surface under the baked light: its relief lit from where the light comes, and a
  // shine towards it that is strongest where the eye skims the surface.
  // `depth` is how many times its true depth the relief is drawn at: wood has its own.
  const lit = ({ colour, height, gloss, depth = SURFACE.depth }) => {
    const material = new MeshBasicNodeMaterial();
    const normal = height ? tipped(height.mul(depth)) : normalView;
    const relief = height
      ? clamp(normal.dot(aim).sub(normalView.dot(aim)).mul(SURFACE.relief).add(1), ...RELIEF_RANGE)
      : float(1);
    const half = normalize(normalize(aim.add(vec3(0, 1e-5, 0))).add(positionViewDirection));
    const skim = float(1).sub(max(normalView.dot(positionViewDirection), 0)).pow(5);
    // Written out as arithmetic: a `mix` of nothing but constants, as a surface with a
    // fixed gloss would make it, is refused by Firefox's shader compiler.
    const tight = gloss.mul(SHINE_TIGHT[1] - SHINE_TIGHT[0]).add(SHINE_TIGHT[0]);
    // The lights are broad, so the shine is too: a wide glow towards the light, and a
    // paler one wherever the surface is seen edge on.
    const towardsLight = max(normal.dot(half), 0).pow(tight).mul(aim.length());
    const shine = towardsLight.add(skim.mul(SKIM)).mul(gloss);
    material.colorNode = colour.mul(light).mul(relief).add(light.mul(shine).mul(SHINE).mul(SURFACE.sheen));
    return material;
  };

  // The floor: polished concrete. What it mirrors is drawn from under it and laid on by
  // the angle it is seen at, strongest where the eye skims the surface.
  const mirror = reflector({ resolutionScale: MIRROR_SCALE, samples: MIRROR_SAMPLES });
  mirror.target.rotateX(-Math.PI / 2);
  const cloud = mx_fractal_noise_float(p.mul(0.22), 4, 2, 0.5).mul(0.5).add(0.5);
  const scuff = mx_fractal_noise_float(p.mul(vec3(1.7, 1, 0.6)), 3, 2, 0.5).mul(0.5).add(0.5);
  // Saw-cut joints in a grid.
  const bay = fract(vec2(p.x.div(BAY[0]), p.z.div(BAY[1])));
  const toJoint = vec2(min(bay.x, float(1).sub(bay.x)).mul(BAY[0]), min(bay.y, float(1).sub(bay.y)).mul(BAY[1]));
  const fromJoint = min(toJoint.x, toJoint.y);
  // Far off a joint is narrower than a pixel: there it is drawn a pixel wide and as much
  // fainter, which keeps it from flickering as the eye moves.
  const jointWide = max(fwidth(fromJoint), JOINT.half);
  const resolved = float(JOINT.half).div(jointWide);
  const level = smoothstep(0.0, jointWide, fromJoint);
  const joint = mix(1, level, resolved);
  // The joint is a groove: its sides are tipped away from the nearer joint, so one catches
  // the light and the other is turned from it.
  const steep = level.mul(float(1).sub(level)).mul(4 * JOINT.deep * JOINT.drawn).div(jointWide);
  const alongX = toJoint.x.lessThan(toJoint.y);
  const fall = vec3(select(alongX, sign(bay.x.sub(0.5)), 0), 0, select(alongX, 0, sign(bay.y.sub(0.5)))).mul(steep);
  const grooved = cameraViewMatrix.mul(vec4(normalize(vec3(0, 1, 0).add(fall)), 0)).xyz;
  const edge = mix(1, clamp(grooved.dot(aim).sub(normalView.dot(aim)).mul(SURFACE.relief).add(1), ...RELIEF_RANGE), resolved);
  // The stones and sand in the mix, ground flush and showing as speckle close to.
  const near = smoothstep(SPECKLE[1], SPECKLE[0], p.sub(cameraPosition).length());
  const stones = smoothstep(0.35, 0.7, mx_noise_float(p.mul(vec3(70, 1, 70)))).mul(near);
  const sand = mx_noise_float(p.mul(vec3(900, 1, 900))).mul(near);
  const floorColour = vec3(0.98, 0.99, 1).mul(mix(0.13, 0.2, cloud)).mul(mix(0.55, 1, joint))
    .mul(stones.mul(-0.3).add(1)).mul(sand.mul(0.06).add(1)).mul(edge);
  const facing = max(normalView.dot(positionViewDirection), 0);
  const fresnel = float(0.045).add(float(0.955).mul(float(1).sub(facing).pow(5)));
  mirror.uvNode = mirror.uvNode.add(vec2(mx_noise_float(p.mul(3.1)), mx_noise_float(p.mul(3.1).add(17))).mul(0.0025));
  const dull = lit({ colour: floorColour, height: null, gloss: float(0.5) });
  const polished = new MeshBasicNodeMaterial();
  polished.colorNode = floorColour.mul(light).add(mirror.rgb.mul(fresnel).mul(mix(1, 0.45, scuff)).mul(joint));

  // The beams are the soffit's faces that hang below it: laminated timber on concrete
  // corbels. The slab itself, and the corbels under the beams, are concrete.
  const slab = concrete(plan.tones.soffit);
  const glulam = timber(plan.tones.beam);
  const high = positionWorld.y;
  const isBeam = high.lessThan(HIGH * S - 0.001).and(high.greaterThan((HIGH - plan.room.beamDeep) * S - 0.001));
  const either = (key) => select(isBeam, glulam[key], slab[key]);
  const materials = {
    wall: lit(concrete(plan.tones.wall)),
    soffit: lit({ colour: either('colour'), height: either('height'), gloss: either('gloss'), depth: select(isBeam, SURFACE.wood, SURFACE.depth) }),
    timber: lit({ ...timber(plan.tones.timber), depth: SURFACE.wood }),
    floor: polished,
    // The horns are the back wall's own concrete, cast in one with it.
    horn: lit(concrete(plan.tones.wall, { panels: false })),
    steel: lit(steel(plan.tones.steel)),
    cabinet: lit(door(plan.tones.door, DOOR_SCALE)),
    metal: lit(plain([0.42, 0.42, 0.44], 0.85)),
    casing: lit(plain([0.05, 0.05, 0.055], 0.4)),
    cone: lit(plain(plan.tones.cone, 0.1)),
    trim: lit(plain(plan.tones.trim, 0.8)),
    plaque: lit(plain(plan.tones.plaque, 0.15)),
    ink: lit(plain(plan.tones.ink, 0.15)),
  };
  // The beams are a material of their own in the model, and of the soffit's here, which
  // tells them from the slab by their height.
  materials.beam = materials.soffit;

  const group = model.scene;
  let ground = null;
  let leaves = null;
  let frame = null;
  let plaque = null;
  group.traverse((object) => {
    if (!object.isMesh) return;
    const name = object.material.name;
    if (name === 'floor') ground = object;
    if (name === 'cabinet') leaves = object;
    if (name === 'steel') frame = object;
    // The door's old pull handles and the plugs in the horns' throats give way to what is
    // made below.
    // So does the board on the wall, and the lines that stood in for its words.
    if (name === 'trim' || name === 'cone' || name === 'ink') object.visible = false;
    if (name === 'plaque') { plaque = object; object.visible = false; }
    object.material = materials[name] ?? materials.wall;
  });
  group.add(mirror.target);
  resize(leaves, frame);
  furnish(group, materials, leaves, plaque, lit);

  // The uplights' own strips, let into the floor under each horn.
  const strip = new MeshBasicNodeMaterial();
  strip.colorNode = lampTone.mul(lamps).mul(STRIP_GLOW).add(0.01);
  const { long, wide, out } = plan.uplights;
  for (const side of [-1, 1]) {
    const fitting = new Mesh(new BoxGeometry(long, 0.012, wide), strip);
    fitting.position.set((side * plan.horns.apart) / 2, 0.006, -LONG / 2 + out);
    group.add(fitting);
  }

  // The floor without its mirror picture, which is then not drawn at all.
  const reflect = (yes) => { ground.material = yes ? polished : dull; };

  return { group, reflect, daylight, lamps, glows };
}

// Brings the model's door to the size the plan gives it, about the middle of its foot. A
// model baked before the plan's door changed size is stretched to it, its baked light with
// it; one baked since is already that size and is left as it is.
function resize(leaves, frame) {
  const high = (mesh) => {
    const at = mesh.geometry.attributes.position;
    let top = 0;
    for (let i = 0; i < at.count; i++) top = Math.max(top, at.getY(i));
    return top;
  };
  // How many times its drawn size the model's door is, and how much more it has to grow.
  const now = high(leaves) / (DRAWN.leaf * M);
  const grow = DOOR_SCALE / now;
  if (Math.abs(grow - 1) < 1e-3) return;
  const stretch = (mesh, ours) => {
    const at = mesh.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) {
      if (!ours(at.getX(i), at.getY(i), at.getZ(i))) continue;
      at.setXY(i, at.getX(i) * grow, at.getY(i) * grow);
    }
    at.needsUpdate = true;
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  };
  stretch(leaves, () => true);
  // The frame is one mesh with the rest of the room's steel: its corners are those within
  // its own box at the front wall.
  const [half, top, deep] = DRAWN.frame.map((n, i) => n * M * (i < 2 ? now : 1) + 1e-3);
  const front = plan.room.long / 2;
  stretch(frame, (x, y, z) => Math.abs(x) < half && y < top && z > front - deep);
}

// What is added to the baked room as the page opens, with no light baked for it: the dark
// outside, the horns' drivers, and the door's fittings with the sign over it. Each fitting
// takes the baked light of the door leaf it is on.
function furnish(group, materials, leaves, plaque, lit) {
  const { wide, long, high, kerb } = plan.room;
  const front = long / 2;

  // Beyond the walls is the building, not the sky: a dark shell, open to the sky only above.
  // Without it the sky shows wherever the room's own faces do not cover: behind the horns,
  // and in the floor's mirror at the foot of each wall.
  const dark = new MeshBasicNodeMaterial({ side: BackSide, fog: false });
  dark.colorNode = vec3(0);
  const open = new MeshBasicNodeMaterial({ visible: false });
  const top = high + 0.6 + kerb;
  const shell = new Mesh(new BoxGeometry(wide + SHELL * 2, top + 1, long + SHELL * 2), [dark, dark, open, dark, dark, dark]);
  shell.position.y = (top - 1) / 2;
  group.add(shell);

  // A driver in each horn's throat: a black baffle, and on it a paper cone in a rubber
  // surround with a dust cap at its middle. Unlit but for a little of the room's own grey,
  // as anything is that deep in a hole.
  const H = plan.horns;
  const shade = (grey) => {
    const material = new MeshBasicNodeMaterial({ fog: false });
    material.colorNode = vec3(grey);
    return material;
  };
  for (const side of [-1, 1]) {
    const mouth = new Vector3((side * H.apart) / 2, H.high, -long / 2);
    const towards = new Vector3(...H.aim).sub(mouth);
    towards.divideScalar(towards.z);
    const throat = mouth.clone().addScaledVector(towards, -H.deep);
    const driver = new Mesh(new CircleGeometry(H.throat * 3, 48), shade(0));
    driver.position.copy(throat).addScaledVector(towards, 0.02);
    driver.lookAt(mouth);
    const r = H.throat;
    const profile = [[0, 0.1], [0.3, 0.16], [0.34, 0.02], [0.8, 0.26], [0.88, 0.31], [0.96, 0.27], [1.02, 0.3]]
      .map(([x, y]) => new Vector2(x * r, y * r));
    const cone = new Mesh(new LatheGeometry(profile, 48), shade(0.012));
    cone.position.copy(throat).addScaledVector(towards, 0.03);
    cone.lookAt(mouth);
    cone.rotateX(Math.PI / 2);
    group.add(driver, cone);
  }

  // The baked light at the middle of each door leaf's face, for what is fixed to it.
  const lightOf = {};
  const at = leaves.geometry.attributes.position;
  const map = leaves.geometry.attributes.uv;
  let face = Infinity;
  for (let i = 0; i < at.count; i++) face = Math.min(face, at.getZ(i));
  for (const side of [-1, 1]) {
    const sum = new Vector2();
    let count = 0;
    for (let i = 0; i < at.count; i++) {
      if (Math.abs(at.getZ(i) - face) > 1e-3 || Math.sign(at.getX(i)) !== side) continue;
      sum.x += map.getX(i);
      sum.y += map.getY(i);
      count++;
    }
    lightOf[side] = sum.divideScalar(Math.max(count, 1));
  }
  const fitted = (geometry, material, side, x, y, z) => {
    const uvs = new Float32Array(geometry.attributes.position.count * 2);
    for (let i = 0; i < uvs.length; i += 2) uvs.set([lightOf[side].x, lightOf[side].y], i);
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x * D, y * D, face - z * D);
    group.add(mesh);
    return mesh;
  };
  for (const side of [-1, 1]) {
    // A push bar across the leaf: press it and the door opens.
    const bar = fitted(new CylinderGeometry(0.017 * D, 0.017 * D, 0.72 * D, 16), materials.metal, side, side * 0.46, 1.02, 0.075);
    bar.rotation.z = Math.PI / 2;
    for (const end of [-1, 1]) {
      fitted(new BoxGeometry(0.05 * D, 0.13 * D, 0.085 * D), materials.casing, side, side * 0.46 + end * 0.36, 1.02, 0.0425);
    }
    fitted(new BoxGeometry(0.78 * D, 0.06 * D, 0.012 * D), materials.metal, side, side * 0.46, 1.02, 0.006);
    // A closer at the head of the leaf, and its arm up to the frame.
    fitted(new BoxGeometry(0.26 * D, 0.06 * D, 0.05 * D), materials.metal, side, side * 0.66, 2.2, 0.025);
    fitted(new BoxGeometry(0.3 * D, 0.012 * D, 0.02 * D), materials.metal, side, side * 0.5, 2.236, 0.06);
    fitted(new BoxGeometry(0.03 * D, 0.03 * D, 0.06 * D), materials.metal, side, side * 0.36, 2.236, 0.03);
    // Hinges on the frame's side.
    for (const y of [0.25, 1.15, 2.05]) {
      fitted(new CylinderGeometry(0.011 * D, 0.011 * D, 0.11 * D, 10), materials.metal, side, side * 0.915, y, 0.008);
    }
  }

  // The wall label, in place of the baked board: a card standing a little off the wall,
  // under the baked light of the board it replaces and its own picture light.
  const baked = plaque.geometry.attributes.uv;
  const mean = new Vector2();
  for (let i = 0; i < baked.count; i++) mean.add(new Vector2(baked.getX(i), baked.getY(i)).divideScalar(baked.count));
  const lightOfWall = (geometry) => {
    const uvs = new Float32Array(geometry.attributes.position.count * 2);
    for (let i = 0; i < uvs.length; i += 2) uvs.set([mean.x, mean.y], i);
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    return geometry;
  };
  const wallX = -wide / 2;
  const labelZ = front - LABEL.fromDoor * M;
  const card = document.createElement('canvas');
  card.width = 1700;
  card.height = Math.round((1700 * LABEL.size[1]) / LABEL.size[0]);
  drawLabel(card.getContext('2d'), card.width, card.height);
  const words = new CanvasTexture(card);
  words.colorSpace = SRGBColorSpace;
  words.anisotropy = 16;
  const cardSize = [LABEL.size[0] * M, LABEL.size[1] * M];
  // The card's own picture is laid on by where a point is on it, since its uv says where
  // its baked light is.
  const printed = lit({ colour: texture(words, positionLocal.xy.div(vec2(...cardSize)).add(0.5)).rgb.mul(0.6), height: null, gloss: float(0.12) });
  const label = new Mesh(lightOfWall(new PlaneGeometry(...cardSize)), printed);
  label.position.set(wallX + LABEL.off * M + 0.002, LABEL.high * M, labelZ);
  label.rotation.y = Math.PI / 2;
  label.name = LABEL_NAME;
  const backing = new Mesh(lightOfWall(new BoxGeometry(LABEL.off * M, cardSize[1], cardSize[0])), materials.casing);
  backing.position.set(wallX + (LABEL.off * M) / 2, LABEL.high * M, labelZ);
  group.add(label, backing);

  // Its picture light: a slim arm out from the wall and a tube along the top, open below.
  const lampY = (LABEL.high + LABEL.size[1] / 2 + LAMP.above) * M;
  const arm = new Mesh(lightOfWall(new BoxGeometry(LAMP.out * M, 0.012 * M, 0.012 * M)), materials.casing);
  arm.position.set(wallX + (LAMP.out * M) / 2, lampY + 0.012 * M, labelZ);
  const rose = new Mesh(lightOfWall(new BoxGeometry(0.012 * M, 0.06 * M, 0.06 * M)), materials.casing);
  rose.position.set(wallX + 0.006 * M, lampY + 0.012 * M, labelZ);
  const head = new Mesh(lightOfWall(new CylinderGeometry(0.014 * M, 0.014 * M, LABEL.size[0] * 0.7 * M, 16)), materials.casing);
  head.position.set(wallX + LAMP.out * M, lampY + 0.006 * M, labelZ);
  head.rotation.x = Math.PI / 2;
  const lens = new MeshBasicNodeMaterial({ fog: false });
  lens.colorNode = vec3(...LAMP.tone).mul(3);
  const slot = new Mesh(new BoxGeometry(0.012 * M, 0.004 * M, LABEL.size[0] * 0.62 * M), lens);
  slot.position.set(wallX + (LAMP.out - 0.004) * M, lampY - 0.008 * M, labelZ);
  group.add(arm, rose, head, slot);

  // The sign over the door: a lit box, green with a white figure making for a doorway.
  const size = [0.66, 0.2];
  const picture = document.createElement('canvas');
  picture.width = 1320;
  picture.height = 400;
  drawExit(picture.getContext('2d'), picture.width, picture.height);
  const drawn = new CanvasTexture(picture);
  drawn.colorSpace = SRGBColorSpace;
  drawn.anisotropy = 8;
  const glowing = new MeshBasicNodeMaterial({ fog: false });
  glowing.colorNode = texture(drawn).rgb.mul(SIGN_GLOW);
  const signFace = new Mesh(new PlaneGeometry(size[0] * D, size[1] * D), glowing);
  // It is over the door frame, on the wall itself, which the door's leaves stand out from.
  signFace.position.set(0, 2.72 * D, front - 0.071 * D);
  signFace.rotation.y = Math.PI;
  group.add(signFace);
  fitted(new BoxGeometry((size[0] + 0.03) * D, (size[1] + 0.03) * D, 0.07 * D), materials.casing, 1, 0, 2.72, 0.035).position.z = front - 0.035 * D;
}

// The label's face: who made the piece, what it is called and when, what it is made of,
// and where to find more, set out as a gallery sets a label out. Black on off-white, ranged
// left, the maker's name heaviest and the title in italics.
function drawLabel(pen, w, h) {
  const u = w / 100;
  const sans = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  pen.fillStyle = '#f3f1ea';
  pen.fillRect(0, 0, w, h);
  pen.textBaseline = 'alphabetic';
  const left = 9 * u;
  pen.fillStyle = '#141414';
  pen.font = `700 ${6.4 * u}px ${sans}`;
  pen.fillText('1337raspberry', left, 17 * u);
  pen.font = `italic 400 ${5.6 * u}px ${sans}`;
  pen.fillText('pulsr', left, 28.5 * u);
  const titleWide = pen.measureText('pulsr').width;
  pen.font = `400 ${5.6 * u}px ${sans}`;
  pen.fillText(', 2026', left + titleWide, 28.5 * u);
  pen.fillStyle = '#3a3a3a';
  pen.font = `400 ${4.3 * u}px ${sans}`;
  pen.fillText('three.js, Strudel, Claude', left, 37 * u);
  pen.fillStyle = '#6b6b6b';
  pen.font = `400 ${3.3 * u}px ${sans}`;
  pen.fillText('github.com/1337raspberry', left, h - 8.5 * u);
}

// The fire exit sign's face: a figure running through a doorway, an arrow down to the door
// and the words, white on green inside a white line, set out about the middle of the sign.
function drawExit(pen, w, h) {
  const GREEN = '#007a3d';
  const u = h / 100;
  pen.fillStyle = GREEN;
  pen.fillRect(0, 0, w, h);
  pen.strokeStyle = '#ffffff';
  pen.lineWidth = 2.5 * u;
  pen.strokeRect(5 * u, 5 * u, w - 10 * u, h - 10 * u);
  pen.lineCap = 'round';
  pen.lineJoin = 'round';

  // The three parts and the gaps between them, in hundredths of the sign's height.
  const doorway = [46, 66];
  const arrow = 30;
  const gap = 13;
  // Clear space kept at each end, inside the white line.
  const margin = 17;
  const words = 'Fire exit';
  // The letters' height, made smaller until the whole fits between the margins.
  let size = 44;
  let wordsWide = Infinity;
  while (size > 10) {
    pen.font = `600 ${size * u}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    wordsWide = pen.measureText(words).width / u;
    if (doorway[0] + gap + arrow + gap + wordsWide <= w / u - margin * 2) break;
    size -= 1;
  }
  const left = (w / u - (doorway[0] + gap + arrow + gap + wordsWide)) / 2;
  const top = (100 - doorway[1]) / 2;

  // The doorway, and the figure in green against it. The figure is drawn in a box 46 by 66.
  pen.fillStyle = '#ffffff';
  pen.fillRect(left * u, top * u, doorway[0] * u, doorway[1] * u);
  const at = (x, y) => [(left + x) * u, (top + y) * u];
  const stroke = (colour, wide, points) => {
    pen.strokeStyle = colour;
    pen.lineWidth = wide * u;
    pen.beginPath();
    points.forEach(([x, y], i) => (i ? pen.lineTo(...at(x, y)) : pen.moveTo(...at(x, y))));
    pen.stroke();
  };
  pen.fillStyle = GREEN;
  pen.beginPath();
  pen.arc(...at(28, 11), 5.5 * u, 0, Math.PI * 2);
  pen.fill();
  stroke(GREEN, 7.5, [[24, 22], [18, 38]]);
  stroke(GREEN, 5.5, [[25, 23], [33, 29], [39, 24]]);
  stroke(GREEN, 5.5, [[23, 23], [14, 25], [9, 33]]);
  stroke(GREEN, 6, [[18, 38], [27, 46], [25, 60]]);
  stroke(GREEN, 6, [[18, 38], [13, 49], [5, 52]]);

  // The arrow, in a box `arrow` wide and as tall as the doorway's figure.
  const middle = doorway[0] + gap + arrow / 2;
  stroke('#ffffff', 8, [[middle, 8], [middle, 56]]);
  stroke('#ffffff', 8, [[middle - arrow / 2 + 4, 40], [middle, 58], [middle + arrow / 2 - 4, 40]]);

  // The words, with the middle of their capitals on the sign's middle line.
  pen.fillStyle = '#ffffff';
  pen.textBaseline = 'alphabetic';
  const capital = pen.measureText('F').actualBoundingBoxAscent;
  pen.fillText(words, (left + doorway[0] + gap + arrow + gap) * u, h / 2 + capital / 2);
}
