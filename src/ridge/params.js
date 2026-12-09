// Tunable values for the ridge: how the sound's levels are shaped into a row.

// Rows of history kept.
export const MAX_ROWS = 240;

// Rows cut a second.
export const SPEED = 60;

export const PARAMS = {
  oversample: 8,
  rowMs: 1000 / SPEED,
  spread: 1,
  smooth: 0.1,
  grain: 0,
  noise: 0,
  span: 0.82,
  edgeTaper: 0.22,
  attack: 0.85,
  decay: 0.5,
  gamma: 4,
  floorCut: 0.6,
  gain: 1.15,
  axisCurve: 0.75,
};
