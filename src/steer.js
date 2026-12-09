// Picks the pixel density that the frame rate can bear. It starts modestly and goes up a
// step at a time while frames come on time, and comes down as soon as they do not. A
// density that proved too much is left alone for a while, and for longer each time it
// fails again, so the picture does not keep changing size. Plain arithmetic: it is told
// how long each frame took and answers with a new density when it wants one.

// Frames each judgement is made over.
const WINDOW = 40;
// Frames passed over after a change of density, while the new sizes are made.
const SETTLE = 30;
// A gap this many times the wanted one is a late frame.
const LATE = 1.5;
// Frames are coming too slowly when their mean gap is this many times the wanted one, or
// this share of them are late; and on time when under both of the second pair.
const SLOW = [1.18, 0.15];
const STEADY = [1.1, 0.05];
// A mean gap this many times the wanted one is far too slow: two steps down, not one.
const FAR_TOO_SLOW = 1.6;
// Judgements in a row that must be on time before a step up is tried.
const PATIENCE = 3;
// Seconds a density is left alone after it proved too much, at first and at most. Each
// failure doubles it.
const REST_SEC = [10, 160];
// A step down that shortens the mean gap by less than this share did not help.
const HELPED = 0.03;
// Steps down in a row that did not help before the gap is taken to be the best this
// screen or this processor gives, whatever the density.
const UNHELPED_MOST = 2;
// A gap longer than this, in milliseconds, is not a slow frame but a pause: a hidden tab,
// a shader being made.
const PAUSE_MS = 250;

// `levels` are the densities on offer, lowest first; `most()` is the highest allowed now;
// `start` is where to begin; `wanted` is the gap between frames to hold, in milliseconds.
export function createSteer({ levels, most, start, wanted }) {
  const nearest = (value) => levels.reduce((best, each, i) => (Math.abs(each - value) < Math.abs(levels[best] - value) ? i : best), 0);
  const top = () => nearest(Math.min(most(), levels[levels.length - 1]));
  let at = Math.min(nearest(start), top());
  // The gap being held: the wanted one, or longer where that has proved out of reach.
  let target = wanted;
  const rests = new Map();
  let gaps = [];
  let skip = SETTLE;
  let steady = 0;
  // After a step up, judgements left in which a slow one blames that step.
  let onTrial = 0;
  // The mean gap before the last step down, and how many such steps have not helped.
  let beforeDown = null;
  let unhelped = 0;

  const rest = (level, now) => {
    const last = rests.get(level);
    const wait = Math.min(last ? last.wait * 2 : REST_SEC[0], REST_SEC[1]);
    rests.set(level, { wait, until: now + wait * 1000 });
  };
  const move = (to) => {
    at = Math.max(0, Math.min(to, top()));
    gaps = [];
    skip = SETTLE;
    steady = 0;
  };

  // Takes the gap since the last frame drawn and the time now, both in milliseconds.
  // Returns the density to change to, or null to stay.
  function frame(gap, now) {
    if (gap > PAUSE_MS) { gaps = []; skip = SETTLE; return null; }
    if (skip > 0) { skip--; return null; }
    gaps.push(gap);
    if (gaps.length < WINDOW) return null;
    const mean = gaps.reduce((sum, ms) => sum + ms, 0) / gaps.length;
    const late = gaps.filter((ms) => ms > target * LATE).length / gaps.length;
    gaps = [];
    const was = at;

    // A faster screen or a lighter load than was settled for: want the full rate again.
    if (mean < target * 0.9) target = Math.max(wanted, mean);
    if (beforeDown !== null) {
      unhelped = mean > beforeDown * (1 - HELPED) ? unhelped + 1 : 0;
      beforeDown = null;
      if (unhelped >= UNHELPED_MOST) {
        // Fewer pixels are not buying time, so the picture is not what is slow.
        target = Math.max(target, mean);
        unhelped = 0;
        rests.clear();
        return null;
      }
    }

    if ((mean > target * SLOW[0] || late > SLOW[1]) && at > 0) {
      rest(at, now);
      // A step up that failed is taken back, no further: the density before it was holding.
      const trial = onTrial > 0;
      if (!trial) beforeDown = mean;
      onTrial = 0;
      move(at - (!trial && mean > target * FAR_TOO_SLOW ? 2 : 1));
    } else if (mean < target * STEADY[0] && late < STEADY[1]) {
      if (onTrial > 0) onTrial--;
      steady++;
      const next = at + 1;
      if (steady >= PATIENCE && next <= top() && (rests.get(next)?.until ?? 0) < now) {
        move(next);
        onTrial = PATIENCE;
      }
    } else {
      steady = 0;
    }
    if (at > top()) move(top());
    return at === was ? null : levels[at];
  }

  return {
    frame,
    get level() { return levels[Math.min(at, top())]; },
    get target() { return target; },
  };
}
