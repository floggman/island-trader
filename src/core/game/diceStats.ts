import { RESOURCES, type ResourceType } from '../types';
import type { DiceRollRecord } from './types';

/** Relative frequency of each sum on fair 2d6 (out of 36 combinations). */
export const DICE_SUM_WEIGHTS: Record<number, number> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

export const DICE_SUMS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export interface DiceSumStat {
  sum: number;
  count: number;
  share: number;
  expectedShare: number;
}

export interface DiceStatsSummary {
  total: number;
  bySum: DiceSumStat[];
}

export function summarizeDiceRolls(history: readonly DiceRollRecord[]): DiceStatsSummary {
  const counts = new Map<number, number>();
  for (const sum of DICE_SUMS) counts.set(sum, 0);
  for (const roll of history) {
    counts.set(roll.sum, (counts.get(roll.sum) ?? 0) + 1);
  }
  const total = history.length;
  const weightTotal = Object.values(DICE_SUM_WEIGHTS).reduce((a, b) => a + b, 0);
  const bySum = DICE_SUMS.map((sum) => ({
    sum,
    count: counts.get(sum) ?? 0,
    share: total ? (counts.get(sum) ?? 0) / total : 0,
    expectedShare: DICE_SUM_WEIGHTS[sum] / weightTotal,
  }));
  return { total, bySum };
}

/** One histogram column: actual bars and the expected marker share a single axis. */
export interface DiceBarHeights {
  sum: number;
  count: number;
  /** % of the axis (0-100) for the actual bar */
  actualPct: number;
  /** % of the axis (0-100) for the expected-value marker */
  expectedPct: number;
  /** value the axis is scaled to (max actual count, at least the largest expectation) */
  yMax: number;
}

/**
 * Percentage heights for the dice histogram.
 *
 * Both series are projected onto **one** axis: the expected number of rolls per sum
 * (`share * total`, i.e. up to `total/6` for the 7) is compared against the actual counts.
 * Scaling the expectation by its own share (2.8 %…16.7 %) while the bars are scaled to the
 * most frequent sum (100 %) put the marker permanently below — and behind — every bar, which
 * made the "gold = expectation" legend invisible. The axis also covers the largest
 * expectation so a marker can never exceed the track (a clamped marker would lie).
 */
export function diceBarHeights(summary: DiceStatsSummary): DiceBarHeights[] {
  const expectedCounts = summary.bySum.map((s) => s.expectedShare * summary.total);
  const yMax = Math.max(1, ...summary.bySum.map((s) => s.count), ...expectedCounts);
  return summary.bySum.map((s, i) => ({
    sum: s.sum,
    count: s.count,
    actualPct: Math.round((s.count / yMax) * 100),
    expectedPct: Math.round((expectedCounts[i] / yMax) * 100),
    yMax,
  }));
}

export interface ResourceStat {
  resource: ResourceType;
  produced: number;
  blocked: number;
  share: number;
}

export interface ResourceStatsSummary {
  total: number;
  blockedTotal: number;
  byResource: ResourceStat[];
}

export function summarizeResourceProduction(
  produced: Record<ResourceType, number>,
  blocked: Record<ResourceType, number>,
): ResourceStatsSummary {
  const byResource = RESOURCES.map((resource) => ({
    resource,
    produced: produced[resource] ?? 0,
    blocked: blocked[resource] ?? 0,
    share: 0,
  }));
  const total = byResource.reduce((sum, s) => sum + s.produced, 0);
  const blockedTotal = byResource.reduce((sum, s) => sum + s.blocked, 0);
  for (const s of byResource) s.share = total ? s.produced / total : 0;
  return { total, blockedTotal, byResource };
}
