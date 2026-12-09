// Listening to everything the computer plays, by sharing the screen with its sound, which
// only browsers built on Chromium offer. The button opens a card that walks through it as
// pulsr does: go and play something, then a small picture of the browser's own share box
// with the three things to do in it, and a button that opens the real one. Any other
// browser gets a line saying where it does work.

// A share's picture comes with its sound whether wanted or not; it is never read.
const PRIVATE = 'chrome sends your screen’s picture along with the computer’s sound. pulsr only listens: the picture is never used, and nothing you share leaves your computer';
const PLAY = 'go play some music in any app or player, then come back and click ready';
const LEAD = 'when you’re ready, click share, then pick your whole screen, switch its audio on and click “Share with audio”';
const STEPS = ['pick “Entire screen”, then your screen', 'switch on the audio along the bottom; it starts off', 'click “Share with audio”'];
const MAC = 'A Mac asks once for permission in System Settings, and Chrome may need a restart afterwards.';
const ELSEWHERE = 'sorry, only chromium browsers support this, try in edge/brave/chrome etc?';

// What went wrong with a share, and what to do about it.
function explain(result) {
  if (result.why === 'cancelled') return 'Nothing was shared.';
  if (result.why === 'blocked') return 'macOS blocked the share. Allow Chrome under System Settings, Privacy & Security, Screen & System Audio Recording, then restart Chrome.';
  if (result.why === 'noaudio') return 'That came through without sound: the audio switch along the bottom of Chrome’s box starts off.';
  return result.error ? `That did not work: ${result.error.message}` : 'That did not work.';
}

// Whether this browser is built on Chromium and can share a screen.
export const canShare = (browser = navigator) =>
  !!browser.userAgentData?.brands?.some((entry) => entry.brand === 'Chromium') && !!browser.mediaDevices?.getDisplayMedia;

const STYLE = `
#share { position: fixed; inset: 0; z-index: 9; display: grid; place-items: center; padding: 24px; box-sizing: border-box;
  background: rgba(7, 6, 6, 0.72); color: #cdbfae; font: 300 14px/1.6 "Helvetica Neue", Helvetica, Arial, sans-serif; }
#share[hidden] { display: none; }
#share .card { position: relative; width: min(440px, 100%); padding: 30px 28px 26px; box-sizing: border-box; text-align: center;
  background: #14100d; border: 1px solid rgba(255, 220, 180, 0.16); border-radius: 6px; }
#share p { margin: 0 0 22px; }
#share .notice { color: #ffb38a; }
#share .cta { font: inherit; letter-spacing: 0.22em; text-transform: uppercase; font-size: 12px; color: #ffdcb4; background: none;
  border: 1px solid rgba(255, 220, 180, 0.4); border-radius: 3px; padding: 10px 22px; cursor: pointer; }
#share .cta:hover { border-color: #ffdcb4; }
#share .cta:disabled { opacity: 0.45; cursor: default; }
#share .shut { position: absolute; top: 8px; right: 10px; font: inherit; font-size: 18px; color: #8a7d6e; background: none; border: 0; cursor: pointer; }
#share .private { margin: 20px 0 0; font-size: 12px; color: #8a7d6e; }
#share ol { margin: 0 auto 18px; padding: 0; list-style: none; counter-reset: step; text-align: left; font-size: 13px; }
#share li { counter-increment: step; padding-left: 1.6em; text-indent: -1.6em; }
#share li::before { content: counter(step); display: inline-block; width: 1.6em; text-indent: 0; color: #ffdcb4; }
#share .note { text-align: left; font-size: 12px; color: #8a7d6e; margin: -8px 0 20px; }
/* A small picture of the browser's own share box, in its colours, the three things to do numbered. */
#share .mock { position: relative; margin: 0 auto 16px; padding: 12px 12px 10px; border-radius: 10px; text-align: left; background: #1e1f23;
  color: #e3e3e8; font: 400 10.5px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; box-shadow: 0 0 0 1px #3c3e45, 0 6px 24px rgb(0 0 0 / 0.35); }
#share .m-title { font-size: 12px; margin-bottom: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#share .m-panes { display: flex; border-bottom: 1px solid #3c3e45; }
#share .m-panes span { flex: 1; text-align: center; padding: 4px 0 5px; color: #c4c6cf; }
#share .m-panes span.on { color: #a8c7fa; box-shadow: 0 2px 0 #a8c7fa; }
#share .m-body { display: grid; grid-template-columns: 1.35fr 1fr; gap: 8px; padding: 8px; background: #282a30; }
#share .m-list { height: 62px; border-radius: 6px; background: #1b1c20; }
#share .m-row { position: relative; display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 6px 6px 0 0; background: #24427a; outline: 2px solid #ffdcb4; outline-offset: 1px; }
#share .m-row i { width: 11px; height: 8px; border-radius: 2px; background: #a8c7fa; flex: none; }
#share .m-preview { height: 62px; border-radius: 6px; background: #24427a; padding: 6px 0; box-sizing: border-box; }
#share .m-preview i { display: block; height: 100%; background: #0f1013; }
#share .m-audio-row { padding: 0 8px 8px; background: #282a30; border-radius: 0 0 8px 8px; }
#share .m-audio { position: relative; display: flex; align-items: center; gap: 7px; padding: 5px 8px; border-radius: 6px; border: 1px solid #5c5f68; outline: 2px solid #ffdcb4; outline-offset: 1px; }
#share .m-audio svg { width: 12px; height: 12px; fill: #c4c6cf; flex: none; }
#share .m-switch { margin-left: auto; width: 22px; height: 12px; border-radius: 6px; background: #a8c7fa; position: relative; flex: none; }
#share .m-switch::after { content: ""; position: absolute; right: 2px; top: 2px; width: 8px; height: 8px; border-radius: 50%; background: #062e6f; }
#share .m-buttons { display: flex; justify-content: flex-end; gap: 6px; margin-top: 10px; }
#share .m-buttons span { position: relative; padding: 4px 11px; border-radius: 999px; background: #24427a; color: #d3e3fd; }
#share .m-buttons .m-share { background: #a8c7fa; color: #062e6f; outline: 2px solid #ffdcb4; outline-offset: 1px; }
#share .n { position: absolute; right: -9px; top: -9px; width: 17px; height: 17px; border-radius: 50%; display: grid; place-items: center;
  font: 700 10px/1 system-ui, sans-serif; background: #ffdcb4; color: #14100d; }
body.still #share { display: none; }
`;

const MARKUP = `
<div class="card" role="dialog" aria-label="share desktop audio">
  <button class="shut" aria-label="close">×</button>
  <p class="notice" role="status" hidden></p>
  <div class="step" data-step="0"><p class="sorry"></p></div>
  <div class="step" data-step="1">
    <p class="play"></p>
    <button class="cta ready">ready</button>
  </div>
  <div class="step" data-step="2">
    <p class="lead"></p>
    <div class="mock" aria-hidden="true">
      <p class="m-title">Choose what to share with <span class="m-site"></span></p>
      <div class="m-panes"><span>Chrome tab</span><span>Window</span><span class="on">Entire screen</span></div>
      <div class="m-body">
        <div class="m-list"><div class="m-row"><i></i><span>Your screen</span><b class="n">1</b></div></div>
        <div class="m-preview"><i></i></div>
      </div>
      <div class="m-audio-row">
        <div class="m-audio">
          <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z"/></svg>
          <span>Share with system audio</span><i class="m-switch"></i><b class="n">2</b>
        </div>
      </div>
      <div class="m-buttons"><span>Cancel</span><span class="m-share">Share with audio<b class="n">3</b></span></div>
    </div>
    <ol></ol>
    <p class="note"></p>
    <button class="cta go">share</button>
    <p class="private"></p>
  </div>
</div>`;

// `button` opens the card; `listen(to)` starts a source and answers { ok, why, error }.
// `able` says whether sharing works here (see `canShare`).
export function createShare({ button, listen, able = canShare() }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  const sheet = Object.assign(document.createElement('div'), { id: 'share', hidden: true, innerHTML: MARKUP });
  document.body.append(sheet);
  const $ = (selector) => sheet.querySelector(selector);
  $('.sorry').textContent = ELSEWHERE;
  $('.play').textContent = PLAY;
  $('.lead').textContent = LEAD;
  $('.private').textContent = PRIVATE;
  $('.m-site').textContent = location.host;
  $('.note').textContent = MAC;
  $('ol').replaceChildren(...STEPS.map((text) => Object.assign(document.createElement('li'), { textContent: text })));

  const step = (n) => { for (const each of sheet.querySelectorAll('.step')) each.hidden = +each.dataset.step !== n; };
  const notice = (text = '') => { $('.notice').textContent = text; $('.notice').hidden = !text; };
  const shut = () => { sheet.hidden = true; button.classList.remove('on'); };
  function open() {
    notice();
    step(able ? 1 : 0);
    sheet.hidden = false;
    button.classList.add('on');
    button.blur();
  }

  button.addEventListener('click', () => (sheet.hidden ? open() : shut()));
  $('.shut').addEventListener('click', shut);
  sheet.addEventListener('click', (event) => { if (event.target === sheet) shut(); });
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !sheet.hidden) shut(); });
  $('.ready').addEventListener('click', () => step(2));
  $('.go').addEventListener('click', async () => {
    $('.go').disabled = true;
    const result = await listen('screen');
    $('.go').disabled = false;
    if (result.ok) shut();
    else notice(explain(result));
  });

  return { open, shut };
}
