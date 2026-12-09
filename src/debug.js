// A panel of what the page is doing while it is being built: how fast it draws, at what
// size, and switches for the parts worth timing on their own. It is folded away behind a
// "settings" button at the top right, which has a small frame rate beside it; the button
// or the ` key opens and shuts it.

// Frames the readout is averaged over, and how often it is rewritten, in milliseconds.
const WINDOW = 90;
const REWRITE_MS = 250;
// Where the folded groups are kept between visits.
const FOLDED = 'pulsr-hall.folded';

const STYLE = `
#debug-tab { position: fixed; top: 12px; right: 12px; display: flex; align-items: center; gap: 10px; color: #7d786f;
  font: 11px/1 ui-monospace, Menlo, monospace; user-select: none; }
#debug-tab .slow { color: #ff8a65; }
#debug-tab button { font: inherit; color: #c9c4bb; background: rgba(12, 12, 13, 0.6); border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 3px; padding: 6px 9px; cursor: pointer; }
#debug-tab button:hover { border-color: rgba(255, 255, 255, 0.4); }
#debug-tab button.on { background: rgba(255, 255, 255, 0.16); color: #fff; }
body.still #debug-tab, body.intro #debug-tab { display: none; }
#debug[hidden] { display: none; }
#debug { position: fixed; top: 46px; right: 12px; width: 250px; padding: 10px 12px; color: #c9c4bb;
  background: rgba(10, 10, 11, 0.78); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 4px;
  font: 11px/1.55 ui-monospace, Menlo, monospace; user-select: none; }
#debug h4 { margin: 8px 0 2px; font: inherit; color: #7d786f; text-transform: uppercase; letter-spacing: 0.08em; }
#debug h4 { cursor: pointer; }
#debug h4::before { content: '▾ '; }
#debug h4.folded::before { content: '▸ '; }
#debug .big { font-size: 20px; line-height: 1.2; color: #fff; }
#debug .slow { color: #ff8a65; }
#debug label { display: flex; justify-content: space-between; cursor: pointer; }
#debug label span:last-child { color: #7d786f; }
#debug .row { display: flex; gap: 4px; flex-wrap: wrap; }
#debug button { font: inherit; color: inherit; background: none; border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 3px; padding: 1px 6px; cursor: pointer; }
#debug .slide[hidden] { display: none; }
#debug .slide:not([hidden]) { display: grid; grid-template-columns: 62px 1fr 58px; gap: 6px; align-items: center; cursor: default; }
#debug .slide input { width: 100%; min-width: 0; margin: 0; accent-color: #c9c4bb; }
#debug .slide span:last-child { text-align: right; color: #c9c4bb; }
#debug { max-height: calc(100vh - 82px); overflow-y: auto; }
#debug button.on { background: rgba(255, 255, 255, 0.16); color: #fff; }
body.still #debug { display: none; }
`;

// `groups` is a list of { title, switches: [{ name, note, get, set }], sliders: [{ name,
// note, min, max, step, unit, get, set, reset }] }, either list left out if empty. A double
// click on a slider puts it back as it came. `densities` are the
// pixel densities on offer, with `density.get()`, `density.set(value or null for auto)`
// and `density.auto()`; `facts()` returns lines of text to show under the readout.
export function createDebug({ groups, densities, density, facts }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  const panel = Object.assign(document.createElement('div'), { id: 'debug' });
  const readout = document.createElement('div');
  panel.append(readout);

  const sizes = document.createElement('div');
  sizes.className = 'row';
  const sizeButtons = [null, ...densities].map((value) => {
    const button = Object.assign(document.createElement('button'), { textContent: value === null ? 'auto' : `${value}×` });
    button.addEventListener('click', () => { density.set(value); mark(); });
    sizes.append(button);
    return { value, button };
  });
  const mark = () => sizeButtons.forEach(({ value, button }) => button.classList.toggle('on', value === density.chosen()));
  panel.append(Object.assign(document.createElement('h4'), { textContent: 'pixel density' }), sizes);
  mark();

  let folded = {};
  try { folded = JSON.parse(localStorage.getItem(FOLDED) ?? '{}'); } catch { /* nothing kept */ }
  // Sliders that are only offered while a switch is one way: each shows or hides its row.
  const offers = [];
  const offer = () => offers.forEach((each) => each());
  for (const group of groups) {
    // A group's heading folds it away; which are folded is kept between visits.
    const heading = Object.assign(document.createElement('h4'), { textContent: group.title });
    const body = document.createElement('div');
    const fold = (yes) => { body.hidden = yes; heading.classList.toggle('folded', yes); folded[group.title] = yes; try { localStorage.setItem(FOLDED, JSON.stringify(folded)); } catch { /* not kept */ } };
    heading.addEventListener('click', () => fold(!body.hidden));
    panel.append(heading, body);
    if (folded[group.title]) fold(true);
    for (const item of group.switches ?? []) {
      const label = document.createElement('label');
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: item.get() });
      box.addEventListener('change', () => { item.set(box.checked); offer(); });
      const name = document.createElement('span');
      name.append(box, ` ${item.name}`);
      label.append(name, Object.assign(document.createElement('span'), { textContent: item.note ?? '' }));
      body.append(label);
    }
    for (const item of group.sliders ?? []) {
      const row = Object.assign(document.createElement('label'), { className: 'slide', title: item.note ?? '' });
      const bar = Object.assign(document.createElement('input'), { type: 'range', min: item.min, max: item.max, step: item.step });
      const says = document.createElement('span');
      const show = () => {
        bar.value = item.get();
        says.textContent = `${+item.get().toFixed(3)}${item.unit ?? ''}`;
      };
      bar.addEventListener('input', () => { item.set(+bar.value); show(); });
      bar.addEventListener('dblclick', () => { item.reset?.(); show(); });
      row.append(Object.assign(document.createElement('span'), { textContent: item.name }), bar, says);
      body.append(row);
      show();
      offers.push(() => { row.hidden = item.offered ? !item.offered() : false; });
    }
  }
  offer();
  // Shut at first: the button and the small frame rate are all that shows.
  const tab = Object.assign(document.createElement('div'), { id: 'debug-tab' });
  const small = document.createElement('span');
  const opener = Object.assign(document.createElement('button'), { textContent: 'settings', title: 'settings (`)' });
  tab.append(small, opener);
  const show = (yes) => { panel.hidden = !yes; small.hidden = yes; opener.classList.toggle('on', yes); };
  show(false);
  opener.addEventListener('click', () => { show(panel.hidden); opener.blur(); });
  document.body.append(tab, panel);
  window.addEventListener('keydown', (event) => {
    if (event.key === '`' && !event.metaKey && !event.ctrlKey && !event.target.closest?.('input[type=text], textarea, [contenteditable]')) show(panel.hidden);
  });

  // Time between frames drawn, and time spent in the page's own code for each.
  const gaps = [];
  const works = [];
  let written = 0;
  function frame(gapMs, workMs) {
    gaps.push(gapMs);
    works.push(workMs);
    if (gaps.length > WINDOW) { gaps.shift(); works.shift(); }
    const now = performance.now();
    if (now - written < REWRITE_MS) return;
    written = now;
    const mean = gaps.reduce((sum, ms) => sum + ms, 0) / gaps.length;
    const worst = Math.max(...gaps);
    const work = works.reduce((sum, ms) => sum + ms, 0) / works.length;
    const fps = 1000 / mean;
    small.textContent = `${fps.toFixed(0)} fps`;
    small.classList.toggle('slow', fps < 57);
    readout.innerHTML =
      `<div class="big${fps < 57 ? ' slow' : ''}">${fps.toFixed(1)} fps</div>` +
      `<div>${mean.toFixed(1)} ms a frame, worst ${worst.toFixed(1)}</div>` +
      `<div>${work.toFixed(1)} ms in the page's own code</div>` +
      facts().map((line) => `<div>${line}</div>`).join('');
  }

  return { frame };
}
