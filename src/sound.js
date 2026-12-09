// Sound in, ridge out: the analyser's levels become rows over time and the signals the
// hall follows. Until a source is chosen a built-in demo plays, silently, so the
// sculpture is never still.
import { FrameRing } from './audio/frame-ring.js';
import { createCapture } from './audio/capture.js';
import { createDemo } from './audio/demo-source.js';
import { dropped, picked } from './audio/files.js';
import { Ridge } from './ridge/ridge.js';
import { PARAMS } from './ridge/params.js';
import { HistoryRows } from './ridge/history-rows.js';
import { createSignals } from './ridge/signals.js';

// Frequency bands per channel; the analyser sends left then right.
const BANDS = 64;
const WIDTH = BANDS * 2;

// `outlet(context)` gives the node the page's own sound is played into, if not the speakers.
// `demo` says whether a silent demo moves the cords while nothing is listened to; without
// it they hang flat.
export function createSound({ log = () => {}, outlet, demo: moving = true } = {}) {
  const ring = new FrameRing(WIDTH);
  const params = { ...PARAMS };
  const ridge = new Ridge(params, BANDS);
  const history = new HistoryRows(ridge.fineCount, ridge.capacity);
  const signals = createSignals(BANDS);
  // What the ridge follows while nothing is listened to: the demo, or nothing at all.
  const idle = moving ? createDemo(params, BANDS) : null;
  // What the ridge listens to: that, or the analyser's frames.
  let source = idle;
  let last = null;
  // The file that is up: its name, its place in line and how many are in line.
  let track = null;

  const capture = createCapture({
    log,
    ...(outlet ? { outlet } : {}),
    onEnded: () => { source = idle; track = null; },
    onTrack: (now) => { track = now; },
    onFrames({ positions, levels }) {
      const at = performance.now() / 1000;
      for (let f = 0; f < positions.length; f++) ring.push(positions[f], levels, f * WIDTH, at);
    },
  });

  // Brings the ridge, its rows and the signals up to `now` (seconds).
  function advance(now) {
    const dt = last === null ? 0 : Math.min(Math.max(now - last, 0), 0.25);
    last = now;
    ridge.advance(now, source);
    history.update(ridge);
    signals.update(ridge, dt, true);
    return dt;
  }

  async function listen(to, payload) {
    let result;
    if (to === 'test') result = await capture.testSignal();
    else if (to === 'mic') result = await capture.microphone();
    // Everything the computer plays, by sharing the screen with its sound.
    else if (to === 'screen') result = await capture.share('screen');
    else if (to === 'files') result = await capture.files(picked(payload));
    // Files and folders dropped on the page, already found and put in order.
    else if (to === 'dropped') result = await capture.files(payload);
    // Sound made on the page itself, such as a pattern being played: `payload` is called when another sound takes over.
    else if (to === 'pattern') result = await capture.feed('pattern', payload);
    else {
      capture.stop();
      source = idle;
      return { ok: true };
    }
    if (result.ok) source = ring;
    return result;
  }

  // The files in line: what is up, where it has got to, and the calls that move through them.
  const files = {
    get up() { return capture.kind === 'files' ? track : null; },
    get progress() { return capture.progress; },
    get paused() { return capture.paused; },
    pause: (hold) => capture.pauseFile(hold),
    next: () => capture.nextFile(),
    previous: () => capture.previousFile(),
    seek: (seconds) => capture.seek(seconds),
    found: dropped,
  };

  return { ridge, history, signals: signals.values, advance, listen, files, get kind() { return capture.kind; }, audio: () => capture.ready() };
}
