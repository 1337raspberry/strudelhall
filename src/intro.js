// The screen the page opens on: its name, how to get about, and a line that fills as
// everything is fetched and made ready. Once it all is, a click (or Enter or space) lets
// the visitor in. That click is also what lets the page make sound, which a browser
// allows only after one. The markup and its looks are in index.html, so that they show
// before any of the page's code has been fetched.

// Seconds the screen takes to fade once the visitor comes in.
const FADE_SEC = 1.2;

// `parts` names what is waited for; each is told how far along it is with `progress`.
// `onEnter()` is called inside the click that lets the visitor in.
export function createIntro({ parts, onEnter }) {
  const screen = document.getElementById('intro');
  const says = screen.querySelector('.state');
  const along = Object.fromEntries(parts.map((part) => [part, 0]));
  let ready = false;
  let gone = false;
  document.body.classList.add('intro');

  const show = () => {
    const mean = parts.reduce((sum, part) => sum + along[part], 0) / parts.length;
    screen.style.setProperty('--along', mean.toFixed(3));
  };
  const enter = () => {
    if (!ready || gone) return;
    gone = true;
    onEnter();
    screen.style.transition = `opacity ${FADE_SEC}s ease`;
    screen.classList.add('gone');
    document.body.classList.remove('intro');
    window.removeEventListener('keydown', key);
    setTimeout(() => screen.remove(), FADE_SEC * 1000);
  };
  const key = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    enter();
  };
  screen.addEventListener('click', enter);
  window.addEventListener('keydown', key);

  return {
    // How far along a part is, from 0 to 1, and optionally what is being waited for.
    progress(part, share, waiting) {
      along[part] = Math.min(Math.max(share, along[part]), 1);
      if (waiting && !ready) says.textContent = waiting;
      show();
    },
    // Everything is in: the visitor is asked in.
    ready() {
      if (ready) return;
      ready = true;
      for (const part of parts) along[part] = 1;
      show();
      says.textContent = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 'tap when ready' : 'click when ready';
      screen.classList.add('ready');
    },
    // Taken away without a click, when the page cannot start.
    drop() { gone = true; document.body.classList.remove('intro'); screen.remove(); },
    get up() { return !gone; },
  };
}
