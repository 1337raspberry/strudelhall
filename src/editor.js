// The pattern editor's place on the page: a panel over the bottom left that a button opens
// and closes, holding a Strudel editor. Ctrl+Enter plays what is written and Ctrl+. stops
// it. E opens the panel from anywhere and puts the cursor in it; Esc hands the keys back.
// Strudel itself is fetched the first time it is wanted: when the panel is opened, or when
// the page plays the pattern by itself. On a first visit the editor holds the opening
// pattern (src/patterns/opening.strudel).

// Where what was written is kept between visits.
const KEPT = 'pulsr-hall.pattern.2';

const STYLE = `
#editor { position: fixed; left: 16px; bottom: 54px; width: min(680px, calc(100vw - 32px)); height: min(420px, calc(100vh - 120px));
  display: none; flex-direction: column; box-sizing: border-box; color: #c9c4bb; background: rgba(10, 10, 11, 0.86);
  border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 4px; font: 12px/1.4 ui-monospace, Menlo, monospace; z-index: 2; }
#editor.open { display: flex; }
body.still #editor { display: none; }
#editor header { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
#editor header span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #7d786f; }
#editor header span.wrong { color: #ff8a65; }
#editor button { font: inherit; color: inherit; background: none; border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 3px; padding: 4px 9px; cursor: pointer; }
#editor button:hover { border-color: rgba(255, 255, 255, 0.4); }
#editor button.on { background: rgba(255, 255, 255, 0.16); color: #fff; }
#editor .code { flex: 1; min-height: 0; overflow: auto; }
#editor .code .cm-editor { height: 100%; }
#editor .code .cm-editor.cm-focused { outline: none; }
/* With files up as well, the editor stands clear of their controls. */
body:has(#transport.up) #editor { bottom: 96px; }
`;

// Whether a key was pressed while writing in a box.
const typing = (event) => !!event.target.closest?.('input[type=text], textarea, [contenteditable]');

// `sound` is the page's sound, `listen(to, payload)` starts a source, and `button` opens
// and closes the panel. `onLeave()` is called when Esc hands the keys back to the hall.
export function createEditor({ sound, listen, button, onLeave = () => {} }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  const panel = Object.assign(document.createElement('div'), { id: 'editor' });
  const header = document.createElement('header');
  const play = Object.assign(document.createElement('button'), { textContent: '▶ play', title: 'play what is written (ctrl+enter)' });
  const stop = Object.assign(document.createElement('button'), { textContent: '■ stop', title: 'stop (ctrl+.)' });
  const says = Object.assign(document.createElement('span'), { textContent: '' });
  const close = Object.assign(document.createElement('button'), { textContent: '×', title: 'close' });
  close.setAttribute('aria-label', 'close');
  const code = Object.assign(document.createElement('div'), { className: 'code' });
  header.append(play, stop, says, close);
  panel.append(header, code);
  document.body.append(panel);

  const say = (text, wrong = false) => { says.textContent = text; says.title = text; says.classList.toggle('wrong', wrong); };
  let strudel = null;
  let making = null;
  // The node a pattern plays into, for as long as patterns are what the hall listens to.
  let bus = null;

  // Makes patterns what the hall listens to, if they are not, and gives the node to play into.
  async function outlet() {
    if (sound.kind !== 'pattern' || !bus) {
      const result = await listen('pattern', () => { bus = null; strudel?.stop(); });
      bus = result.ok ? result.bus : null;
    }
    return bus;
  }

  // Fetches Strudel and makes the editor, once. Answers whether there is one.
  function make() {
    if (strudel) return Promise.resolve(true);
    if (making) return making;
    say('fetching strudel…');
    making = (async () => {
      try {
        const context = await sound.audio();
        const [{ createStrudel }, { default: opening }] = await Promise.all([import('./strudel.js'), import('./patterns/opening.strudel?raw')]);
        let kept = null;
        try { kept = localStorage.getItem(KEPT); } catch { /* nothing kept */ }
        strudel = await createStrudel({
          root: code, context, outlet,
          code: kept || opening,
          onChange: (text) => { try { localStorage.setItem(KEPT, text); } catch { /* not kept */ } },
          onToggle: (playing) => { play.classList.toggle('on', playing); if (!playing) say('stopped'); },
          onError: (error) => (error ? say(error.message ?? String(error), true) : say('playing')),
        });
        say('ctrl+enter to play');
      } catch (error) {
        say(`strudel would not start: ${error.message}`, true);
      }
      making = null;
      return !!strudel;
    })();
    return making;
  }

  async function open() {
    panel.classList.add('open');
    button.classList.add('on');
    // Asked for inside the click that opened the panel, so the browser lets the sound run.
    if (await make()) strudel.editor.editor.focus();
  }

  // Plays what the editor holds without opening it, unless the hall has since been given
  // something else to listen to.
  async function start() {
    if (!(await make()) || !['none', 'pattern'].includes(sound.kind)) return false;
    await strudel.play();
    return true;
  }

  function shut() {
    panel.classList.remove('open');
    button.classList.remove('on');
    button.blur();
  }

  button.addEventListener('click', () => (panel.classList.contains('open') ? shut() : open()));
  close.addEventListener('click', shut);
  play.addEventListener('click', () => strudel?.play());
  stop.addEventListener('click', () => strudel?.stop());
  // Esc in the editor gives the keys back to walking without closing the panel.
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    document.activeElement?.blur();
    onLeave();
  });
  // E, from anywhere but a text box, lets go of the mouse and puts the cursor in the editor.
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyE' || event.metaKey || event.ctrlKey || event.altKey || typing(event)) return;
    event.preventDefault();
    if (document.pointerLockElement) document.exitPointerLock();
    open();
  });

  return { open, shut, make, start, get strudel() { return strudel; } };
}
