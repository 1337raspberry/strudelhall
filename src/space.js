// The music, heard in the hall: its left and right channels come out of the two horns in
// the back wall, each louder in front of its mouth than beside it and quieter with
// distance, and the room rings after them. Nothing here is worked out from the room: how
// it rings is a made-up tail whose length, start and brightness are set by hand.
//
// Built on the browser's own Web Audio nodes: a PannerNode for each horn and a
// ConvolverNode for the ring.

// How the hall sounds, each with the range its slider runs over.
export const SOUND = {
  volume: { value: 1, min: 0, max: 2, step: 0.01, unit: '×', note: 'how loud it all is' },
  reverb: { value: 0.4, min: 0, max: 2, step: 0.01, unit: '×', note: "how loud the room's ring is" },
  decay: { value: 2.4, min: 0.2, max: 10, step: 0.1, unit: ' s', note: 'how long the ring takes to die away' },
  predelay: { value: 0.02, min: 0, max: 0.15, step: 0.001, unit: ' s', note: 'the gap before the ring starts' },
  bright: { value: 0.45, min: 0, max: 1, step: 0.01, unit: '', note: 'how long the ring keeps its high notes' },
  near: { value: 4, min: 0.3, max: 12, step: 0.1, unit: ' m', note: 'how close to a horn before it gets no louder' },
  falloff: { value: 1, min: 0, max: 4, step: 0.05, unit: '×', note: 'how fast a horn gets quieter with distance' },
  beam: { value: 0.45, min: 0, max: 1, step: 0.01, unit: '', note: 'how much a horn keeps its sound to the front' },
  width: { value: 1, min: 0, max: 1, step: 0.01, unit: '', note: 'left and right kept apart (1) or the same from both horns (0)' },
};
// Where the sound's settings are kept between visits.
const KEPT = 'pulsr-hall.sound';
// Seconds after a slider moves before the ring is made again, and the seconds a level
// takes to follow its slider.
const REMAKE_SEC = 0.15;
const GLIDE_SEC = 0.05;
// The ring's high notes: where they start out and where they end up, in hertz, at the
// dullest and the brightest.
const HIGHS_FROM = [3500, 18000];
const HIGHS_TO = [500, 9000];
// How loud the ring is against the sound that makes it, with the reverb slider at 1.
const RING_LEVEL = 0.3;

// A made-up ring of a room: noise that dies away over `decay` seconds, losing its high
// notes as it goes. Returns a stereo buffer.
function ring(context, decay, bright) {
  const rate = context.sampleRate;
  const length = Math.max(Math.floor(rate * decay * 1.15), 1);
  const buffer = context.createBuffer(2, length, rate);
  const lerp = (pair) => pair[0] * (pair[1] / pair[0]) ** bright;
  const from = lerp(HIGHS_FROM);
  const to = lerp(HIGHS_TO);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let held = 0;
    let power = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // Down by 60 dB after `decay` seconds.
      const level = Math.exp((-6.91 * t) / decay);
      // A one-pole low-pass whose cutoff slides down as the ring ages.
      const cutoff = from * (to / from) ** Math.min(t / decay, 1);
      const pass = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
      held += (Math.random() * 2 - 1 - held) * pass;
      data[i] = held * level;
      power += data[i] * data[i];
    }
    // Every ring carries the same energy, so its loudness is the reverb slider's alone.
    const scale = RING_LEVEL / Math.sqrt(power || 1);
    for (let i = 0; i < length; i++) data[i] *= scale;
  }
  return buffer;
}

// `horns` is the two horns, left then right as seen from the door: where each mouth is
// and the way it points, in metres ({ at: [x, y, z], towards: [x, y, z] }).
export function createSpace({ horns }) {
  const feel = Object.fromEntries(Object.entries(SOUND).map(([name, { value }]) => [name, value]));
  // With `processed` off the sound goes straight to the speakers and none of this is in its
  // way. Headphones get sound placed all round the head; loudspeakers only left to right.
  const modes = { processed: true, headphones: true };
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}');
    for (const name of Object.keys(feel)) {
      if (Number.isFinite(kept[name])) feel[name] = Math.min(Math.max(kept[name], SOUND[name].min), SOUND[name].max);
    }
    for (const name of Object.keys(modes)) if (typeof kept[name] === 'boolean') modes[name] = kept[name];
  } catch { /* nothing kept, or nothing that can be read */ }
  const keep = () => { try { localStorage.setItem(KEPT, JSON.stringify({ ...feel, ...modes })); } catch { /* not kept */ } };

  // The nodes, made when the page first has a sound to play.
  let graph = null;
  let remaking = 0;

  function build(context) {
    const inlet = new GainNode(context, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    const split = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
    const master = new GainNode(context);
    const placed = new GainNode(context);
    const send = new GainNode(context);
    const delay = new DelayNode(context, { maxDelayTime: 0.5 });
    const room = new ConvolverNode(context, { disableNormalization: true });
    const wet = new GainNode(context);
    send.connect(delay).connect(room).connect(wet).connect(placed);
    placed.connect(master).connect(context.destination);
    const sides = horns.map((horn, side) => {
      // Each horn's share of the two channels: its own, and the other's as they are brought together.
      const own = new GainNode(context);
      const other = new GainNode(context);
      const voice = new GainNode(context, { channelCount: 1, channelCountMode: 'explicit' });
      split.connect(own, side);
      split.connect(other, 1 - side);
      own.connect(voice);
      other.connect(voice);
      const panner = new PannerNode(context, {
        distanceModel: 'inverse',
        positionX: horn.at[0], positionY: horn.at[1], positionZ: horn.at[2],
        orientationX: horn.towards[0], orientationY: horn.towards[1], orientationZ: horn.towards[2],
      });
      voice.connect(panner).connect(placed);
      // The ring is fed from before the horn's falloff: a room rings as loudly wherever in it one stands.
      voice.connect(send);
      return { own, other, panner };
    });
    graph = { context, inlet, split, master, placed, send, delay, room, wet, sides, routed: null };
    route();
    apply();
    room.buffer = ring(context, feel.decay, feel.bright);
    return inlet;
  }

  // Sends the sound through the hall, or past all of it to the speakers as it was recorded.
  function route() {
    if (!graph || graph.routed === modes.processed) return;
    graph.inlet.disconnect();
    graph.inlet.connect(modes.processed ? graph.split : graph.context.destination);
    graph.routed = modes.processed;
  }

  // Sets every node from the sliders and switches.
  function apply() {
    if (!graph) return;
    const { context, master, delay, wet, sides } = graph;
    const now = context.currentTime;
    const glide = (param, value) => param.setTargetAtTime(value, now, GLIDE_SEC);
    glide(master.gain, feel.volume);
    glide(wet.gain, feel.reverb);
    glide(delay.delayTime, feel.predelay);
    for (const { own, other, panner } of sides) {
      glide(own.gain, (1 + feel.width) / 2);
      glide(other.gain, (1 - feel.width) / 2);
      panner.panningModel = modes.headphones ? 'HRTF' : 'equalpower';
      panner.refDistance = feel.near;
      panner.rolloffFactor = feel.falloff;
      // A beam of 0 is the same all round; at 1 it is a narrow cone with little outside it.
      panner.coneInnerAngle = 360 - 300 * feel.beam;
      panner.coneOuterAngle = 360 - 100 * feel.beam;
      panner.coneOuterGain = 1 - 0.9 * feel.beam;
    }
  }

  function remake() {
    clearTimeout(remaking);
    remaking = setTimeout(() => {
      if (graph) graph.room.buffer = ring(graph.context, feel.decay, feel.bright);
    }, REMAKE_SEC * 1000);
  }

  // Puts the listener's ears at the camera. `ahead` and `up` are scratch vectors.
  function hear(camera, ahead, up) {
    if (!graph) return;
    const listener = graph.context.listener;
    const at = camera.position;
    camera.getWorldDirection(ahead);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (listener.positionX) {
      listener.positionX.value = at.x; listener.positionY.value = at.y; listener.positionZ.value = at.z;
      listener.forwardX.value = ahead.x; listener.forwardY.value = ahead.y; listener.forwardZ.value = ahead.z;
      listener.upX.value = up.x; listener.upY.value = up.y; listener.upZ.value = up.z;
    } else {
      // Browsers without the listener's own parameters take the older calls.
      listener.setPosition(at.x, at.y, at.z);
      listener.setOrientation(ahead.x, ahead.y, ahead.z, up.x, up.y, up.z);
    }
  }

  const sliders = Object.entries(SOUND).map(([name, range]) => {
    const changed = () => { keep(); apply(); if (name === 'decay' || name === 'bright') remake(); };
    return { name, ...range, get: () => feel[name], set: (value) => { feel[name] = value; changed(); }, reset: () => { feel[name] = range.value; changed(); } };
  });
  const switches = [
    { name: 'in the room', note: 'off: no processing', get: () => modes.processed, set: (yes) => { modes.processed = yes; keep(); route(); } },
    { name: 'headphones', note: 'off: speakers', get: () => modes.headphones, set: (yes) => { modes.headphones = yes; keep(); apply(); } },
  ];

  return {
    feel, sliders, switches, hear,
    // The nodes themselves once there are any, for looking at from the console.
    get nodes() { return graph; },
    // Seconds between the page handing a sound over and it being heard: the browser's own
    // buffering, then the sound device's. Null until there is a sound.
    get delay() {
      if (!graph) return null;
      return { base: graph.context.baseLatency || 0, output: graph.context.outputLatency || 0 };
    },
    // Where the page's own sound is played into, in place of the speakers themselves.
    outlet: (context) => (graph && graph.context === context ? graph.inlet : build(context)),
  };
}
