// Everything the opening pattern (opening.strudel) fetches before it can play: the lists
// of samples Strudel starts with, the drum hits, and the instruments. They are asked for
// as the page opens, so that they are already in the browser's cache when the pattern is
// played. `node tools/opening-check.mjs` says when this list and the pattern have
// drifted apart.

const MAPS = 'https://raw.githubusercontent.com/felixroos/dough-samples/main';
const DRUMS = 'https://raw.githubusercontent.com/ritchse/tidal-drum-machines/main/machines';
const FONTS = 'https://felixroos.github.io/webaudiofontdata/sound';

// The one sound served with the page (see public/sounds/README.md), and the name
// patterns play it by.
export const SHAKER = { name: 'shaker_small', path: 'sounds/shaker-small.wav' };

export const OPENING_SOUNDS = [
  ...['tidal-drum-machines', 'piano', 'Dirt-Samples', 'EmuSP12', 'vcsl', 'mridangam'].map((set) => `${MAPS}/${set}.json`),
  ...[
    'Linn9000/linn9000-bd/BAssdrum.wav',
    'Linn9000/linn9000-sd/0Snaredrum.wav',
    'Linn9000/linn9000-hh/Hat%20Closed.wav',
    'Linn9000/linn9000-oh/Hat%20Open.wav',
    'Linn9000/linn9000-perc/Conga%20H.wav',
    'Linn9000/linn9000-perc/Conga%20M.wav',
    'Linn9000/linn9000-mt/Tom-03.wav',
    'LinnDrum/linndrum-cp/Clap.wav',
    'LinnDrum/linndrum-sh/Cabasa.wav',
  ].map((file) => `${DRUMS}/${file}`),
  // Synth strings, synth brass, synth choir, voice oohs, and muted and clean guitar.
  ...['0500', '0620', '0540', '0530', '0280', '0270'].map((program) => `${FONTS}/${program}_Aspirin_sf2_file.js`),
];

// Asks for each of them, and for the shaker. Nothing is kept here: the answers are left in
// the browser's cache, where Strudel finds them. A sound that cannot be fetched now is
// simply fetched when it is played. Returns a promise for each, which settles either way.
export function fetchOpeningSounds() {
  return [...OPENING_SOUNDS, new URL(SHAKER.path, document.baseURI).href].map((url) => fetch(url).then((answer) => answer.arrayBuffer()).catch(() => {}));
}
