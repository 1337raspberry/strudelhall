// A Strudel editor (https://strudel.cc): patterns written as code, played as they are
// changed. Its sound engine is given the page's own audio context and played into the
// hall's sound in place of the speakers, so a pattern drives the cords and comes out of
// the horns like any other music. Loaded only when the editor is first opened.
import { evalScope } from '@strudel/core';
import { transpiler } from '@strudel/transpiler';
import { StrudelMirror } from '@strudel/codemirror';
import { registerSoundfonts } from '@strudel/soundfonts';
import { SHAKER } from './patterns/opening-sounds.js';
import {
  getSuperdoughAudioController,
  initAudio,
  registerSynthSounds,
  registerZZFXSounds,
  samples,
  setAudioContext,
  soundMap,
  webaudioOutput,
} from '@strudel/webaudio';

// The sample sets the Strudel REPL itself starts with, so that patterns written there play here.
const SAMPLE_MAPS = 'https://raw.githubusercontent.com/felixroos/dough-samples/main';
// Size of the editor's writing, in pixels.
const FONT_PX = 13;
const SAMPLE_SETS = ['tidal-drum-machines', 'piano', 'Dirt-Samples', 'EmuSP12', 'vcsl', 'mridangam'];
// Where a set's sounds are fetched from, where that is not where its map says. The VCSL
// map points at files whose folders have commas in their names, which the host it names
// serves with a header that Chrome refuses; Strudel's own host serves the same files.
const SAMPLE_BASES = { vcsl: 'https://strudel.b-cdn.net/VCSL/' };

// `context` is the page's audio context, and `outlet()` gives (in time) the node a pattern's
// sound is played into; it is asked each time a pattern is about to play. `root` is the
// element the editor is made in, `code` what it starts with. `onChange(code)`,
// `onToggle(playing)` and `onError(error or null)` say how it is going.
export async function createStrudel({ root, context, outlet, code, onChange, onToggle, onError }) {
  // Before anything of Strudel's asks for a context and makes one of its own.
  setAudioContext(context);
  // Strudel's output is one node played to the speakers. It is played into `bus` instead,
  // each time the output is made, since Strudel makes it again when its effects are reset.
  const output = getSuperdoughAudioController().output;
  let bus = null;
  const reroute = () => {
    if (!output.destinationGain) return;
    output.destinationGain.disconnect();
    if (bus) output.destinationGain.connect(bus);
  };
  const make = output.initializeAudio.bind(output);
  output.initializeAudio = () => { make(); reroute(); };
  reroute();
  await initAudio();

  const editor = new StrudelMirror({
    root,
    initialCode: code,
    onSchedule: webaudioOutput,
    getTime: () => context.currentTime,
    transpiler,
    solo: false,
    bgFill: false,
    prebake: async () => {
      // Everything a pattern may call by name.
      const scope = evalScope(
        import('@strudel/core'),
        import('@strudel/draw'),
        import('@strudel/mini'),
        import('@strudel/tonal'),
        import('@strudel/webaudio'),
        import('@strudel/codemirror'),
        import('@strudel/soundfonts'),
      );
      await Promise.all([
        scope,
        registerSynthSounds(),
        registerZZFXSounds(),
        // The General MIDI instruments (`gm_cello` and the like), fetched as each is first played.
        registerSoundfonts(),
        ...SAMPLE_SETS.map((set) => samples(`${SAMPLE_MAPS}/${set}.json`, SAMPLE_BASES[set])),
      ]);
      // The first of the shakers is served with the page; the rest of the set stays where it was.
      const shakers = soundMap.get()[SHAKER.name]?.data.samples;
      if (Array.isArray(shakers)) {
        const base = soundMap.get()[SHAKER.name].data.baseUrl ?? '';
        const own = new URL(SHAKER.path, document.baseURI).href;
        await samples({ [SHAKER.name]: [own, ...shakers.slice(1).map((path) => (/^https?:/.test(path) ? path : base + path))] }, '');
      }
    },
    beforeEval: async () => { bus = await outlet(); reroute(); },
    onToggle,
    onEvalError: (error) => onError(error),
    afterEval: () => onError(null),
    onUpdateState: (state) => { if (state.schedulerError) onError(state.schedulerError); },
  });
  editor.setFontSize(FONT_PX);
  editor.setLineWrappingEnabled(true);
  editor.editor.dom.addEventListener('input', () => onChange(editor.code));

  return {
    editor,
    // Plays what is written, or stops it.
    play() { return editor.evaluate(); },
    stop() { return editor.stop(); },
    get playing() { return editor.repl.scheduler.started; },
    get code() { return editor.code; },
  };
}
