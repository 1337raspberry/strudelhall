// The controls for files being played: back, pause, next, the name of what is up, and a
// bar to move through it. Shown only while files are up. Files and folders can be dropped
// anywhere on the page. P pauses, B and N go back and on, comma and full stop move
// ten seconds back and on.
import { title } from './audio/files.js';

// Seconds the comma and full stop keys move by, and milliseconds between redraws.
const STEP_SEC = 10;
const REDRAW_MS = 200;

const STYLE = `
#transport { position: fixed; left: 16px; bottom: 54px; display: none; align-items: center; gap: 8px; width: min(560px, calc(100vw - 32px));
  box-sizing: border-box; padding: 6px 10px; color: #c9c4bb; background: rgba(12, 12, 13, 0.6); border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 3px; font: 12px/1 ui-monospace, Menlo, monospace; user-select: none; }
#transport.up { display: flex; }
body.still #transport { display: none; }
#transport button { font: inherit; color: inherit; background: none; border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 3px; padding: 5px 8px; cursor: pointer; min-width: 30px; }
#transport button:hover { border-color: rgba(255, 255, 255, 0.4); }
#transport .name { flex: 0 1 190px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#transport .time { flex: none; color: #7d786f; font-variant-numeric: tabular-nums; }
#transport input { flex: 1 1 120px; min-width: 60px; margin: 0; accent-color: #c9c4bb; }
@media (hover: none) and (pointer: coarse) {
  #transport { left: 12px; bottom: calc(70px + env(safe-area-inset-bottom)); width: calc(100vw - 24px); font-size: 13px; }
  #transport button { padding: 11px 12px; min-width: 40px; }
  #transport .name { flex: 0 1 90px; }
  #transport input { height: 30px; }
}
body.dropping::after { content: 'drop music to play it'; position: fixed; inset: 12px; display: grid; place-items: center; color: #fff;
  font: 14px ui-monospace, Menlo, monospace; border: 1px dashed rgba(255, 255, 255, 0.5); border-radius: 6px; background: rgba(0, 0, 0, 0.35); pointer-events: none; }
`;

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// `files` is the sound's files (see sound.js); `listen(to, payload)` starts a source.
export function createTransport({ files, listen }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  const bar = Object.assign(document.createElement('div'), { id: 'transport' });
  const button = (text, label, act) => {
    const made = Object.assign(document.createElement('button'), { textContent: text, title: label });
    made.setAttribute('aria-label', label);
    made.addEventListener('click', () => { act(); made.blur(); draw(); });
    return made;
  };
  const back = button('⏮', 'back (B)', () => files.previous());
  const pause = button('⏸', 'pause (P)', () => files.pause());
  const next = button('⏭', 'next (N)', () => files.next());
  const name = Object.assign(document.createElement('span'), { className: 'name' });
  const at = Object.assign(document.createElement('span'), { className: 'time' });
  const seek = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.001, value: 0 });
  seek.setAttribute('aria-label', 'place in the file');
  const length = Object.assign(document.createElement('span'), { className: 'time' });
  bar.append(back, pause, next, name, at, seek, length);
  document.body.append(bar);

  // While the bar is held its own place is left alone, and the file follows it on release.
  let held = false;
  seek.addEventListener('pointerdown', () => { held = true; });
  seek.addEventListener('input', () => { held = true; const now = files.progress; if (now) at.textContent = clock(seek.value * now.duration); });
  seek.addEventListener('change', () => { const now = files.progress; if (now) files.seek(seek.value * now.duration); held = false; seek.blur(); });

  function draw() {
    const up = files.up;
    bar.classList.toggle('up', !!up);
    if (!up) return;
    const now = files.progress ?? { time: 0, duration: 0 };
    name.textContent = up.count > 1 ? `${up.index + 1}/${up.count} ${title(up)}` : title(up);
    name.title = up.name;
    pause.textContent = files.paused ? '▶' : '⏸';
    back.disabled = false;
    next.hidden = up.count < 2;
    length.textContent = now.duration ? clock(now.duration) : '-:--';
    if (!held) {
      at.textContent = clock(now.time);
      seek.value = now.duration ? now.time / now.duration : 0;
    }
  }
  setInterval(draw, REDRAW_MS);

  window.addEventListener('keydown', (event) => {
    if (!files.up || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('input[type=text], textarea, [contenteditable]')) return;
    const now = files.progress;
    if (event.code === 'KeyP') files.pause();
    else if (event.code === 'KeyN') files.next();
    else if (event.code === 'KeyB') files.previous();
    else if (event.code === 'Comma' && now) files.seek(now.time - STEP_SEC);
    else if (event.code === 'Period' && now) files.seek(now.time + STEP_SEC);
    else return;
    event.preventDefault();
    draw();
  });

  // Files and folders dropped anywhere on the page are played, in the order of a file listing.
  let over = 0;
  const carriesFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  window.addEventListener('dragenter', (event) => { if (carriesFiles(event)) { over++; document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', (event) => { if (carriesFiles(event) && --over <= 0) { over = 0; document.body.classList.remove('dropping'); } });
  window.addEventListener('dragover', (event) => { if (carriesFiles(event)) event.preventDefault(); });
  window.addEventListener('drop', async (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    over = 0;
    document.body.classList.remove('dropping');
    const found = await files.found(event.dataTransfer);
    listen('dropped', found);
  });

  return { draw };
}
