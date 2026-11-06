/** Wait until the dice have settled (matches boardView rollDice max duration + buffer). */
export const DICE_SETTLE_MS = 1450;

export interface FlyAnimTiming {
  staggerMs: number;
  durationMs: number;
  fadeMs: number;
  /** When the avatar counter should tick (0–1 along the flight). */
  arriveAt: number;
}

export function productionFlyTiming(iconCount: number): FlyAnimTiming {
  const n = Math.max(1, iconCount);
  return {
    staggerMs: n > 8 ? 34 : n > 4 ? 42 : 50,
    durationMs: Math.min(1450, Math.max(880, 760 + n * 22)),
    fadeMs: 220,
    arriveAt: 0.84,
  };
}

export function tradeFlyTiming(): FlyAnimTiming {
  return { staggerMs: 46, durationMs: 1000, fadeMs: 200, arriveAt: 0.86 };
}

export function stealFlyTiming(): FlyAnimTiming {
  return { staggerMs: 0, durationMs: 900, fadeMs: 180, arriveAt: 0.85 };
}
