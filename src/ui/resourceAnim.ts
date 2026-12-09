/** How long the dice tumble in boardView.rollDice, with and without reduced motion. */
export const DICE_TUMBLE_MS = 1050;
export const DICE_TUMBLE_REDUCED_MS = 80;

/**
 * Wait after a roll before resources fly and bots continue: the tumble plus a short
 * beat to read the result. With reduced motion the dice land at once, so the beat is short too.
 */
export function diceSettleMs(reducedMotion: boolean): number {
  return reducedMotion ? DICE_TUMBLE_REDUCED_MS + 220 : DICE_TUMBLE_MS + 400;
}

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
