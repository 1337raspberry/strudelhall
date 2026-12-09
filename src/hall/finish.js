// From the drawn scene to the picture: bounce light and contact shade worked out from
// what is on screen, several frames blended into one clean one, and the glow round what
// is bright. Then the picture is fitted to the screen: to what an ordinary screen can show,
// and on a screen that goes brighter than white, with the brightest things pushed past it.
import { RenderPipeline, UnsignedByteType } from 'three/webgpu';
import { add, agxToneMapping, diffuseColor, emissive, interleavedGradientNoise, luminance, mix, mrt, normalView, output, packNormalToRGB, pass, sRGBTransferOETF, sample, screenCoordinate, smoothstep, uniform, unpackRGBToNormal, vec4, velocity } from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

// Rays cast for bounce light at each pixel: directions, and steps along each.
const SLICES = 2;
const STEPS = 8;
// How far, in metres, bounce light is looked for.
const REACH = 10;
// The glow: its strength, its spread and the brightness it starts at.
const GLOW = [0.3, 0.6, 1.2];
// Brightness in the scene, as luminance, at which a thing starts to go past the screen's
// white and at which it is as far past as it gets.
const PAST_WHITE = [1.2, 6.5];
// Steps of brightness an ordinary screen shows from black to white. The picture is
// rounded to them, which shows as bands across a slow gradient in the dark unless each
// pixel is first nudged by up to half a step, one way or the other.
const SCREEN_STEPS = 255;

// `exposure` scales the scene before it is fitted to the screen. `peak` is how many times
// the screen's white the brightest things are shown at: 1 on an ordinary screen.
export function createFinish(renderer, scene, camera, { bounce = true, blend = true, glow = true, exposure = uniform(1), peak = uniform(1) } = {}) {
  const pipeline = new RenderPipeline(renderer);
  // The fitting to the screen is done here, so that it can go past white.
  pipeline.outputColorTransform = false;
  const drawn = pass(scene, camera);
  // How much of what a thing shows is light it gives off, kept beside its colour, so that
  // only what it reflects is shaded where surfaces meet: a lamp is no dimmer for standing
  // in a corner. (It rides in a spare channel: a target of its own is more than a GPU
  // has to allow in one pass.)
  const given = luminance(emissive).div(luminance(output.rgb).max(1e-4)).clamp(0, 1);
  drawn.setMRT(mrt({ output, diffuseColor: vec4(diffuseColor.rgb, given), normal: packNormalToRGB(normalView), velocity }));
  const colour = drawn.getTextureNode('output');
  const diffuse = drawn.getTextureNode('diffuseColor');
  const depth = drawn.getTextureNode('depth');
  const normal = drawn.getTextureNode('normal');
  const motion = drawn.getTextureNode('velocity');
  drawn.getTexture('diffuseColor').type = UnsignedByteType;
  drawn.getTexture('normal').type = UnsignedByteType;

  let lit = colour;
  let gi = null;
  if (bounce) {
    gi = ssgi(colour, depth, sample((uv) => unpackRGBToNormal(normal.sample(uv))), camera);
    gi.sliceCount.value = SLICES;
    gi.stepCount.value = STEPS;
    gi.radius.value = REACH;
    gi.giIntensity.value = 6;
    gi.thickness.value = 0.6;
    const shade = mix(gi.getAONode(), 1, diffuse.a);
    lit = vec4(add(colour.rgb.mul(shade), diffuse.rgb.mul(gi.getGINode().rgb)), colour.a);
  }
  const steady = blend ? traa(lit, depth, motion, camera) : lit;
  const whole = glow ? steady.add(bloom(steady, ...GLOW)) : steady;
  const fitted = agxToneMapping(whole.rgb, exposure);
  const past = smoothstep(PAST_WHITE[0], PAST_WHITE[1], luminance(whole.rgb.mul(exposure)));
  const nudge = interleavedGradientNoise(screenCoordinate).sub(0.5).div(SCREEN_STEPS);
  pipeline.outputNode = vec4(sRGBTransferOETF(fitted.mul(mix(1, peak, past))).add(nudge), 1);
  return { pipeline, gi };
}
